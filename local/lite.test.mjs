import test from "node:test";
import assert from "node:assert/strict";
import {
	boundaries,
	domain,
	fixture,
	negatives,
	positives,
	project,
} from "../experiments/lite_cases.mjs";
import { auditRecall } from "./audit.ts";
import { openLocalVault } from "./sqlite.ts";

function open(t, snapshot = fixture()) {
	let audit;
	const db = openLocalVault(":memory:", (sql, query, result) => {
		audit = auditRecall(sql, query, result);
	});
	t.after(() => db.close());
	if (snapshot) db.service.importData(JSON.stringify(snapshot));
	const read = (options = {}) =>
		JSON.parse(
			db.service.context(
				JSON.stringify({ project, topic: positives[0].topic, view: "lite", ...options }),
			),
		);
	return {
		read,
		inspect: () => audit,
		dump: () => db.service.exportData(),
		save: (d) => JSON.parse(db.service.record(JSON.stringify(d))),
	};
}

for (const [i, { topic, expected, target }] of positives.entries()) {
	void test("positive " + (i + 1) + " · " + topic, (t) => {
		const { read, dump } = open(t);
		const task = i % 2 === 0 ? "explain" : "decision";
		const before = dump();
		const original = read({ topic, task, view: "brief" });
		const compact = read({ topic, task, project: "Ａtlas" });
		assert.equal(compact.view, "lite");
		assert.ok(compact.topic_matches.some((m) => m.id === target));
		assert.deepEqual(
			compact.notes.map((n) => n.event),
			[expected],
		);
		assert.deepEqual(
			compact.preferences.map((p) => p.basis),
			original.preferences.map((p) => p.basis),
		);
		for (const [k, hit] of compact.topic_matches.entries()) {
			const prev = original.topic_matches[k];
			for (const key of ["id", "use_as", "evidence_level"]) assert.equal(hit[key], prev[key]);
			for (const key of ["state", "next", "practice", "historical_only"])
				assert.equal(hit.learning[key], prev.learning[key]);
			assert.equal(hit.principle, undefined);
		}
		assert.equal(before, dump());
	});
}
for (const [i, topic] of negatives.entries()) {
	void test("negative " + (i + 1) + " · " + topic, (t) => {
		const { read, inspect } = open(t);
		const compact = read({ topic });
		assert.deepEqual(compact.notes, []);
		assert.equal(inspect().status, "no_candidate");
		if (topic.includes("继续")) {
			assert.deepEqual(compact.project_routes, []);
			assert.match(compact.project_scope.resume, /不能从旧缺口/);
		}
	});
}
for (const [i, opts] of boundaries.entries()) {
	void test("boundary " + (i + 1) + " · " + JSON.stringify(opts), (t) => {
		const { read, inspect } = open(t);
		assert.deepEqual(read(opts), read({ ...opts, view: "brief" }));
		assert.equal(inspect(), undefined);
	});
}

void test("cold starts, absent view and explicit full retain the previous contract", (t) => {
	const { read } = open(t, null);
	assert.deepEqual(read(), read({ view: "brief" }));
	assert.equal(read().cold_start.empty, true);
	const active = open(t);
	assert.deepEqual(active.read({ view: undefined }), active.read({ view: "brief" }));
	assert.equal(active.read({ view: "full" }).view, undefined);
	assert.throws(() => active.read({ view: "tiny" }), /view must/);
});

void test("audit flags a missing background without any target hit and ignores later writes", (t) => {
	const snap = fixture();
	snap.targets[0].label = "访谈记录";
	snap.events.find((e) => e.event === "seen-1").basis = "访谈";
	const note = snap.events.find((e) => e.event === "note-0");
	snap.events = snap.events.filter((e) => e !== note);
	const { read, save, inspect } = open(t, snap);
	assert.deepEqual(read().topic_matches, []);
	const past = inspect();
	assert.equal(past.status, "no_candidate");
	const first = save({ events: [note] });
	assert.equal(first.status, "reclassify");
	const saved = save({
		events: [note],
		review: { token: first.review_token, keep: { [note.event]: "stage_goal" } },
	});
	assert.equal(saved.receipts[0].status, "saved");
	assert.deepEqual(read().notes, []);
	assert.equal(inspect().status, "review_only");
	assert.equal(past.status, "no_candidate");
	assert.equal(save({ withdraw: note.event }).status, "withdrawn");
	read();
	assert.equal(inspect().status, "no_candidate");
});

void test("the second path neither echoes known hits nor prints content", (t) => {
	const { read, inspect } = open(t);
	read({ view: "brief" });
	assert.equal(inspect().status, "review_only");
	read();
	assert.equal(inspect().status, "already_returned");
	assert.deepEqual(Object.keys(inspect()).sort(), ["seq", "status"]);
	assert.equal(read({ domain }).notes[0].event, "note-0");
	assert.deepEqual(read({ domain: "别的领域" }).notes, []);
	assert.equal(inspect().status, "no_unique_scope");
	assert.deepEqual(read({ project: "other" }).notes, []);
	assert.equal(inspect().status, "no_unique_scope");
});

void test("ties, a second matching domain, and cross-project rows cannot widen scope", (t) => {
	const snap = fixture();
	const base = snap.events.find((e) => e.event === "note-0");
	snap.events.push({ ...base, event: "tied" });
	const a = open(t, snap);
	assert.deepEqual(a.read().notes, []);
	assert.equal(a.inspect().status, "ambiguous");
	snap.events.pop();
	snap.targets.push({ ...snap.targets[0], id: 90, domain: "other" });
	snap.events.push({
		...snap.events.find((e) => e.event === "seen-1"),
		event: "cross",
		domain: "other",
		target: 90,
	});
	const b = open(t, snap);
	assert.deepEqual(b.read().notes, []);
	assert.equal(b.inspect().status, "no_unique_scope");
	assert.deepEqual(
		b.read({ project: "atlas-ui", topic: "分页游标回退", domain }).topic_matches,
		[],
	);
	assert.equal(b.read({ project: "atlas-ui", domain }).facets, undefined);
});

void test("project gap shown once, coaching retained, unaudited contexts stay private", (t) => {
	const snap = fixture();
	snap.events.push({
		...snap.events.find((e) => e.event === "seen-1"),
		mode: "gap",
		signal: null,
		event: "gap",
		scenario: "反馈不完整",
		basis: "遗漏未主动发现的样本",
	});
	const { read, inspect } = open(t, snap);
	const brief = read({ view: "brief" });
	const lite = read();
	assert.equal(lite.topic_matches[0].use_as, "address_gap");
	assert.equal(lite.topic_matches[0].open_gaps[0].basis, "遗漏未主动发现的样本");
	assert.deepEqual(lite.project_scope.gaps, []);
	assert.equal(lite.project_scope.total_gaps, 1);
	assert.deepEqual(lite.project_coach, brief.project_coach);
	read({ project: undefined, domain });
	assert.equal(inspect(), undefined);
});

void test("a growing gap history stays bounded and can still be expanded", (t) => {
	const snap = fixture();
	const entry = snap.events.find((e) => e.event === "seen-1");
	for (let i = 0; i < 80; i++)
		snap.events.push({
			...entry,
			mode: "gap",
			signal: null,
			event: "gap-" + i,
			scenario: "场景" + i,
			basis: "样本" + i,
		});
	const { read } = open(t, snap);
	const lite = read();
	const hit = lite.topic_matches[0];
	assert.equal(hit.gap_count, 80);
	assert.equal(hit.open_gaps.length, 4);
	assert.equal(lite.project_scope.total_gaps, 80);
	assert.equal(lite.project_scope.gaps.length, 2);
	assert.equal(
		new Set([...hit.open_gaps, ...lite.project_scope.gaps].map((g) => g.scenario)).size,
		6,
	);
	assert.equal(read({ view: "brief" }).topic_matches[0].open_gaps.length, 80);
});
