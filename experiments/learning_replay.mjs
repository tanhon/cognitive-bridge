// Runs against the shipped CLI, not a mock. Always uses a private temporary vault.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const cli =
	process.argv[2] ??
	fileURLToPath(new URL("../skills/cognitive-bridge/scripts/cb.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "cb-demo-"));
function run(cmd, payload) {
	const r = spawnSync(process.execPath, [cli, cmd, "--db", join(dir, "trial.db"), "--no-guide"], {
		input: JSON.stringify(payload),
		encoding: "utf8",
	});
	if (r.status !== 0) throw Error(r.stderr);
	return JSON.parse(r.stdout);
}
function example(event, scenario, basis, extra = {}, mode = "solo", exposure = "unseen") {
	return {
		event,
		domain: "教学演示",
		target: { new: "共享容量计数" },
		scenario,
		basis,
		mode,
		exposure,
		attempt: {
			ability: "explain",
			source: "reasoning",
			first: "pass",
			fresh: true,
			comparable: true,
			...extra,
		},
	};
}
function show(label, ability = "explain", goal = "independent") {
	const x = run("context", { detail: 1, ability, goal }).detail_state;
	const y = x.learning;
	console.log(
		[
			label,
			x.evidence_level,
			x.use_as,
			y?.state ?? "—",
			y?.calibration ?? "—",
			y?.next ?? "—",
		].join(" | "),
	);
}
try {
	console.log("模拟情境 | 历史等级 | 旧知用法 | 最近表现 | 本次自评 | 帮助方式");
	run("record", {
		events: [
			example("one", "单槽", "指出两种物品共用一个空位"),
			example("two", "可变容量", "独立算出缩容时必须等待归还的名额"),
		],
	});
	show("已有两次独立解释");
	show("换成排错", "diagnose");
	run(
		"record",
		example("before", "单槽", "先给关键提示才作答", { prediction: "can" }, "hint", "hinted"),
	);
	show("AI 先提示");
	run(
		"record",
		example(
			"after",
			"单槽",
			"自信能做，先卡住，提示后才分清许可与槽位",
			{ first: "stuck", prediction: "can", after: "hint_pass" },
			"hint",
		),
	);
	show("先卡住再提示");
	show("同样情况只想查用", "explain", "lookup");
	run(
		"record",
		example("solo", "单槽", "预计不能独立解释，却主动举出了双计数的反例", { prediction: "cannot" }),
	);
	show("低估后独立完成");
	run("record", { withdraw: "solo" });
	show("撤回最后一次表现");
} finally {
	rmSync(dir, { force: true, recursive: true });
}
