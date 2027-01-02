import { z } from "zod";
import { folded, type EventRow, type TargetSummary } from "./core.ts";
import { abilitySchema, goalSchema, readAttempt, type Focus } from "./learning.ts";

export const turnSchema = z.enum(["start", "hint", "feedback", "solution"]);
export const givenSchema = z.number().int().min(0).max(3);
const paceSchema = z.enum(["fast", "normal", "deep"]);
export const teachingSchema = z.strictObject({
	need: z
		.enum(["reasoning", "foundation", "fact", "implementation", "stalled"])
		.optional()
		.describe("可推导、缺前置、查约定、会原理但不会落地、连续尝试无进展。未知省略。"),
	branch: z
		.enum(["main", "blocking", "optional"])
		.optional()
		.describe("主线、阻碍主线的前置、可延后支线。"),
	pace: paceSchema.optional(),
	remaining_turns: z
		.number()
		.int()
		.min(0)
		.max(1000)
		.optional()
		.describe("本单元剩余练习轮次。仅有约定时使用。"),
});
const unitSchema = z.strictObject({
	ability: abilitySchema,
	goal: goalSchema,
	outcome: z.string().trim().min(1).max(180).optional().describe("可观察的结束条件，非达标证明。"),
	later: z
		.array(z.string().trim().min(1).max(100))
		.max(8)
		.optional()
		.describe("已约定延后的专题，不算能力缺口。"),
});
export const trainingSchema = z.strictObject({
	project: z.string().trim().min(1),
	pace: paceSchema.optional(),
	units: z.array(unitSchema).min(1),
});
export type Training = z.infer<typeof trainingSchema>;

export function parseTraining(value: unknown, count: number): Training | undefined {
	if (value == null) return undefined;
	const plan = trainingSchema.parse(value);
	if (plan.units.length !== count) throw new Error("training.units must match route steps");
	return { ...plan, project: folded(plan.project) };
}

type Ability = z.infer<typeof abilitySchema>;
const actions: Record<Ability, string> = {
	recognize: "只列业务背景，请用户指出输入、输出和不可违反的条件。",
	recall: "隐藏原文，请用户回忆一个关键约束。",
	design: "只给需求和验收条件，留给用户提出一个朴素实现。",
	boundary: "沿用用户方案，只改变一个业务条件，让用户推演最先失效的一步。",
	trace: "对照真实源码，只给入口，请用户定位下一跳及它改变的状态。缺源码时不虚构。",
	explain: "让用户解释一个设计选择，说明它解决了哪个失败场景。",
	express: "合上源码，请用户用自己的话串起一段调用链，暂不提供口述模板。",
	implement: "只给一个小改动和验收条件，让用户先写局部修改。",
	diagnose: "只给故障现象和必要观测，让用户决定第一项排查动作和理由。",
	verify: "让用户设计一个能使错误实现失败的例子，说明操作、时序和可观察的业务结果。",
	apply: "只给一个有明确验收条件的小任务，请用户先试关键一步。",
	transfer: "换业务并改变关键条件，隐藏原知识点，让用户自己识别适用方法。",
};
const hintText = [
	"先让用户独立判断。",
	"只提示一个需要关注的方向，不说技术名、方法或结论。",
	"给一个具体时序或反例的起始条件，保留结果让用户推演。",
	"点明一个关键机制，保留实现和验证步骤。",
];
const sequence: Partial<Record<Ability, Ability>> = {
	recognize: "design",
	design: "boundary",
	boundary: "trace",
	trace: "explain",
	explain: "express",
	express: "implement",
	implement: "verify",
	diagnose: "verify",
	verify: "transfer",
};

export function projectCoach(
	data: Record<string, unknown>,
	focus: Focus,
	id: number | undefined,
	state: TargetSummary | undefined,
	nextUnit?: Pick<Focus, "ability"> | null,
	plan?: { unit?: z.infer<typeof unitSchema>; pace?: z.infer<typeof paceSchema> },
) {
	const turn = turnSchema.optional().parse(data.turn) ?? "start";
	const given = givenSchema.optional().parse(data.given_level);
	if (given !== undefined && turn !== "hint") throw new Error("given_level is only for hint");
	const ability = focus.ability ?? "design";
	if (
		data.teaching &&
		typeof data.teaching === "object" &&
		("turn" in data.teaching || "given_level" in data.teaching)
	)
		throw new Error("turn 和 given_level 放在请求顶层，与 teaching 并列。");
	const request = teachingSchema.optional().parse(data.teaching);
	const pace = request?.pace ?? plan?.pace;
	const lesson = {
		target: id ?? null,
		ability: focus.ability,
		goal: focus.goal,
		advisory: true,
		pace,
		outcome: plan?.unit?.outcome,
	};
	const end = (action: string, instruction: string) => ({
		...lesson,
		action,
		wait: false,
		instruction,
	});
	if (focus.task === "review")
		return end("review", "只评价已有表现，分别说清独立完成、提示后完成与未验证的部分。说完停止。");
	if (focus.goal === "reference" || focus.goal === "lookup")
		return end(
			focus.goal,
			focus.goal === "lookup"
				? "直接给查找和核验方法，不安排练习。"
				: "直接答疑，点明必要限制后结束。",
		);
	if (focus.task !== "practice" && focus.task !== "quiz")
		return end(
			"explain",
			"熟悉项目时先用一个业务例子说明输入、输出和约束，保留关键决策给后续练习。只想讲解时讲完整。未获同意不出题。",
		);
	if (turn === "solution")
		return {
			...end(
				"show_solution",
				"用户明确要求完整解法时直接讲清并标出验证办法，后续同题不能记为独立完成。",
			),
			level: 4,
		};
	const l = state?.learning;
	const nextAbility = nextUnit === undefined ? sequence[ability] : nextUnit?.ability;
	const evidence = l?.latest
		? {
				event: l.latest,
				conditions: l.conditions,
				first: l.first,
				after: l.after,
				state: l.state,
				calibration: l.calibration,
				hint_level: l.hint_level,
				historical_only: l.historical_only,
			}
		: undefined;
	// These are reversible suggestions. A read never advances a route or certifies success.
	const suggest = (action: string, reason: string, instruction: string) => ({
		...end(action, instruction),
		reason,
		last_recorded: evidence,
	});
	if (turn === "feedback") {
		const passed = l?.practice === "pause" && l.state === "independent";
		if (request?.remaining_turns === 0)
			return suggest(
				"wrap_up",
				"budget",
				"先反馈本轮，区分独立、借助和未验证。列出下次主线入口，不加题，不改变成绩。",
			);
		return {
			...end(
				"feedback",
				"先按本轮作答核对事实和理由，只指出第一个缺口、最小验证和自评偏差（如可比）。不代写，不追加题目，等用户决定是否继续。",
			),
			last_recorded: evidence,
			suggested_ability: passed ? nextAbility : undefined,
		};
	}
	if (request?.remaining_turns === 0)
		return suggest(
			"wrap_up",
			"budget",
			"本轮不加练。回应眼前困惑，总结已有证据和未验证部分，留下主线入口。不自动过关。",
		);
	if (request?.branch === "optional" && pace !== "deep")
		return suggest(
			"return_to_main",
			"optional",
			"简答支线疑问，点出与主线的关系后收束。可留待选专题，不设必练或达标要求。",
		);
	if (request?.need === "fact")
		return suggest(
			"direct_reference",
			"fact",
			"直给约定、语法与查证入口，允许查阅。不要把猜 API 当独立推理，不加题。",
		);
	if (request?.need === "foundation")
		return suggest(
			"teach_prerequisite",
			"foundation",
			"补足阻塞当前步骤的一个前置知识，用不同小例示范，再接回主线。先不反问。",
		);
	if (request?.need === "implementation" || request?.need === "stalled")
		return suggest(
			"worked_example",
			request.need,
			"保留用户已提出的思路。用不同业务示范缺少的最小步骤，不给原题成品。回到原问题时记录实际帮助。",
		);
	if (turn === "hint") {
		if (given === 3)
			return {
				...end(
					"hold",
					"已点明机制，保留尝试机会。连续卡住可改用 teaching.need=stalled 示范相邻小例。",
				),
				wait: true,
			};
		const level = (given ?? 0) + 1;
		return { ...lesson, action: "give_one_hint", level, wait: true, instruction: hintText[level] };
	}
	if (l?.practice === "pause" || l?.practice === "recheck_later")
		return {
			...end(
				l.practice,
				"本轮目标已达到或需间隔验证。反馈后停，不重复原题。用户明确要求新练习时再换任务。",
			),
			last_recorded: evidence,
			suggested_ability: l.practice === "pause" ? nextAbility : undefined,
		};
	if (l?.state === "scoped_pass" && !l.unclassified_contact)
		return {
			...lesson,
			action: "widen_task",
			level: 0,
			wait: true,
			last_recorded: evidence,
			instruction:
				"已见局部表现。给一个可独立处理的小需求和验收条件，让用户自行拆解或脱离资料尝试。不要代拆步骤。",
		};
	const assistedPass =
		l?.state !== "self_report" &&
		l?.state !== "result_only" &&
		(l?.after === "hint_pass" || (l?.state === "prompted_first" && l.first === "pass"));
	const previous =
		assistedPass || l?.state === "repeated" || l?.after === "shown" ? l?.hint_level : undefined;
	const retry = Boolean(
		state?.open_gaps.length ||
		l?.state === "rule_error" ||
		l?.state === "recall_blocked" ||
		assistedPass,
	);
	const vary =
		retry ||
		l?.after === "shown" ||
		l?.state === "prompted_first" ||
		l?.state === "self_corrected" ||
		l?.state === "repeated" ||
		l?.practice === "new_conditions" ||
		l?.historical_only;
	return {
		...lesson,
		action: retry ? "retry" : "try_first",
		level: 0,
		wait: true,
		// A target for fading assistance, never a reason to supply it before the learner asks.
		hint_target: previous === undefined ? undefined : Math.max(0, previous - 1),
		instruction:
			(pace === "fast" || request?.remaining_turns === 1
				? "集中验证主线的一项关键判断，不开新支线。"
				: "") +
			(vary ? "换不能照抄的新例，保留要核对的那一步。" : "") +
			(l?.state === "rule_error"
				? "用只改一个条件的反例核对原判断。"
				: l?.state === "prompted_first"
					? "上次先给了提示，这次留出独立机会。"
					: "") +
			(focus.goal === "transfer" ? "改业务条件，不点明原方法。" : "") +
			actions[ability],
	};
}

// Legacy evidence is a lead for a human review. Never merge it into the scoped totals.
export function unassigned(rows: EventRow[], focus: Focus) {
	return rows
		.filter(
			(r) =>
				!r.project && (!focus.ability || !r.attempt || readAttempt(r)?.ability === focus.ability),
		)
		.slice(-2)
		.reverse()
		.map((r) => ({
			event: r.event,
			at: r.at,
			scenario: r.scenario,
			ability: readAttempt(r)?.ability,
			mode: r.mode,
		}));
}
