import { createHash, randomUUID } from "node:crypto";
import {
	existsSync,
	lstatSync,
	readFileSync,
	renameSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { extname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	folded,
	initializeSchema,
	isRecord,
	summarize,
	type EventRow,
	type TargetRow,
	type UseAs,
} from "../src/core.ts";
import { importSnapshot } from "../src/context.ts";
import { readAttempt } from "../src/learning.ts";
import { resolveDbPath, sqliteAdapter } from "./sqlite.ts";

export const JOURNAL_PREFIX = "<!-- cb-journal-v1 ";
const uses: Record<UseAs, string> = {
	analogy: "可供类比",
	scenario_example: "只引已证步骤",
	conditional_reuse: "有条件复用",
	background_clue: "背景线索",
	continue_scaffold: "仍需引导",
	recall_only: "仅供回忆",
	address_gap: "待澄清",
	none: "暂无判断",
};

interface Plan {
	name: string;
	revision?: number;
	current: number;
	training?: string | null;
}

// This is a private navigation aid, never an input to retrieval or import.
function plain(s: string, limit = 110) {
	const chars = Array.from(s.replace(/\s+/g, " ").trim());
	const text = chars.length > limit ? chars.slice(0, limit).join("") + "…" : chars.join("");
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replace(/[\\|[\]*_\x60~]/g, "\\$&");
}

function attribution(row: EventRow) {
	const a = readAttempt(row),
		c = a?.conditions;
	return (
		[
			c?.decomposition &&
				{ self: "自主拆题", shared: "共同拆题", provided: "已给子问题" }[c.decomposition],
			c?.materials && { closed: "未查资料", lookup: "查资料", answer: "看过解法" }[c.materials],
			c?.protocol && { guided: "有教学提示词", ordinary: "常规对话" }[c.protocol],
			a?.note_ref && "笔记 " + plain(a.note_ref),
		]
			.filter(Boolean)
			.join("、") || "未注明"
	);
}

function render(db: DatabaseSync, project: string) {
	const targets = new Map<number, TargetRow>();
	for (const target of db
		.prepare("SELECT id,domain,label FROM targets")
		.all() as unknown as TargetRow[])
		targets.set(target.id, target);
	const groups = new Map<string, { rows: Map<number, EventRow[]>; routes: Plan[] }>();
	function group(name: string) {
		if (!groups.has(name)) groups.set(name, { rows: new Map(), routes: [] });
		return groups.get(name)!;
	}
	const output = [
		"# 私人认知索引",
		"",
		"仅供本人浏览。由有效记录生成，撤回后请重新生成。手写内容另存，避免提交到项目仓库。",
		"",
	];
	if (!project) {
		const notes = db
			.prepare(
				"SELECT domain,note_kind,basis,event FROM events WHERE withdrawn=0 AND mode='note' AND project='' ORDER BY rowid DESC",
			)
			.all() as unknown as EventRow[];
		if (notes.length) {
			output.push(
				"## 偏好与背景",
				"",
				"| 作用域 | 类型 | 摘要 | 事件 |",
				"| --- | --- | --- | --- |",
			);
			for (const note of notes)
				output.push(
					"| " +
						[
							note.domain === "_global" ? "全局" : plain(note.domain),
							note.note_kind === "preference" ? "偏好" : "背景",
							plain(note.basis),
							plain(note.event),
						].join(" | ") +
						" |",
				);
			output.push("");
		}
	}
	const where = "SELECT * FROM events WHERE withdrawn=0 AND target IS NOT NULL";
	const events = project
		? db.prepare(where + " AND project=? ORDER BY rowid").all(project)
		: db.prepare(where + " ORDER BY rowid").all();
	for (const e of events as unknown as EventRow[]) {
		if (e.target === null) continue;
		const rows = group(e.project).rows;
		if (!rows.has(e.target)) rows.set(e.target, []);
		rows.get(e.target)!.push(e);
	}
	for (const route of db.prepare("SELECT * FROM routes ORDER BY name").all() as unknown as Plan[]) {
		const owner = route.training ? folded(JSON.parse(route.training).project) : "";
		if (!project || owner === project) group(owner).routes.push(route);
	}
	for (const [name, { rows, routes }] of groups) {
		output.push(
			name ? "## 项目 · " + plain(name) : "## 未绑定项目",
			"",
			...routes.map(
				(r) =>
					"- 路线 " +
					plain(r.name) +
					" · 版本 " +
					(r.revision ?? 1) +
					" · 当前 #" +
					r.current +
					" " +
					plain(targets.get(r.current)?.label ?? ""),
			),
		);
		if (!routes.length) output.push("没有绑定路线。历史缺口不能确定下一步。");
		output.push("");
		if (!rows.size) continue;
		output.push(
			"| 目标 | 可用范围 | 独立实操次数 | 待澄清情境 | 最近事件 | 提示级别 | 受限条件下通过 | 最近作答条件 |",
			"| --- | --- | ---: | --- | --- | --- | ---: | --- |",
		);
		for (const [id, history] of rows) {
			const latest = history.at(-1)!;
			const summary = summarize(history);
			const gaps = summary.gaps.map((g) => plain(g, 48)).join("、");
			output.push(
				"| " +
					[
						"#" + id + " " + plain(targets.get(id)?.label ?? "") + " · " + plain(latest.domain),
						uses[summary.use_as],
						summary.hands_on,
						gaps || "—",
						plain(latest.at) + " · " + plain(latest.event),
						readAttempt(latest)?.hint_level ?? "—",
						summary.scoped_passes ?? 0,
						attribution(latest),
					].join(" | ") +
					" |",
			);
		}
		output.push("");
	}
	if (!groups.size) output.push("没有有效的目标事件或学习路线。", "");
	return output.join("\n");
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export function exportJournal(
	dbPath: string | undefined,
	out: string,
	selected?: string,
	backup?: string,
) {
	const dbFile = backup ? resolve(backup) : resolveDbPath(dbPath);
	const file = resolve(out);
	if (extname(file).toLowerCase() !== ".md") throw new Error("请指定专用的私人 .md 文件");
	const project = folded(selected ?? "");
	if (selected !== undefined && !project) throw new Error("项目名不能为空");
	const db = backup ? new DatabaseSync(":memory:") : new DatabaseSync(dbFile, { readOnly: true });
	let body: string;
	try {
		if (backup) {
			const data: unknown = JSON.parse(readFileSync(dbFile, "utf8").replace(/^\uFEFF/, ""));
			if (!isRecord(data) || !Array.isArray(data.targets) || !Array.isArray(data.events))
				throw new Error("需要 Cognitive Bridge 导出的 JSON 快照");
			const sql = sqliteAdapter(db);
			db.exec("PRAGMA foreign_keys=ON");
			initializeSchema(sql);
			importSnapshot(sql, data);
		}
		db.exec("BEGIN");
		body = render(db, project);
	} finally {
		db.close();
	}
	const owner = digest(JSON.stringify([dbFile, project, Boolean(backup)]));
	const wrap = (s: string) => JOURNAL_PREFIX + owner + " " + digest(s) + " -->\n" + s;
	const result = wrap(body);
	if (!existsSync(file)) {
		writeFileSync(file, result, { flag: "wx", mode: 0o600 });
		return "created";
	}
	if (!lstatSync(file).isFile()) throw new Error("索引输出需为普通文件");
	const old = readFileSync(file, "utf8");
	if (old === result) return "unchanged";
	if (old !== wrap(old.slice(old.indexOf("\n") + 1)))
		throw new Error("目标含手写内容或来自其他档案，请另选输出文件");
	const temp = file + "." + randomUUID() + ".tmp";
	writeFileSync(temp, result, { flag: "wx", mode: 0o600 });
	try {
		if (readFileSync(file, "utf8") !== old) throw new Error("输出文件刚被修改");
		renameSync(temp, file);
	} finally {
		if (existsSync(temp)) unlinkSync(temp);
	}
	return "updated";
}
