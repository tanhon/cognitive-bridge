import { projectCoach, parseTraining, unassigned, type Training } from "./project.ts";
import {
	abilitySchema,
	goalSchema,
	readAttempt,
	scopedPass,
	importAttempt,
	type Focus,
} from "./learning.ts";
import {
	BRIEF_NOTE_LIMITS,
	field,
	folded,
	integer,
	summarize,
	type EvidenceLevel,
	type EventRow,
	type SqlLike,
	type TargetRow,
	type TargetSummary,
} from "./core.ts";
import { normalizeTask } from "./guide.ts";
import { liteContext, type Brief } from "./lite.ts";
import {
	BRIEF_FACET_GAPS,
	BRIEF_FACETS,
	BRIEF_GLOSS,
	BRIEF_MATCHES,
	BRIEF_PROJECT_GAPS,
	showRoute,
} from "./operations.ts";

const ANCHOR_POOL_OVERVIEW_LIMIT = 8;
const ANCHOR_POOL_FOCUSED_LIMIT = 4;
const ANCHOR_POOL_CHAR_BUDGET = 1200;
const ANCHOR_POOL_FOCUSED_BUDGET = 800;
const ANCHOR_PRINCIPLE_MAX_CHARS = 120;
const TOPIC_MATCH_LIMIT = 3;
const GENERIC_TOKENS = new Set([
	"机制",
	"系统",
	"流程",
	"原理",
	"概念",
	"问题",
	"方法",
	"方式",
	"东西",
	"内容",
	"情况",
	"时候",
	"怎么",
	"什么",
	"如何",
	"为什么",
	"为何",
	"是否",
	"可以",
	"能够",
	"需要",
	"应该",
	"比较",
	"选择",
	"分析",
	"判断",
	"理解",
	"设计",
	"实现",
	"解释",
	"介绍",
	"一下",
	"一个",
	"这个",
	"那个",
	"这些",
	"system",
	"method",
	"concept",
	"problem",
	"design",
	"how",
	"what",
	"why",
	"the",
	"and",
	"for",
	"with",
]);

function searchText(s: string): string {
	return folded(s)
		.replace(/\b([a-z][a-z0-9]*)_\{([a-z0-9]+)\}/g, "$1_$2")
		.replace(/\bo\s*\(\s*(?:n\s*log\s*n|n\s*\^\s*\d+)\s*\)/g, (m) => m.replace(/\s/g, ""))
		.replace(/([a-z+]) (?=[\u4e00-\u9fff])/g, "$1");
}

function queryText(s: string): string {
	const q = searchText(s);
	const m = /^([\u4e00-\u9fff]{2,4})\s*(?:怎么算|怎么求|怎么理解|如何计算|是什么)\??$/.exec(q);
	return m && !GENERIC_TOKENS.has(m[1]) ? m[1] : q;
}

const isAsciiWordChar = (c = "") => /[a-z0-9_]/.test(c);

function hasToken(s: string, t: string): boolean {
	if (!t) return false;
	for (let i = s.indexOf(t); i >= 0; i = s.indexOf(t, i + 1)) {
		if (isAsciiWordChar(t[0]) && isAsciiWordChar(s[i - 1])) continue;
		if (isAsciiWordChar(t.at(-1)) && isAsciiWordChar(s[i + t.length])) continue;
		if (s[i - 1] === "/" && /^\d{1,3}$/.test(t)) continue;
		return true;
	}
	return false;
}

function evidenceRank(level: EvidenceLevel): number {
	switch (level) {
		case "bridge":
			return 6;
		case "solo_once":
			return 5;
		case "used":
			return 4;
		case "stated":
			return 3;
		case "assisted":
			return 2;
		case "touched":
			return 1;
		default:
			return 0;
	}
}

export function extractTokens(text: string): string[] {
	const norm = searchText(text);
	if (/^[a-z][a-z0-9_+-]+[\u4e00-\u9fff]$/.test(norm)) {
		return [norm];
	}
	const tokens = new Set<string>();
	const pattern = /o\((?:nlogn|n\^\d+)\)|\/\d{1,3}(?![a-z0-9_])|[a-z0-9][a-z0-9_+-]+/g;
	for (const m of norm.matchAll(pattern)) {
		if (!GENERIC_TOKENS.has(m[0])) tokens.add(m[0]);
	}
	for (const m of norm.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
		const run = m[0];
		if (run.length <= 4 && !GENERIC_TOKENS.has(run)) tokens.add(run);
		for (let i = 0; i < run.length - 1; i++) {
			const bg = run.slice(i, i + 2);
			if (!GENERIC_TOKENS.has(bg)) tokens.add(bg);
		}
	}
	return [...tokens];
}

function catalog(
	targets: Map<number, TargetRow>,
	histories: Map<number, EventRow[]>,
	states: Map<number, TargetSummary>,
	data: Record<string, unknown>,
) {
	const after = integer(data.after ?? 0);
	const offset = integer(data.familiar_after ?? 0);
	const domain = folded(field(data, "anchor_domain", true));
	const anchors: Array<Record<string, unknown>> = [];
	const familiar: Array<{ sort: [number, number, number]; row: Record<string, unknown> }> = [];

	for (const [item, target] of targets) {
		if (target.kind !== "facet" || (domain && target.domain !== domain)) continue;
		const state = states.get(item)!;
		if (state.bridge && state.use_as === "analogy") {
			if (item > after) {
				anchors.push({
					...target,
					solo: state.solo,
					hands_on: state.hands_on,
					last_solo: state.last_solo,
					evidence_level: state.evidence_level,
					use_as: state.use_as,
					principle: state.principle,
					support_event: state.support_event,
				});
			}
			continue;
		}
		if (
			state.evidence_level === "solo_once" ||
			state.evidence_level === "used" ||
			state.evidence_level === "stated"
		) {
			const evts = histories.get(item) ?? [];
			const sup = state.support_event;
			const seq = sup ? (evts.find((e) => e.event === sup.event)?.seq ?? 0) : 0;
			const hasGap = state.open_gaps.length > 0 ? 1 : 0;
			const via = state.evidence_level === "solo_once" ? "solo" : state.evidence_level;
			familiar.push({
				sort: [hasGap, -evidenceRank(state.evidence_level), -seq],
				row: {
					...target,
					via,
					event: sup?.event ?? null,
					basis: sup?.basis ?? "",
					evidence_level: state.evidence_level,
					use_as: state.use_as,
					open_gaps: state.open_gaps,
					principle: state.principle,
					support_event: sup,
				},
			});
		}
	}
	familiar.sort((a, b) => a.sort[0] - b.sort[0] || a.sort[1] - b.sort[1] || a.sort[2] - b.sort[2]);
	return {
		anchors: anchors.slice(0, 32),
		next_after: anchors.length > 32 ? (anchors[31].id as number) : null,
		familiar: familiar.slice(offset, offset + 8).map((x) => x.row),
		next_familiar_after: familiar.length > offset + 8 ? offset + 8 : null,
	};
}

interface TopicScore {
	score: number;
	source: string;
}

function scoreTopicTarget(
	topicNorm: string,
	qTokens: string[],
	target: TargetRow,
	state: TargetSummary,
	evts: EventRow[],
	mode: "topic" | "anchor" = "topic",
): TopicScore | null {
	const labelNorm = searchText(target.label);
	const principleNorm = searchText(state.principle ?? "");

	if (
		topicNorm &&
		(labelNorm === topicNorm ||
			(topicNorm.length >= 2 && hasToken(labelNorm, topicNorm)) ||
			(labelNorm.length >= 2 && hasToken(topicNorm, labelNorm)))
	) {
		return { score: 12, source: "label" };
	}
	if (qTokens.length === 0) return null;

	const scenarioBlob = searchText(evts.map((e) => e.scenario).join(" "));
	const basisBlob = searchText(evts.map((e) => `${e.basis} ${e.example ?? ""}`).join(" "));
	let score = 0;
	let labelHits = 0;
	let principleHits = 0;
	let scenarioHits = 0;
	let basisHits = 0;
	let distinctiveHit = false;

	for (const tok of qTokens) {
		const isLatinOrLong = /[a-z0-9]/.test(tok) || tok.length >= 3;
		if (mode === "anchor") {
			if (principleNorm && hasToken(principleNorm, tok)) {
				principleHits += 1;
				score += isLatinOrLong ? 5 : 4;
				if (isLatinOrLong) distinctiveHit = true;
			} else if (hasToken(scenarioBlob, tok)) {
				scenarioHits += 1;
				score += 3;
			} else if (hasToken(labelNorm, tok)) {
				labelHits += 1;
				score += isLatinOrLong ? 4 : 3;
				if (isLatinOrLong) distinctiveHit = true;
			} else if (hasToken(basisBlob, tok)) {
				basisHits += 1;
				score += 1;
			}
		} else {
			if (hasToken(labelNorm, tok)) {
				labelHits += 1;
				score += isLatinOrLong ? 4 : 3;
				if (isLatinOrLong) distinctiveHit = true;
			} else if (principleNorm && hasToken(principleNorm, tok)) {
				principleHits += 1;
				score += isLatinOrLong ? 4 : 3;
				if (isLatinOrLong) distinctiveHit = true;
			} else if (hasToken(scenarioBlob, tok)) {
				scenarioHits += 1;
				score += 2;
			} else if (hasToken(basisBlob, tok)) {
				basisHits += 1;
				score += 1;
			}
		}
	}

	const totalHits = labelHits + principleHits + scenarioHits + basisHits;
	const passesBar =
		distinctiveHit ||
		labelHits >= 2 ||
		principleHits >= 2 ||
		(labelHits + principleHits >= 1 && totalHits >= 2) ||
		totalHits >= 3;
	if (!passesBar) return null;

	const source =
		mode === "anchor"
			? principleHits > 0
				? "principle"
				: scenarioHits > 0
					? "scenario"
					: labelHits > 0
						? "label"
						: "evidence"
			: labelHits >= principleHits && labelHits > 0
				? "label"
				: principleHits > 0
					? "principle"
					: "evidence";
	return { score, source };
}

// 证据等级描述过去的表现，不证明本轮条件相同。只暴露可用的原理。
function teachingPrinciple(state: TargetSummary): string | null {
	if (state.open_gaps.length) return null;
	const { evidence_level: level, use_as: use } = state;
	const verified =
		(level === "bridge" && state.bridge && use === "analogy") ||
		(level === "solo_once" && use === "scenario_example") ||
		(level === "used" && use === "conditional_reuse");
	return verified ? state.principle : null;
}

// 先按完整记录检索，再裁剪。明确回忆走独立的 matches / detail，不放开其他命中。
function topicEvidence(rows: EventRow[], state: TargetSummary, brief: boolean) {
	return {
		principle: brief ? teachingPrinciple(state) : state.principle,
		support_event: brief ? null : state.support_event,
		latest_example: brief ? null : latestExample(rows),
	};
}

function topicMatches(
	targets: Map<number, TargetRow>,
	histories: Map<number, EventRow[]>,
	states: Map<number, TargetSummary>,
	topic: string,
	brief: boolean,
) {
	const topicNorm = searchText(topic);
	const qTokens = extractTokens(topic);
	const scored: Array<{
		score: number;
		evRank: number;
		seq: number;
		target: TargetRow;
		source: string;
	}> = [];

	for (const [id, t] of targets) {
		const state = states.get(id)!;
		const evts = histories.get(id) ?? [];
		if (evts.length === 0) continue;
		const hit = scoreTopicTarget(topicNorm, qTokens, t, state, evts, "topic");
		if (!hit) continue;
		const lastSeq = evts.length ? (evts[evts.length - 1].seq ?? 0) : 0;
		scored.push({
			score: hit.score,
			evRank: evidenceRank(state.evidence_level),
			seq: lastSeq,
			target: t,
			source: hit.source,
		});
	}

	scored.sort(
		(a, b) =>
			b.score - a.score || b.evRank - a.evRank || b.seq - a.seq || a.target.id - b.target.id,
	);
	return scored.slice(0, TOPIC_MATCH_LIMIT).map(({ target, source }) => {
		const state = states.get(target.id)!;
		return {
			id: target.id,
			domain: target.domain,
			kind: target.kind,
			label: target.label,
			frame: target.frame,
			bridge: state.bridge,
			evidence_level: state.evidence_level,
			use_as: state.use_as,
			open_gaps: state.open_gaps,
			learning: state.learning,
			last_solo: state.last_solo,
			...topicEvidence(histories.get(target.id) ?? [], state, brief),
			match_source: source,
		};
	});
}

interface AnchorPoolOptions {
	domain: string;
	topic: string;
	project: string | null;
	brief: boolean;
	routeSteps?: Set<number>;
}

function buildAnchorEntry(target: TargetRow, state: TargetSummary): Record<string, unknown> {
	let principle = state.principle;
	if (principle && principle.length > ANCHOR_PRINCIPLE_MAX_CHARS) {
		principle = `${principle.slice(0, ANCHOR_PRINCIPLE_MAX_CHARS - 1)}…`;
	}
	return {
		id: target.id,
		domain: target.domain,
		label: target.label,
		ability: state.learning.ability ?? undefined,
		principle,
		evidence_level: state.evidence_level,
		use_as: state.use_as,
	};
}

function buildAnchorPool(
	targets: Map<number, TargetRow>,
	histories: Map<number, EventRow[]>,
	states: Map<number, TargetSummary>,
	excludeIds: Set<number>,
	opts: AnchorPoolOptions,
): Array<Record<string, unknown>> {
	const { domain, topic, project, brief, routeSteps } = opts;
	const focused = Boolean(topic) || project !== null;
	const maxItems = focused && brief ? ANCHOR_POOL_FOCUSED_LIMIT : ANCHOR_POOL_OVERVIEW_LIMIT;
	const maxChars = focused && brief ? ANCHOR_POOL_FOCUSED_BUDGET : ANCHOR_POOL_CHAR_BUDGET;

	const projectTokenSet = new Set<string>();
	if (project !== null) {
		for (const [id, t] of targets) {
			const evts = histories.get(id) ?? [];
			const inProj = evts.some((e) => e.project === project);
			const inRoute = Boolean(routeSteps?.has(id));
			if (!inProj && !inRoute) continue;
			for (const tok of extractTokens(t.label)) projectTokenSet.add(tok);
			const state = states.get(id);
			if (state?.principle) {
				for (const tok of extractTokens(state.principle)) projectTokenSet.add(tok);
			}
			for (const e of evts) {
				if (e.project === project && e.scenario) {
					for (const tok of extractTokens(e.scenario)) projectTokenSet.add(tok);
				}
			}
		}
		for (const tok of extractTokens(project)) projectTokenSet.delete(tok);
	}

	const topicNorm = topic ? searchText(topic) : "";
	const topicTokens = topic ? extractTokens(topic) : [];
	const projectTokens = [...projectTokenSet];

	type AnchorCandidate = {
		matchScore: number;
		inProject: number;
		rank: number;
		hasPrinciple: number;
		seq: number;
		target: TargetRow;
		state: TargetSummary;
	};

	const eligible: AnchorCandidate[] = [];
	for (const [id, t] of targets) {
		if (t.kind !== "facet" || excludeIds.has(id)) continue;
		if (domain && t.domain === domain) continue;
		const state = states.get(id)!;
		if (
			state.open_gaps.length > 0 ||
			!["analogy", "scenario_example", "conditional_reuse"].includes(state.use_as)
		)
			continue;
		if (
			state.evidence_level !== "bridge" &&
			state.evidence_level !== "solo_once" &&
			state.evidence_level !== "used"
		)
			continue;
		const evts = histories.get(id) ?? [];
		const seq = evts.length ? (evts[evts.length - 1].seq ?? 0) : 0;
		const inProject =
			project !== null &&
			evts.some(
				(e) =>
					e.project === project &&
					((e.mode === "solo" && !scopedPass(e)) || (e.mode === "ai" && e.signal === "used")),
			)
				? 1
				: 0;

		let matchScore = 0;
		if (topic) {
			const hit = scoreTopicTarget(topicNorm, topicTokens, t, state, evts, "anchor");
			if (!hit && inProject === 0) continue;
			matchScore = hit?.score ?? 0;
		} else if (project !== null) {
			const hit =
				projectTokens.length > 0
					? scoreTopicTarget("", projectTokens, t, state, evts, "anchor")
					: null;
			if (!hit && inProject === 0) continue;
			matchScore = hit?.score ?? 0;
		}

		eligible.push({
			matchScore,
			inProject,
			rank: evidenceRank(state.evidence_level),
			hasPrinciple: state.principle ? 1 : 0,
			seq,
			target: t,
			state,
		});
	}

	const pool: Array<Record<string, unknown>> = [];
	let chars = 0;
	const tryPush = (target: TargetRow, state: TargetSummary) => {
		const entry = buildAnchorEntry(target, state);
		const size = JSON.stringify(entry).length;
		if (chars + size > maxChars) return false;
		pool.push(entry);
		chars += size;
		return true;
	};

	if (focused) {
		eligible.sort(
			(a, b) =>
				b.matchScore - a.matchScore ||
				b.inProject - a.inProject ||
				b.rank - a.rank ||
				b.hasPrinciple - a.hasPrinciple ||
				b.seq - a.seq ||
				a.target.id - b.target.id,
		);
		for (const item of eligible) {
			if (pool.length >= maxItems) break;
			tryPush(item.target, item.state);
		}
		return pool;
	}

	const byDomain = new Map<string, AnchorCandidate[]>();
	for (const item of eligible) {
		const list = byDomain.get(item.target.domain) ?? [];
		list.push(item);
		byDomain.set(item.target.domain, list);
	}
	for (const list of byDomain.values()) {
		list.sort(
			(a, b) =>
				b.rank - a.rank ||
				b.hasPrinciple - a.hasPrinciple ||
				b.seq - a.seq ||
				a.target.id - b.target.id,
		);
	}
	const domains = [...byDomain.keys()].sort((a, b) => {
		const la = byDomain.get(a)![0],
			lb = byDomain.get(b)![0];
		return (
			lb.rank - la.rank ||
			lb.hasPrinciple - la.hasPrinciple ||
			lb.seq - la.seq ||
			a.localeCompare(b)
		);
	});
	let round = 0;
	while (pool.length < maxItems) {
		let added = false;
		for (const d of domains) {
			const list = byDomain.get(d)!;
			if (round >= list.length) continue;
			added = true;
			const { target, state } = list[round];
			tryPush(target, state);
			if (pool.length >= maxItems) return pool;
		}
		if (!added) break;
		round += 1;
	}
	return pool;
}

// Cluster for presentation only. No semantic equivalence, closure or write is implied.
function reviewGroups(
	project: string,
	states: Map<number, TargetSummary>,
	histories: Map<number, EventRow[]>,
	active?: number,
) {
	const groups = new Map<
		string,
		{
			target: number;
			ability: string;
			hands_on: boolean;
			count: number;
			sample: string;
			seq: number;
		}
	>();
	for (const [id, s] of states) {
		if (!s.open_gaps.length) continue;
		const index = new Map((histories.get(id) ?? []).map((r) => [r.event, r]));
		for (const gap of s.open_gaps) {
			if (gap.project !== project) continue;
			const row = index.get(gap.event)!;
			const ability = readAttempt(row)?.ability ?? "unknown";
			const key = JSON.stringify([id, ability, !!gap.work]);
			const group = groups.get(key) ?? {
				target: id,
				ability,
				hands_on: !!gap.work,
				count: 0,
				sample: gap.event,
				seq: 0,
			};
			group.count++;
			if ((row.seq ?? 0) >= group.seq) {
				group.sample = row.event;
				group.seq = row.seq ?? 0;
			}
			groups.set(key, group);
		}
	}
	return [...groups.values()]
		.sort((a, b) => Number(b.target === active) - Number(a.target === active) || b.seq - a.seq)
		.map((g) => ({
			target: g.target,
			ability: g.ability,
			hands_on: g.hands_on,
			count: g.count,
			sample: g.sample,
		}));
}
function projectView(
	project: string,
	targets: Map<number, TargetRow>,
	histories: Map<number, EventRow[]>,
	states: Map<number, TargetSummary>,
	brief: boolean,
) {
	const known = new Set<string>();
	const chain = new Set<string>();
	let gaps: TargetSummary["open_gaps"] = [];
	let handsOn = 0;
	let observedOperations = 0;

	for (const [item, state] of states) {
		gaps.push(...state.open_gaps.filter((g) => g.project === project));
		for (const r of histories.get(item) ?? []) {
			if (r.project) known.add(r.project);
			if (r.project === project && r.work && readAttempt(r)?.source === "operation")
				observedOperations++;
			if (r.mode === "solo" && !scopedPass(r) && r.project) {
				if (r.project === project) {
					if (r.work) handsOn += 1;
					if (r.work && targets.get(item)?.frame === "chain") chain.add(r.scenario);
				}
			}
		}
	}
	const guidance = gaps.some((r) => Boolean(r.work))
		? "shrink"
		: handsOn === 0
			? "slice"
			: chain.size >= 2 && gaps.length === 0
				? "boundary"
				: "chain";
	const totalGaps = gaps.length;
	if (brief) {
		const seqByEvent = new Map<string, number>();
		for (const evts of histories.values()) {
			for (const r of evts) seqByEvent.set(r.event, r.seq ?? 0);
		}
		gaps.sort(
			(a, b) =>
				(seqByEvent.get(b.event) ?? 0) - (seqByEvent.get(a.event) ?? 0) ||
				(a.target ?? 0) - (b.target ?? 0) ||
				a.event.localeCompare(b.event),
		);
		gaps = gaps.slice(0, BRIEF_PROJECT_GAPS);
	}
	const view = {
		known_projects: [...known].sort(),
		guidance,
		project_scope: {
			project,
			hands_on: handsOn,
			observed_operations: observedOperations || undefined,
			chain_scenarios: [...chain].sort(),
			gaps,
		},
	};
	return { view, summary: { shown: gaps.length, total: totalGaps } };
}
function latestExample(rows: EventRow[]) {
	const row = rows.findLast((r) => r.example?.trim());
	return row ? { event: row.event, example: row.example } : null;
}

function targetDetailState(
	sql: SqlLike,
	item: number,
	focus: Focus,
	evts: EventRow[],
): Record<string, unknown> {
	const row = sql.exec("SELECT * FROM targets WHERE id=?", item).toArray()[0] as unknown as
		| TargetRow
		| undefined;
	if (!row) throw new Error("unknown detail target");
	if (row.kind === "term") {
		let sw: EventRow | undefined;
		for (let i = evts.length - 1; i >= 0; i--) {
			if (evts[i].mode === "gloss_on" || evts[i].mode === "gloss_off") {
				sw = evts[i];
				break;
			}
		}
		return { ...row, gloss: Boolean(sw && sw.mode === "gloss_on") };
	}
	const abilities = new Set(
		evts
			.filter((r) => !focus.project || r.project === focus.project)
			.map((r) => readAttempt(r)?.ability)
			.filter((a) => a !== undefined),
	);
	return {
		...row,
		...summarize(evts, focus),
		by_ability: Object.fromEntries(
			[...abilities].map((ability) => [ability, summarize(evts, { ...focus, ability })]),
		),
	};
}

function briefFacets(
	localFacets: TargetRow[],
	histories: Map<number, EventRow[]>,
	states: Map<number, TargetSummary>,
	routeInfo: Record<string, unknown> | null,
	project: string | null,
) {
	const routeCurrent = routeInfo ? Number(routeInfo.current) : null;
	const routeSteps = new Set<number>(
		routeInfo ? (routeInfo.steps as Array<{ id: number }>).map((s) => s.id) : [],
	);
	const keyOf = (t: TargetRow): [number, number, number] => {
		const state = states.get(t.id)!;
		const evts = histories.get(t.id) ?? [];
		const lastSeq = evts.length ? (evts[evts.length - 1].seq ?? 0) : 0;
		const hasGap = state.open_gaps.length > 0;
		const inRoute = routeSteps.has(t.id);
		const inProjGap = Boolean(project && state.open_gaps.some((g) => g.project === project));
		const inProjAny = Boolean(project && evts.some((r) => r.project === project));
		const tier =
			t.id === routeCurrent
				? 0
				: inProjGap || (inRoute && hasGap)
					? 1
					: inRoute || inProjAny
						? 2
						: hasGap
							? 3
							: 4;
		return [tier, -lastSeq, t.id];
	};
	const activeFacets = localFacets.filter((t) => (histories.get(t.id)?.length ?? 0) > 0);
	const ordered = [...activeFacets].sort((a, b) => {
		const ka = keyOf(a),
			kb = keyOf(b);
		return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
	});
	const shown = ordered.slice(0, BRIEF_FACETS).map((t) => {
		const state = states.get(t.id)!;
		const openKeys = new Set(state.open_gaps.map((g) => g.event));
		const evts = histories.get(t.id) ?? [];
		const recentGaps: string[] = [];
		for (let i = evts.length - 1; i >= 0 && recentGaps.length < BRIEF_FACET_GAPS; i--) {
			if (openKeys.has(evts[i].event) && !recentGaps.includes(evts[i].scenario))
				recentGaps.push(evts[i].scenario);
		}
		return {
			id: t.id,
			label: t.label,
			frame: t.frame,
			bridge: state.bridge,
			solo: state.solo,
			hands_on: state.hands_on,
			last_solo: state.last_solo,
			evidence_level: state.evidence_level,
			use_as: state.use_as,
			learning: state.learning,
			principle: teachingPrinciple(state),
			gaps: recentGaps,
			gap_count: state.open_gaps.length,
		};
	});
	const omittedGaps = ordered
		.slice(BRIEF_FACETS)
		.filter((t) => (states.get(t.id)?.open_gaps.length ?? 0) > 0).length;
	return {
		shown,
		summary: { shown: shown.length, total: ordered.length, omitted_gap_targets: omittedGaps },
	};
}

function briefMatches(
	targets: Map<number, TargetRow>,
	histories: Map<number, EventRow[]>,
	clue: string,
) {
	const scored: Array<{ key: [number, number, number]; target: TargetRow; hit: EventRow | null }> =
		[];
	for (const [i, t] of targets) {
		const evts = histories.get(i) ?? [];
		if (evts.length === 0) continue;
		const labelFolded = folded(t.label);
		const hits = evts.filter((r) =>
			[r.scenario, r.basis, r.example ?? "", r.principle ?? ""].some((v) =>
				folded(v).includes(clue),
			),
		);
		const rank =
			labelFolded === clue ? 0 : labelFolded.includes(clue) ? 1 : hits.length > 0 ? 2 : -1;
		if (rank < 0) continue;
		const matchSeq = hits.length
			? (hits[hits.length - 1].seq ?? 0)
			: evts.length
				? (evts[evts.length - 1].seq ?? 0)
				: 0;
		scored.push({
			key: [rank, -matchSeq, i],
			target: t,
			hit: hits.length ? hits[hits.length - 1] : null,
		});
	}
	scored.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2]);
	const shown = scored.slice(0, BRIEF_MATCHES).map(({ target, hit }) => {
		const latest = latestExample(histories.get(target.id) ?? []);
		let matched: Record<string, unknown> | null = null;
		if (hit) {
			matched =
				latest && hit.event === latest.event
					? { event: hit.event, mode: hit.mode, scenario: hit.scenario, basis: hit.basis }
					: {
							event: hit.event,
							mode: hit.mode,
							scenario: hit.scenario,
							basis: hit.basis,
							example: hit.example,
						};
		}
		return { ...target, latest_example: latest, matched_event: matched };
	});
	return { shown, summary: { shown: shown.length, total: scored.length } };
}

export function contextOp(sql: SqlLike, data: Record<string, unknown>): Record<string, unknown> {
	// 直接按主题调用也采用简版。无主题的旧调用保留原先的完整视图。
	const view =
		data.view ?? (typeof data.topic === "string" && data.topic.trim() ? "brief" : "full");
	if (view !== "full" && view !== "brief" && view !== "lite")
		throw new Error("view must be full, brief or lite");
	const brief = view !== "full";
	const task = normalizeTask(data.task);
	const topic = queryText(field(data, "topic", true));
	let domain = folded(field(data, "domain", true));
	let project = "project" in data ? folded(field(data, "project")) : null;
	if (data.compare !== undefined && typeof data.compare !== "boolean")
		throw new Error("compare must be boolean");
	const focus: Focus = {
		compare: data.compare === true,
		ability: abilitySchema.optional().parse(data.ability),
		goal: goalSchema.optional().parse(data.goal),
		task,
		project,
	};
	let routeInfo: Record<string, unknown> | null = null;
	// A bare project continuation may use a unique training route. Never pick by recency.
	const practicing = task === "quiz" || task === "practice";
	let resume: string | undefined;
	let ambiguousRoutes: string[] = [];
	if (
		project &&
		practicing &&
		!("route" in data) &&
		!topic &&
		!("detail" in data) &&
		!("find" in data) &&
		!focus.ability &&
		!focus.goal
	) {
		const candidates = sql
			.exec("SELECT name,domain,training FROM routes WHERE training IS NOT NULL")
			.toArray()
			.filter(
				(r) =>
					(!domain || domain === r.domain) && JSON.parse(String(r.training)).project === project,
			);
		if (candidates.length === 1) resume = String(candidates[0].name);
		else if (candidates.length > 1) ambiguousRoutes = candidates.map((r) => String(r.name)).sort();
	}
	if ("route" in data || resume) {
		const plan = showRoute(sql, resume ?? field(data, "route"), focus, true);
		routeInfo = plan;
		if (domain && plan.domain !== domain) throw new Error("route outside domain");
		if (!domain) domain = String(plan.domain);
		if (typeof plan.project === "string" && plan.unit) {
			project = plan.project;
			focus.project = project;
			const unit = plan.unit as Pick<Focus, "ability" | "goal">;
			focus.ability ??= unit.ability;
			focus.goal ??= unit.goal;
		}
	}
	if (data.teaching !== undefined && (!project || !practicing))
		throw new Error("teaching requires project practice or quiz");
	if ((data.turn !== undefined || data.given_level !== undefined) && (!project || !practicing))
		throw new Error("turn and given_level require project practice or quiz");
	if ((focus.goal === "reference" || focus.goal === "lookup") && practicing && !resume)
		throw new Error("reference/lookup 不自动带练，请改用 explain 或在明确同意练习后调整本轮目标");
	if (project && practicing) focus.goal ??= "independent";
	const needCrossInitially =
		Boolean(data.catalog) ||
		"find" in data ||
		project !== null ||
		"terms" in data ||
		Boolean(topic) ||
		!domain;
	let loadedAll = needCrossInitially;
	const loadScope = (all: boolean) => {
		const tRows = (all
			? sql.exec("SELECT * FROM targets ORDER BY id")
			: sql.exec("SELECT * FROM targets WHERE domain=? ORDER BY id", domain)
		).toArray() as unknown as TargetRow[];
		const targets = new Map(tRows.map((r) => [r.id, r]));
		const histories = new Map<number, EventRow[]>();
		const eRows = (all
			? sql.exec(
					"SELECT rowid AS seq,* FROM events WHERE withdrawn=0 AND target IS NOT NULL ORDER BY rowid",
				)
			: sql.exec(
					"SELECT rowid AS seq,* FROM events WHERE withdrawn=0 AND target IS NOT NULL AND domain=? ORDER BY rowid",
					domain,
				)
		).toArray() as unknown as EventRow[];
		for (const r of eRows) {
			if (r.target === null) continue;
			const list = histories.get(r.target) ?? [];
			list.push(r);
			histories.set(r.target, list);
		}
		const states = new Map<number, TargetSummary>();
		for (const id of targets.keys()) states.set(id, summarize(histories.get(id) ?? [], focus));
		return { tRows, targets, histories, states };
	};
	let { tRows, targets, histories, states } = loadScope(needCrossInitially);
	let localFacets = tRows.filter((t) => t.domain === domain && t.kind === "facet");
	if (!loadedAll && localFacets.length < 3) {
		({ tRows, targets, histories, states } = loadScope(true));
		loadedAll = true;
		localFacets = tRows.filter((t) => t.domain === domain && t.kind === "facet");
	}
	const gloss: Array<[number, TargetRow]> = [];
	for (const [id, t] of targets) {
		if (t.kind !== "term") continue;
		const evts = histories.get(id) ?? [];
		for (let i = evts.length - 1; i >= 0; i--) {
			if (evts[i].mode === "gloss_on" || evts[i].mode === "gloss_off") {
				if (evts[i].mode === "gloss_on") gloss.push([evts[i].seq ?? 0, t]);
				break;
			}
		}
	}
	const hasSpecificDomain = Boolean(domain && domain !== "_global");
	const preferences = hasSpecificDomain
		? [
				...sql
					.exec(
						`SELECT event,domain,basis,note_kind FROM events WHERE mode='note' AND withdrawn=0 AND note_kind='preference' AND domain=? ORDER BY rowid DESC${brief ? ` LIMIT ${BRIEF_NOTE_LIMITS.domain.preference}` : ""}`,
						domain,
					)
					.toArray(),
				...sql
					.exec(
						`SELECT event,domain,basis,note_kind FROM events WHERE mode='note' AND withdrawn=0 AND note_kind='preference' AND domain='_global' ORDER BY rowid DESC${brief ? ` LIMIT ${BRIEF_NOTE_LIMITS.globalWithDomain.preference}` : ""}`,
					)
					.toArray(),
			]
		: sql
				.exec(
					`SELECT event,domain,basis,note_kind FROM events WHERE mode='note' AND withdrawn=0 AND note_kind='preference' AND domain='_global' ORDER BY rowid DESC${brief ? ` LIMIT ${BRIEF_NOTE_LIMITS.globalOnly.preference}` : ""}`,
				)
				.toArray();
	const notes = hasSpecificDomain
		? [
				...sql
					.exec(
						`SELECT event,domain,basis,note_kind FROM events WHERE mode='note' AND withdrawn=0 AND (note_kind IS NULL OR note_kind='background') AND domain=? ORDER BY rowid DESC${brief ? ` LIMIT ${BRIEF_NOTE_LIMITS.domain.background}` : ""}`,
						domain,
					)
					.toArray(),
				...sql
					.exec(
						`SELECT event,domain,basis,note_kind FROM events WHERE mode='note' AND withdrawn=0 AND (note_kind IS NULL OR note_kind='background') AND domain='_global' ORDER BY rowid DESC${brief ? ` LIMIT ${BRIEF_NOTE_LIMITS.globalWithDomain.background}` : ""}`,
					)
					.toArray(),
			]
		: sql
				.exec(
					`SELECT event,domain,basis,note_kind FROM events WHERE mode='note' AND withdrawn=0 AND (note_kind IS NULL OR note_kind='background') AND domain='_global' ORDER BY rowid DESC${brief ? ` LIMIT ${BRIEF_NOTE_LIMITS.globalOnly.background}` : ""}`,
				)
				.toArray();
	const knownDomains = sql
		.exec(
			`SELECT DISTINCT t.domain AS domain FROM targets t
		 WHERE t.domain<>'_global' AND EXISTS(SELECT 1 FROM events e WHERE e.target=t.id AND e.withdrawn=0)
		 UNION SELECT DISTINCT domain FROM events WHERE mode='note' AND withdrawn=0 AND domain<>'_global'
		 ORDER BY domain`,
		)
		.toArray()
		.map((r) => String(r.domain));
	const routes = sql
		.exec("SELECT name FROM routes WHERE domain=? ORDER BY name", domain)
		.toArray()
		.map((r) => String(r.name));
	const hasDataRow = sql
		.exec(
			"SELECT (EXISTS(SELECT 1 FROM events WHERE withdrawn=0 LIMIT 1) OR EXISTS(SELECT 1 FROM routes LIMIT 1)) AS has_data",
		)
		.toArray()[0];
	const vaultEmpty = Number(hasDataRow?.has_data ?? 0) === 0;

	const domainGloss = gloss.filter(([, t]) => t.domain === domain);
	const summary: Record<string, unknown> = {};
	let shownFacets: Array<Record<string, unknown>>;
	let shownGloss: TargetRow[];
	if (brief) {
		const bf = briefFacets(localFacets, histories, states, routeInfo, project);
		shownFacets = bf.shown;
		summary.facets = bf.summary;
		const rankedGloss = [...domainGloss]
			.sort((a, b) => b[0] - a[0] || a[1].id - b[1].id)
			.map(([, t]) => t);
		shownGloss = rankedGloss.slice(0, BRIEF_GLOSS);
		summary.gloss = { shown: shownGloss.length, total: rankedGloss.length };
	} else {
		shownFacets = localFacets.map((t) => ({ ...t, ...states.get(t.id)! }));
		shownGloss = domainGloss.map(([, t]) => t);
	}

	const result: Brief = {
		domain,
		task,
		ability: focus.ability,
		goal: focus.goal,
		known_domains: knownDomains,
		facets: shownFacets,
		gloss: shownGloss,
		preferences,
		notes,
		routes,
	};
	if (vaultEmpty) {
		result.cold_start = {
			empty: true,
			required: false,
			seed_prompt_resource: "cognitive-bridge://seed-prompt",
			seed_prompt_path: "/seed-prompt",
		};
	}
	// The raw history stays available only for cross-domain analogies and unassigned clues.
	const scoped =
		project && (topic || "find" in data || "detail" in data)
			? new Map([...histories].map(([k, list]) => [k, list.filter((r) => r.project === project)]))
			: histories;
	const matchedIds = new Set<number>();
	let matched: number | undefined;
	if (topic) {
		const tm = topicMatches(targets, scoped, states, topic, brief);
		result.topic_matches = tm;
		const exact = tRows.filter(
			(t) =>
				t.kind === "facet" &&
				(!domain || t.domain === domain) &&
				searchText(t.label) === searchText(topic),
		);
		if (exact.length === 1) matched = exact[0].id;
		for (const m of tm) matchedIds.add(Number(m.id));
	}
	if (routeInfo) result.route = routeInfo;
	if ("terms" in data) {
		if (!Array.isArray(data.terms) || !data.terms.every((s) => typeof s === "string")) {
			throw new Error("terms needs a list of names");
		}
		const wanted = new Set(data.terms.map((s) => folded(s)));
		result.planned_gloss = gloss.filter(([, t]) => wanted.has(folded(t.label))).map(([, t]) => t);
	}
	if (data.catalog) Object.assign(result, catalog(targets, histories, states, data));
	if (project !== null) {
		const pv = projectView(project, targets, histories, states, brief);
		Object.assign(result, pv.view);
		const plans = sql
			.exec("SELECT name,training FROM routes WHERE training IS NOT NULL ORDER BY name")
			.toArray()
			.map((r) => ({
				name: String(r.name),
				project: String(JSON.parse(String(r.training)).project),
			}));
		result.known_projects = [
			...new Set([...pv.view.known_projects, ...plans.map((p) => p.project)]),
		].sort();
		result.project_routes = plans.filter((p) => p.project === project).map((p) => p.name);
		const id =
			"detail" in data ? integer(data.detail) : routeInfo ? Number(routeInfo.current) : matched;
		const rows = id !== undefined ? (histories.get(id) ?? []) : [];
		if (practicing || task === "review") {
			const groups = reviewGroups(project, states, histories, id);
			if (groups.length) result.review_groups = brief ? groups.slice(0, 4) : groups;
		}
		const skillFocus = practicing
			? { ...focus, ability: focus.ability ?? ("design" as const) }
			: focus;
		const coach = projectCoach(
			data,
			skillFocus,
			id,
			id !== undefined ? summarize(rows, skillFocus) : undefined,
			routeInfo?.project && routeInfo.current === id
				? ((routeInfo.next_unit as Pick<Focus, "ability"> | undefined) ?? null)
				: undefined,
			routeInfo?.project && routeInfo.current === id
				? {
						pace: routeInfo.pace as Training["pace"],
						unit:
							!data.ability ||
							(routeInfo.unit as Training["units"][number]).ability === focus.ability
								? (routeInfo.unit as Training["units"][number])
								: undefined,
					}
				: undefined,
		);
		result.project_coach =
			ambiguousRoutes.length &&
			(data.turn === undefined || data.turn === "start") &&
			(coach.action === "try_first" || coach.action === "retry")
				? {
						action: "choose_route",
						advisory: true,
						wait: true,
						routes: ambiguousRoutes,
						instruction:
							"有多条路线。先按当前对话确定路线后重查；无法区分时只问接续哪条，不猜进度或出题。",
					}
				: coach;
		// Cross-ability context is restricted to a precise target and a single project.
		// Do not expose old solutions on an initial attempt, assessment or hint.
		if (
			task === "review" ||
			(task === "practice" &&
				(coach.action === "worked_example" || coach.action === "teach_prerequisite"))
		) {
			const active =
				skillFocus.ability ?? (id !== undefined ? states.get(id)?.learning.ability : undefined);
			const seen = new Set<string>();
			const related = [];
			for (let i = rows.length - 1; i >= 0 && related.length < 2; i--) {
				const row = rows[i];
				if (row.project !== project || (domain && row.domain !== domain)) continue;
				const a = readAttempt(row);
				if (!a || a.ability === active || seen.has(a.ability)) continue;
				seen.add(a.ability);
				const basis = Array.from(row.basis);
				related.push({
					event: row.event,
					at: row.at,
					ability: a.ability,
					source: a.source,
					mode: scopedPass(row) ? "scoped_pass" : row.mode,
					conditions: a.conditions,
					exposure: a.exposure,
					first: a.first,
					after: a.after,
					hint_level: a.hint_level,
					basis: basis.slice(0, 96).join("") + (basis.length > 96 ? "…" : ""),
				});
			}
			if (related.length) result.related_steps = related;
		}
		const legacy = unassigned(rows, focus);
		if (legacy.length) result.unassigned_evidence = legacy;
		if (brief) summary.project_gaps = pv.summary;
	}
	const wantsPool = Boolean(topic) || project !== null || !domain || localFacets.length < 3;
	if (loadedAll && wantsPool) {
		// Cross-domain analogies are separate from scoped evidence of project competence.
		const anchors =
			project && !focus.ability
				? new Map([...targets.keys()].map((id) => [id, summarize(histories.get(id) ?? [])]))
				: states;
		result.anchor_pool = buildAnchorPool(targets, histories, anchors, matchedIds, {
			domain,
			topic,
			project,
			brief,
			routeSteps: routeInfo
				? new Set((routeInfo.steps as Array<{ id: number }>).map((s) => s.id))
				: undefined,
		});
	}
	if ("detail" in data) {
		const item = integer(data.detail);
		const rows =
			scoped.get(item) ??
			(loadedAll
				? []
				: (sql
						.exec(
							"SELECT rowid AS seq,* FROM events WHERE target=? AND withdrawn=0 ORDER BY rowid",
							item,
						)
						.toArray() as unknown as EventRow[]));
		result.detail_state = targetDetailState(sql, item, focus, rows);
		result.detail = rows
			.slice(-6)
			.reverse()
			.map((row) => ({ ...row, seq: undefined, attempt: readAttempt(row) }));
		result.latest_example = latestExample(rows);
	}
	if ("find" in data) {
		const clue = folded(field(data, "find"));
		const noteHits = (
			sql
				.exec(
					"SELECT event,domain,basis,note_kind FROM events WHERE mode='note' AND withdrawn=0 ORDER BY rowid DESC",
				)
				.toArray() as Array<{
				event: string;
				domain: string;
				basis: string;
				note_kind: string | null;
			}>
		).filter((n) => [n.basis, n.domain, n.event].some((v) => folded(v).includes(clue)));
		if (brief) {
			const bm = briefMatches(targets, scoped, clue);
			result.matches = bm.shown;
			summary.matches = bm.summary;
			result.note_matches = noteHits.slice(0, BRIEF_MATCHES);
			summary.note_matches = {
				shown: Math.min(noteHits.length, BRIEF_MATCHES),
				total: noteHits.length,
			};
		} else {
			const matches: Array<Record<string, unknown>> = [];
			for (const [i, t] of targets) {
				const evts = scoped.get(i) ?? [];
				if (evts.length === 0) continue;
				if (
					folded(t.label).includes(clue) ||
					evts.some((r) =>
						[r.scenario, r.basis, r.example ?? "", r.principle ?? ""].some((v) =>
							folded(v).includes(clue),
						),
					)
				) {
					matches.push({ ...t, latest_example: latestExample(evts) });
				}
			}
			result.matches = matches;
			result.note_matches = noteHits;
		}
	}
	if (brief) result.summary = summary;
	if (view === "lite") {
		return liteContext(data, result, (hitDomain) =>
			sql
				.exec(
					"SELECT event,domain,basis,note_kind FROM events WHERE mode='note' AND withdrawn=0 AND note_kind='background' AND project='' AND domain=? ORDER BY rowid DESC LIMIT 32",
					hitDomain,
				)
				.toArray(),
		);
	}
	return result;
}

export function exportSnapshot(sql: SqlLike): Record<string, unknown> {
	return {
		targets: sql.exec("SELECT * FROM targets ORDER BY id").toArray(),
		events: sql.exec("SELECT * FROM events ORDER BY rowid").toArray(),
		routes: sql.exec("SELECT * FROM routes ORDER BY name").toArray(),
	};
}

export function importSnapshot(
	sql: SqlLike,
	snap: Record<string, unknown>,
): Record<string, unknown> {
	const targets = Array.isArray(snap.targets) ? snap.targets : [];
	const events = Array.isArray(snap.events) ? snap.events : [];
	const routes = Array.isArray(snap.routes) ? snap.routes : [];
	let tCount = 0,
		eCount = 0,
		rCount = 0;
	for (const t of targets as TargetRow[]) {
		sql.exec(
			"INSERT OR IGNORE INTO targets(id,domain,kind,label,frame) VALUES(?,?,?,?,?)",
			t.id,
			t.domain,
			t.kind,
			t.label,
			t.frame ?? null,
		);
		tCount++;
	}
	for (const e of events as EventRow[]) {
		sql.exec(
			"INSERT OR IGNORE INTO events(event,domain,target,mode,scenario,signal,basis,example,principle,note_kind,project,work,at,withdrawn,attempt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
			e.event,
			e.domain,
			e.target ?? null,
			e.mode,
			e.scenario ?? "",
			e.signal ?? null,
			e.basis,
			e.example ?? null,
			e.principle ?? null,
			e.note_kind ?? null,
			e.project ?? "",
			e.work ?? null,
			e.at,
			e.withdrawn ?? 0,
			importAttempt(e),
		);
		eCount++;
	}
	for (const r of routes as Array<Record<string, unknown>>) {
		const revision = integer(r.revision ?? 1);
		if (revision < 1 || revision >= Number.MAX_SAFE_INTEGER)
			throw new Error("invalid route revision");
		sql.exec(
			"INSERT OR IGNORE INTO routes(name,domain,goal,steps,current,training,revision) VALUES(?,?,?,?,?,?,?)",
			r.name,
			r.domain,
			r.goal ?? "",
			typeof r.steps === "string" ? r.steps : JSON.stringify(r.steps),
			r.current,
			r.training == null
				? null
				: JSON.stringify(
						parseTraining(
							typeof r.training === "string" ? JSON.parse(r.training) : r.training,
							(typeof r.steps === "string" ? JSON.parse(r.steps) : r.steps).length,
						),
					),
			revision,
		);
		rCount++;
	}
	return { status: "imported", targets: tCount, events: eCount, routes: rCount };
}
