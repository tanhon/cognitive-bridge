import { learningView, readAttempt, scopedPass, type Focus } from "./learning.ts";

export type SqlRow = Record<string, unknown>;

export interface SqlCursor {
	toArray(): SqlRow[];
}

export interface SqlLike {
	exec(query: string, ...bindings: unknown[]): SqlCursor;
}

export type Frame = "slice" | "chain" | "boundary";
export type Kind = "facet" | "term";
export type Mode =
	| "solo"
	| "hint"
	| "echo"
	| "self"
	| "ai"
	| "gap"
	| "gloss_on"
	| "gloss_off"
	| "note";
export type Signal = "touched" | "stated" | "used";
export type NoteKind = "preference" | "background";
export type EvidenceLevel =
	| "bridge"
	| "solo_once"
	| "used"
	| "stated"
	| "assisted"
	| "touched"
	| "gap_only"
	| "none";
export type UseAs =
	| "analogy"
	| "scenario_example"
	| "conditional_reuse"
	| "background_clue"
	| "continue_scaffold"
	| "recall_only"
	| "address_gap"
	| "none";

export interface SupportEventRef {
	conditions?: NonNullable<ReturnType<typeof readAttempt>>["conditions"];
	event: string;
	mode: Mode;
	signal: Signal | null;
	scenario: string;
	basis: string;
	example: string | null;
	principle: string | null;
}

export interface TargetRow {
	id: number;
	domain: string;
	kind: Kind;
	label: string;
	frame: Frame | null;
}

export interface EventRow {
	seq?: number;
	attempt?: string | null;
	event: string;
	domain: string;
	target: number | null;
	mode: Mode;
	scenario: string;
	signal: Signal | null;
	basis: string;
	example: string | null;
	principle: string | null;
	note_kind: NoteKind | null;
	project: string;
	work: string | null;
	at: string;
	withdrawn: number;
}

export interface GapEvidence {
	event: string;
	target: number | null;
	scenario: string;
	project: string;
	basis: string;
	work: string | null;
}

export interface TargetSummary {
	learning: ReturnType<typeof learningView>;
	solo: number;
	scoped_passes?: number;
	hands_on: number;
	last_solo: { recorded_at: string; scenario: string; hands_on: boolean } | null;
	scenarios: string[];
	gaps: string[];
	open_gaps: GapEvidence[];
	bridge: boolean;
	evidence_level: EvidenceLevel;
	use_as: UseAs;
	support_event: SupportEventRef | null;
	principle: string | null;
}

export const BRIEF_NOTE_LIMITS = {
	domain: { preference: 3, background: 3 },
	globalWithDomain: { preference: 6, background: 2 },
	globalOnly: { preference: 6, background: 3 },
} as const;

export type ReviewAs =
	| "stage_goal"
	| "learning_environment"
	| "life_context"
	| "explicit_preference";
export type NoteWindow = "domain" | "global_with_domain" | "global_only";

export interface RecordReview {
	token: string;
	keep: Record<string, ReviewAs>;
}

export interface ReviewFact {
	domain: string;
	note_kind: NoteKind;
	basis: string;
}

export interface PendingReview {
	expiresAt: number;
	notes: Map<string, ReviewFact>;
	disclosedHidden: Set<string>;
}

export interface ReclassifyIssue {
	index?: number;
	event: string;
	domain: string;
	code: "BACKGROUND_REVIEW_REQUIRED" | "BRIEF_WOULD_HIDE";
	basis: string;
}

export interface ReclassifyWindowImpact {
	window: NoteWindow;
	limit: number;
	would_hide: string[];
	new_hidden: string[];
}

export interface ReclassifyScope {
	domain: string;
	note_kind: NoteKind;
	limit?: number;
	active_notes: Array<{ event: string; basis: string }>;
	would_hide?: string[];
	new_hidden?: string[];
	windows?: ReclassifyWindowImpact[];
}

export class ChooseError extends Error {
	candidates: Array<Omit<TargetRow, "id"> & { id: number | null }>;
	constructor(candidates: Array<Omit<TargetRow, "id"> & { id: number | null }>) {
		super("choose");
		this.candidates = candidates;
	}
}

export class ReclassifyError extends Error {
	issues: ReclassifyIssue[];
	scopes: ReclassifyScope[];
	notes: Map<string, ReviewFact>;
	disclosedHidden: Set<string>;
	guidance: string;
	constructor(params: {
		issues: ReclassifyIssue[];
		scopes: ReclassifyScope[];
		notes: Map<string, ReviewFact>;
		disclosedHidden: Set<string>;
		guidance: string;
	}) {
		super("reclassify");
		this.issues = params.issues;
		this.scopes = params.scopes;
		this.notes = params.notes;
		this.disclosedHidden = params.disclosedHidden;
		this.guidance = params.guidance;
	}
}

export function initializeSchema(sql: SqlLike): void {
	sql.exec(`CREATE TABLE IF NOT EXISTS targets (
		id INTEGER PRIMARY KEY,
		domain TEXT NOT NULL,
		kind TEXT NOT NULL CHECK(kind IN ('facet','term')),
		label TEXT NOT NULL,
		frame TEXT CHECK(frame IS NULL OR (kind='facet' AND frame IN ('slice','chain','boundary'))),
		UNIQUE(domain, kind, label)
	)`);
	sql.exec(`CREATE TABLE IF NOT EXISTS events (
		event TEXT PRIMARY KEY NOT NULL,
		domain TEXT NOT NULL,
		target INTEGER REFERENCES targets(id),
		mode TEXT NOT NULL CHECK(mode IN ('solo','hint','echo','self','ai','gap','gloss_on','gloss_off','note')),
		scenario TEXT NOT NULL DEFAULT '',
		signal TEXT CHECK(signal IS NULL OR signal IN ('touched','stated','used')),
		basis TEXT NOT NULL,
		example TEXT,
		principle TEXT,
		note_kind TEXT CHECK(note_kind IS NULL OR note_kind IN ('preference','background')),
		project TEXT NOT NULL DEFAULT '',
		work TEXT,
		at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
		withdrawn INTEGER NOT NULL DEFAULT 0 CHECK(withdrawn IN (0,1)),
		CHECK((target IS NULL) = (mode = 'note')),
		CHECK(mode NOT IN ('solo','gap') OR scenario <> '')
	)`);
	const eventCols = new Set(
		sql
			.exec("PRAGMA table_info(events)")
			.toArray()
			.map((c) => String(c.name)),
	);
	if (!eventCols.has("attempt")) sql.exec("ALTER TABLE events ADD COLUMN attempt TEXT");
	if (!eventCols.has("principle")) {
		sql.exec("ALTER TABLE events ADD COLUMN principle TEXT");
	}
	if (!eventCols.has("note_kind")) {
		sql.exec(
			"ALTER TABLE events ADD COLUMN note_kind TEXT CHECK(note_kind IS NULL OR note_kind IN ('preference','background'))",
		);
	}
	sql.exec(`CREATE TABLE IF NOT EXISTS routes (
		name TEXT PRIMARY KEY NOT NULL,
		domain TEXT NOT NULL,
		goal TEXT NOT NULL DEFAULT '',
		steps TEXT NOT NULL,
		current INTEGER NOT NULL REFERENCES targets(id),
		training TEXT,
		revision INTEGER NOT NULL DEFAULT 1
	)`);
	const routeCols = new Set(
		sql
			.exec("PRAGMA table_info(routes)")
			.toArray()
			.map((c) => c.name),
	);
	if (!routeCols.has("training")) sql.exec("ALTER TABLE routes ADD COLUMN training TEXT");
	if (!routeCols.has("revision"))
		sql.exec("ALTER TABLE routes ADD COLUMN revision INTEGER NOT NULL DEFAULT 1");
}

export function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function field(data: Record<string, unknown>, name: string, optional = false): string {
	const value = data[name];
	if (optional && (value === undefined || value === null)) return "";
	if (typeof value !== "string" || (!optional && !value.trim())) {
		throw new Error(`${name} needs ${optional ? "text" : "nonempty text"}`);
	}
	return value.trim();
}

export function folded(value: string): string {
	return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase().replace(/ß/g, "ss");
}

export function integer(value: unknown): number {
	if (
		typeof value !== "number" ||
		!Number.isInteger(value) ||
		value < 0 ||
		!Number.isSafeInteger(value)
	) {
		throw new Error("expected a nonnegative integer");
	}
	return value;
}

export function similarityRatio(aStr: string, bStr: string): number {
	const a = Array.from(aStr);
	const b = Array.from(bStr);
	const total = a.length + b.length;
	if (total === 0) return 1;
	const matchCount = (aLo: number, aHi: number, bLo: number, bHi: number): number => {
		let bestLen = 0,
			bestI = aLo,
			bestJ = bLo;
		const prev = new Map<number, number>();
		for (let i = aLo; i < aHi; i++) {
			const next = new Map<number, number>();
			for (let j = bLo; j < bHi; j++) {
				if (a[i] === b[j]) {
					const len = (prev.get(j - 1) ?? 0) + 1;
					next.set(j, len);
					if (len > bestLen) {
						bestLen = len;
						bestI = i - len + 1;
						bestJ = j - len + 1;
					}
				}
			}
			prev.clear();
			for (const [k, v] of next) prev.set(k, v);
		}
		if (bestLen === 0) return 0;
		return (
			bestLen +
			matchCount(aLo, bestI, bLo, bestJ) +
			matchCount(bestI + bestLen, aHi, bestJ + bestLen, bHi)
		);
	};
	return (2 * matchCount(0, a.length, 0, b.length)) / total;
}

export function allowedKinds(mode: string): Kind[] {
	if (mode === "gloss_on" || mode === "gloss_off") return ["term"];
	if (mode === "ai" || mode === "self") return ["facet", "term"];
	if (mode === "solo" || mode === "gap" || mode === "hint" || mode === "echo") return ["facet"];
	throw new Error("unknown mode");
}

export function checkTargetMeta(
	kind: unknown,
	frame: unknown,
	kinds: Kind[],
	spec?: Record<string, unknown>,
): [Kind, Frame | null] {
	let k = kind ?? null;
	let f = frame ?? null;
	if (spec) {
		for (const [key, outer] of [
			["kind", k],
			["frame", f],
		] as const) {
			const inner = spec[key];
			if (outer !== null && inner !== undefined && inner !== outer)
				throw new Error(`conflicting ${key}`);
		}
		if (spec.kind !== undefined) k = spec.kind;
		if (spec.frame !== undefined) f = spec.frame;
	}
	const finalKind = (k ?? kinds[0]) as Kind;
	const finalFrame = (f ?? null) as Frame | null;
	if (
		!kinds.includes(finalKind) ||
		(finalFrame !== null &&
			(finalKind !== "facet" || !["slice", "chain", "boundary"].includes(finalFrame)))
	) {
		throw new Error("invalid target kind or frame for this mode");
	}
	return [finalKind, finalFrame];
}

const MAX_FACET_LABEL_CHARS = 48;
const QUESTION_NUMBER_PREFIX = /^第\s*(?:\d+|[零〇一二三四五六七八九十百千两]+|[xX])\s*题/u;
const EXERCISE_TYPE_PREFIX =
	/^(?:例题|选择题|单选题|多选题|单项选择题|多项选择题)(?:[零〇一二三四五六七八九十百]+)?(?=$|[\s\d:：、.()（）【】[\]-])/u;

export function validateNewFacetLabel(label: string, loc = ""): void {
	const prefix = loc ? `INVALID_FACET_LABEL ${loc}：` : "INVALID_FACET_LABEL：";
	if (Array.from(label).length > MAX_FACET_LABEL_CHARS) {
		throw new Error(`${prefix}目标名最多 48 个字符，请保留通用机制名`);
	}
	if (/[\r\n\u2028\u2029]/u.test(label)) {
		throw new Error(`${prefix}目标名不能换行`);
	}
	if (/[。！？；?;]$/u.test(label)) {
		throw new Error(`${prefix}请使用简短的概念或能力名称`);
	}
	const head = label
		.normalize("NFKC")
		.trim()
		.replace(/^[【[(（]\s*/u, "");
	if (QUESTION_NUMBER_PREFIX.test(head) || EXERCISE_TYPE_PREFIX.test(head)) {
		throw new Error(`${prefix}请将题号和题型移入 example，目标名保留通用机制`);
	}
}

export function resolveTarget(
	sql: SqlLike,
	domain: string,
	spec: unknown,
	kinds: Kind[] = ["facet"],
	kind: unknown = null,
	frame: unknown = null,
	committedMax = 0,
	loc = "",
): number {
	let row: TargetRow | undefined;
	let rows: TargetRow[] = [];
	let label = "";
	let key = "";
	let resolvedKind: Kind;
	let resolvedFrame: Frame | null;

	if (isRecord(spec)) {
		label = field(spec, "new");
		[resolvedKind, resolvedFrame] = checkTargetMeta(kind, frame, kinds, spec);
		rows = sql
			.exec("SELECT * FROM targets WHERE domain=? AND kind=? ORDER BY id", domain, resolvedKind)
			.toArray() as unknown as TargetRow[];
		key = folded(label);
		row = rows.find((r) => folded(r.label) === key);
	} else {
		const id = integer(spec);
		row = sql.exec("SELECT * FROM targets WHERE id=?", id).toArray()[0] as unknown as
			| TargetRow
			| undefined;
		if (
			!row ||
			row.domain !== domain ||
			(kind !== null && kind !== undefined && kind !== row.kind)
		) {
			throw new Error("unknown target in this domain/kind");
		}
		[, resolvedFrame] = checkTargetMeta(row.kind, frame, kinds);
		resolvedKind = row.kind;
	}

	if (row) {
		if (resolvedFrame !== null && resolvedFrame !== row.frame) {
			if (row.frame !== null) throw new Error("conflicting frame");
			sql.exec("UPDATE targets SET frame=? WHERE id=?", resolvedFrame, row.id);
		}
		return row.id;
	}

	if (resolvedKind === "facet") {
		validateNewFacetLabel(label, loc);
	}

	const distinct = (spec as Record<string, unknown>).distinct_from ?? [];
	if (!Array.isArray(distinct)) throw new Error("distinct_from needs a list of IDs or labels");
	const checkedIds = new Set<number>();
	const checkedLabels = new Set<string>();
	for (const item of distinct) {
		if (typeof item === "string") checkedLabels.add(folded(field({ s: item }, "s")));
		else checkedIds.add(integer(item));
	}
	const candidates = rows
		.filter(
			(r) =>
				!checkedIds.has(r.id) &&
				!checkedLabels.has(folded(r.label)) &&
				similarityRatio(key, folded(r.label)) >= 0.7,
		)
		.map((r) => ({ ...r, id: r.id <= committedMax ? r.id : null }));
	if (candidates.length > 0) throw new ChooseError(candidates);

	const inserted = sql
		.exec(
			"INSERT INTO targets(domain,kind,label,frame) VALUES(?,?,?,?) RETURNING id",
			domain,
			resolvedKind,
			label,
			resolvedFrame,
		)
		.toArray()[0];
	return Number(inserted.id);
}

function toSupportRef(r: EventRow | null): SupportEventRef | null {
	if (!r) return null;
	return {
		event: r.event,
		mode: r.mode,
		conditions: readAttempt(r)?.conditions,
		signal: r.signal,
		scenario: r.scenario,
		basis: r.basis,
		example: r.example ?? null,
		principle: r.principle ?? null,
	};
}

function principlePriority(r: EventRow): number {
	if (scopedPass(r)) return 1;
	if (r.mode === "solo") return 4;
	if (r.mode === "ai" && r.signal === "used") return 3;
	if (r.mode === "self") return 2;
	if (r.mode === "hint" || r.mode === "echo" || r.mode === "ai") return 1;
	return 0;
}

export function summarize(history: EventRow[], focus: Focus = {}): TargetSummary {
	const rows =
		focus.ability || focus.project
			? history.filter(
					(r) =>
						(!focus.ability || readAttempt(r)?.ability === focus.ability) &&
						(!focus.project || focus.project === r.project),
				)
			: history;
	const byAbility = new Map<string, Set<string>>();
	const scenarios = new Set<string>();
	const pending = new Map<
		string,
		{ ability: string; scenario: string; project: string; worked: boolean; row: EventRow }
	>();
	let solo = 0;
	let scoped = 0;
	let handsOn = 0;
	let last: TargetSummary["last_solo"] = null;
	let lastSoloRow: EventRow | null = null;
	let lastUsedRow: EventRow | null = null;
	let lastStatedRow: EventRow | null = null;
	let lastAssistedRow: EventRow | null = null;
	let lastTouchedRow: EventRow | null = null;
	let lastGapRow: EventRow | null = null;
	let bestPrinciple: { rank: number; text: string } | null = null;
	let verifiedPrinciple: { rank: number; text: string } | null = null;

	for (const r of rows) {
		const worked = Boolean(r.work);
		const ability = readAttempt(r)?.ability ?? "";
		const pKey = `${ability}\0${r.scenario}\0${r.project}\0${worked ? 1 : 0}`;
		if (r.principle && r.principle.trim()) {
			const rank = principlePriority(r);
			const text = r.principle.trim();
			if (!bestPrinciple || rank >= bestPrinciple.rank) {
				bestPrinciple = { rank, text };
			}
			if (rank >= 3 && (!verifiedPrinciple || rank >= verifiedPrinciple.rank)) {
				verifiedPrinciple = { rank, text };
			}
		}
		if (r.mode === "gap") {
			lastGapRow = r;
			pending.set(pKey, { ability, scenario: r.scenario, project: r.project, worked, row: r });
		} else if (scopedPass(r)) {
			scoped += 1;
			// Keep the local success visible without clearing an outstanding whole-task gap.
			lastUsedRow = r;
		} else if (r.mode === "solo") {
			solo += 1;
			if (worked) handsOn += 1;
			scenarios.add(r.scenario);
			const bucket = byAbility.get(ability) ?? new Set<string>();
			bucket.add(r.scenario);
			byAbility.set(ability, bucket);
			last = { recorded_at: r.at, scenario: r.scenario, hands_on: worked };
			lastSoloRow = r;
			for (const [k, item] of pending) {
				if (
					item.ability === ability &&
					item.scenario === r.scenario &&
					item.project === r.project &&
					(!item.worked || worked)
				) {
					pending.delete(k);
				}
			}
		} else if (r.mode === "ai" && r.signal === "used") {
			lastUsedRow = r;
		} else if (r.mode === "self" && r.signal === "stated") {
			lastStatedRow = r;
		} else if (r.mode === "hint" || r.mode === "echo") {
			lastAssistedRow = r;
		} else if (r.mode === "ai" || r.mode === "self") {
			lastTouchedRow = r;
		}
	}

	const openGaps: GapEvidence[] = [...pending.values()].map(({ row: r }) => ({
		event: r.event,
		target: r.target,
		scenario: r.scenario,
		project: r.project,
		basis: r.basis,
		work: r.work,
	}));
	const gapNames = [...new Set([...pending.values()].map((v) => v.scenario))].sort();
	const bridge = [...byAbility.values()].some((group) => group.size >= 2) && pending.size === 0;
	const hasGap = openGaps.length > 0;
	const learning = learningView(rows, focus, hasGap, history);

	let evidenceLevel: EvidenceLevel = "none";
	let useAs: UseAs = "none";
	let supportRow: EventRow | null = null;
	if (bridge) {
		evidenceLevel = "bridge";
		useAs = "analogy";
		supportRow = lastSoloRow;
	} else if (solo >= 1) {
		evidenceLevel = "solo_once";
		useAs = hasGap ? "address_gap" : "scenario_example";
		supportRow = lastSoloRow;
	} else if (lastUsedRow) {
		evidenceLevel = "used";
		useAs = hasGap ? "address_gap" : "conditional_reuse";
		supportRow = lastUsedRow;
	} else if (lastStatedRow) {
		evidenceLevel = "stated";
		useAs = hasGap ? "address_gap" : "background_clue";
		supportRow = lastStatedRow;
	} else if (lastAssistedRow) {
		evidenceLevel = "assisted";
		useAs = hasGap ? "address_gap" : "continue_scaffold";
		supportRow = lastAssistedRow;
	} else if (lastTouchedRow) {
		evidenceLevel = "touched";
		useAs = hasGap ? "address_gap" : "recall_only";
		supportRow = lastTouchedRow;
	} else if (hasGap) {
		evidenceLevel = "gap_only";
		useAs = "address_gap";
		supportRow = lastGapRow;
	}

	// Retain historical success without assuming it still holds for the requested action.
	const latest = rows.at(-1);
	if (
		!hasGap &&
		latest &&
		(latest.mode === "hint" ||
			latest.mode === "echo" ||
			(latest.attempt && (learning.state !== "independent" || latest.mode !== "solo")) ||
			byAbility.size > 1)
	) {
		useAs =
			learning.state === "self_report"
				? "background_clue"
				: learning.state === "result_only" || byAbility.size > 1
					? "recall_only"
					: "continue_scaffold";
	}
	if (!hasGap && learning.unclassified_contact) useAs = "recall_only";
	// Prevent weaker events (e.g. self/hint/echo) from attaching unverified principles onto solo/bridge targets.
	const effectivePrinciple =
		evidenceLevel === "bridge" || evidenceLevel === "solo_once"
			? verifiedPrinciple?.rank === 4
				? verifiedPrinciple.text
				: null
			: evidenceLevel === "used"
				? (verifiedPrinciple?.text ?? null)
				: (bestPrinciple?.text ?? null);

	return {
		learning,
		solo,
		scoped_passes: scoped || undefined,
		hands_on: handsOn,
		last_solo: last,
		scenarios: [...scenarios].sort(),
		gaps: gapNames,
		open_gaps: openGaps,
		bridge,
		evidence_level: evidenceLevel,
		use_as: useAs,
		support_event: toSupportRef(supportRow),
		principle: effectivePrinciple,
	};
}
