// A disposable replay with a simulated clock. Pass the prior trial's CLI to compare.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = mkdtempSync(join(tmpdir(), "cb-progress-"));
const current = fileURLToPath(
	new URL("../skills/cognitive-bridge/scripts/cb.mjs", import.meta.url),
);
const DAY = 86400000;
const now = Date.now() - 10000;

function example(event, scenario, basis, extra = {}, mode = "solo", exposure = "unseen") {
	return {
		event,
		scenario,
		basis,
		domain: "示例",
		target: { new: "并发结果的生效条件" },
		mode,
		exposure,
		attempt: {
			ability: "apply",
			first: "pass",
			source: "reasoning",
			comparable: true,
			fresh: true,
			...extra,
		},
	};
}
const rows = [
	example("past", "已关闭任务", "独立解释关闭后应拒绝写入"),
	example("early", "刷新配置", "被点明先后关系后才答对", {}, "hint", "hinted"),
	example(
		"late",
		"刷新配置",
		"先卡住，提示比较请求次序后做对",
		{ first: "stuck", after: "hint_pass" },
		"hint",
	),
	example("alone", "刷新配置", "换用未见过的记录，独立指出哪条结果有效"),
	example("transfer", "撤销后重建", "自己联系到原理，区分旧任务与重新创建的任务", {
		transfer: "spontaneous",
	}),
];

function replay(script, modern) {
	let n = 0;
	let db;
	function reset() {
		db = join(root, (modern ? "cur" : "prev") + ++n + ".db");
	}
	function run(command, data = {}) {
		const r = spawnSync(process.execPath, [script, command, "--db", db, "--no-guide"], {
			input: JSON.stringify(data),
			encoding: "utf8",
		});
		if (r.status !== 0) throw Error(r.stderr.slice(-800));
		return JSON.parse(r.stdout);
	}
	function query(task = "practice") {
		return run("context", { detail: 1, ability: "apply", goal: "retain", task, compare: true })
			.detail_state.learning;
	}
	reset();
	run("record", { events: rows.slice(0, 3) });
	const coached = query();
	const review = modern ? query("review") : null;
	const snap = run("export");
	snap.events.forEach((e, i) => {
		e.at = new Date(now - (4 - i) * DAY).toISOString();
	});
	reset();
	run("import", snap);
	run("record", rows[3]);
	const alone = query();
	const later = run("export");
	later.events[3].at = new Date(now - DAY).toISOString();
	reset();
	run("import", later);
	run("record", rows[4]);
	const transfer = query();
	run("record", { withdraw: "alone" });
	const withdrawn = query();
	const result = {
		lastTwo: [
			coached.comparison?.previous_recorded?.state ?? "—",
			coached.comparison?.latest_recorded?.state ?? coached.state,
		],
		reviewPractice: review?.practice ?? "—",
		firstAfterHelp: alone.independent_after_help ?? "—",
		prematureRetention: alone.delayed_pass,
		afterRetest: transfer.delayed_pass,
		transfer: transfer.transfer_pass,
		afterWithdrawal: withdrawn.delayed_pass,
	};
	if (modern) {
		assert.deepEqual(result.lastTwo, ["prompted_first", "recovered_with_hint"]);
		assert.equal(review.practice, "off");
		assert.equal(alone.independent_after_help, "spaced");
		assert.equal(alone.delayed_pass, false);
		assert.equal(alone.practice, "recheck_later");
		assert.equal(transfer.delayed_pass, true);
		assert.equal(transfer.transfer_pass, true);
		assert.equal(transfer.comparison.first_independent_after_help, "alone");
		assert.equal(withdrawn.delayed_pass, false);
	}
	return result;
}
try {
	console.log("模拟记录，间隔由备份时间构造。— 表示接口未提供。");
	if (process.argv[2]) console.log("上轮试验版", replay(process.argv[2], false));
	console.log("本轮试验版", replay(current, true));
} finally {
	rmSync(root, { force: true, recursive: true });
}
