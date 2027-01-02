import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { openMarkdown, sections } from "./markdown.ts";
import { openLocalVault } from "./sqlite.ts";
import { fixture } from "../experiments/lite_cases.mjs";

const bundle = fileURLToPath(new URL("../skills/cognitive-bridge/scripts/cb.mjs", import.meta.url));
const index = fileURLToPath(new URL("../examples/markdown/personal/Index.md", import.meta.url));
const atlas = { project: "Atlas", topic: "接着上次的 Atlas 继续" };
const query = { project: "Atlas", topic: "最后一个名额，两人都想要，怎么防止超卖？" };
const titles = (r) => r.cards.map((c) => c.title);

function temp(t) {
	const root = mkdtempSync(join(tmpdir(), "cb-md-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const path = (file) => join(root, file);
	const write = (file, body) => {
		writeFileSync(path(file), body);
		return path(file);
	};
	return { path, write, root };
}

function cli(args, stdin = "") {
	return spawnSync(process.execPath, [bundle, ...args], {
		input: stdin,
		encoding: "utf8",
		timeout: 10000,
	});
}

// Finite stdio sessions exercise the built bundle without network or a user database.
function rpc(args, requests) {
	const frames = [
		{
			id: 1,
			method: "initialize",
			params: {
				protocolVersion: "2025-03-26",
				capabilities: {},
				clientInfo: { name: "markdown-test", version: "1.0" },
			},
		},
		{ method: "notifications/initialized" },
		{ id: 2, method: "tools/list", params: {} },
		...requests.map(([name, params], i) => ({
			id: i + 3,
			method: "tools/call",
			params: { name, arguments: params },
		})),
	];
	const res = cli(
		["mcp", "--memory-index", index, ...args],
		frames.map((f) => JSON.stringify({ jsonrpc: "2.0", ...f }) + "\n").join(""),
	);
	assert.equal(res.status, 0, res.stderr);
	const rows = res.stdout
		.trim()
		.split("\n")
		.map((l) => JSON.parse(l))
		.sort((a, b) => a.id - b.id);
	assert.equal(rows.length, requests.length + 2, res.stderr);
	return { names: rows[1].result.tools.map((t) => t.name), rows: rows.slice(2) };
}

void test("resume separates personal progress and team work, without guessing a project", () => {
	const notes = openMarkdown(index);
	const resumed = notes.read(atlas);
	assert.deepEqual(titles(resumed), ["偏好", "接续", "交接"]);
	assert.deepEqual(
		resumed.cards.map((c) => c.scope),
		["global", "private", "repo"],
	);
	assert.match(resumed.cards[1].text, /尚未亲手验证/);
	assert.match(resumed.cards[2].text, /集成测试/);
	assert.deepEqual(titles(notes.read({ topic: "继续" })), ["偏好"]);
	const unknown = notes.read({ project: "Atlas-copy", topic: "继续" });
	assert.equal(unknown.unbound, true);
	assert.deepEqual(titles(unknown), ["偏好"]);
	assert.doesNotMatch(
		JSON.stringify(notes.read({ project: "Lantern", topic: "继续" })),
		/集成测试|服务实例/,
	);
});

void test("aliases connect a new question to personal history, preserving the scope of the implementation", () => {
	const notes = openMarkdown(index);
	const found = notes.read(query);
	assert.deepEqual(titles(found), ["偏好", "从信号量想到临界区", "预约容量的约束"]);
	assert.equal(found.cards[1].more, true);
	assert.doesNotMatch(found.cards[1].text, /两个进程/);
	const full = notes.read({ ref: found.cards[1].ref });
	assert.match(full.cards[0].text, /两个进程/);
	assert.equal(full.cards.length, 1);
	const other = notes.read({ ...query, project: "lantern" });
	assert.deepEqual(titles(other), ["偏好", "从信号量想到临界区", "库存同步"]);
	assert.equal(found.cards[2].ref, undefined);
	assert.throws(() => notes.read({ project: "atlas", ref: "../hidden.md" }), /超出/);
	assert.deepEqual(titles(notes.read({ ...query, topic: "如何让使用者调整按钮的颜色？" })), [
		"偏好",
	]);
});

void test("existing SQL routes win, explicit practice never gets answers, and reads do not record evidence", (t) => {
	const notes = openMarkdown(index);
	const db = openLocalVault(":memory:");
	t.after(() => db.close());
	const snap = fixture();
	snap.routes[0].training = {
		project: "atlas",
		units: [
			{ ability: "trace", goal: "independent" },
			{ ability: "verify", goal: "retain" },
		],
	};
	db.service.importData(JSON.stringify(snap));
	const before = db.service.exportData();
	const read = (options) => {
		const input = { view: "lite", ...atlas, ...options };
		const ctx = JSON.parse(db.service.context(JSON.stringify(input)));
		notes.attach(input, ctx);
		return ctx;
	};
	assert.deepEqual(titles(read().markdown), ["偏好", "交接"]);
	assert.deepEqual(read().project_routes, ["session"]);
	for (const opts of [
		{ task: "practice", turn: "start", ability: "trace" },
		{ task: "quiz" },
		{ task: "review" },
		{ task: "checkpoint" },
		{ find: "预约" },
		{ route: "session" },
		{ detail: 1 },
		{ goal: "lookup" },
		{ view: "full" },
		{ terms: ["互斥"] },
		{ compare: true },
		{ catalog: true },
	]) {
		assert.equal(read(opts).markdown, undefined);
	}
	assert.equal(db.service.exportData(), before);
});

void test("personal resume is a clue only, near-identical project names and SQL preferences stay isolated", () => {
	const notes = openMarkdown(index);
	const ctx = {
		task: "explain",
		preferences: [{ basis: "先让我预测结果。解释时先用一个小例子，再给正式术语。" }],
		project_scope: { project: "atlas", hands_on: 0, resume: "no route" },
		project_routes: [],
	};
	notes.attach(atlas, ctx);
	assert.deepEqual(titles(ctx.markdown), ["接续", "交接"]);
	assert.match(ctx.project_scope.resume, /先核实/);
	assert.equal(ctx.project_scope.hands_on, 0);
	assert.equal(ctx.topic_matches, undefined);
	const stranger = notes.read({ project: "Atlas-ui", topic: "消息重试" });
	assert.ok(stranger.cards.every((c) => c.scope === "global"));
});

void test("body links and code fences never form bindings, YAML does not turn into a card", (t) => {
	const { write } = temp(t);
	const file = write("Index.md", "## Atlas\r\n- [项目](./repo%20docs.md)\r\n");
	write("hidden.md", "## 交接\nSECRET");
	write(
		"repo docs.md",
		"\uFEFF---\n## 交接\nSECRET\n---\n# docs\n## 交接\n测试\n- [个人](hidden.md)\n~~~\n## 接续\n~~~\n### 细节\nok",
	);
	const data = openMarkdown(file).read(atlas);
	assert.deepEqual(titles(data), ["交接"]);
	assert.match(data.cards[0].text, /细节/);
	assert.doesNotMatch(JSON.stringify(data), /SECRET/);
	assert.deepEqual(
		sections("## A\n~~~ts\n## B\n~~~\n## C\nhello").map((h) => h.title),
		["A", "C"],
	);
});

void test("notes update on edit, stale refs fail and expansions are paginated without splitting Unicode", (t) => {
	const { write } = temp(t);
	const file = write("Index.md", "## Atlas\n- [个人](me.md)");
	const original = "🙂".repeat(1410);
	write("me.md", "## 接续\n" + original);
	const notes = openMarkdown(file);
	const ref = notes.read(atlas).cards[0].ref;
	assert.throws(() => notes.read({ project: "lantern", ref }), /超出/);
	assert.throws(() => notes.read({ ref }), /超出/);
	const page = notes.read({ project: "atlas", ref }).cards[0];
	const tail = notes.read({ project: "atlas", ref: page.next_ref }).cards[0];
	assert.equal(tail.next_ref, undefined);
	assert.equal(page.text + tail.text, original);
	write("me.md", "## 接续\n已经换到第 2 小节");
	assert.throws(() => notes.read({ project: "atlas", ref }), /失效/);
	assert.match(notes.read(atlas).cards[0].text, /第 2 小节/);
});

void test("a bad, missing or oversized source is not a reason to load another project's file", (t) => {
	const { write } = temp(t);
	const file = write(
		"Index.md",
		"## Atlas\n- [个人](missing.md)\n- [项目](big.md)\n## Beta\n- [个人](other.md)",
	);
	write("big.md", "## 交接\n" + "a".repeat(262144));
	write("other.md", "## 接续\nbad");
	const read = openMarkdown(file).read(atlas);
	assert.equal(read.unavailable, 2);
	assert.deepEqual(read.cards, []);
	assert.doesNotMatch(JSON.stringify(read), /missing|other|bad/);
	for (const invalid of [
		"## 全局\n- [项目](test.md)",
		"## Atlas\n- [个人](https://example.com/n.md)",
		"## Atlas\n- [个人](//server/share/n.md)",
		"## Atlas\n- [个人](n.md)\n## Beta\n- [项目](./n.md)",
		"## Atlas\n- [个人](n.md)\n## Ａtlas\n- [个人](xx.md)",
		"## Atlas\n- [项目](credentials.txt)",
	]) {
		assert.throws(() => openMarkdown(write("invalid.md", invalid)));
	}
});

void test("tied aliases and multiple handoffs are not silently resolved by file order", (t) => {
	const { write } = temp(t);
	const file = write("Index.md", "## Atlas\n- [个人](me.md)");
	write("me.md", "## 接续\nA\n## 接续\nB\n## 例子甲\n关键词：超卖\nA\n## 例子乙\n关键词：超卖\nB");
	const notes = openMarkdown(file);
	for (const arg of [atlas, query]) {
		const answer = notes.read(arg);
		assert.equal(answer.ambiguous, true);
		assert.deepEqual(answer.cards, []);
	}
});

void test("Markdown-only CLI and MCP neither open SQLite nor expose record/route tools", (t) => {
	const { path } = temp(t);
	const db = path("does-not-exist.db");
	const args = ["--db", db];
	const res = cli([
		"markdown",
		"--memory-index",
		index,
		...args,
		"--project",
		"atlas",
		"--topic",
		"继续",
	]);
	assert.equal(res.status, 0, res.stderr);
	assert.deepEqual(titles(JSON.parse(res.stdout)), ["偏好", "接续", "交接"]);
	const session = rpc(
		[...args, "--markdown-only"],
		[
			["cognitive_notes", atlas],
			["cognitive_notes", { project: "atlas", ref: "../../bad.md" }],
		],
	);
	assert.deepEqual(session.names, ["cognitive_notes"]);
	assert.deepEqual(titles(JSON.parse(session.rows[0].result.content[0].text)), [
		"偏好",
		"接续",
		"交接",
	]);
	assert.equal(session.rows[1].result.isError, true);
	assert.notEqual(cli(["mcp", ...args, "--markdown-only"]).status, 0);
	assert.equal(existsSync(db), false);
});

void test("opt-in hybrid CLI and MCP produce the same cards and guide, and SQL remains unchanged", (t) => {
	const { path } = temp(t);
	const db = path("test.db");
	const args = ["--db", db, "--view", "lite"];
	const seed = cli(["import", "--db", db], JSON.stringify(fixture()));
	assert.equal(seed.status, 0, seed.stderr);
	const before = cli(["export", "--db", db]).stdout;
	const notesBefore = readFileSync(index, "utf8");
	const combined = rpc(args, [
		["cognitive_context", query],
		["cognitive_context", { ...query, task: "practice", turn: "start", ability: "design" }],
	]);
	assert.ok(combined.names.includes("cognitive_notes"));
	const blocks = combined.rows[0].result.content;
	const ctx = JSON.parse(blocks[0].text);
	assert.equal(ctx.markdown.cards.length, 3);
	assert.equal(JSON.parse(combined.rows[1].result.content[0].text).markdown, undefined);
	const result = cli(["context", ...args, "--memory-index", index], JSON.stringify(query));
	assert.deepEqual(JSON.parse(result.stdout), { ...ctx, _guide: blocks[1].text });
	assert.equal(before, cli(["export", "--db", db]).stdout);
	assert.equal(readFileSync(index, "utf8"), notesBefore);
});

void test("private journal isolates projects and is a one-way view that respects withdrawals", (t) => {
	const { path, write } = temp(t);
	const db = path("test.db");
	const data = fixture();
	data.routes[0].training = {
		project: "atlas",
		units: [
			{ ability: "trace", goal: "independent" },
			{ ability: "verify", goal: "retain" },
		],
	};
	const seed = cli(["import", "--db", db], JSON.stringify(data));
	assert.equal(seed.status, 0, seed.stderr);
	const out = path("Journal.md");
	const run = (...flags) => cli(["journal", "--db", db, "--out", out, ...flags]);
	const make = () => run("--project", "atlas");
	assert.equal(JSON.parse(make().stdout).status, "created");
	const body = readFileSync(out, "utf8");
	assert.match(body, /seen-1\b/);
	assert.match(body, /session · 版本 1/);
	assert.doesNotMatch(body, /atlas-ui|obsolete|先说明约束|note-0/);
	assert.equal(JSON.parse(make().stdout).status, "unchanged");
	assert.notEqual(run().status, 0);
	const journalLink = write("Index.md", "## Atlas\n- [个人](Journal.md)");
	assert.equal(openMarkdown(journalLink).read(atlas).unavailable, 1);
	const withdrawn = cli(["record", "--db", db], JSON.stringify({ withdraw: "seen-1" }));
	assert.equal(withdrawn.status, 0, withdrawn.stderr);
	assert.equal(JSON.parse(make().stdout).status, "updated");
	assert.doesNotMatch(readFileSync(out, "utf8"), /seen-1\b/);
	const edited = readFileSync(out, "utf8") + "\n手写补充\n";
	writeFileSync(out, edited);
	assert.notEqual(make().status, 0);
	assert.equal(readFileSync(out, "utf8"), edited);
	writeFileSync(out, "# 私人手稿");
	assert.notEqual(make().status, 0);
	assert.equal(readFileSync(out, "utf8"), "# 私人手稿");
});

void test("journal omits inactive notes and creates no database on a missing input", (t) => {
	const { path } = temp(t);
	const db = path("test.db");
	const out = path("results.md");
	const args = ["journal", "--db", db, "--out", out];
	assert.notEqual(cli(args).status, 0);
	assert.equal(existsSync(db), false);
	assert.equal(cli(["import", "--db", db], JSON.stringify(fixture())).status, 0);
	assert.equal(cli(args).status, 0);
	const md = readFileSync(out, "utf8");
	assert.match(md, /偏好与背景/);
	assert.match(md, /先说明约束/);
	assert.doesNotMatch(md, /obsolete/);
	assert.match(md, /项目 · atlas-ui/);
});

void test("editing the private index immediately revokes a binding, even during an incomplete edit", (t) => {
	const { write } = temp(t);
	const file = write("Index.md", "## Atlas\n- [个人](atlas.md)");
	write("atlas.md", "## 接续\n旧项目内容");
	const notes = openMarkdown(file);
	assert.equal(notes.read(atlas).cards.length, 1);
	write("Index.md", "## Atlas\n- [个人](");
	const ctx = { task: "explain", preferences: [{ basis: "SQL" }] };
	notes.attach(atlas, ctx);
	assert.equal(ctx.markdown.unavailable, 1);
	assert.equal(ctx.preferences[0].basis, "SQL");
	write("Index.md", "## Lantern\n- [个人](lantern.md)");
	assert.deepEqual(notes.read(atlas).cards, []);
});

void test("journal from an exported JSON snapshot uses only an in-memory database", (t) => {
	const { path, write } = temp(t);
	const doc = JSON.stringify(fixture());
	const backup = write("snapshot.json", doc);
	const out = path("private.md");
	const input = ["journal", "--file", backup, "--project", "atlas", "--out", out];
	const res = cli(input);
	assert.equal(res.status, 0, res.stderr);
	assert.match(readFileSync(out, "utf8"), /seen-1\b/);
	assert.doesNotMatch(readFileSync(out, "utf8"), /atlas-ui|obsolete|先说明约束/);
	assert.equal(readFileSync(backup, "utf8"), doc);
	const db = path("should-not-exist.db");
	assert.notEqual(cli([...input, "--db", db]).status, 0);
	assert.equal(existsSync(db), false);
	const before = readFileSync(out, "utf8");
	writeFileSync(backup, "{}");
	assert.notEqual(cli(input).status, 0);
	assert.equal(readFileSync(out, "utf8"), before);
});

void test("note attribution is revocable context only, never generated ability or an action", (t) => {
	const f = temp(t);
	const index = f.write("Index.md", "## Atlas\n- [个人](./me.md)\n- [项目](./team.md)\n");
	const body = "## 临界区\n关键词：互斥\n来源：AI整理\n\n两个线程同时进入临界区。\n";
	f.write("me.md", body);
	f.write("team.md", "## 临界区\n来源：本人\n请求进入临界区。\n");
	const ref = openMarkdown(index),
		q = { project: "atlas", topic: "临界区", task: "explain" };
	const cards = ref.read(q).cards;
	assert.equal(cards[0].origin, "AI整理");
	assert.equal(cards[1].origin, "项目资料");
	assert.equal(cards[1].note_ref, undefined);
	assert.match(cards[0].note_ref, /^[a-f0-9]{16}$/);
	assert.equal(
		ref.read({ ...q, ref: cards[0].note_ref }).cards[0].text,
		"两个线程同时进入临界区。",
	);
	f.write("me.md", body.replace("AI整理", "本人"));
	assert.throws(() => ref.read({ ...q, ref: cards[0].note_ref }), /失效/);
	const ctx = { task: "practice" };
	ref.attach({ ...q, task: "practice" }, ctx);
	assert.equal(ctx.markdown, undefined);
});
void test("bundled MCP and CLI accept adaptive guidance, with no private card during practice", () => {
	const q = {
		project: "atlas",
		topic: "临界区",
		task: "practice",
		teaching: { need: "foundation" },
	};
	const { rows } = rpc(["--db", ":memory:"], [["cognitive_context", q]]);
	const v = JSON.parse(rows[0].result.content[0].text);
	assert.equal(v.project_coach.action, "teach_prerequisite");
	assert.equal(v.markdown, undefined);
	assert.match(rows[0].result.content[1].text, /前置/);
	const r = cli([
		"context",
		"--db",
		":memory:",
		"--project",
		"atlas",
		"--task",
		"practice",
		"--need",
		"fact",
		"--pace",
		"fast",
		"--branch",
		"main",
		"--remaining-turns",
		"2",
	]);
	assert.equal(r.status, 0, r.stderr);
	assert.equal(JSON.parse(r.stdout).project_coach.action, "direct_reference");
});

void test("private journal displays conditions and opaque reference without the note body", (t) => {
	const d = temp(t),
		db = d.path("session.db"),
		out = d.path("evidence.md");
	const entry = {
		event: "journal/local",
		target: { new: "主键判断" },
		domain: "数据库",
		project: "atlas",
		mode: "solo",
		basis: "给定子问题，答对一步",
		scenario: "用户查询",
		exposure: "unseen",
		attempt: {
			ability: "explain",
			source: "reasoning",
			first: "pass",
			fresh: true,
			conditions: { decomposition: "provided", materials: "lookup", protocol: "guided" },
			note_ref: "abcdef1234567890",
		},
	};
	const r = cli(["record", "--db", db], JSON.stringify(entry));
	assert.equal(r.status, 0, r.stderr);
	const j = cli(["journal", "--project", "atlas", "--db", db, "--out", out]);
	assert.equal(j.status, 0, j.stderr);
	const md = readFileSync(out, "utf8");
	assert.match(md, /已给子问题、查资料、有教学提示词、笔记 abcdef1234567890/);
	assert.doesNotMatch(md, /给定子问题，答对一步/);
});
