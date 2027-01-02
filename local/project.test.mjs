import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openLocalVault } from "./sqlite.ts";

const project = "rooms";
const domain = "协作工具";
const topic = "排他预约";
const context = { project, topic, domain, task: "practice", ability: "design", view: "brief" };
const plan = {
	name: "会议室预约",
	domain,
	goal: "独立验证预约",
	steps: [{ new: topic }, { new: "冲突回滚测试" }],
	training: {
		project: "Rooms",
		units: [
			{ ability: "design", goal: "independent" },
			{ ability: "verify", goal: "retain" },
		],
	},
};
function open(t, file = ":memory:") {
	const db = openLocalVault(file);
	t.after(() => db.close());
	const call = (op, payload) => JSON.parse(db.service[op](JSON.stringify(payload)));
	return {
		read: (opts = {}) => call("context", { ...context, ...opts }),
		save: (data) => call("record", data),
		route: (data) => call("route", data),
		snapshot: () => call("exportData"),
		load: (data) => call("importData", data),
		resume: (opts = {}) => call("context", { view: "brief", route: plan.name, ...opts }),
	};
}
function event(key, attempt = {}, extra = {}) {
	return {
		event: key,
		project,
		domain,
		target: { new: topic },
		scenario: "同一时段",
		basis: "解释预约冲突的判断依据",
		mode: "solo",
		exposure: "unseen",
		attempt: {
			source: "reasoning",
			ability: "design",
			fresh: true,
			first: "pass",
			comparable: true,
			...attempt,
		},
		...extra,
	};
}

void test("project coaching has one step, no automatic solution, no writes and no surprise quiz", (t) => {
	const v = open(t);
	const before = v.snapshot();
	const start = v.read().project_coach;
	assert.deepEqual([start.action, start.level, start.wait], ["try_first", 0, true]);
	for (const [given, level] of [
		[0, 1],
		[1, 2],
		[2, 3],
		[3, undefined],
	]) {
		const c = v.read({ turn: "hint", given_level: given }).project_coach;
		assert.equal(c.level, level);
		assert.equal(c.action, given === 3 ? "hold" : "give_one_hint");
	}
	const answer = v.read({ turn: "solution" }).project_coach;
	assert.deepEqual([answer.action, answer.level, answer.wait], ["show_solution", 4, false]);
	assert.equal(v.read({ turn: "feedback" }).project_coach.wait, false);
	for (const task of ["explain", "review"])
		assert.equal(v.read({ task }).project_coach.action, task);
	for (const goal of ["lookup", "reference"])
		assert.equal(v.read({ task: "explain", goal }).project_coach.action, goal);
	assert.throws(() => v.read({ turn: "hint", given_level: 4 }));
	assert.throws(() => v.read({ given_level: 1 }), /only for hint/);
	assert.throws(() => v.read({ task: "review", turn: "solution" }));
	assert.throws(() => v.read({ project: undefined, turn: "hint" }));
	assert.throws(() => v.read({ goal: "reference" }));
	assert.deepEqual(v.snapshot(), before);
});
void test("unmarked clues, other projects, oral reasoning and hands-on work stay separate", (t) => {
	const v = open(t);
	v.save(event("old", { first: "wrong" }, { project: undefined, mode: "gap" }));
	v.save(event("beta", { first: "wrong" }, { project: "beta", mode: "gap" }));
	v.save(event("oral", { hint_level: 0 }));
	const a = v.read({ detail: 1 });
	assert.equal(a.project_scope.hands_on, 0);
	assert.deepEqual(a.project_scope.gaps, []);
	assert.equal(a.detail_state.solo, 1);
	assert.equal(a.project_coach.action, "pause");
	assert.equal(a.unassigned_evidence.length, 1);
	assert.equal(a.unassigned_evidence[0].event, "old");
	assert.equal(v.read({ project: "beta" }).project_coach.action, "retry");
	assert.equal(v.read({ ability: undefined, project: "beta", detail: 1 }).detail_state.solo, 0);
	assert.equal(v.read({ project: undefined, detail: 1 }).detail_state.open_gaps.length, 2);
	assert.deepEqual(v.read().known_projects, ["beta", "rooms"]);
	assert.equal(v.read({ ability: "implement" }).project_coach.action, "try_first");
	assert.throws(() => v.save(event("claimed", { ability: "implement" })), /operation/);
	v.save(
		event(
			"run",
			{ ability: "implement", source: "operation" },
			{ work: "实现互斥并观察到只有一次成功" },
		),
	);
	assert.equal(v.read().project_scope.hands_on, 1);
	assert.equal(v.read({ ability: "implement" }).project_coach.action, "pause");
	assert.equal(v.read({ ability: "verify" }).project_coach.action, "try_first");
	v.save({ withdraw: "old" });
	assert.equal(v.read().unassigned_evidence, undefined);
});

void test("one project cannot overwrite or retrieve another project's example", (t) => {
	const v = open(t);
	for (const [key, scope] of [
		["room", project],
		["other", "beta"],
	]) {
		v.save({
			domain,
			project: scope,
			event: key,
			mode: "ai",
			signal: "touched",
			basis: "讨论固定时段",
			target: { new: topic },
			example: key + "场景",
		});
	}
	const a = v.read({ detail: 1, find: "other", view: "full", task: "explain", ability: undefined });
	assert.equal(a.latest_example.event, "room");
	assert.equal(a.topic_matches[0].latest_example.event, "room");
	assert.deepEqual(
		a.detail.map((row) => row.event),
		["room"],
	);
	assert.deepEqual(a.matches, []);
	assert.equal(v.read({ find: "room" }).matches[0].matched_event.event, "room");
	assert.equal(v.read({ find: "other" }).matches.length, 0);
});
void test("hint fading is based on actual help on this action, never on a context read", (t) => {
	const v = open(t);
	for (const n of [3, 2, 1]) {
		v.save(
			event(
				"hint" + n,
				{ first: "stuck", after: "hint_pass", prediction: "can", hint_level: n },
				{ mode: "hint" },
			),
		);
		const a = v.read();
		const l = a.topic_matches[0].learning;
		assert.equal(l.state, "recovered_with_hint");
		assert.equal(l.calibration, "possible_overestimate");
		assert.equal(a.project_coach.level, 0);
		assert.equal(a.project_coach.hint_target, n - 1);
		assert.equal(v.read({ ability: "express" }).project_coach.hint_target, undefined);
		assert.equal(v.read({ turn: "feedback" }).project_coach.suggested_ability, undefined);
	}
	v.save(event("solo", { prediction: "cannot", hint_level: 0 }));
	const c = v.read({ detail: 1, turn: "feedback" });
	assert.equal(c.detail_state.learning.independent_after_help, "within_interval");
	assert.equal(c.detail_state.learning.calibration, "possible_underestimate");
	assert.equal(c.project_coach.suggested_ability, "boundary");
	assert.equal(c.project_coach.last_recorded.calibration, "possible_underestimate");
	assert.equal(v.read({ goal: "retain" }).project_coach.action, "recheck_later");
	assert.match(v.read({ goal: "transfer" }).project_coach.instruction, /不点明原方法/);
	v.save({ withdraw: "solo" });
	assert.equal(v.read().project_coach.hint_target, 0);
});

void test("initial error followed by assistance keeps its order, contradictory levels roll back", (t) => {
	const v = open(t);
	v.save(
		event(
			"help",
			{ transfer: "prompted", first: "wrong", after: "hint_pass", hint_level: 2 },
			{ mode: "hint", exposure: "unknown" },
		),
	);
	const a = v.read({ detail: 1 }).detail_state.learning;
	assert.deepEqual(
		[a.state, a.first, a.after, a.calibration],
		["rule_error", "wrong", "hint_pass", "unknown"],
	);
	v.save(event("given", { hint_level: 2 }, { mode: "hint", exposure: "hinted" }));
	assert.equal(v.read().project_coach.hint_target, 1);
	assert.equal(v.read({ detail: 1 }).detail_state.learning.state, "prompted_first");
	v.save(event("shown", { hint_level: 4 }, { mode: "echo", exposure: "shown" }));
	assert.equal(v.read().project_coach.hint_target, 3);
	const before = v.snapshot();
	for (const bad of [
		event("a", { hint_level: 1 }),
		event("b", { hint_level: 0 }, { mode: "hint", exposure: "hinted" }),
		event("c", { hint_level: 3 }, { mode: "echo", exposure: "shown" }),
		event("d", { hint_level: 5 }),
	])
		assert.throws(() => v.save({ events: [event("rollback"), bad] }));
	assert.deepEqual(v.snapshot(), before);
});

void test("route restores one scoped ability, explicit advance only, survives backup", (t) => {
	const v = open(t);
	assert.throws(
		() => v.route({ ...plan, training: { project, units: plan.training.units.slice(1) } }),
		/match route steps/,
	);
	assert.equal(v.snapshot().targets.length, 0);
	const r = v.route(plan);
	assert.equal(r.project, project);
	assert.deepEqual(v.read().project_routes, [plan.name]);
	assert.equal(v.resume().project_coach.action, "explain");
	v.save(event("design", { hint_level: 0 }));
	const a = v.resume({ task: "practice" });
	assert.equal(a.project_coach.action, "pause");
	assert.equal(a.route.current, r.steps[0].id);
	assert.equal(a.project_coach.suggested_ability, "verify");
	assert.throws(() => v.resume({ project: "other" }), /outside project/);
	assert.throws(() => v.route({ ...plan, training: undefined }), /include training/);
	v.route({ name: plan.name, current: r.steps[1].id });
	const w = open(t);
	w.load(v.snapshot());
	const b = w.resume({ task: "practice" });
	assert.deepEqual(
		[b.project_scope.project, b.ability, b.goal, b.project_coach.target, b.project_coach.action],
		[project, "verify", "retain", r.steps[1].id, "try_first"],
	);
	assert.equal(b.route.steps[0].solo, 1);
	assert.equal(b.route.steps[1].solo, 0);
	const lookup = {
		project,
		units: [plan.training.units[0], { ability: "verify", goal: "lookup" }],
	};
	w.route({ name: plan.name, training: lookup });
	assert.equal(w.resume().project_coach.action, "lookup");
	assert.throws(() => w.resume({ task: "practice" }), /reference/);
	const invalid = v.snapshot();
	invalid.routes[0].training = JSON.stringify({ project, units: [] });
	const empty = open(t);
	assert.throws(() => empty.load(invalid));
	assert.equal(empty.snapshot().events.length, 0);
});
void test("two clients share a revision and a stale plan cannot create orphan targets", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "cb-revisions-"));
	const file = join(dir, "shared.db");
	const a = open(t, file);
	const b = open(t, file);
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const key = { name: plan.name };
	const created = a.route({ ...plan, expected_revision: 0 });
	assert.equal(created.revision, 1);
	assert.equal(b.route(key).revision, 1);
	const next = created.steps[1].id;
	assert.equal(b.route({ ...key, expected_revision: 1, current: next }).revision, 2);
	const before = a.snapshot();
	const stale = a.route({
		...plan,
		steps: [{ new: "不应创建的目标" }, created.current],
		expected_revision: 1,
	});
	assert.deepEqual([stale.status, stale.revision, stale.current], ["conflict", 2, next]);
	assert.deepEqual(a.snapshot(), before);
	assert.equal(b.route({ ...key, current: next }).revision, 2);
	assert.equal(a.route({ ...key, current: created.current }).revision, 3);
	assert.equal(b.route({ ...key, goal: "过时的修改", expected_revision: 1 }).status, "conflict");
	assert.equal(a.route({ ...plan, expected_revision: 3 }).revision, 3);
	assert.equal(b.route({ ...plan, goal: "验证冲突", expected_revision: 3 }).revision, 4);
	const copy = open(t);
	copy.load(a.snapshot());
	assert.equal(copy.route(key).revision, 4);
	assert.equal(copy.route({ ...key, expected_revision: 0, goal: "试图新建" }).status, "conflict");
	assert.throws(() => copy.route({ ...key, expected_revision: -1, goal: "不合法" }), /integer/);
});

void test("old SQLite routes and old snapshots remain usable without assigning a project", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "cb-route-"));
	const path = join(dir, "legacy.db");
	const raw = new DatabaseSync(path);
	raw.exec(
		"CREATE TABLE routes(name TEXT PRIMARY KEY,domain TEXT,goal TEXT,steps TEXT,current INTEGER)",
	);
	raw.close();
	const v = open(t, path);
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	v.route({ ...plan, training: undefined });
	assert.equal(v.resume().project_coach, undefined);
	const backup = v.snapshot();
	delete backup.routes[0].training;
	delete backup.routes[0].revision;
	const w = open(t);
	w.load(backup);
	assert.equal(w.route({ name: plan.name }).revision, 1);
	assert.equal(w.resume().route.steps.length, 2);
	w.route({ name: plan.name, training: plan.training });
	assert.equal(w.resume().project_coach.ability, "design");
});

const scripted = { protocol: "guided", decomposition: "provided", materials: "closed" };
void test("a correct substep is visible but cannot certify a whole task or close its gap", (t) => {
	const v = open(t);
	v.save(event("base", { first: "wrong" }, { mode: "gap" }));
	v.save(
		event("local", {
			conditions: scripted,
			prediction: "cannot",
			hint_level: 0,
			note_ref: "abcdef0123456789",
		}),
	);
	const d = v.read({ detail: 1, task: "review" }).detail_state;
	assert.equal(d.solo, 0);
	assert.equal(d.scoped_passes, 1);
	assert.equal(d.open_gaps.length, 1);
	assert.equal(d.learning.calibration, "unknown");
	assert.equal(d.learning.state, "scoped_pass");
	assert.equal(d.learning.comparison.latest_recorded.note_ref, "abcdef0123456789");
	assert.deepEqual(d.learning.conditions, scripted);
	assert.equal(v.read().project_coach.action, "widen_task");
	v.save(event("second", { conditions: { materials: "lookup" } }, { scenario: "多端" }));
	assert.equal(v.read({ detail: 1 }).detail_state.bridge, false);
	assert.equal(v.read({ detail: 1 }).detail_state.learning.practice, "try_first");
	const w = open(t);
	w.load(v.snapshot());
	assert.deepEqual(w.read().project_coach, v.read().project_coach);
	v.save({ withdraw: "second" });
	v.save({ withdraw: "local" });
	assert.equal(v.read({ detail: 1 }).detail_state.learning.state, "rule_error");
	assert.equal(v.read({ detail: 1 }).detail_state.scoped_passes, undefined);
});
void test("teaching protocol alone is not a hint, historical success survives a later error", (t) => {
	const v = open(t);
	v.save(event("pass", { conditions: { protocol: "guided", decomposition: "self" } }));
	assert.equal(v.read().project_coach.action, "pause");
	v.save(event("now", { first: "wrong", conditions: scripted }, { mode: "gap" }));
	const { learning: l } = v.read({ detail: 1, task: "review" }).detail_state;
	assert.equal(l.comparison.prior_independent.event, "pass");
	assert.equal(l.comparison.conditions_changed, true);
	assert.equal(l.state, "rule_error");
	assert.equal(v.read({ project: "elsewhere", detail: 1 }).detail_state.learning.latest, null);
});
void test("conditions cannot smuggle an answer, path, contradictory transfer or unsupported author", (t) => {
	const v = open(t);
	assert.throws(() => v.save(event("bad", {}, { conditions: scripted })), /attempt/);
	for (const opts of [
		{ conditions: { materials: "answer" } },
		{ conditions: scripted, transfer: "spontaneous" },
		{ conditions: { decomposition: "unknown" } },
		{ conditions: {} },
		{ note_ref: "../../me.md" },
		{ conditions: { author: "me" } },
	]) {
		assert.throws(() => v.save({ events: [event("good"), event("bad", opts)] }));
		assert.equal(v.snapshot().events.length, 0);
	}
	v.save(
		event(
			"shownAnswer",
			{ conditions: { materials: "answer" }, hint_level: 4 },
			{ mode: "echo", exposure: "shown" },
		),
	);
	assert.equal(v.read({ detail: 1 }).detail_state.learning.state, "repeated");
	assert.throws(() => v.save(event("shownAnswer", { conditions: scripted })), /different facts/);
});
void test("changed protocol or materials interrupt delayed-retention comparisons", (t) => {
	const v = open(t);
	v.save(event("first", { conditions: { decomposition: "self", protocol: "guided" } }));
	v.save(event("second", { conditions: { decomposition: "self", protocol: "ordinary" } }));
	const snap = v.snapshot();
	snap.events[0].at = "2025-01-01 00:00:00";
	const w = open(t);
	w.load(snap);
	assert.equal(w.read({ detail: 1, goal: "retain" }).detail_state.learning.delayed_pass, false);
	snap.events[0].attempt = snap.events[1].attempt;
	const x = open(t);
	x.load(snap);
	assert.equal(x.read({ detail: 1, goal: "retain" }).detail_state.learning.delayed_pass, true);
});
void test("the coach budgets optional topics and chooses support independently of past hint level", (t) => {
	const v = open(t);
	const saved = v.snapshot();
	function coach(teaching, opts = {}) {
		return v.read({ teaching, ...opts }).project_coach;
	}
	for (const [teaching, action] of [
		[{ need: "fact" }, "direct_reference"],
		[{ need: "foundation", branch: "blocking" }, "teach_prerequisite"],
		[{ need: "implementation" }, "worked_example"],
		[{ need: "stalled" }, "worked_example"],
		[{ need: "reasoning", branch: "optional", pace: "fast" }, "return_to_main"],
		[{ remaining_turns: 0, need: "reasoning" }, "wrap_up"],
	]) {
		const c = coach(teaching, { turn: "hint", given_level: 0 });
		assert.equal(c.action, action);
		assert.equal(c.advisory, true);
		assert.equal(c.wait, false);
	}
	assert.equal(coach({ branch: "optional", pace: "deep" }).action, "try_first");
	assert.match(coach({ remaining_turns: 1 }).instruction, /主线/);
	assert.equal(coach({ remaining_turns: 0 }, { turn: "solution" }).action, "show_solution");
	assert.equal(coach({ need: "implementation" }, { turn: "feedback" }).action, "feedback");
	assert.equal(coach({ remaining_turns: 0 }, { turn: "feedback" }).action, "wrap_up");
	assert.throws(() => coach({ remaining_turns: -1 }));
	assert.throws(() => coach({ turn: "hint" }), /顶层/);
	assert.throws(() => coach({ need: "fact" }, { task: "review" }));
	assert.deepEqual(v.snapshot(), saved);
});
void test("resume one project automatically, preserve its outcome and later topics, never guess among routes", (t) => {
	const v = open(t);
	const training = {
		...plan.training,
		pace: "fast",
		units: [
			{ ...plan.training.units[0], outcome: "能说明失败后如何恢复", later: ["定时回收"] },
			plan.training.units[1],
		],
	};
	v.route({ ...plan, training });
	const bare = { topic: undefined, ability: undefined, domain: undefined };
	const r = v.read(bare);
	assert.equal(r.route.name, plan.name);
	assert.equal(r.route.revision, 1);
	assert.equal(r.project_coach.outcome, training.units[0].outcome);
	assert.equal(r.project_coach.pace, "fast");
	assert.deepEqual(r.route.unit.later, ["定时回收"]);
	assert.equal(v.read({ ...bare, teaching: { pace: "deep" } }).project_coach.pace, "deep");
	assert.equal(v.read({ ...bare, topic: "其他" }).route, undefined);
	assert.equal(v.read({ ...bare, task: "explain" }).route, undefined);
	assert.equal(v.read({ ...bare, project: "other" }).route, undefined);
	const lookup = { ...training, units: [{ ability: "design", goal: "lookup" }, training.units[1]] };
	v.route({ name: plan.name, training: lookup });
	assert.equal(v.read(bare).project_coach.action, "lookup");
	assert.equal(v.read(bare).project_coach.wait, false);
	v.route({ ...plan, name: "另一条", training });
	assert.equal(v.read(bare).route, undefined);
	assert.equal(v.read(bare).project_routes.length, 2);
	assert.equal(v.read(bare).project_coach.action, "choose_route");
	assert.equal(
		v.read({ ...bare, teaching: { pace: "fast" } }).project_coach.action,
		"choose_route",
	);
	assert.equal(
		v.read({ ...bare, teaching: { need: "fact" } }).project_coach.action,
		"direct_reference",
	);
});
void test("review grouping precedes the brief cut and leaves individual evidence intact", (t) => {
	const v = open(t);
	for (let i = 0; i < 10; i++)
		v.save(event("g" + i, { first: "wrong" }, { mode: "gap", scenario: "边界" + i }));
	v.save(event("other", { first: "wrong", ability: "verify" }, { mode: "gap", scenario: "验证" }));
	v.save(event("beta", { first: "wrong" }, { mode: "gap", project: "beta" }));
	const a = v.read({ task: "review", ability: undefined });
	assert.equal(a.review_groups.length, 2);
	assert.equal(a.review_groups.find((g) => g.ability === "design").count, 10);
	assert.equal(v.read({ task: "review", view: "full" }).project_scope.gaps.length, 10);
	v.save({ withdraw: "g0" });
	assert.equal(v.read().review_groups[0].count, 9);
	assert.equal(v.read({ task: "explain" }).review_groups, undefined);
});
void test("hands-on after provided decomposition stays scoped, even with a runnable result", (t) => {
	const v = open(t);
	v.save(
		event(
			"run",
			{ ability: "implement", source: "operation", conditions: scripted },
			{ work: "本人改动后运行，观察到失败" },
		),
	);
	const r = v.read({ ability: "implement", detail: 1 });
	assert.equal(r.project_scope.hands_on, 0);
	assert.equal(r.project_scope.observed_operations, 1);
	assert.equal(r.detail_state.hands_on, 0);
	assert.equal(r.detail_state.learning.state, "scoped_pass");
	assert.equal(r.detail[0].work, "本人改动后运行，观察到失败");
});

void test("related abilities inform examples and reviews but never count or leak into first attempts", (t) => {
	const v = open(t);
	v.save(event("prior", { ability: "explain", conditions: scripted }));
	v.save(event("another", { ability: "diagnose" }, { project: "other" }));
	const opts = { ability: "implement" };
	for (const q of [
		{},
		{ task: "quiz" },
		{ turn: "hint" },
		{ task: "decision" },
		{ task: "explain" },
	])
		assert.equal(v.read({ ...q, ...opts }).related_steps, undefined);
	const sample = { ...opts, teaching: { need: "implementation" } };
	const result = v.read(sample);
	assert.deepEqual(
		result.related_steps.map((a) => [a.event, a.mode]),
		[["prior", "scoped_pass"]],
	);
	assert.equal(result.topic_matches[0].learning.state, "unverified");
	assert.equal(result.project_scope.hands_on, 0);
	assert.equal(v.read({ ...opts, task: "review" }).related_steps[0].ability, "explain");
	v.save({ withdraw: "prior" });
	assert.equal(v.read(sample).related_steps, undefined);
});
