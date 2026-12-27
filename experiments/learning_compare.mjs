// Run at repo root. Both versions always use disposable databases.
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync, execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { blocks, checkFixtures } from "./learning_cases.mjs";
const cli = "skills/cognitive-bridge/scripts/cb.mjs";
const baseline = "f0aced4335e7ef3e5b4b6d1d5a7e9edf49da68b4";
const root = mkdtempSync(join(tmpdir(), "cb-ab-"));
const original = process.argv[3] ?? join(root, "original.mjs");
const output = process.argv[2];
function run(script, db, command, payload) {
	const result = spawnSync(process.execPath, [script, command, "--db", db], {
		input: JSON.stringify(payload),
		encoding: "utf8",
	});
	if (result.status !== 0) throw Error(result.stderr.slice(-900));
	return JSON.parse(result.stdout);
}
function play(script, version) {
	const raw = [];
	for (const block of blocks) {
		const db = join(root, version + block.turns[0].id + ".sqlite");
		let seq = 0;
		const save = (changes) =>
			run(script, db, "record", {
				events: changes.map((c) => ({
					domain: block.domain,
					target: { new: block.topic },
					event: "trial-" + ++seq,
					...c,
				})),
			});
		save(block.initial);
		for (const turn of block.turns) {
			if (turn.add) save([turn.add]);
			const { id, prompt, task, goal, ability, expect } = turn;
			const query = {
				view: "brief",
				task,
				goal,
				ability,
				topic: block.topic,
			};
			const ctx = run(script, db, "context", query);
			const match = ctx.topic_matches?.find((e) => e.id === 1) ?? ctx.topic_matches?.[0];
			if (!match) throw Error("no brief context for " + id);
			const state = run(script, db, "context", { ...query, detail: 1 }).detail_state;
			const observed = { ...match.learning, use_as: match.use_as, hands_on: state.hands_on };
			const errors = Object.keys(expect).filter((k) => k in observed && observed[k] !== expect[k]);
			const missing = Object.keys(expect).filter((k) => !(k in observed));
			if (version === "trial" && JSON.stringify(match.learning) !== JSON.stringify(state.learning))
				throw Error("brief differs from detail: " + id);
			raw.push({
				id,
				prompt,
				ctx,
				observed,
				errors,
				missing,
				briefChars: JSON.stringify(ctx).length,
			});
		}
	}
	return raw;
}
try {
	checkFixtures();
	if (!process.argv[3])
		writeFileSync(
			original,
			execFileSync("git", ["show", baseline + ":" + cli], { maxBuffer: 4e6 }),
		);
	const a = play(original, "base");
	const b = play(cli, "trial");
	console.log("id | base use_as | trial use_as | state | calibration | practice | conflicts");
	for (const [i, row] of b.entries()) {
		const x = row.observed;
		console.log(
			[
				row.id,
				a[i].observed.use_as,
				x.use_as,
				x.state,
				x.calibration,
				x.practice,
				[...row.errors, ...row.missing].join(",") || "ok",
			].join(" | "),
		);
	}
	for (const version of [a, b])
		console.log(
			JSON.stringify({
				checks: version.length,
				avgBriefChars: Math.round(version.reduce((n, r) => n + r.briefChars, 0) / version.length),
				contradictions: version.filter((r) => r.errors.length).map((r) => r.id),
				incomplete: version.filter((r) => r.missing.length).map((r) => r.id),
			}),
		);
	if (output) {
		mkdirSync(output, { recursive: true });
		writeFileSync(join(output, "base.json"), JSON.stringify(a, null, 2));
		writeFileSync(join(output, "trial.json"), JSON.stringify(b, null, 2));
	}
	if (b.some((r) => r.errors.length || r.missing.length)) process.exitCode = 1;
} finally {
	rmSync(root, { recursive: true, force: true });
}
