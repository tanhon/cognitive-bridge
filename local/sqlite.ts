import { mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { PendingReview, ReviewFact, SqlCursor, SqlLike, SqlRow } from "../src/core.ts";
import {
	MAX_PENDING_REVIEWS,
	REVIEW_TTL_MS,
	VaultService,
	type ContextObserver,
	type ReviewStore,
} from "../src/vault-service.ts";

export const DEFAULT_DB_RELATIVE = ".cognitive-bridge/knowledge.db";

export function resolveDbPath(explicitPath?: string): string {
	const raw = (explicitPath || process.env.COGNITIVE_BRIDGE_DB || "").trim();
	if (!raw) return resolve(homedir(), ".cognitive-bridge", "knowledge.db");
	if (raw === ":memory:") return ":memory:";
	if (raw === "~") return homedir();
	if (raw.startsWith("~/") || raw.startsWith("~\\")) {
		return resolve(homedir(), raw.slice(2));
	}
	return resolve(raw);
}

interface SerializedReview {
	notes: Array<[string, ReviewFact]>;
	disclosedHidden: string[];
}

class SqliteReviewStore implements ReviewStore {
	private readonly db: DatabaseSync;

	constructor(db: DatabaseSync) {
		this.db = db;
		this.db.exec(`CREATE TABLE IF NOT EXISTS _cb_pending_reviews (
			token TEXT PRIMARY KEY NOT NULL,
			expires_at INTEGER NOT NULL,
			payload TEXT NOT NULL
		)`);
	}

	prune(now: number): void {
		this.db.prepare("DELETE FROM _cb_pending_reviews WHERE expires_at <= ?").run(now);
	}

	snapshot(): Map<string, PendingReview> {
		const rows = this.db
			.prepare("SELECT token, expires_at, payload FROM _cb_pending_reviews ORDER BY expires_at ASC")
			.all() as Array<{ token: string; expires_at: number; payload: string }>;
		const map = new Map<string, PendingReview>();
		for (const row of rows) {
			try {
				const parsed = JSON.parse(row.payload) as SerializedReview;
				map.set(row.token, {
					expiresAt: Number(row.expires_at),
					notes: new Map(parsed.notes ?? []),
					disclosedHidden: new Set(parsed.disclosedHidden ?? []),
				});
			} catch {
				this.db.prepare("DELETE FROM _cb_pending_reviews WHERE token = ?").run(row.token);
			}
		}
		return map;
	}

	issue(notes: PendingReview["notes"], disclosedHidden: Set<string>, now: number): string {
		this.prune(now);
		const existing = this.db
			.prepare("SELECT token FROM _cb_pending_reviews ORDER BY expires_at ASC")
			.all() as Array<{ token: string }>;
		const overflow = existing.length - MAX_PENDING_REVIEWS + 1;
		for (let i = 0; i < overflow; i += 1) {
			this.db.prepare("DELETE FROM _cb_pending_reviews WHERE token = ?").run(existing[i].token);
		}
		const token = crypto.randomUUID();
		const payload: SerializedReview = {
			notes: Array.from(notes.entries()),
			disclosedHidden: Array.from(disclosedHidden),
		};
		this.db
			.prepare("INSERT INTO _cb_pending_reviews (token, expires_at, payload) VALUES (?, ?, ?)")
			.run(token, now + REVIEW_TTL_MS, JSON.stringify(payload));
		return token;
	}

	consume(token: string): void {
		this.db.prepare("DELETE FROM _cb_pending_reviews WHERE token = ?").run(token);
	}
}

export interface LocalVaultHandle {
	dbPath: string;
	service: VaultService;
	stats(): {
		db_path: string;
		size_bytes: number | null;
		targets: number;
		events_active: number;
		events_total: number;
		routes: number;
		domains: string[];
	};
	close(): void;
}

export function sqliteAdapter(db: DatabaseSync): SqlLike {
	return {
		exec(query: string, ...bindings: unknown[]): SqlCursor {
			const stmt = db.prepare(query);
			const params = bindings.map((v) => (v === undefined ? null : v)) as SQLInputValue[];
			const rows = stmt.all(...params).map((row) => ({ ...(row as SqlRow) }));
			return {
				toArray(): SqlRow[] {
					return rows;
				},
			};
		},
	};
}

export function openLocalVault(
	explicitPath?: string,
	observeContext?: ContextObserver,
): LocalVaultHandle {
	const dbPath = resolveDbPath(explicitPath);
	if (dbPath !== ":memory:") {
		mkdirSync(dirname(dbPath), { recursive: true });
	}
	const db = new DatabaseSync(dbPath);
	db.exec("PRAGMA foreign_keys = ON;");
	if (dbPath !== ":memory:") {
		db.exec("PRAGMA journal_mode = WAL;");
	}
	db.exec("PRAGMA busy_timeout = 5000;");

	const sql = sqliteAdapter(db);

	let txDepth = 0;
	const transactionSync = <T>(fn: () => T): T => {
		const savepoint = txDepth > 0 ? `cb_sp_${txDepth}` : null;
		db.exec(savepoint ? `SAVEPOINT ${savepoint}` : "BEGIN IMMEDIATE");
		txDepth += 1;
		try {
			const result = fn();
			db.exec(savepoint ? `RELEASE SAVEPOINT ${savepoint}` : "COMMIT");
			return result;
		} catch (err) {
			try {
				db.exec(savepoint ? `ROLLBACK TO SAVEPOINT ${savepoint}` : "ROLLBACK");
				if (savepoint) db.exec(`RELEASE SAVEPOINT ${savepoint}`);
			} catch {
				// Ignore secondary rollback errors
			}
			throw err;
		} finally {
			txDepth -= 1;
		}
	};

	const reviewStore = new SqliteReviewStore(db);
	const service = new VaultService({ sql, transactionSync, reviewStore, observeContext });

	return {
		dbPath,
		service,
		stats() {
			const count = (q: string): number =>
				Number((db.prepare(q).get() as { n?: number } | undefined)?.n ?? 0);
			const domains = (
				db
					.prepare(
						"SELECT DISTINCT domain FROM events WHERE withdrawn=0 AND domain <> '_global' ORDER BY domain",
					)
					.all() as Array<{ domain: string }>
			).map((r) => r.domain);
			let sizeBytes: number | null = null;
			if (dbPath !== ":memory:") {
				try {
					sizeBytes = statSync(dbPath).size;
				} catch {
					sizeBytes = null;
				}
			}
			return {
				db_path: dbPath,
				size_bytes: sizeBytes,
				targets: count("SELECT COUNT(*) AS n FROM targets"),
				events_active: count("SELECT COUNT(*) AS n FROM events WHERE withdrawn=0"),
				events_total: count("SELECT COUNT(*) AS n FROM events"),
				routes: count("SELECT COUNT(*) AS n FROM routes"),
				domains,
			};
		},
		close() {
			db.close();
		},
	};
}
