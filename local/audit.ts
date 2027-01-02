import { folded, type SqlLike, type SqlRow } from "../src/core.ts";
import { namesProject, ordinaryQuery } from "../src/lite.ts";
import type { ContextObserver } from "../src/vault-service.ts";

// Independent of the main ranking: only literal matches in the question and
// background. One long clue and a second, disjoint clue are required.
const weak = new Set([
	"怎么",
	"是否",
	"如何",
	"为什么",
	"什么",
	"知道",
	"这个",
	"可以",
	"需要",
	"使用",
	"项目",
	"用户",
	"一个",
	"the",
	"and",
	"for",
	"how",
]);
function fragments(text: string) {
	const result = new Set<string>();
	for (const [word] of text.matchAll(/[a-z][a-z0-9_+-]{2,}|[\u4e00-\u9fff]{2,}/g)) {
		if (/^[a-z]/.test(word)) result.add(word);
		else
			for (let i = 0; i < word.length - 1; i++) {
				result.add(word.slice(i, i + 2));
				if (i + 3 <= word.length) result.add(word.slice(i, i + 3));
			}
	}
	for (const word of weak) result.delete(word);
	return result;
}

function overlap(topic: string, clues: Set<string>, text: string) {
	const content = fragments(text);
	const common = [...clues].filter((key) => content.has(key));
	if (common.length < 2) return 0;
	for (const key of common) {
		if (key.length < 3) continue;
		const rest = fragments(text.replaceAll(key, " "));
		const remaining = fragments(topic.replaceAll(key, " "));
		if (common.some((other) => rest.has(other) && remaining.has(other))) return common.length;
	}
	return 0;
}

export function auditRecall(sql: SqlLike, query: SqlRow, result: SqlRow) {
	if (
		!ordinaryQuery(query, result) ||
		query.view === "full" ||
		typeof query.project !== "string" ||
		typeof query.topic !== "string"
	)
		return;
	const project = folded(query.project);
	const topic = folded(query.topic).replaceAll(project, " ").trim();
	if (!project || !topic) return;
	const requested = typeof query.domain === "string" ? folded(query.domain) : "";
	// Scope comes from recorded project events, never from a topic match.
	const domains = sql
		.exec(
			"SELECT DISTINCT domain FROM events WHERE withdrawn=0 AND target IS NOT NULL AND project=? AND domain<>'_global'",
			project,
		)
		.toArray()
		.map((row) => String(row.domain))
		.filter((d) => !requested || d === requested);
	if (domains.length !== 1) return { status: "no_unique_scope" };
	const others = sql
		.exec(
			"SELECT DISTINCT project FROM events WHERE withdrawn=0 AND project<>'' UNION SELECT json_extract(training,'$.project') AS project FROM routes WHERE training IS NOT NULL",
		)
		.toArray()
		.map((row) => String(row.project))
		.filter((other) => other !== project);
	const rows = sql
		.exec(
			"SELECT rowid AS seq,event,basis FROM events WHERE withdrawn=0 AND mode='note' AND note_kind='background' AND project='' AND domain=? ORDER BY rowid DESC LIMIT 128",
			domains[0],
		)
		.toArray();
	const clues = fragments(topic);
	let score = 0;
	let candidate: SqlRow | undefined;
	for (const row of rows) {
		const text = folded(String(row.basis));
		if (!namesProject(text, project) || others.some((p) => namesProject(text, p))) continue;
		const current = overlap(topic, clues, text.replaceAll(project, " "));
		if (!current || current < score) continue;
		candidate = current === score ? undefined : row;
		score = current;
	}
	if (!candidate) return { status: score ? "ambiguous" : "no_candidate" };
	const picked = candidate;
	const returned = (result.notes as SqlRow[]).some((row) => row.event === picked.event);
	// Only an opaque, snapshot-local row number. No query, event key or note body.
	return { status: returned ? "already_returned" : "review_only", seq: picked.seq };
}

export const observeRecall: ContextObserver = (sql, query, result) => {
	try {
		const audit = auditRecall(sql, query, result);
		if (audit) console.error(JSON.stringify({ recall: audit, view: result.view ?? "brief" }));
	} catch {
		// Never print SQL errors or let optional diagnostics block a normal read.
		console.error('{"recall":{"status":"unavailable"}}');
	}
};
