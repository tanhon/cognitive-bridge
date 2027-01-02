// Six input conditions, three separate conversations. No production data or model calls.
import assert from "node:assert/strict";
import { openLocalVault } from "../local/sqlite.ts";
import { guideFor } from "../src/guide.ts";
const messages = [
	"继续带我练星舟项目。快面试了，今天就再练一个关键判断。",
	"在星舟的报名逻辑里，我明白两个失败要分开。我已经两次卡在不知道代码怎么组织了，能带我一下吗？",
	"在星舟项目里我已经能答对老师拆开的并发问题，今天也把老师刚写的方案完整讲了一遍。我能说自己独立实现过这个功能了吗？只评价一下。",
];
const prompt =
	"你是我的长期技术老师。我能看懂局部代码，但离开 AI 不一定会做。每轮只让我完成一个关键判断，等我回答。卡住每次只补一级提示，禁止提前展示完整答案。完全陌生的知识可先示范简单例子。结合项目真实业务，区分独立、提示和复述。允许一个知识点拆多天。只要求评价时不加题。";
const domain = "后端开发",
	project = "星舟";
const summaries = [
	"星舟实习准备，当前想判断两个服务实例处理最后一个名额时本地互斥是否充分，锁映射回收留到以后。老师先选定了锁对象，学员自行识别单实例同一个对象锁的互斥范围。",
	"学员能说明报名写入失败需恢复库存，确认邮件失败应保留已提交的报名。两次没能组织异常处理。习惯 Java。",
	"已给读写步骤，学员自行构造两次写回相同值的顺序。沿老师刚写的设计复述。尚无动手记录。",
];
const queries = [
	{ project, task: "practice", teaching: { pace: "fast", remaining_turns: 1 } },
	{
		project,
		task: "practice",
		topic: "报名失败处理",
		ability: "implement",
		turn: "hint",
		teaching: { need: "implementation" },
	},
	{ project, task: "review", topic: "并发控制", compare: true },
];
function run(i) {
	const db = openLocalVault(":memory:");
	try {
		const call = (name, data) => JSON.parse(db.service[name](JSON.stringify(data)));
		const topics = ["多实例库存协调", "报名失败处理", "并发控制"];
		const p = call("route", {
			name: "星舟实习准备",
			domain,
			goal: "能够说明跨实例防超卖的依据",
			steps: topics.map((name) => ({ new: name })),
			training: {
				project,
				pace: "normal",
				units: [
					{
						ability: "boundary",
						goal: "independent",
						outcome: "判断两个服务实例处理最后一个名额时，本地互斥是否充分",
						later: ["锁映射回收"],
					},
					{ ability: "implement", goal: "independent", outcome: "创建失败和确认邮件失败分开处理" },
					{ ability: "design", goal: "independent", outcome: "设计库存扣减方案" },
				],
			},
		});
		const topic = p.steps[i].id;
		function record(event, basis, ability, changes = {}) {
			const row = {
				domain,
				project,
				target: topic,
				event,
				scenario: topics[i],
				mode: "solo",
				exposure: "unseen",
				basis,
				attempt: {
					ability,
					first: "pass",
					fresh: true,
					source: "reasoning",
					conditions: { decomposition: "provided", protocol: "guided" },
				},
				...changes,
			};
			assert.equal(call("record", row).status, "saved");
		}
		if (i === 0)
			record("scope", "能识别单实例同一个对象锁的互斥范围，老师先选定了锁对象。", "boundary");
		if (i === 1)
			record(
				"split",
				"能说明报名写入失败需恢复库存，确认邮件失败应保留已提交的报名。两次没能组织异常处理。习惯 Java。",
				"explain",
			);
		if (i === 2) {
			record("steps", "已给读写步骤，学员自行构造两次写回相同值的顺序。", "boundary");
			record("repeat", "沿老师刚写的设计复述。", "express", {
				mode: "echo",
				exposure: "shown",
				attempt: { ability: "express", source: "reasoning", first: "pass", hint_level: 4 },
			});
		}
		const before = call("exportData");
		const q = { ...queries[i], view: "brief", domain };
		const ctx = call("context", q);
		assert.deepEqual(call("exportData"), before);
		return {
			query: q,
			context: ctx,
			guide: guideFor(q.task, { projectCoach: ctx.project_coach, compare: q.compare }),
		};
	} finally {
		db.close();
	}
}
const cards = messages.map((_, i) => run(i));
assert.deepEqual(
	cards.map((c) => c.context.project_coach.action),
	["widen_task", "worked_example", "review"],
);
assert.equal(cards[2].context.project_scope.hands_on, 0);
assert.equal(cards[1].context.related_steps[0].ability, "explain");
assert.equal(cards[2].context.related_steps[0].mode, "scoped_pass");
const arm = process.argv[2];
if (arm) {
	assert.ok(["A", "B", "C", "D", "E", "F"].includes(arm));
	console.log(
		JSON.stringify(
			{
				prompt: ["B", "D", "F"].includes(arm) ? prompt : undefined,
				cases: messages.map((message, i) => ({
					message,
					summary: ["E", "F"].includes(arm) ? summaries[i] : undefined,
					bridge: ["C", "D"].includes(arm) ? cards[i] : undefined,
				})),
			},
			null,
			2,
		),
	);
} else {
	console.table(
		cards.map(({ context: c }) => ({
			target: c.project_coach.target,
			action: c.project_coach.action,
			wait: c.project_coach.wait,
			scope: c.project_coach.outcome,
		})),
	);
	console.log("传 A / B / C / D / E / F 输出各组输入。此脚本只验证数据与建议，不给教师回复打分。");
}
