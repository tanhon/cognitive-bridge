import {
	folded,
	type GapEvidence,
	type SqlRow,
	type TargetRow,
	type TargetSummary,
} from "./core.ts";
import { BRIEF_FACET_GAPS } from "./operations.ts";

// Only take principles that passed the brief view's evidence checks.
type Match = TargetRow &
	Pick<
		TargetSummary,
		"use_as" | "evidence_level" | "learning" | "last_solo" | "open_gaps" | "principle"
	>;
export interface Brief extends Record<string, unknown> {
	domain: string;
	preferences: SqlRow[];
	notes: SqlRow[];
	facets: SqlRow[];
	routes: string[];
	gloss: TargetRow[];
	topic_matches?: Match[];
	project_scope?: {
		project: string;
		hands_on: number;
		observed_operations?: number;
		gaps: GapEvidence[];
	};
	known_projects?: string[];
	project_routes?: string[];
	project_coach?: {
		action: string;
		advisory?: boolean;
		wait?: boolean;
		routes?: string[];
		instruction?: string;
	};
	anchor_pool?: SqlRow[];
}

const specific = ["route", "terms", "detail", "find", "ability", "goal", "turn", "given_level"];
const noise = new Set(
	"用户 当前 项目 是否 可以 如何 什么 怎么 问题 自己 我们 需要 之前 主动 学习 这个 一个 记忆 不能 理解 值得 知道 应该 为什么 进行 the and for how what this".split(
		" ",
	),
);

function signals(input: string, project: string) {
	const text = project ? folded(input).replaceAll(project, " ") : folded(input);
	const out = new Set<string>();
	for (const [word] of text.matchAll(/[\u4e00-\u9fff]{2,}|[a-z][a-z0-9_+-]+/g)) {
		if (/^[a-z]/.test(word)) out.add(word);
		else for (let i = 1; i < word.length; i++) out.add(word.slice(i - 1, i + 1));
	}
	return new Set([...out].filter((key) => !noise.has(key)));
}

// "shop" cannot authorize notes about "workshop", "shop-v2" or "shop/api".
export function namesProject(text: string, project: string) {
	const part = /[a-z0-9_+./-]/;
	if (!project) return false;
	for (let i = text.indexOf(project); i >= 0; i = text.indexOf(project, i + 1)) {
		if (part.test(project[0]) && part.test(text[i - 1] ?? "")) continue;
		if (part.test(project.at(-1)!) && part.test(text[i + project.length] ?? "")) continue;
		return true;
	}
	return false;
}

function background(ctx: Brief, topic: string, lookup: (domain: string) => SqlRow[]) {
	if (!topic) return;
	const project = ctx.project_scope?.project ?? "";
	const hits = ctx.topic_matches ?? [];
	const best = hits[0];
	const direct = signals(topic, project);
	if (!direct.size) return;
	const label = signals(best?.label ?? "", project);
	let candidates = ctx.notes;
	if (project) {
		// A note has no project column usable as a binding. Require both independent
		// signals: a single domain of project hits AND an explicit name in the note.
		if (
			!best ||
			best.domain === "_global" ||
			(ctx.domain && best.domain !== ctx.domain) ||
			hits.some((hit) => hit.domain !== best.domain)
		)
			return;
		candidates = lookup(best.domain);
	}
	let result: SqlRow | undefined;
	let high = 0;
	for (const row of candidates) {
		if (
			row.note_kind !== "background" ||
			row.withdrawn ||
			row.project ||
			typeof row.basis !== "string"
		)
			continue;
		if (project) {
			const basis = folded(row.basis);
			if (
				row.domain !== best.domain ||
				!namesProject(basis, project) ||
				ctx.known_projects?.some((other) => other !== project && namesProject(basis, other))
			)
				continue;
		} else if (row.domain !== "_global" && row.domain !== ctx.domain) continue;
		// Require two independent clues from the question. The matched label
		// can rank candidates but cannot supply a missing clue.
		const words = signals(row.basis, project);
		const common = [...words].filter((key) => direct.has(key) || label.has(key));
		const exact = common.filter((key) => direct.has(key));
		if (
			!exact.some((a) =>
				exact.some((b) => a !== b && (/[a-z]/.test(a + b) || (a[1] !== b[0] && b[1] !== a[0]))),
			)
		)
			continue;
		const score = exact.length * 2 + common.length;
		if (score < high) continue;
		result =
			score === high ? undefined : { event: row.event, domain: row.domain, basis: row.basis };
		high = score;
	}
	return result;
}

function visibleGaps(hit: Match) {
	return hit.open_gaps.slice(-BRIEF_FACET_GAPS).reverse();
}

function compactHit(hit: Match) {
	const { id, domain, label, evidence_level, use_as, learning, last_solo, principle, open_gaps } =
		hit;
	const {
		ability,
		at,
		state,
		author,
		first,
		after,
		hint_level,
		conditions,
		independent_after_help,
		historical_only,
		unclassified_contact,
		next,
		practice,
	} = learning;
	return {
		id,
		domain,
		label,
		evidence_level,
		use_as,
		learning: {
			ability: ability ?? undefined,
			at: at ?? undefined,
			state,
			author,
			first,
			after,
			hint_level,
			conditions,
			independent_after_help,
			historical_only,
			unclassified_contact,
			next,
			practice,
		},
		principle: principle ?? undefined,
		last_solo: use_as === "analogy" || use_as === "scenario_example" ? last_solo : undefined,
		gap_count: open_gaps.length > BRIEF_FACET_GAPS ? open_gaps.length : undefined,
		open_gaps: open_gaps.length
			? visibleGaps(hit).map(({ scenario, basis, work }, i) => ({
					scenario,
					basis: i === 0 ? basis : undefined,
					hands_on: work ? true : undefined,
				}))
			: undefined,
	};
}

// Projection only. No rescore of the user's ability, no extra turn, no writes.
export function ordinaryQuery(data: SqlRow, ctx: SqlRow) {
	return (
		!ctx.cold_start &&
		!ctx.unassigned_evidence &&
		!data.compare &&
		!data.catalog &&
		!specific.some((key) => data[key] !== undefined) &&
		(ctx.task === "explain" || ctx.task === "decision") &&
		(!ctx.project_coach || (ctx.project_coach as SqlRow).action === "explain")
	);
}

export function liteContext(
	data: Record<string, unknown>,
	ctx: Brief,
	lookup: (domain: string) => SqlRow[],
): Record<string, unknown> {
	if (!ordinaryQuery(data, ctx)) return ctx;
	const hits = ctx.topic_matches ?? [];
	const topic = typeof data.topic === "string" ? data.topic.trim() : "";
	const note = background(ctx, topic, lookup);
	const ids = new Set(hits.map((h) => h.id));
	const gaps = new Set(hits.flatMap((h) => visibleGaps(h).map((g) => g.event)));
	// Domain facets can include targets with no evidence in this project.
	const facets = ctx.project_scope
		? []
		: ctx.facets
				.filter((f) => !ids.has(Number(f.id)))
				.map(({ id, label, use_as, gap_count }) => ({
					id,
					label,
					use_as,
					gap_count: gap_count || undefined,
				}));
	const scope = ctx.project_scope;
	const summary = ctx.summary as { project_gaps?: { total: number }; facets?: { total: number } };
	return {
		view: "lite",
		task: ctx.task,
		domain: ctx.domain || undefined,
		known_domains: !topic && !scope && !ctx.domain ? ctx.known_domains : undefined,
		preferences: ctx.preferences.map(({ domain, basis }) => ({ domain, basis })),
		notes: note ? [note] : [],
		topic_matches: topic ? hits.map(compactHit) : undefined,
		facets: facets.length ? facets : undefined,
		facet_total: facets.length ? summary.facets?.total : undefined,
		anchor_pool: ctx.anchor_pool?.length ? ctx.anchor_pool : undefined,
		gloss: ctx.gloss.length ? ctx.gloss : undefined,
		routes: !scope && ctx.routes.length ? ctx.routes : undefined,
		project_scope: scope
			? {
					project: scope.project,
					hands_on: scope.hands_on,
					observed_operations: scope.observed_operations,
					gaps: scope.gaps
						.filter((g) => !gaps.has(g.event))
						.map(({ target, scenario }) => ({ target, scenario })),
					total_gaps: summary.project_gaps?.total,
					resume: !ctx.project_routes?.length
						? "无已绑定路线，不能从旧缺口推断接续位置。"
						: undefined,
				}
			: undefined,
		project_routes: ctx.project_routes,
		project_coach: ctx.project_coach,
		guidance: ctx.guidance,
		expand: "brief 查完整简报，detail 按编号核实，find 找旧例。",
	};
}
