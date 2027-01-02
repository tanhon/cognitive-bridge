import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { fixture, positives } from "../experiments/lite_cases.mjs";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cbScript = resolve(rootDir, "skills", "cognitive-bridge", "scripts", "cb.mjs");

function runCli(args, stdinText) {
	const res = spawnSync(process.execPath, [cbScript, ...args], {
		input: stdinText,
		encoding: "utf8",
	});
	return res;
}

function makeTempDir() {
	return mkdtempSync(join(tmpdir(), "cb-local-test-"));
}

void test("CLI lifecycle: status, cold start context, record, route, export & import", () => {
	const dir = makeTempDir();
	try {
		const db1 = join(dir, "nested", "knowledge.db");
		const statusRes = runCli(["status", "--db", db1]);
		assert.equal(statusRes.status, 0, statusRes.stderr);
		const status = JSON.parse(statusRes.stdout);
		assert.equal(status.targets, 0);
		assert.equal(status.events_active, 0);

		const coldRes = runCli([
			"context",
			"--db",
			db1,
			"--topic",
			"Redis 分布式锁",
			"--task",
			"explain",
		]);
		assert.equal(coldRes.status, 0, coldRes.stderr);
		const cold = JSON.parse(coldRes.stdout);
		assert.equal(cold.cold_start?.empty, true);
		assert.match(String(cold._guide ?? ""), /冷启动提示/);

		const recRes = runCli(
			["record", "--db", db1],
			JSON.stringify({
				events: [
					{
						event: "test/20261221/pref-direct",
						domain: "_global",
						mode: "note",
						note_kind: "preference",
						basis: "讲解时先说明输入输出，再拆解实现逻辑。",
					},
					{
						event: "test/20261221/wal-mode",
						domain: "后端开发",
						target: { new: "SQLite WAL 并发读写", kind: "facet", frame: "slice" },
						mode: "ai",
						signal: "touched",
						basis: "首次了解 SQLite WAL 模式下读写不互相阻塞的机制。",
						example: "本地认知档案开启 PRAGMA journal_mode=WAL",
					},
				],
			}),
		);
		assert.equal(recRes.status, 0, recRes.stderr);
		const rec = JSON.parse(recRes.stdout);
		assert.equal(rec.receipts.length, 2);
		assert.equal(rec.receipts[0].status, "saved");
		assert.equal(rec.receipts[1].status, "saved");
		const targetId = rec.receipts[1].target;
		assert.equal(typeof targetId, "number");

		const ctxRes = runCli([
			"context",
			"--db",
			db1,
			"--domain",
			"后端开发",
			"--topic",
			"SQLite WAL",
		]);
		assert.equal(ctxRes.status, 0, ctxRes.stderr);
		const ctx = JSON.parse(ctxRes.stdout);
		assert.equal(ctx.preferences.length, 1);
		assert.ok(ctx.facets.some((f) => f.id === targetId));
		const compact = runCli(["context", "--db", db1, "--view", "lite", "--topic", "SQLite WAL"]);
		assert.equal(compact.status, 0, compact.stderr);
		const lite = JSON.parse(compact.stdout);
		assert.equal(lite.topic_matches[0].id, targetId);
		assert.match(lite._guide, /explain · lite/);
		assert.deepEqual(
			lite.preferences.map((p) => p.basis),
			ctx.preferences.map((p) => p.basis),
		);

		const routeRes = runCli(
			["route", "--db", db1],
			JSON.stringify({
				name: "storage-basics",
				domain: "后端开发",
				goal: "掌握本地持久化与并发控制",
				steps: [targetId],
			}),
		);
		assert.equal(routeRes.status, 0, routeRes.stderr);
		const route = JSON.parse(routeRes.stdout);
		assert.equal(route.name, "storage-basics");
		assert.equal(route.current, targetId);

		const backupPath = join(dir, "backup.json");
		const expRes = runCli(["export", "--db", db1, "--out", backupPath]);
		assert.equal(expRes.status, 0, expRes.stderr);

		const db2 = join(dir, "restored.db");
		const impRes = runCli(["import", "--db", db2, "--file", backupPath]);
		assert.equal(impRes.status, 0, impRes.stderr);
		const status2 = JSON.parse(runCli(["status", "--db", db2]).stdout);
		assert.equal(status2.targets, 1);
		assert.equal(status2.events_active, 2);
		assert.equal(status2.routes, 1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

void test("CLI background audit is opt-in, private and separate from model input", () => {
	const dir = makeTempDir();
	try {
		const db = join(dir, "audit.db");
		const seed = runCli(["import", "--db", db], JSON.stringify(fixture()));
		assert.equal(seed.status, 0, seed.stderr);
		const args = ["context", "--db", db, "--project", "atlas", "--topic", positives[0].topic];
		for (const view of ["brief", "lite"]) {
			const base = runCli([...args, "--view", view]);
			const audit = runCli([...args, "--view", view, "--audit"]);
			assert.equal(audit.status, 0, audit.stderr);
			assert.equal(audit.stdout, base.stdout);
			assert.doesNotMatch(base.stderr, /recall/);
			assert.match(audit.stderr, view === "lite" ? /already_returned/ : /review_only/);
			assert.doesNotMatch(audit.stderr, /使用者|note-0|Atlas/i);
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

void test("CLI persists review_token across separate processes for reclassify retry", () => {
	const dir = makeTempDir();
	try {
		const db = join(dir, "reclassify.db");
		const bgPayload = {
			events: [
				{
					event: "test/20261221/bg-goal",
					domain: "_global",
					mode: "note",
					note_kind: "background",
					basis: "当前阶段目标是把个人知识库整理成开源工具并在两个月内迭代可用。",
				},
			],
		};

		const firstRes = runCli(["record", "--db", db], JSON.stringify(bgPayload));
		assert.equal(firstRes.status, 0, firstRes.stderr);
		const first = JSON.parse(firstRes.stdout);
		assert.equal(first.status, "reclassify");
		assert.equal(first.saved, false);
		assert.equal(typeof first.review_token, "string");

		const secondRes = runCli(
			["record", "--db", db],
			JSON.stringify({
				...bgPayload,
				review: {
					token: first.review_token,
					keep: { "test/20261221/bg-goal": "stage_goal" },
				},
			}),
		);
		assert.equal(secondRes.status, 0, secondRes.stderr);
		const second = JSON.parse(secondRes.stdout);
		assert.equal(second.receipts.length, 1);
		assert.equal(second.receipts[0].status, "saved");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

void test("Local stdio MCP serves initialize, tools/list, and tools/call against local SQLite", async () => {
	const dir = makeTempDir();
	const db = join(dir, "mcp.db");
	const child = spawn(process.execPath, [cbScript, "mcp", "--db", db, "--view", "lite"], {
		stdio: ["pipe", "pipe", "pipe"],
	});

	try {
		let buffer = "";
		const pending = new Map();
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk) => {
			buffer += chunk;
			let nl = buffer.indexOf("\n");
			while (nl !== -1) {
				const line = buffer.slice(0, nl).trim();
				buffer = buffer.slice(nl + 1);
				if (line) {
					const msg = JSON.parse(line);
					if (msg.id !== undefined && pending.has(msg.id)) {
						const resolvePending = pending.get(msg.id);
						pending.delete(msg.id);
						resolvePending(msg);
					}
				}
				nl = buffer.indexOf("\n");
			}
		});

		const rpc = (method, params, id) =>
			new Promise((resolveMsg, rejectMsg) => {
				const timer = setTimeout(() => rejectMsg(new Error(`MCP timeout: ${method}`)), 8000);
				pending.set(id, (msg) => {
					clearTimeout(timer);
					resolveMsg(msg);
				});
				child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
			});

		const init = await rpc(
			"initialize",
			{
				protocolVersion: "2025-03-26",
				capabilities: {},
				clientInfo: { name: "local-test", version: "1.0.0" },
			},
			1,
		);
		assert.equal(init.result.serverInfo.name, "cognitive-bridge");
		assert.equal(init.result.serverInfo.version, "0.8.0-dev.3");
		assert.match(init.result.instructions, /日常用 lite/);
		child.stdin.write(
			`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
		);

		const tools = await rpc("tools/list", {}, 2);
		const names = tools.result.tools.map((t) => t.name).sort();
		assert.deepEqual(names, ["cognitive_context", "cognitive_record", "cognitive_route"]);
		const inputs = (name) => tools.result.tools.find((t) => t.name === name).inputSchema.properties;
		assert.ok(inputs("cognitive_context").view.enum.includes("lite"));
		assert.equal(inputs("cognitive_route").expected_revision.type, "integer");

		const rec = await rpc(
			"tools/call",
			{
				name: "cognitive_record",
				arguments: {
					event: "mcp/20261221/stdio-check",
					domain: "agent定制",
					target: { new: "本地 stdio MCP 传输", kind: "facet", frame: "slice" },
					mode: "ai",
					signal: "touched",
					basis: "通过 stdin/stdout NDJSON 完成本机 MCP 通信，无需网络端口。",
				},
			},
			3,
		);
		assert.equal(rec.result.isError, undefined);
		const recBody = JSON.parse(rec.result.content[0].text);
		assert.equal(recBody.status, "saved");

		const ctx = await rpc(
			"tools/call",
			{
				name: "cognitive_context",
				arguments: { view: "brief", domain: "agent定制", topic: "stdio MCP" },
			},
			4,
		);
		const ctxBody = JSON.parse(ctx.result.content[0].text);
		assert.equal(ctxBody.facets.length, 1);
		const lite = await rpc(
			"tools/call",
			{
				name: "cognitive_context",
				arguments: { domain: "agent定制", topic: "stdio MCP" },
			},
			40,
		);
		const body = JSON.parse(lite.result.content[0].text);
		assert.equal(body.view, "lite");
		assert.equal(body.topic_matches[0].id, recBody.target);
		assert.equal(body.facets, undefined);
		assert.match(lite.result.content[1].text, /explain · lite/);
		const trial = await rpc(
			"tools/call",
			{
				name: "cognitive_record",
				arguments: {
					events: [
						{
							event: "mcp/trial",
							target: recBody.target,
							domain: "agent定制",
							mode: "hint",
							scenario: "传输故障",
							basis: "先没定位，提示后发现换行问题",
							exposure: "unseen",
							attempt: {
								ability: "diagnose",
								source: "reasoning",
								first: "stuck",
								after: "hint_pass",
								prediction: "can",
								fresh: true,
								comparable: true,
							},
						},
					],
				},
			},
			5,
		);
		assert.equal(trial.result.isError, undefined);
		const actual = await rpc(
			"tools/call",
			{
				name: "cognitive_context",
				arguments: {
					detail: recBody.target,
					ability: "diagnose",
					goal: "independent",
					task: "review",
				},
			},
			6,
		);
		assert.equal(
			JSON.parse(actual.result.content[0].text).detail_state.learning.calibration,
			"possible_overestimate",
		);
		const review = JSON.parse(actual.result.content[0].text).detail_state.learning;
		assert.equal(review.comparison.latest_recorded.after, "hint_pass");
		assert.equal(review.practice, "off");
		assert.match(actual.result.content[1].text, /不出题/);
		const plan = await rpc(
			"tools/call",
			{
				name: "cognitive_route",
				arguments: {
					name: "联调",
					domain: "agent定制",
					steps: [recBody.target],
					training: { project: "playground", units: [{ ability: "trace", goal: "independent" }] },
				},
			},
			7,
		);
		assert.equal(plan.result.isError, undefined);
		const revision = JSON.parse(plan.result.content[0].text).revision;
		assert.equal(revision, 1);
		const advanced = runCli(
			["route", "--db", db],
			JSON.stringify({ name: "联调", goal: "验证进度同步", expected_revision: revision }),
		);
		assert.equal(JSON.parse(advanced.stdout).revision, 2);
		const stale = await rpc(
			"tools/call",
			{
				name: "cognitive_route",
				arguments: { name: "联调", goal: "旧端目标", expected_revision: revision },
			},
			41,
		);
		assert.equal(stale.result.isError, true);
		assert.equal(JSON.parse(stale.result.content[0].text).status, "conflict");
		const helped = await rpc(
			"tools/call",
			{
				name: "cognitive_context",
				arguments: { route: "联调", task: "practice", turn: "hint", given_level: 1 },
			},
			8,
		);
		const coach = JSON.parse(helped.result.content[0].text).project_coach;
		assert.deepEqual(
			[coach.action, coach.ability, coach.level, coach.wait],
			["give_one_hint", "trace", 2, true],
		);
		assert.match(helped.result.content[1].text, /项目带练/);
		assert.ok(helped.result.content[1].text.includes(coach.instruction));
		assert.doesNotMatch(helped.result.content[1].text, /问题放最后一行/);
		const solution = await rpc(
			"tools/call",
			{
				name: "cognitive_context",
				arguments: { route: "联调", task: "practice", turn: "solution" },
			},
			9,
		);
		assert.match(solution.result.content[1].text, /完整解法/);
		assert.doesNotMatch(solution.result.content[1].text, /只问这一件事|只给这一级/);
		const cli = runCli(
			[
				"context",
				"--db",
				db,
				"--detail",
				String(recBody.target),
				"--ability",
				"diagnose",
				"--goal",
				"lookup",
				"--compare",
			],
			"{}",
		);
		assert.equal(cli.status, 0, cli.stderr);
		assert.equal(JSON.parse(cli.stdout).detail_state.learning.next, "show_how_to_verify");
		assert.equal(
			JSON.parse(cli.stdout).detail_state.learning.comparison.latest_recorded.first,
			"stuck",
		);
		assert.match(ctx.result.content[1].text, /Cognitive Bridge · explain 执行要点/);
	} finally {
		child.stdin.end();
		child.kill();
		if (child.exitCode === null && child.signalCode === null) {
			await once(child, "exit");
		}
		rmSync(dir, { recursive: true, force: true });
	}
});
