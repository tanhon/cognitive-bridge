import { z } from "zod";
import type { EventRow } from "./core.ts";
import type { TaskMode } from "./guide.ts";

export const abilitySchema = z.enum([
	"recognize",
	"recall",
	"explain",
	"express",
	"apply",
	"diagnose",
	"transfer",
	"boundary",
	"design",
	"trace",
	"implement",
	"verify",
]);
export const goalSchema = z.enum(["reference", "lookup", "independent", "retain", "transfer"]);
export const exposureSchema = z.enum(["unseen", "hinted", "shown", "unknown"]);

// One observed action, not an overall rating. exposure stays at the event root on the wire.
// Conditions describe the learner's opportunity. A tutoring prompt alone is not a hint.
export const conditionsSchema = z.strictObject({
	decomposition: z
		.enum(["self", "shared", "provided"])
		.optional()
		.describe("问题由本人拆解、共同拆解或已拆成子问题。只按观察填写。"),
	materials: z
		.enum(["closed", "lookup", "answer"])
		.optional()
		.describe("本次未查阅、查资料或见过本题解法。见解法同步填 exposure=shown 或 after=shown。"),
	protocol: z
		.enum(["guided", "ordinary"])
		.optional()
		.describe("明确的教学提示词或常规对话。未知省略，不据此推断实际帮助。"),
});
export const attemptSchema = z.strictObject({
	conditions: conditionsSchema.optional(),
	note_ref: z
		.string()
		.regex(/^[a-f0-9]{16}$/)
		.optional()
		.describe("关联的私人笔记片段编号，仅作线索，不传路径。"),
	ability: abilitySchema.describe("本次实际观察的动作。解释、实操、诊断、识别适用边界分开记。"),
	first: z
		.enum(["pass", "stuck", "wrong", "unknown"])
		.describe("首次表现。没机会尝试或看不清填 unknown。"),
	source: z
		.enum(["reasoning", "operation", "result", "report"])
		.describe("有依据的推理、本人操作、仅有结果或自述。"),
	hint_level: z
		.number()
		.int()
		.min(0)
		.max(4)
		.optional()
		.describe("本次实际最高帮助 0 无提示，1 方向，2 场景，3 机制，4 完整解法。未知省略。"),
	author: z
		.enum(["user", "ai", "joint", "unknown"])
		.optional()
		.describe("仅记录成品时可标明谁做的。作者信息不能证明独立完成。"),
	after: z
		.enum(["hint_pass", "shown", "self_corrected"])
		.optional()
		.describe("首答后的帮助或自行纠正。"),
	fresh: z.boolean().optional().describe("本题不能直接照搬已知答案。"),
	prediction: z
		.enum(["can", "cannot"])
		.optional()
		.describe("事前明确预测，不能从语气或事后评价推断。"),
	comparable: z.boolean().optional().describe("动作、难度与允许的帮助和比较对象相符。"),
	transfer: z
		.enum(["spontaneous", "prompted"])
		.optional()
		.describe("新情境改变关键条件时，关联由本人发现或由他人点明。"),
});
const storedSchema = attemptSchema.extend({ exposure: exposureSchema });
type Attempt = z.infer<typeof storedSchema>;
export type Focus = {
	compare?: boolean;
	ability?: z.infer<typeof abilitySchema>;
	goal?: z.infer<typeof goalSchema>;
	task?: TaskMode;
	project?: string | null;
};

type Facts = Pick<EventRow, "mode" | "work" | "project" | "scenario" | "signal">;

function direct(a: Attempt) {
	return a.source === "reasoning" || a.source === "operation";
}

// A separately solved subproblem is valuable, but cannot establish end-to-end autonomy.
export function limited(a: Attempt | null) {
	const c = a?.conditions;
	return (
		c?.decomposition === "provided" || c?.decomposition === "shared" || c?.materials === "lookup"
	);
}
export function scopedPass(row: EventRow) {
	return row.mode === "solo" && limited(readAttempt(row));
}
function sameConditions(a: Attempt | null, b: Attempt | null) {
	const left = a?.conditions,
		right = b?.conditions;
	return (
		left?.decomposition === right?.decomposition &&
		left?.materials === right?.materials &&
		left?.protocol === right?.protocol
	);
}
function independent(a: Attempt) {
	return (
		direct(a) &&
		a.exposure === "unseen" &&
		a.fresh === true &&
		a.first === "pass" &&
		!a.after &&
		a.transfer !== "prompted"
	);
}

// Validate the same invariants on CLI, REST, MCP and backup import.
export function encodeAttempt(raw: unknown, exposure: unknown, facts: Facts): string | null {
	if (raw === undefined) return null;
	const a = storedSchema.parse({ ...attemptSchema.parse(raw), exposure: exposure ?? "unknown" });
	const { mode, work, project, scenario, signal } = facts;
	if (a.hint_level !== undefined) {
		const shown = a.exposure === "shown" || a.after === "shown";
		const hinted = a.exposure === "hinted" || a.after === "hint_pass" || a.transfer === "prompted";
		const level = a.hint_level;
		if (
			shown ? level !== 4 : hinted ? level < 1 || level > 3 : level !== 0 || a.exposure !== "unseen"
		)
			throw new Error("hint_level conflicts with exposure, transfer or after");
	}
	if (a.conditions?.materials === "answer" && a.exposure !== "shown" && a.after !== "shown")
		throw new Error("answer materials require shown exposure or after");
	if (a.conditions && !Object.keys(a.conditions).length) throw new Error("omit empty conditions");
	if (a.author && a.source !== "result") throw new Error("author only applies to result");
	if (!scenario || !["self", "ai", "solo", "gap", "hint", "echo"].includes(mode)) {
		throw new Error("attempt needs a facet and a scenario");
	}
	if (a.source === "operation" && (!project || !work))
		throw new Error("operation needs project and work");
	if (mode === "solo" && a.ability === "implement" && a.source !== "operation")
		throw new Error("implement needs observed operation");
	if (work && a.source !== "operation")
		throw new Error("attempt work requires an observed operation");
	if ((mode === "self") !== (a.source === "report"))
		throw new Error("report requires self and vice versa");
	if (a.after && a.first !== "wrong" && a.first !== "stuck")
		throw new Error("after requires an initial error or block");
	if (a.after === "self_corrected" && a.exposure !== "unseen")
		throw new Error("self correction needs unseen reasoning");
	if (mode === "solo" && !independent(a))
		throw new Error(
			"solo attempt needs unseen, fresh, independent pass with reasoning or operation",
		);
	if (mode !== "solo" && independent(a))
		throw new Error("an independent pass must be recorded as solo");
	if (mode === "gap" && (a.first !== "wrong" || !direct(a)))
		throw new Error("gap needs an observed wrong rule");
	if (mode === "hint" && a.exposure !== "hinted" && a.after !== "hint_pass")
		throw new Error("hint needs prior help or hint_pass");
	if (mode === "echo" && a.exposure !== "shown" && a.after !== "shown")
		throw new Error("echo needs shown answer");
	if (mode === "ai" && signal === "used" && (!direct(a) || a.first !== "pass"))
		throw new Error("used needs an observed pass");
	if (a.transfer === "spontaneous" && (!independent(a) || limited(a)))
		throw new Error("spontaneous transfer needs independent evidence");
	return JSON.stringify(a);
}

export function importAttempt(row: EventRow) {
	if (row.attempt == null) return null;
	if (typeof row.attempt !== "string") throw new Error("invalid snapshot attempt");
	const { exposure, ...raw } = storedSchema.parse(JSON.parse(row.attempt));
	return encodeAttempt(raw, exposure, row);
}

export function readAttempt(row: EventRow): Attempt | null {
	return row.attempt ? (JSON.parse(row.attempt) as Attempt) : null;
}

function observation(a: Attempt) {
	if (a.source === "report") return "self_report";
	if (a.source === "result") return "result_only";
	if (a.exposure === "shown") return "repeated";
	if (a.exposure === "hinted") return "prompted_first";
	if (a.after === "hint_pass" && a.first === "stuck") return "recovered_with_hint";
	if (a.first === "wrong" && a.after === "hint_pass") return "rule_error";
	if (a.transfer === "prompted" && a.first === "pass") return "unknown";
	if (a.exposure !== "unseen") return "unknown";
	if (a.after === "self_corrected") return "self_corrected";
	if (a.first === "wrong") return "rule_error";
	if (a.first === "stuck") return "recall_blocked";
	return independent(a) ? (limited(a) ? "scoped_pass" : "independent") : "unknown";
}

function calibration(a: Attempt) {
	if (
		limited(a) ||
		!a.prediction ||
		!a.comparable ||
		!a.fresh ||
		!direct(a) ||
		a.exposure !== "unseen" ||
		a.first === "unknown" ||
		a.after === "self_corrected" ||
		a.transfer === "prompted"
	)
		return "unknown";
	const passed = a.first === "pass";
	if (passed === (a.prediction === "can")) return "matched";
	return passed ? "possible_underestimate" : "possible_overestimate";
}

// SQLite CURRENT_TIMESTAMP is UTC. A delay is needed to count a retest, never to infer forgetting.
const RETEST_MS = 24 * 60 * 60 * 1000;
function time(at: string) {
	return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(at) ? at.replace(" ", "T") + "Z" : at);
}

// Keep two observations separate even if SQLite recorded them in the same second.
// The latest saved attempt may predate the conversation that asks about it.
function snapshot(row?: EventRow) {
	if (!row) return null;
	const a = readAttempt(row);
	const basis = Array.from(row.basis);
	return {
		event: row.event,
		at: row.at,
		scenario: row.scenario,
		source: a?.source,
		conditions: a?.conditions,
		note_ref: a?.note_ref,
		hint_level: a?.hint_level,
		author: a?.author,
		first: a?.first,
		exposure: a?.exposure,
		after: a?.after,
		state: a ? observation(a) : "unverified",
		basis: basis.length > 96 ? basis.slice(0, 96).join("") + "…" : row.basis,
	};
}

function assisted(row: EventRow) {
	const a = readAttempt(row);
	if (!a || !direct(a)) return false;
	return (
		row.mode === "hint" ||
		row.mode === "echo" ||
		a?.after === "hint_pass" ||
		a?.after === "shown" ||
		a?.exposure === "hinted" ||
		a?.exposure === "shown" ||
		a?.transfer === "prompted"
	);
}

function comparison(
	typed: EventRow,
	prior: EventRow[],
	contact: EventRow | undefined,
	interrupted: boolean,
) {
	const series = [...prior, typed];
	const helpedAt = series.findLastIndex(assisted);
	const firstSolo =
		helpedAt < 0
			? undefined
			: series
					.slice(helpedAt + 1)
					.find((r) => r.mode === "solo" && !scopedPass(r) && readAttempt(r)?.comparable);
	return {
		latest_recorded: snapshot(typed),
		previous_recorded: snapshot(prior.at(-1)),
		prior_independent: snapshot(prior.findLast((r) => r.mode === "solo" && !scopedPass(r))),
		conditions_changed:
			prior.length && !sameConditions(readAttempt(typed), readAttempt(prior.at(-1)!))
				? true
				: undefined,
		unclassified_since: interrupted ? contact?.event : undefined,
		last_help: series[helpedAt]?.event ?? null,
		first_independent_after_help: firstSolo?.event ?? null,
	};
}

export function learningView(rows: EventRow[], focus: Focus, hasGap: boolean, history: EventRow[]) {
	const typed = rows.at(-1);
	// An old client can report help without saying which ability it concerned.
	// Keep its timing for related scenarios only. It cannot establish a pass or a gap.
	const related = new Set(rows.filter((r) => r.project === typed?.project).map((r) => r.scenario));
	const contact =
		focus.ability && typed
			? history.findLast(
					(r) =>
						!r.attempt &&
						r.project === typed.project &&
						(!r.scenario || related.has(r.scenario)) &&
						(r.mode === "hint" || r.mode === "echo" || r.mode === "gap"),
				)
			: undefined;
	const interrupted = !!contact && !!typed && history.indexOf(contact) > history.indexOf(typed);
	const latest = interrupted ? contact : typed;
	const a = latest && readAttempt(latest);
	const ability = focus.ability ?? a?.ability;
	const state = a ? observation(a) : "unverified";
	const prior = rows
		.slice(0, -1)
		.filter(
			(r) =>
				r.project === latest?.project &&
				Boolean(r.work) === Boolean(latest?.work) &&
				readAttempt(r)?.ability === ability,
		);
	const previous = prior.at(-1);
	const recentHelp =
		contact && previous && history.indexOf(contact) > history.indexOf(previous)
			? contact
			: previous;
	const pass = !!a && state === "independent" && latest?.mode === "solo";
	// A first success after coaching is evidence of recovery, not of retention.
	// A subsequent independent retest is required. A newer ambiguous hint blocks it.
	const spaced = !!(
		pass &&
		a.comparable &&
		recentHelp &&
		time(latest.at) - time(recentHelp.at) >= RETEST_MS
	);
	const delayed = !!(
		spaced &&
		previous?.mode === "solo" &&
		!scopedPass(previous) &&
		sameConditions(a, readAttempt(previous)) &&
		recentHelp === previous
	);
	const transfer =
		pass && a.transfer === "spontaneous" && !prior.some((r) => r.scenario === latest.scenario);
	const afterHelp =
		pass && a.comparable && previous && assisted(previous) && recentHelp === previous;
	const validOrder = previous && latest && time(latest.at) >= time(previous.at);
	const goal = focus.goal;
	const canPractice =
		(focus.task === "quiz" || focus.task === "practice") &&
		goal !== "reference" &&
		goal !== "lookup";
	const demonstrated = goal === "retain" ? delayed : goal === "transfer" ? transfer : pass;
	// A stale success can still supply an example. It cannot cancel today's practice.
	const age = latest ? Date.now() - time(latest.at) : NaN;
	const historicalOnly = pass && !(age >= 0 && age < RETEST_MS);
	function guidance() {
		if (goal === "reference") return "answer_only";
		if (goal === "lookup") return "show_how_to_verify";
		if (focus.task === "review") return "feedback_only";
		if (state === "scoped_pass") return "widen_task";
		if (state === "self_corrected") return "recheck_later";
		if (state === "rule_error" || (hasGap && (pass || latest?.mode === "gap")))
			return "contrast_conditions";
		if (state === "recall_blocked") return "minimal_cue";
		if (state === "recovered_with_hint") return "reduce_hint";
		if (historicalOnly || interrupted) return "refresh_key_step";
		return pass ? "fade_help" : "explain_key_step";
	}
	function practice() {
		if (!canPractice) return "off";
		if (hasGap || historicalOnly) return "try_first";
		if (goal && demonstrated) return "pause";
		if (goal === "retain" && pass) return "recheck_later";
		return goal === "transfer" ? "new_conditions" : "try_first";
	}
	return {
		ability: ability ?? null,
		latest: latest?.event ?? null,
		at: latest?.at ?? null,
		state,
		conditions: a?.conditions,
		note_ref: a?.note_ref,
		author: a?.author,
		first: focus.project ? a?.first : undefined,
		hint_level: a?.hint_level,
		independent_after_help:
			afterHelp && validOrder ? (spaced ? "spaced" : "within_interval") : undefined,
		comparison:
			(focus.compare || focus.task === "review") && typed && readAttempt(typed)
				? comparison(typed, prior, contact, interrupted)
				: undefined,
		after: a?.after,
		calibration: a ? calibration(a) : "unknown",
		delayed_pass: delayed,
		transfer_pass: transfer,
		historical_only: historicalOnly,
		unclassified_contact: interrupted || undefined,
		next: guidance(),
		practice: practice(),
	};
}
