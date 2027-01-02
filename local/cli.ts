import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import {
	FULL_GUIDE_MARKDOWN,
	type DefaultView,
	guideFor,
	normalizeTask,
	SEED_PROMPT_TEMPLATE,
} from "../src/guide.ts";
import { createCognitiveServer } from "../src/mcp-server.ts";
import { openLocalVault } from "./sqlite.ts";
import { observeRecall } from "./audit.ts";
import { openMarkdown, type Markdown } from "./markdown.ts";
import { notesServer } from "./markdown-server.ts";
import { exportJournal } from "./journal.ts";

const HELP_TEXT = `Cognitive Bridge 本地 CLI 与 stdio MCP

用法:
  cb <command> [options]

命令:
  context     读取个人认知上下文与本轮任务指南
  markdown    只查本地 Markdown，不打开 SQLite。用 --ref 读取一节
  journal     从 --db 或 --file 指定的 JSON 快照生成私人 .md，用 --project 选范围
  record      写入或撤回认知证据 / 导入确认后的 seed
  route       读取、创建或推进学习路线
  status      查看本地数据库路径与记录统计
  export      导出全量 JSON 备份（默认输出到 stdout，可用 --out <file>）
  import      从 JSON 备份导入数据（通过 --file <file> 或 stdin）
  seed-prompt 输出冷启动认知基线脱敏导出提示词
  guide       输出完整使用指南 Markdown
  mcp         启动本地 stdio MCP Server，可用 --view lite 切换此连接的默认视图

通用选项:
  --db <path>      指定 SQLite 路径（默认 ~/.cognitive-bridge/knowledge.db 或环境变量 COGNITIVE_BRIDGE_DB）
  --json <string>  直接传入 JSON 参数对象
  --file <path>    从 JSON 文件读取参数对象
  --audit          context / mcp 在 stderr 检查项目背景漏召回，不输出正文
  --memory-index <path.md>  私人 Markdown 索引。支持 markdown、context 和 mcp
  --markdown-only  只启动只读笔记 MCP，不打开 SQLite
  -h, --help       显示帮助

context 快捷参数（可替代或覆盖 JSON 字段）:
  --topic <text>   --task <explain|decision|checkpoint|quiz|practice|review>  --compare
  --ability <recognize|recall|explain|express|apply|diagnose|transfer|boundary|design|trace|implement|verify>
  --turn <start|hint|feedback|solution>  --given-level <0..3>
  --need <reasoning|foundation|fact|implementation|stalled> --branch <main|blocking|optional>
  --pace <fast|normal|deep> --remaining-turns <0..1000>   项目带练建议
  --goal <reference|lookup|independent|retain|transfer>
  --domain <name>  --project <name>  --view <brief|lite|full>
  --find <text>    --detail <id>     --route <name>
  --catalog        --terms <a,b,c>   --no-guide
`;

interface ParsedArgs {
	command: string;
	flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
	const flags: Record<string, string | boolean> = {};
	let command = "";
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "-h" || arg === "--help") {
			flags.help = true;
			continue;
		}
		if (arg.startsWith("--")) {
			const eq = arg.indexOf("=");
			if (eq !== -1) {
				flags[arg.slice(2, eq)] = arg.slice(eq + 1);
				continue;
			}
			const key = arg.slice(2);
			if (
				key === "catalog" ||
				key === "no-guide" ||
				key === "compare" ||
				key === "audit" ||
				key === "markdown-only"
			) {
				flags[key] = true;
				continue;
			}
			const next = argv[i + 1];
			if (next !== undefined && !next.startsWith("--")) {
				flags[key] = next;
				i += 1;
			} else {
				flags[key] = true;
			}
			continue;
		}
		if (!command) command = arg;
	}
	return { command, flags };
}

async function readStdinText(): Promise<string> {
	if (process.stdin.isTTY) return "";
	const chunks: Buffer[] = [];
	for await (const chunk of process.stdin) {
		chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk));
	}
	return Buffer.concat(chunks).toString("utf8").trim();
}

async function readJsonPayload(
	flags: Record<string, string | boolean>,
	allowEmpty: boolean,
): Promise<Record<string, unknown>> {
	let raw = "";
	if (typeof flags.json === "string") {
		raw = flags.json.trim();
	} else if (typeof flags.file === "string") {
		raw = readFileSync(flags.file, "utf8").trim();
	} else {
		raw = await readStdinText();
	}
	if (!raw) {
		if (allowEmpty) return {};
		throw new Error("缺少 JSON 输入：请使用 --json '{...}'、--file <path> 或通过 stdin 传入");
	}
	const parsed: unknown = JSON.parse(raw);
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new Error("输入必须是一个 JSON 对象");
	}
	return parsed as Record<string, unknown>;
}

function applyContextFlags(
	payload: Record<string, unknown>,
	flags: Record<string, string | boolean>,
): Record<string, unknown> {
	const out = { ...payload };
	for (const key of [
		"ability",
		"turn",
		"goal",
		"topic",
		"task",
		"domain",
		"project",
		"view",
		"find",
		"route",
	] as const) {
		if (typeof flags[key] === "string") out[key] = flags[key];
	}
	if (flags["given-level"] !== undefined) {
		if (typeof flags["given-level"] !== "string" || !/^[0-3]$/.test(flags["given-level"]))
			throw new Error("--given-level 应为 0..3");
		out.given_level = Number(flags["given-level"]);
	}
	if (["pace", "branch", "need", "remaining-turns"].some((k) => flags[k] !== undefined)) {
		const teaching = out.teaching ?? {};
		if (typeof teaching !== "object" || Array.isArray(teaching))
			throw new Error("teaching needs an object");
		const next: Record<string, unknown> = { ...teaching };
		for (const k of ["pace", "branch", "need"]) if (flags[k] !== undefined) next[k] = flags[k];
		if (flags["remaining-turns"] !== undefined) {
			const n = flags["remaining-turns"];
			if (typeof n !== "string" || !/^\d+$/.test(n))
				throw new Error("--remaining-turns 应为非负整数");
			next.remaining_turns = Number(n);
		}
		out.teaching = next;
	}
	if (typeof flags.detail === "string") {
		const id = Number(flags.detail);
		if (!Number.isInteger(id) || id < 0) throw new Error("--detail 必须是非负整数");
		out.detail = id;
	}
	if (flags.catalog === true) out.catalog = true;
	if (flags.compare === true) out.compare = true;
	if (typeof flags.terms === "string") {
		out.terms = flags.terms
			.split(",")
			.map((s) => s.trim())
			.filter(Boolean);
	}
	if (out.view === undefined) out.view = "brief";
	return out;
}

async function runMcp(
	dbPath: string | undefined,
	audit: boolean,
	view: DefaultView,
	notes: Markdown | undefined,
	only: boolean,
): Promise<void> {
	const transport = new StdioServerTransport();
	if (only && notes) {
		await notesServer(notes).connect(transport);
		return;
	}
	const vault = openLocalVault(dbPath, audit ? observeRecall : undefined);
	const server = createCognitiveServer(() => vault.service, undefined, view, notes?.attach);
	if (notes) notesServer(notes, server);
	const shutdown = () => {
		try {
			vault.close();
		} catch {
			// Ignore close errors during shutdown
		}
	};
	process.once("SIGINT", () => {
		shutdown();
		process.exit(0);
	});
	process.once("SIGTERM", () => {
		shutdown();
		process.exit(0);
	});
	process.stdin.once("end", shutdown);
	await server.connect(transport);
}

async function main(): Promise<void> {
	const { command, flags } = parseArgs(process.argv.slice(2));
	if (!command || flags.help || command === "help") {
		process.stdout.write(HELP_TEXT);
		return;
	}
	if (command === "seed-prompt") {
		process.stdout.write(`${SEED_PROMPT_TEMPLATE}\n`);
		return;
	}
	if (command === "guide") {
		process.stdout.write(`${FULL_GUIDE_MARKDOWN}\n`);
		return;
	}

	const dbPath = typeof flags.db === "string" ? flags.db : undefined;
	if (flags["markdown-only"] !== undefined && flags["markdown-only"] !== true)
		throw new Error("--markdown-only 不带值");
	if (flags["markdown-only"] && command !== "mcp")
		throw new Error("纯笔记查询请使用 markdown 命令");
	if (command === "journal") {
		if (
			typeof flags.out !== "string" ||
			(flags.project !== undefined && typeof flags.project !== "string") ||
			(flags.db !== undefined && !dbPath) ||
			(flags.file !== undefined &&
				(typeof flags.file !== "string" || !flags.file.trim() || flags.db !== undefined)) ||
			flags.json ||
			flags["memory-index"]
		)
			throw new Error("用 journal --out <私人文件.md>，可选 --project。--db 和 --file 只能用一个");
		const status = exportJournal(dbPath, flags.out, flags.project, flags.file);
		process.stdout.write(JSON.stringify({ status }) + "\n");
		return;
	}
	const index = flags["memory-index"];
	if (
		(command === "markdown" || flags["markdown-only"] || index !== undefined) &&
		(typeof index !== "string" || !index.trim())
	) {
		throw new Error("需用 --memory-index 指定私人索引文件");
	}
	const notes = typeof index === "string" ? openMarkdown(index) : undefined;
	if (command === "markdown" && notes) {
		const data = applyContextFlags(await readJsonPayload(flags, true), flags);
		if (flags.ref !== undefined) data.ref = flags.ref;
		process.stdout.write(JSON.stringify(notes.read(data)) + "\n");
		return;
	}
	if (command === "mcp") {
		const view = flags.view ?? "brief";
		if (view !== "brief" && view !== "lite") throw new Error("mcp --view 仅支持 brief 或 lite");
		await runMcp(dbPath, flags.audit === true, view, notes, flags["markdown-only"] === true);
		return;
	}

	const vault = openLocalVault(
		dbPath,
		command === "context" && flags.audit === true ? observeRecall : undefined,
	);
	try {
		if (command === "status") {
			process.stdout.write(`${JSON.stringify(vault.stats(), null, 2)}\n`);
			return;
		}
		if (command === "context") {
			const payload = applyContextFlags(await readJsonPayload(flags, true), flags);
			const task = normalizeTask(payload.task);
			const ctxObj = JSON.parse(vault.service.context(JSON.stringify(payload))) as Record<
				string,
				unknown
			>;
			notes?.attach(payload, ctxObj);
			const coldStart =
				Boolean((ctxObj.cold_start as Record<string, unknown> | undefined)?.empty) &&
				!(ctxObj.markdown as { cards: unknown[] } | undefined)?.cards.length;
			if (flags["no-guide"] !== true) {
				ctxObj._guide = guideFor(task, {
					lite: ctxObj.view === "lite",
					coldStart,
					projectCoach: ctxObj.project_coach,
					compare: payload.compare === true,
				});
			}
			process.stdout.write(`${JSON.stringify(ctxObj)}\n`);
			return;
		}
		if (command === "record") {
			const payload = await readJsonPayload(flags, false);
			process.stdout.write(`${vault.service.record(JSON.stringify(payload))}\n`);
			return;
		}
		if (command === "route") {
			const payload = await readJsonPayload(flags, false);
			process.stdout.write(`${vault.service.route(JSON.stringify(payload))}\n`);
			return;
		}
		if (command === "export") {
			const data = vault.service.exportData();
			if (typeof flags.out === "string") {
				writeFileSync(flags.out, `${data}\n`, "utf8");
				process.stdout.write(`${JSON.stringify({ status: "exported", path: flags.out })}\n`);
			} else {
				process.stdout.write(`${data}\n`);
			}
			return;
		}
		if (command === "import") {
			const payload = await readJsonPayload(flags, false);
			process.stdout.write(`${vault.service.importData(JSON.stringify(payload))}\n`);
			return;
		}
		throw new Error(`未知命令: ${command}（运行 --help 查看可用命令）`);
	} finally {
		vault.close();
	}
}

main().catch((err) => {
	const message = err instanceof Error ? err.message : String(err);
	process.stderr.write(`${JSON.stringify({ error: message })}\n`);
	process.exit(1);
});
