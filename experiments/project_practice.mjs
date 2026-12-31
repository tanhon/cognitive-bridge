// Exercises the shipped CLI end to end. Every turn opens a new process on an isolated database.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "cb-lesson-"));
const cli = fileURLToPath(new URL("../skills/cognitive-bridge/scripts/cb.mjs", import.meta.url));
const db = join(dir, "lesson.db");
function call(op, data, flags = []) {
	const result = spawnSync(process.execPath, [cli, op, "--db", db, ...flags], {
		input: JSON.stringify(data),
		encoding: "utf8",
	});
	assert.equal(result.status, 0, result.stderr);
	return JSON.parse(result.stdout);
}
const project = "rooms";
const name = "会议室预约";
const domain = "协作工具";
const task = (...flags) => call("context", { route: name, task: "practice" }, flags);
const help = (n) => task("--turn", "hint", "--given-level", String(n)).project_coach;
try {
	console.log("模拟带练 · 虚构的会议室预约系统 · 每次调用重开客户端");
	const r = call("route", {
		name,
		domain,
		steps: [{ new: "预约冲突判定" }, { new: "并发验收" }],
		training: {
			project,
			units: [
				{ ability: "design", goal: "independent" },
				{ ability: "verify", goal: "retain" },
			],
		},
	});
	assert.equal(r.steps.length, 2);
	const base = {
		domain,
		project,
		target: r.current,
		scenario: "固定时段不能重复占用",
		exposure: "unseen",
	};
	const attempt = { source: "reasoning", ability: "design", fresh: true, comparable: true };
	const first = task().project_coach;
	assert.equal(first.level, 0);
	assert.equal(first.wait, true);
	console.log("首轮 L0", first.instruction);
	for (const n of [0, 1]) {
		const hint = help(n);
		assert.equal(hint.level, n + 1);
		assert.equal(hint.wait, true);
		console.log("卡住后 L" + hint.level, hint.instruction);
	}
	assert.equal(
		call("record", {
			...base,
			event: "blocked",
			mode: "hint",
			basis: "先卡住，给出相交时序后才补上同一时段只能成功一次的限制。",
			attempt: { ...attempt, first: "stuck", prediction: "can", after: "hint_pass", hint_level: 2 },
		}).status,
		"saved",
	);
	const feedback = task("--turn", "feedback", "--compare");
	const evidence = feedback.route.steps[0].learning;
	assert.equal(feedback.project_coach.action, "feedback");
	assert.equal(evidence.calibration, "possible_overestimate");
	console.log(
		"反馈",
		evidence.state,
		evidence.calibration,
		"独立实操",
		feedback.project_scope.hands_on,
	);
	const retry = task().project_coach;
	assert.deepEqual([retry.level, retry.hint_target], [0, 1]);
	console.log("新例从 L0 等待，目标最多用 L" + retry.hint_target, "·", retry.instruction);
	assert.equal(
		call("record", {
			...base,
			event: "solo",
			mode: "solo",
			basis: "在取消后重新抢订的变例中，独立说明一个时段至多一个有效预约，能排除失效记录。",
			attempt: { ...attempt, first: "pass", hint_level: 0 },
		}).status,
		"saved",
	);
	const passed = task();
	assert.equal(passed.project_coach.action, "pause");
	assert.equal(passed.project_scope.hands_on, 0);
	assert.equal(passed.route.current, r.current);
	console.log("独立设计后", passed.project_coach.action, "· 独立实操仍为 0，未自动推进");
	call("route", { name, current: r.steps[1].id });
	const next = task();
	assert.equal(next.project_coach.ability, "verify");
	assert.equal(next.project_coach.level, 0);
	assert.equal(next.goal, "retain");
	console.log("明确推进后", next.project_coach.ability, next.project_coach.instruction);
	const direct = task("--turn", "solution").project_coach;
	assert.equal(direct.level, 4);
	assert.equal(direct.wait, false);
	console.log("主动要答案 L4", direct.instruction);
	assert.equal(call("export", {}).events.length, 2);
	console.log("通过 · 仅写入两次模拟作答，查询和索要答案没有增加成绩。");
} finally {
	rmSync(dir, { force: true, recursive: true });
}
