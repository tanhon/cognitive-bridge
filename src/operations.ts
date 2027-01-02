import { parseTraining } from "./project.ts";
import { encodeAttempt, type Focus } from "./learning.ts";
import {
	allowedKinds,
	BRIEF_NOTE_LIMITS,
	checkTargetMeta,
	field,
	folded,
	integer,
	isRecord,
	ReclassifyError,
	resolveTarget,
	summarize,
	type EventRow,
	type Mode,
	type NoteKind,
	type NoteWindow,
	type PendingReview,
	type ReclassifyIssue,
	type ReclassifyScope,
	type ReclassifyWindowImpact,
	type RecordReview,
	type ReviewAs,
	type ReviewFact,
	type Signal,
	type SqlLike,
	type TargetRow,
	type TargetSummary,
} from "./core.ts";

const BRIEF_FACETS = 12;
const BRIEF_GLOSS = 8;
const BRIEF_MATCHES = 8;
const BRIEF_PROJECT_GAPS = 6;
const BRIEF_FACET_GAPS = 4;

type RecordSource = "daily" | "seed";

interface RecordContext {
	source: RecordSource;
	index?: number;
	insertedNotes?: Array<ReviewFact & { index?: number; event: string }>;
	withdrawnEvents?: Set<string>;
}

const VALID_REVIEW_AS = new Set<ReviewAs>([
	"stage_goal",
	"learning_environment",
	"life_context",
	"explicit_preference",
]);

function formatLoc(index?: number, event?: string): string {
	const parts: string[] = [];
	if (index !== undefined) parts.push(`events[${index}]`);
	if (event) parts.push(`(${event})`);
	return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

function parseReview(raw: unknown): RecordReview | undefined {
	if (raw === undefined) return undefined;
	if (!isRecord(raw)) throw new Error("review must be an object with token and keep");
	const extra = Object.keys(raw).filter((k) => k !== "token" && k !== "keep");
	if (extra.length > 0) throw new Error(`review has unexpected fields: ${extra.join(", ")}`);
	const token = field(raw, "token");
	if (!isRecord(raw.keep)) throw new Error("review.keep must map event keys to review categories");
	const keep: Record<string, ReviewAs> = {};
	for (const [k, v] of Object.entries(raw.keep)) {
		if (typeof v !== "string" || !VALID_REVIEW_AS.has(v as ReviewAs)) {
			throw new Error(
				`review.keep['${k}'] must be stage_goal, learning_environment, life_context, or explicit_preference`,
			);
		}
		keep[k.trim()] = v as ReviewAs;
	}
	return { token, keep };
}

export function recordOne(
	sql: SqlLike,
	data: unknown,
	committedMax = 0,
	ctx: RecordContext = { source: "daily" },
): Record<string, unknown> {
	if (!isRecord(data)) throw new Error("each event needs an object");
	const idxLoc = formatLoc(ctx.index);
	if ("conditions" in data || "note_ref" in data)
		throw new Error("conditions 和 note_ref 必须放在 attempt 内，不能作为顶层字段。");
	if ("events" in data || "seed" in data || "review" in data) {
		throw new Error(`MIXED_EVENT_SHAPE${idxLoc}：事件项内不能嵌套 events、seed 或 review`);
	}
	if ("withdraw" in data) {
		if (Object.keys(data).some((k) => k !== "withdraw")) {
			throw new Error(`MIXED_EVENT_SHAPE${idxLoc}：withdraw 必须独立成项，新增事件放入下一项`);
		}
		const key = field(data, "withdraw");
		const row = sql.exec("SELECT withdrawn FROM events WHERE event=?", key).toArray()[0];
		if (!row) throw new Error("unknown event");
		sql.exec("UPDATE events SET withdrawn=1 WHERE event=? AND withdrawn=0", key);
		const status = row.withdrawn ? "already_withdrawn" : "withdrawn";
		if (status === "withdrawn") ctx.withdrawnEvents?.add(key);
		return { withdrawn: key, status };
	}

	const event = field(data, "event");
	const domain = folded(field(data, "domain"));
	const mode = field(data, "mode") as Mode;
	const basis = field(data, "basis");
	const scenario = folded(field(data, "scenario", true));
	const project = folded(field(data, "project", true));
	const signal = (field(data, "signal", true) || null) as Signal | null;
	const example = field(data, "example", true) || null;
	const principle = field(data, "principle", true) || null;
	const noteKind = (field(data, "note_kind", true) || null) as NoteKind | null;
	const work = field(data, "work", true) || null;
	const exposure = data.exposure;

	if (
		exposure !== undefined &&
		(typeof exposure !== "string" || !["unseen", "hinted", "shown", "unknown"].includes(exposure))
	) {
		throw new Error("exposure must be unseen, hinted, shown, or unknown");
	}
	if ((mode === "solo" || mode === "gap") && !scenario)
		throw new Error("solo/gap needs a scenario");
	if (work && !project) throw new Error("hands-on work needs a project");
	if (noteKind !== null) {
		if (mode !== "note" || (noteKind !== "preference" && noteKind !== "background")) {
			throw new Error("note_kind must be preference or background on note events");
		}
	}
	if (signal !== null && mode !== "note") {
		const expected: Record<string, string> = { touched: "ai", stated: "self", used: "ai" };
		if (mode !== expected[signal]) throw new Error("invalid mode for signal");
	}

	const attempt = encodeAttempt(data.attempt, exposure, { mode, work, project, scenario, signal });
	const old = sql
		.exec(
			"SELECT domain,target,mode,scenario,signal,basis,example,principle,note_kind,project,work,attempt FROM events WHERE event=?",
			event,
		)
		.toArray()[0] as unknown as EventRow | undefined;

	if (old) {
		const sameFacts =
			old.domain === domain &&
			old.mode === mode &&
			old.scenario === scenario &&
			old.signal === signal &&
			old.basis === basis &&
			old.example === example &&
			(old.principle ?? null) === principle &&
			(old.note_kind ?? null) === noteKind &&
			old.project === project &&
			old.work === work &&
			(old.attempt ?? null) === attempt;
		const spec = data.target;
		let sameTarget = false;
		if (old.target === null) {
			sameTarget =
				mode === "note" &&
				(spec === undefined || spec === null) &&
				data.kind == null &&
				data.frame == null;
		} else {
			const kinds = allowedKinds(mode);
			const tRow = sql
				.exec("SELECT kind,label,frame FROM targets WHERE id=?", old.target)
				.toArray()[0] as unknown as TargetRow | undefined;
			if (isRecord(spec) && "new" in spec) {
				const [reqKind, reqFrame] = checkTargetMeta(data.kind, data.frame, kinds, spec);
				sameTarget = Boolean(
					tRow &&
					folded(field(spec, "new")) === folded(tRow.label) &&
					reqKind === tRow.kind &&
					(reqFrame === null || reqFrame === tRow.frame),
				);
			} else if (
				typeof spec === "number" &&
				Number.isInteger(spec) &&
				spec === old.target &&
				tRow
			) {
				const [reqKind, reqFrame] = checkTargetMeta(data.kind ?? tRow.kind, data.frame, kinds);
				sameTarget = reqKind === tRow.kind && (reqFrame === null || reqFrame === tRow.frame);
			}
		}
		if (!(sameFacts && sameTarget)) throw new Error("event already used with different facts");
		return { status: "already_saved", event, target: old.target };
	}

	if (mode === "solo" && exposure !== "unseen") {
		throw new Error("solo requires exposure='unseen' (unexposed independent reasoning)");
	}

	const loc = formatLoc(ctx.index, event);
	let target: number | null = null;
	if (mode === "note") {
		if (noteKind === null) {
			throw new Error(
				`NOTE_KIND_REQUIRED${loc}：新增 note 必须填写 note_kind（preference 或 background）。具体知识点请改用 facet`,
			);
		}
		const forbidden: string[] = [];
		if (data.target != null) forbidden.push("target");
		if (data.kind != null) forbidden.push("kind");
		if (data.frame != null) forbidden.push("frame");
		if (scenario) forbidden.push("scenario");
		if (signal !== null) forbidden.push("signal");
		if (example !== null) forbidden.push("example");
		if (principle !== null) forbidden.push("principle");
		if (project) forbidden.push("project");
		if (work !== null) forbidden.push("work");
		if (exposure !== undefined && exposure !== null) forbidden.push("exposure");
		if (forbidden.length > 0) {
			throw new Error(
				`NOTE_FIELDS_FORBIDDEN${loc}：note 不允许携带 ${forbidden.join("、")}（note has no target）。具体概念、题目或实验请改用 facet`,
			);
		}
	} else {
		if (data.note_kind !== undefined && data.note_kind !== null) {
			throw new Error("note_kind must be preference or background on note events");
		}
		if (example !== null && isRecord(data.target) && "new" in data.target) {
			const [reqKind] = checkTargetMeta(data.kind, data.frame, allowedKinds(mode), data.target);
			if (reqKind === "facet" && folded(field(data.target, "new")) === folded(example)) {
				throw new Error(
					`INVALID_FACET_LABEL${loc}：目标名与 example 重复，请保留通用机制名并将具体题面放入 example`,
				);
			}
		}
		target = resolveTarget(
			sql,
			domain,
			data.target,
			allowedKinds(mode),
			data.kind,
			data.frame,
			committedMax,
			loc.trim(),
		);
	}
	if (
		attempt &&
		sql.exec("SELECT kind FROM targets WHERE id=?", target).toArray()[0]?.kind !== "facet"
	)
		throw new Error("attempt requires facet");
	if (!attempt && mode === "ai" && signal === "touched" && example !== null) {
		sql.exec(
			"UPDATE events SET withdrawn=1 WHERE target=? AND project=? AND mode='ai' AND signal='touched' AND attempt IS NULL AND example IS NOT NULL AND withdrawn=0",
			target,
			project,
		);
	}
	sql.exec(
		"INSERT INTO events(event,domain,target,mode,scenario,signal,basis,example,principle,note_kind,project,work,attempt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
		event,
		domain,
		target,
		mode,
		scenario,
		signal,
		basis,
		example,
		principle,
		noteKind,
		project,
		work,
		attempt,
	);
	if (mode === "note" && noteKind !== null) {
		ctx.insertedNotes?.push({ index: ctx.index, event, domain, note_kind: noteKind, basis });
	}
	return { status: "saved", event, target };
}

function normalizeSeedEntry(raw: unknown): Record<string, unknown> {
	if (!isRecord(raw)) throw new Error("each seed entry needs an object");
	if ("withdraw" in raw) throw new Error("seed import does not allow withdraw");
	if (raw.attempt !== undefined) throw new Error("seed cannot set attempt");
	if (raw.work != null || raw.scenario != null || raw.frame != null || raw.exposure != null) {
		throw new Error("seed import cannot set scenario, work, frame, or exposure");
	}
	const mode = field(raw, "mode");
	if (mode !== "self" && mode !== "note") {
		throw new Error("seed import only allows mode='self' (stated) or mode='note'");
	}
	const copy: Record<string, unknown> = { ...raw };
	if (mode === "self") {
		if (raw.signal != null && raw.signal !== "stated") {
			throw new Error("seed self entries must use signal='stated'");
		}
		copy.signal = "stated";
		if (raw.note_kind != null) throw new Error("note_kind only applies to mode='note'");
	} else {
		copy.note_kind = raw.note_kind ?? "background";
	}
	return copy;
}

function hiddenKey(window: NoteWindow, event: string): string {
	return JSON.stringify([window, event]);
}

function queryActiveNotes(
	sql: SqlLike,
	domain: string,
	kind: NoteKind,
	limit?: number,
): Array<{ event: string; basis: string }> {
	const cond =
		kind === "preference"
			? "note_kind='preference'"
			: "(note_kind IS NULL OR note_kind='background')";
	const lim = limit !== undefined ? ` LIMIT ${limit}` : "";
	return sql
		.exec(
			`SELECT event,basis FROM events WHERE mode='note' AND withdrawn=0 AND domain=? AND ${cond} ORDER BY rowid DESC${lim}`,
			domain,
		)
		.toArray()
		.map((r) => ({ event: String(r.event), basis: String(r.basis) }));
}

function maxNoteWindowLimit(domain: string, kind: NoteKind): number {
	if (domain === "_global") {
		return kind === "preference"
			? BRIEF_NOTE_LIMITS.globalOnly.preference
			: BRIEF_NOTE_LIMITS.globalOnly.background;
	}
	return BRIEF_NOTE_LIMITS.domain[kind];
}

function windowImpact(
	before: string[],
	after: string[],
	withdrawn: Set<string>,
	activeNewOrder: string[],
	limit: number,
): { wouldHide: string[]; newHidden: string[] } {
	const visibleBefore = before.slice(0, limit);
	const visibleAfter = new Set(after.slice(0, limit));
	const wouldHide = visibleBefore.filter((ev) => !withdrawn.has(ev) && !visibleAfter.has(ev));
	const seen = new Set<string>();
	const newHidden = activeNewOrder.filter((ev) => {
		if (seen.has(ev)) return false;
		seen.add(ev);
		return !visibleAfter.has(ev);
	});
	return { wouldHide, newHidden };
}

function matchesReviewKind(kind: NoteKind, as: ReviewAs | undefined): boolean {
	if (kind === "preference") return as === "explicit_preference";
	return as === "stage_goal" || as === "learning_environment" || as === "life_context";
}

export function recordWithReview(
	sql: SqlLike,
	data: Record<string, unknown>,
	pendingReviews?: Map<string, PendingReview>,
): { response: Record<string, unknown>; consumedToken?: string } {
	const { review: rawReview, ...input } = data;
	const review = parseReview(rawReview);
	const hasDataRow = sql
		.exec(
			"SELECT (EXISTS(SELECT 1 FROM events WHERE withdrawn=0 LIMIT 1) OR EXISTS(SELECT 1 FROM routes LIMIT 1)) AS has_data",
		)
		.toArray()[0];
	const vaultWasEmpty = Number(hasDataRow?.has_data ?? 0) === 0;
	const committedMax = Number(
		sql.exec("SELECT COALESCE(MAX(id), 0) AS m FROM targets").toArray()[0].m ?? 0,
	);

	let source: RecordSource = "daily";
	let isBatch = false;
	let entries: unknown[];

	if ("seed" in input) {
		if ("events" in input) throw new Error("cannot combine seed and events in one call");
		if (Object.keys(input).some((k) => k !== "seed")) {
			throw new Error("MIXED_EVENT_SHAPE：seed 请求不能混入顶层单条事件字段");
		}
		if (!Array.isArray(input.seed) || input.seed.length === 0)
			throw new Error("seed needs a nonempty list");
		source = "seed";
		isBatch = true;
		entries = input.seed.map((entry) => normalizeSeedEntry(entry));
	} else if ("events" in input) {
		if (Object.keys(input).some((k) => k !== "events")) {
			throw new Error("MIXED_EVENT_SHAPE：events 批量请求不能混入顶层单条事件字段");
		}
		if (!Array.isArray(input.events) || input.events.length === 0)
			throw new Error("events needs a nonempty list");
		isBatch = true;
		entries = input.events;
	} else {
		entries = [input];
	}

	const exemptReview = source === "seed" && vaultWasEmpty;
	const beforeMap = new Map<string, Array<{ event: string; basis: string }>>();
	if (!exemptReview) {
		for (const item of entries) {
			if (!isRecord(item) || "withdraw" in item || item.mode !== "note") continue;
			const rawDom = typeof item.domain === "string" ? item.domain.trim() : "";
			if (!rawDom) continue;
			const dom = folded(rawDom);
			const nk: NoteKind = item.note_kind === "preference" ? "preference" : "background";
			const sKey = `${dom}\0${nk}`;
			if (!beforeMap.has(sKey)) {
				beforeMap.set(sKey, queryActiveNotes(sql, dom, nk, maxNoteWindowLimit(dom, nk)));
			}
		}
	}

	const insertedNotes: Array<ReviewFact & { index?: number; event: string }> = [];
	const withdrawnEvents = new Set<string>();
	const receipts = entries.map((entry, idx) =>
		recordOne(sql, entry, committedMax, {
			source,
			index: isBatch ? idx : undefined,
			insertedNotes,
			withdrawnEvents,
		}),
	);

	const response: Record<string, unknown> =
		source === "seed" ? { status: "seeded", receipts } : isBatch ? { receipts } : receipts[0];

	if (exemptReview) {
		return {
			response,
			consumedToken: review && pendingReviews?.has(review.token) ? review.token : undefined,
		};
	}

	const activeInserted = insertedNotes.filter((n) => !withdrawnEvents.has(n.event));
	if (activeInserted.length === 0) {
		return {
			response,
			consumedToken: review && pendingReviews?.has(review.token) ? review.token : undefined,
		};
	}

	const grouped = new Map<string, Array<ReviewFact & { index?: number; event: string }>>();
	for (const n of activeInserted) {
		const sKey = `${n.domain}\0${n.note_kind}`;
		let list = grouped.get(sKey);
		if (!list) {
			list = [];
			grouped.set(sKey, list);
		}
		list.push(n);
	}

	const actualHidden = new Set<string>();
	const evictingScopes = new Set<string>();
	const scopes: ReclassifyScope[] = [];

	for (const [sKey, groupNotes] of grouped) {
		const { domain, note_kind } = groupNotes[0];
		const beforeRows = beforeMap.get(sKey) ?? [];
		const beforeIds = beforeRows.map((r) => r.event);
		const afterIds = queryActiveNotes(
			sql,
			domain,
			note_kind,
			maxNoteWindowLimit(domain, note_kind),
		).map((r) => r.event);
		const newIds = groupNotes.map((n) => n.event);

		if (domain === "_global" && note_kind === "background") {
			const winImpacts: ReclassifyWindowImpact[] = [];
			let hasEviction = false;
			for (const w of [
				{
					window: "global_with_domain" as const,
					limit: BRIEF_NOTE_LIMITS.globalWithDomain.background,
				},
				{ window: "global_only" as const, limit: BRIEF_NOTE_LIMITS.globalOnly.background },
			]) {
				const imp = windowImpact(beforeIds, afterIds, withdrawnEvents, newIds, w.limit);
				if (imp.wouldHide.length > 0 || imp.newHidden.length > 0) hasEviction = true;
				for (const ev of [...imp.wouldHide, ...imp.newHidden]) {
					actualHidden.add(hiddenKey(w.window, ev));
				}
				winImpacts.push({
					window: w.window,
					limit: w.limit,
					would_hide: imp.wouldHide,
					new_hidden: imp.newHidden,
				});
			}
			if (hasEviction) evictingScopes.add(sKey);
			scopes.push({ domain, note_kind, active_notes: beforeRows, windows: winImpacts });
		} else {
			const winName: NoteWindow = domain === "_global" ? "global_only" : "domain";
			const limit =
				domain === "_global"
					? BRIEF_NOTE_LIMITS.globalOnly.preference
					: BRIEF_NOTE_LIMITS.domain[note_kind];
			const imp = windowImpact(beforeIds, afterIds, withdrawnEvents, newIds, limit);
			if (imp.wouldHide.length > 0 || imp.newHidden.length > 0) {
				evictingScopes.add(sKey);
				for (const ev of [...imp.wouldHide, ...imp.newHidden]) {
					actualHidden.add(hiddenKey(winName, ev));
				}
			}
			if (note_kind === "background" || evictingScopes.has(sKey)) {
				scopes.push({
					domain,
					note_kind,
					limit,
					active_notes: beforeRows,
					would_hide: imp.wouldHide,
					new_hidden: imp.newHidden,
				});
			}
		}
	}

	const requiredNotes: Array<ReviewFact & { index?: number; event: string }> = [];
	const issues: ReclassifyIssue[] = [];
	const notesMap = new Map<string, ReviewFact>();

	for (const n of activeInserted) {
		const sKey = `${n.domain}\0${n.note_kind}`;
		if (n.note_kind === "background" || evictingScopes.has(sKey)) {
			requiredNotes.push(n);
			notesMap.set(n.event, { domain: n.domain, note_kind: n.note_kind, basis: n.basis });
			issues.push({
				...(n.index !== undefined ? { index: n.index } : {}),
				event: n.event,
				domain: n.domain,
				code: n.note_kind === "background" ? "BACKGROUND_REVIEW_REQUIRED" : "BRIEF_WOULD_HIDE",
				basis: n.basis,
			});
		}
	}

	if (requiredNotes.length === 0 && actualHidden.size === 0) {
		return {
			response,
			consumedToken: review && pendingReviews?.has(review.token) ? review.token : undefined,
		};
	}

	const now = Date.now();
	const pending = review ? pendingReviews?.get(review.token) : undefined;
	let approved = Boolean(review && pending && pending.expiresAt > now);
	if (approved && review && pending) {
		for (const n of requiredNotes) {
			const orig = pending.notes.get(n.event);
			if (
				!orig ||
				orig.domain !== n.domain ||
				orig.note_kind !== n.note_kind ||
				orig.basis !== n.basis ||
				!matchesReviewKind(n.note_kind, review.keep[n.event])
			) {
				approved = false;
				break;
			}
		}
		if (approved) {
			for (const h of actualHidden) {
				if (!pending.disclosedHidden.has(h)) {
					approved = false;
					break;
				}
			}
		}
	}

	if (!approved) {
		const hasBg = requiredNotes.some((n) => n.note_kind === "background");
		const hasPref = requiredNotes.some((n) => n.note_kind === "preference");
		const parts: string[] = [];
		if (hasBg) {
			parts.push(
				"具体概念、机制、题目、实验观察和可复用判断方法改为通用名 facet，首次接触用 ai+touched，删除 note_kind，题面放 example。确属背景时在 review.keep 中按事件键填写 stage_goal、learning_environment 或 life_context。",
			);
		}
		if (hasPref) {
			parts.push(
				"新增偏好将使旧偏好退出 brief：若与 active_notes 重复或需更新，请拆为两项先 withdraw 旧键再用新键新增；确需独立保留则在 review.keep 填写 explicit_preference。",
			);
		}
		if (actualHidden.size > 0) {
			parts.push("回传凭证即确认已提示的隐藏影响，不要为腾位撤回无关记录。");
		}
		throw new ReclassifyError({
			issues,
			scopes,
			notes: notesMap,
			disclosedHidden: actualHidden,
			guidance: parts.join(""),
		});
	}

	return { response, consumedToken: review!.token };
}

export function recordInput(sql: SqlLike, data: Record<string, unknown>): Record<string, unknown> {
	return recordWithReview(sql, data).response;
}

export function showRoute(
	sql: SqlLike,
	name: string,
	focus: Focus = {},
	includeRevision = false,
): Record<string, unknown> {
	const row = sql.exec("SELECT * FROM routes WHERE name=?", name).toArray()[0];
	if (!row) throw new Error("unknown route");
	const stepIds = JSON.parse(String(row.steps)) as number[];
	const training = parseTraining(
		typeof row.training === "string" ? JSON.parse(row.training) : undefined,
		stepIds.length,
	);
	if (training && focus.project && focus.project !== training.project)
		throw new Error("route outside project");
	const stepIndex = stepIds.indexOf(Number(row.current));
	const unit = training?.units[stepIndex];
	const steps = stepIds.map((item, index) => {
		const target = sql.exec("SELECT id,label,frame FROM targets WHERE id=?", item).toArray()[0];
		const evts = sql
			.exec("SELECT rowid AS seq,* FROM events WHERE target=? AND withdrawn=0 ORDER BY rowid", item)
			.toArray() as unknown as EventRow[];
		const spec = training?.units[index];
		const active = item === Number(row.current);
		const stepFocus = spec
			? {
					...focus,
					project: training?.project,
					ability: (active ? focus.ability : undefined) ?? spec.ability,
					goal: (active ? focus.goal : undefined) ?? spec.goal,
				}
			: focus;
		const s = summarize(evts, stepFocus);
		return {
			...target,
			unit: spec,
			bridge: s.bridge,
			learning: s.learning,
			solo: s.solo,
			hands_on: s.hands_on,
			gaps: s.gaps,
			last_solo: s.last_solo,
			current: item === Number(row.current),
		};
	});
	return {
		name: row.name,
		...(includeRevision ? { revision: row.revision } : {}),
		domain: row.domain,
		goal: row.goal,
		project: training?.project,
		pace: training?.pace,
		unit,
		next_unit: training?.units[stepIndex + 1],
		current: Number(row.current),
		steps,
	};
}

export function routeOp(sql: SqlLike, data: Record<string, unknown>): Record<string, unknown> {
	const name = field(data, "name");
	// VaultService runs the check and write in a single transaction (BEGIN IMMEDIATE
	// locally). Check before resolveTarget so a losing writer leaves no new targets.
	if ("expected_revision" in data) {
		const expected = integer(data.expected_revision);
		const row = sql.exec("SELECT revision,current FROM routes WHERE name=?", name).toArray()[0];
		const revision = row?.revision ?? 0;
		if (expected !== revision)
			return {
				status: "conflict",
				name,
				revision,
				current: row?.current ?? null,
				instruction: "进度已变化。先按名称重读路线，核对后再决定是否推进。",
			};
	}
	if ("steps" in data) {
		const domain = folded(field(data, "domain"));
		if (!Array.isArray(data.steps) || data.steps.length === 0)
			throw new Error("route needs ordered steps");
		const committedMax = Number(
			sql.exec("SELECT COALESCE(MAX(id), 0) AS m FROM targets").toArray()[0].m ?? 0,
		);
		const training = parseTraining(data.training, data.steps.length);
		if (
			!training &&
			sql.exec("SELECT 1 FROM routes WHERE name=? AND training IS NOT NULL", name).toArray().length
		)
			throw new Error("include training when replacing project route steps");
		const steps = data.steps.map((spec) =>
			resolveTarget(sql, domain, spec, ["facet"], null, null, committedMax),
		);
		const current = integer(data.current ?? steps[0]);
		if (steps.length !== new Set(steps).size || !steps.includes(current)) {
			throw new Error("steps must be unique and contain current");
		}
		sql.exec(
			`INSERT INTO routes(name,domain,goal,steps,current,training) VALUES(?,?,?,?,?,?)
			 ON CONFLICT(name) DO UPDATE SET domain=excluded.domain,goal=excluded.goal,steps=excluded.steps,
			 current=excluded.current,training=excluded.training,revision=routes.revision+1
			 WHERE routes.domain IS NOT excluded.domain OR routes.goal IS NOT excluded.goal OR routes.steps IS NOT excluded.steps
			 OR routes.current IS NOT excluded.current OR routes.training IS NOT excluded.training`,
			name,
			domain,
			field(data, "goal", true),
			JSON.stringify(steps),
			current,
			training ? JSON.stringify(training) : null,
		);
	} else if ("current" in data || "goal" in data || "training" in data) {
		const plan = sql
			.exec("SELECT steps,current,goal,training FROM routes WHERE name=?", name)
			.toArray()[0];
		if (!plan) throw new Error("unknown route");
		const current = integer(data.current ?? plan.current);
		const stepIds = JSON.parse(String(plan.steps)) as number[];
		if (!stepIds.includes(current)) throw new Error("current must be a route step");
		let encoded = plan.training;
		if ("training" in data) {
			const training = parseTraining(data.training, stepIds.length);
			if (!training) throw new Error("training required");
			encoded = JSON.stringify(training);
		}
		const goal = "goal" in data ? field(data, "goal", true) : String(plan.goal);
		sql.exec(
			`UPDATE routes SET current=?,goal=?,training=?,revision=revision+1
			 WHERE name=? AND (current IS NOT ? OR goal IS NOT ? OR training IS NOT ?)`,
			current,
			goal,
			encoded,
			name,
			current,
			goal,
			encoded,
		);
	}
	return showRoute(sql, name, {}, true);
}

export { BRIEF_FACETS, BRIEF_GLOSS, BRIEF_MATCHES, BRIEF_PROJECT_GAPS, BRIEF_FACET_GAPS };
export type { TargetSummary };
