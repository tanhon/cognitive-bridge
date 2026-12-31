import { z } from "zod";
import { folded, type EventRow, type TargetSummary } from "./core.ts";
import { abilitySchema, goalSchema, readAttempt, type Focus } from "./learning.ts";

export const turnSchema = z.enum(["start", "hint", "feedback", "solution"]);
export const givenSchema = z.number().int().min(0).max(3);
export const trainingSchema = z.strictObject({
	project: z.string().trim().min(1),
	units: z.array(z.strictObject({ ability: abilitySchema, goal: goalSchema })).min(1),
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
) {
	const turn = turnSchema.optional().parse(data.turn) ?? "start";
	const given = givenSchema.optional().parse(data.given_level);
	if (given !== undefined && turn !== "hint") throw new Error("given_level is only for hint");
	const ability = focus.ability ?? "design";
	const lesson = { target: id ?? null, ability: focus.ability, goal: focus.goal };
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
				first: l.first,
				after: l.after,
				state: l.state,
				calibration: l.calibration,
				hint_level: l.hint_level,
				historical_only: l.historical_only,
			}
		: undefined;
	if (turn === "feedback") {
		const passed = l?.practice === "pause" && l.state === "independent";
		return {
			...end(
				"feedback",
				"先按本轮作答核对事实和理由，只指出第一个缺口、最小验证和自评偏差（如可比）。不代写，不追加题目，等用户决定是否继续。",
			),
			last_recorded: evidence,
			suggested_ability: passed ? nextAbility : undefined,
		};
	}
	if (turn === "hint") {
		if (given === 3)
			return {
				...end("hold", "已点明机制。停在用户卡住的一步，等他尝试或明确要完整方案。"),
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
