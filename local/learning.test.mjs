import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync } from "node:fs";
import test from "node:test";
import { openLocalVault } from "./sqlite.ts";

function vault(t, file = ":memory:") {
	const db = openLocalVault(file);
	t.after(() => db.close());
	const call = (op, data) => JSON.parse(db.service[op](JSON.stringify(data)));
	return {
		save: (data) => call("record", data),
		query: (data) => call("context", data),
		snapshot: () => call("exportData"),
		load: (data) => call("importData", data),
		state: (focus = {}) => call("context", { detail: 1, ...focus }).detail_state,
	};
}
const base = {
	domain: "并发",
	target: { new: "共享容量约束" },
	scenario: "单槽",
	basis: "指出两个计数重复分配了同一空位",
};
function event(key, fields = {}, patch = {}) {
	return {
		...base,
		event: key,
		mode: "solo",
		exposure: "unseen",
		attempt: {
			ability: "explain",
			first: "pass",
			source: "reasoning",
			prediction: "can",
			comparable: true,
			fresh: true,
			...fields,
		},
		...patch,
	};
}

void test("first hint, later hint, high and low predictions, absent prediction", (t) => {
	const v = vault(t);
	const cases = [
		[{}, { exposure: "hinted", mode: "hint" }, "prompted_first", "unknown"],
		[
			{ first: "stuck", after: "hint_pass" },
			{ mode: "hint" },
			"recovered_with_hint",
			"possible_overestimate",
		],
		[{ first: "wrong" }, { mode: "gap" }, "rule_error", "possible_overestimate"],
		[{ first: "wrong", after: "self_corrected" }, { mode: "gap" }, "self_corrected", "unknown"],
		[{}, { exposure: "shown", mode: "echo" }, "repeated", "unknown"],
		[{ prediction: "cannot" }, {}, "independent", "possible_underestimate"],
		[{ prediction: undefined }, {}, "independent", "unknown"],
		[{ comparable: false }, {}, "independent", "unknown"],
		[{}, { mode: "ai", signal: "touched", exposure: undefined }, "unknown", "unknown"],
		[{ source: "report" }, { mode: "self", signal: "stated" }, "self_report", "unknown"],
		[{ source: "result" }, { mode: "ai", signal: "touched" }, "result_only", "unknown"],
	];
	let i = 0;
	for (const [fields, patch, state, calibration] of cases) {
		v.save(event(String(++i), fields, patch));
		const a = v.state().learning;
		assert.equal(a.state, state);
		assert.equal(a.calibration, calibration);
	}
});

void test("history survives difficulty, reuse is suspended, withdrawal restores it", (t) => {
	const v = vault(t);
	v.save({ events: [event("a"), event("b", {}, { scenario: "多槽" })] });
	assert.equal(v.state().bridge, true);
	const h = event("h", { first: "stuck", after: "hint_pass" }, { mode: "hint" });
	v.save(h);
	assert.equal(v.save(h).status, "already_saved");
	assert.throws(
		() => v.save({ ...h, attempt: { ...h.attempt, prediction: "cannot" } }),
		/different facts/,
	);
	const c = v.query({ topic: base.target.new, view: "brief" });
	assert.equal(c.topic_matches[0].evidence_level, "bridge");
	assert.equal(c.topic_matches[0].use_as, "continue_scaffold");
	assert.equal(c.topic_matches[0].learning.next, "reduce_hint");
	assert.deepEqual(v.query({ catalog: true }).anchors, []);
	assert.deepEqual(v.query({}).anchor_pool, []);
	v.save({ withdraw: "h" });
	assert.equal(v.state().use_as, "analogy");
	assert.equal(v.query({ catalog: true }).anchors.length, 1);
});

void test("skills are not pooled; fixing explanation cannot close a diagnosis gap", (t) => {
	const v = vault(t);
	v.save(event("a"));
	v.save(event("b", { ability: "recall" }, { scenario: "多槽" }));
	assert.equal(v.state().bridge, false);
	assert.equal(v.state({ ability: "diagnose" }).learning.state, "unverified");
	v.save(event("g", { ability: "diagnose", first: "wrong" }, { mode: "gap" }));
	v.save(event("c"));
	assert.equal(v.state().open_gaps.length, 1);
	assert.equal(v.state().by_ability.diagnose.learning.next, "contrast_conditions");
	assert.equal(v.state().by_ability.explain.open_gaps.length, 0);
	v.save(event("d", { ability: "diagnose" }));
	assert.equal(v.state().open_gaps.length, 0);
});

void test("invalid evidence rolls back entire batch; seed cannot introduce attempts", (t) => {
	const v = vault(t);
	const bad = [
		event("a", { fresh: false }),
		event("b", { source: "result" }),
		event("c", { transfer: "prompted" }),
		event("d", { source: "operation" }),
		event("e", {}, { exposure: undefined }),
		event("f", { after: "hint_pass" }),
		event("g", { first: "stuck" }, { mode: "gap" }),
		event("h", { injected: true }),
		event("i", { source: "report" }),
		event("j", {}, { exposure: "shown" }),
		event("k", {}, { mode: "ai", signal: "touched" }),
	];
	for (const row of bad) {
		assert.throws(() => v.save({ events: [event("first"), row] }));
		assert.equal(v.snapshot().events.length, 0);
	}
	assert.throws(
		() => v.save({ seed: [event("seed", { source: "report" }, { mode: "self" })] }),
		/seed/,
	);
});

void test("retention and spontaneous transfer are separate; full round trip replays without time travel", (t) => {
	const v = vault(t);
	v.save(event("a"));
	v.save(event("b", { transfer: "spontaneous" }, { scenario: "跨资源共享" }));
	const focus = { ability: "explain", task: "practice", goal: "retain" };
	assert.equal(v.state(focus).learning.delayed_pass, false);
	assert.equal(v.state(focus).learning.transfer_pass, true);
	assert.equal(v.state(focus).learning.practice, "recheck_later");
	const snap = v.snapshot();
	snap.events[0].at = new Date(Date.now() - 48 * 3600000).toISOString();
	const w = vault(t);
	w.load(snap);
	assert.equal(w.state(focus).learning.delayed_pass, true);
	assert.equal(w.state(focus).learning.transfer_pass, true);
	assert.equal(w.state(focus).learning.practice, "pause");
	assert.equal(w.query({ detail: 1 }).detail[0].attempt.exposure, "unseen");
	w.save({ withdraw: "a" });
	assert.equal(w.state(focus).learning.delayed_pass, false);
	const invalid = JSON.parse(snap.events[1].attempt);
	invalid.exposure = "hinted";
	snap.events[1].attempt = JSON.stringify(invalid);
	const empty = vault(t);
	assert.throws(() => empty.load(snap), /solo/);
	assert.equal(empty.snapshot().targets.length, 0);
});

void test("a later contact and a different project cannot certify retention", (t) => {
	const v = vault(t);
	const op = (id, project) =>
		event(
			id,
			{ ability: "diagnose", source: "operation" },
			{ project, work: "对照日志发现重复占用" },
		);
	v.save(op("a", "one"));
	v.save(op("b", "two"));
	const snap = v.snapshot();
	snap.events[0].at = "2025-01-02 03:00:00";
	const w = vault(t);
	w.load(snap);
	assert.equal(w.state().learning.delayed_pass, false);
	assert.equal(w.state({ ability: "diagnose", project: "three" }).solo, 0);
	w.save(
		event(
			"hint",
			{ ability: "diagnose", source: "operation" },
			{ exposure: "hinted", mode: "hint", project: "one", work: "根据提示检查日志" },
		),
	);
	w.save(op("c", "one"));
	assert.equal(w.state().learning.delayed_pass, false);
});

void test("per-turn goals never authorize a quiz", (t) => {
	const v = vault(t);
	v.save(event("a"));
	for (const goal of ["reference", "lookup", "independent", "retain", "transfer"]) {
		assert.equal(v.state({ goal }).learning.practice, "off");
	}
	assert.equal(v.state({ goal: "lookup" }).learning.next, "show_how_to_verify");
	assert.equal(v.state({ goal: "reference" }).learning.next, "answer_only");
	assert.equal(v.state({ goal: "transfer", task: "quiz" }).learning.practice, "new_conditions");
	assert.throws(() => v.query({ goal: "bogus" }));
	assert.throws(() => v.query({ ability: "bogus" }));
});

void test("migrates a real pre-attempt table, leaves legacy facts unclassified", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "cb-migrate-"));

	const path = join(dir, "legacy.db");
	const first = openLocalVault(path);
	const old = event("old");
	delete old.attempt;
	first.service.record(JSON.stringify(old));
	first.close();
	const raw = new DatabaseSync(path);
	raw.exec("ALTER TABLE events DROP COLUMN attempt");
	raw.close();
	const v = vault(t, path);
	t.after(() => rmSync(dir, { force: true, recursive: true }));
	assert.equal(v.state().solo, 1);
	assert.equal(v.state().learning.state, "unverified");
	assert.equal(v.state({ ability: "explain" }).solo, 0);
	v.save(event("new", {}, { scenario: "多槽" }));
	assert.equal(v.state().bridge, false);
	const backup = v.snapshot();
	delete backup.events[0].attempt;
	const w = vault(t);
	w.load(backup);
	assert.equal(w.state().solo, 2);
	assert.equal(w.state({ ability: "explain" }).solo, 1);
});

void test("historical successes and unresolved gaps cannot cancel today's practice", (t) => {
	const focus = { task: "practice", ability: "explain", goal: "independent" };
	const v = vault(t);
	v.save(event("g", { first: "wrong" }, { mode: "gap", scenario: "另一条件" }));
	v.save(event("a"));
	assert.equal(v.state(focus).learning.practice, "try_first");
	assert.equal(v.state(focus).learning.next, "contrast_conditions");
	v.save({ withdraw: "g" });
	assert.equal(v.state(focus).learning.practice, "pause");
	const snap = v.snapshot();
	snap.events.find((row) => row.event === "a").at = "2020-01-01 00:00:00";
	const w = vault(t);
	w.load(snap);
	const result = w.state(focus);
	assert.equal(result.solo, 1);
	assert.equal(result.learning.state, "independent");
	assert.equal(result.learning.historical_only, true);
	assert.equal(result.learning.next, "refresh_key_step");
	assert.equal(result.learning.practice, "try_first");
});

void test("unlabelled help limits a skip, without assigning a skill or deleting history", (t) => {
	const v = vault(t);
	const focus = { ability: "explain", goal: "independent", task: "practice" };
	v.save(event("start"));
	v.save(event("two", {}, { scenario: "双槽" }));
	const legacy = { ...base, mode: "hint", basis: "旧端发来提示记录" };
	v.save({ ...legacy, event: "different", scenario: "其他场景" });
	v.save(event("other-action", { ability: "diagnose" }, { exposure: "hinted", mode: "hint" }));
	assert.equal(v.state(focus).learning.practice, "pause");
	v.save({ ...legacy, event: "ambiguous" });
	const state = v.state(focus);
	assert.equal(state.solo, 2);
	assert.equal(state.use_as, "recall_only");
	assert.equal(state.learning.practice, "try_first");
	assert.equal(state.learning.calibration, "unknown");
	assert.equal(state.learning.state, "unverified");
	assert.equal(state.learning.next, "refresh_key_step");
	assert.equal(v.state({ ...focus, goal: "lookup", task: "explain" }).learning.practice, "off");
	v.save({ withdraw: "ambiguous" });
	assert.equal(v.state(focus).learning.practice, "pause");
});

void test("a recent unlabelled hint cannot count as a full day without help", (t) => {
	const v = vault(t);
	v.save(event("start"));
	v.save({ ...base, event: "ambiguous", mode: "hint" });
	v.save(event("new"));
	const snap = v.snapshot();
	snap.events[0].at = new Date(Date.now() - 48 * 3600000).toISOString();
	const w = vault(t);
	w.load(snap);
	const a = w.state({ ability: "explain", goal: "retain", task: "practice" }).learning;
	assert.equal(a.state, "independent");
	assert.equal(a.delayed_pass, false);
	assert.equal(a.practice, "recheck_later");
});

const review = { task: "review", ability: "explain", goal: "retain" };
const coached = (key) => event(key, { first: "stuck", after: "hint_pass" }, { mode: "hint" });

void test("review keeps the most recent two comparable actions in insertion order, even within one second", (t) => {
	const v = vault(t);
	v.save(event("before", {}, { mode: "hint", exposure: "hinted" }));
	v.save(event("other", { ability: "apply" }));
	v.save(coached("after"));
	const backup = v.snapshot();
	for (const row of backup.events) row.at = "2026-05-05 10:10:10";
	const w = vault(t);
	w.load(backup);
	const r = w.state(review).learning;
	assert.equal(r.practice, "off");
	assert.equal(r.next, "feedback_only");
	assert.equal(r.comparison.latest_recorded.after, "hint_pass");
	assert.equal(r.comparison.previous_recorded.exposure, "hinted");
	assert.equal(r.comparison.previous_recorded.event, "before");
	assert.equal(r.comparison.last_help, "after");
	assert.equal(r.comparison.first_independent_after_help, null);
	assert.equal(w.state({ ability: "explain" }).learning.comparison, undefined);
	assert.throws(() => w.query({ compare: "true" }), /compare/);
	const b = w.query({ topic: base.target.new, ability: "explain", compare: true, task: "practice" })
		.topic_matches[0].learning;
	assert.equal(b.practice, "try_first");
	assert.deepEqual(b.comparison, r.comparison);
	w.save({ withdraw: "after" });
	assert.equal(w.state(review).learning.comparison.previous_recorded, null);
});

void test("help restarts the retention check and does not erase historical wins", (t) => {
	const v = vault(t);
	v.save(event("old"));
	v.save(coached("help"));
	v.save(event("recover"));
	const s = v.snapshot();
	for (const [i, row] of s.events.entries())
		row.at = new Date(Date.now() - (3 - i) * 86400000 - 5000).toISOString();
	const w = vault(t);
	w.load(s);
	const first = w.state(review);
	assert.equal(first.solo, 2);
	assert.equal(first.learning.independent_after_help, "spaced");
	assert.equal(first.learning.delayed_pass, false);
	w.save(event("later", { transfer: "spontaneous" }, { scenario: "容量动态改变" }));
	const r = w.state(review).learning;
	assert.equal(r.comparison.last_help, "help");
	assert.equal(r.comparison.first_independent_after_help, "recover");
	assert.equal(r.delayed_pass, true);
	assert.equal(r.transfer_pass, true);
	w.save({ withdraw: "recover" });
	const undone = w.state(review).learning;
	assert.equal(undone.delayed_pass, false);
	assert.equal(undone.independent_after_help, "spaced");
	assert.equal(undone.comparison.first_independent_after_help, "later");
});

void test("a repeated scenario and non-comparable pass do not certify progress", (t) => {
	const v = vault(t);
	v.save(coached("hint"));
	v.save(event("now", { transfer: "spontaneous" }));
	const now = v.state(review).learning;
	assert.equal(now.independent_after_help, "within_interval");
	assert.equal(now.delayed_pass, false);
	assert.equal(now.transfer_pass, false);
	v.save(coached("again"));
	v.save(event("easier", { comparable: false }));
	const r = v.state(review).learning;
	assert.equal(r.independent_after_help, undefined);
	assert.equal(r.comparison.first_independent_after_help, null);
});

void test("result attribution is preserved and cannot be attached to a solo attempt", (t) => {
	const v = vault(t);
	v.save(
		event(
			"r",
			{ source: "result", author: "ai", first: "unknown" },
			{ mode: "ai", signal: "touched", exposure: "shown" },
		),
	);
	const w = vault(t);
	w.load(v.snapshot());
	const r = w.state(review);
	assert.equal(r.learning.author, "ai");
	assert.equal(r.learning.comparison.latest_recorded.author, "ai");
	assert.equal(r.learning.calibration, "unknown");
	assert.equal(r.learning.comparison.last_help, null);
	assert.equal(r.solo, 0);
	assert.throws(() => w.save(event("invalid", { author: "user" })), /author/);
});

void test("review of an operation never compares another project or a written explanation", (t) => {
	const v = vault(t);
	v.save(event("text", {}, { project: "alpha" }));
	v.save(event("op", { source: "operation" }, { project: "alpha", work: "核对输出" }));
	v.save(event("different", { source: "operation" }, { project: "beta", work: "实际执行" }));
	const r = v.state({ ...review, project: "alpha" }).learning.comparison;
	assert.equal(r.latest_recorded.event, "op");
	assert.equal(r.previous_recorded, null);
	assert.equal(
		v.state({ task: "review", project: "alpha" }).learning.comparison.latest_recorded.event,
		"op",
	);
});

void test("a wrong rule after an early hint still needs a contrast without calibration", (t) => {
	const v = vault(t);
	v.save(event("wrong", { first: "wrong" }, { mode: "gap", exposure: "hinted" }));
	const r = v.state({ ability: "explain", task: "practice" }).learning;
	assert.equal(r.calibration, "unknown");
	assert.equal(r.next, "contrast_conditions");
});
