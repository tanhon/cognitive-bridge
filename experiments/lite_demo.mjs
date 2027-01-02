// Run from any directory with Node and the bundled CLI. No network or real vault.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fixture, positives, negatives, project } from "./lite_cases.mjs";

const script = fileURLToPath(new URL("../skills/cognitive-bridge/scripts/cb.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "cb-lite-demo-"));

function call(db, command, data) {
	const child = spawnSync(process.execPath, [script, command, "--db", join(dir, db), "--audit"], {
		encoding: "utf8",
		input: JSON.stringify(data),
	});
	if (child.status !== 0) throw new Error(child.stderr);
	const line = child.stderr.split(/\r?\n/).find((s) => s.startsWith('{"recall":'));
	return {
		body: JSON.parse(child.stdout),
		audit: line ? JSON.parse(line).recall.status : "skipped",
	};
}

try {
	const sample = fixture();
	call("original.db", "import", sample);
	const options = { project, topic: positives[0].topic };
	const brief = call("original.db", "context", { ...options, view: "brief" });
	const lite = call("original.db", "context", { ...options, view: "lite" });
	console.log("问题", options.topic);
	console.log("brief 返回的背景数", brief.body.notes.length, "独立检查", brief.audit);
	console.log("lite 返回的背景", lite.body.notes[0]?.basis, "独立检查", lite.audit);
	sample.targets[0].label = "访谈";
	sample.events.find((e) => e.event === "seen-1").basis = "访谈";
	call("masked.db", "import", sample);
	const masked = call("masked.db", "context", { ...options, view: "lite" });
	console.log("遮住主题线索后返回的背景数", masked.body.notes.length, "独立检查", masked.audit);
	const unrelated = call("original.db", "context", { project, topic: negatives[0], view: "lite" });
	console.log("反例", negatives[0], "独立检查", unrelated.audit);
	const initial = call("original.db", "route", { name: "session" }).body;
	const change = { name: initial.name, expected_revision: initial.revision };
	const fresh = call("original.db", "route", { ...change, current: 2 }).body;
	const stale = call("original.db", "route", { ...change, current: 1 }).body;
	console.log(
		"新窗口推进到第",
		fresh.current,
		"步，旧窗口尝试覆盖",
		stale.status,
		"当前仍在第",
		stale.current,
		"步",
	);
} finally {
	rmSync(dir, { recursive: true, force: true });
}
