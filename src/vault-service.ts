import {
	ChooseError,
	initializeSchema,
	ReclassifyError,
	type PendingReview,
	type SqlLike,
} from "./core.ts";
import { contextOp, exportSnapshot, importSnapshot } from "./context.ts";
import { recordWithReview, routeOp } from "./operations.ts";

export const REVIEW_TTL_MS = 5 * 60 * 1000;
export const MAX_PENDING_REVIEWS = 32;

export interface VaultLike {
	context(payloadJson: string): string | Promise<string>;
	record(payloadJson: string): string | Promise<string>;
	route(payloadJson: string): string | Promise<string>;
	exportData(): string | Promise<string>;
	importData(payloadJson: string): string | Promise<string>;
}

export interface ReviewStore {
	prune(now: number): void;
	snapshot(): Map<string, PendingReview>;
	issue(notes: PendingReview["notes"], disclosedHidden: Set<string>, now: number): string;
	consume(token: string): void;
}

export class MemoryReviewStore implements ReviewStore {
	private readonly items = new Map<string, PendingReview>();

	prune(now: number): void {
		for (const [token, item] of this.items) {
			if (item.expiresAt <= now) this.items.delete(token);
		}
	}

	snapshot(): Map<string, PendingReview> {
		return this.items;
	}

	issue(notes: PendingReview["notes"], disclosedHidden: Set<string>, now: number): string {
		this.prune(now);
		while (this.items.size >= MAX_PENDING_REVIEWS) {
			const oldest = this.items.keys().next().value;
			if (oldest === undefined) break;
			this.items.delete(oldest);
		}
		const token = crypto.randomUUID();
		this.items.set(token, {
			expiresAt: now + REVIEW_TTL_MS,
			notes,
			disclosedHidden,
		});
		return token;
	}

	consume(token: string): void {
		this.items.delete(token);
	}
}

export type ContextObserver = (
	sql: SqlLike,
	query: Record<string, unknown>,
	result: Record<string, unknown>,
) => void;

export class VaultService implements VaultLike {
	private readonly observeContext?: ContextObserver;
	private readonly sql: SqlLike;
	private readonly transactionSync: <T>(fn: () => T) => T;
	private readonly reviewStore: ReviewStore;

	constructor(options: {
		sql: SqlLike;
		transactionSync: <T>(fn: () => T) => T;
		reviewStore?: ReviewStore;
		observeContext?: ContextObserver;
		autoInit?: boolean;
	}) {
		this.observeContext = options.observeContext;
		this.sql = options.sql;
		this.transactionSync = options.transactionSync;
		this.reviewStore = options.reviewStore ?? new MemoryReviewStore();
		if (options.autoInit !== false) {
			this.init();
		}
	}

	init(): void {
		initializeSchema(this.sql);
	}

	context(payloadJson: string): string {
		const data = JSON.parse(payloadJson) as Record<string, unknown>;
		return this.transactionSync(() => {
			const result = contextOp(this.sql, data);
			const body = JSON.stringify(result);
			// Inspect the same snapshot as the query. Diagnostics cannot change the response.
			this.observeContext?.(this.sql, data, result);
			return body;
		});
	}

	record(payloadJson: string): string {
		const data = JSON.parse(payloadJson) as Record<string, unknown>;
		const now = Date.now();
		this.reviewStore.prune(now);
		const pendingReviews = this.reviewStore.snapshot();
		try {
			const { response, consumedToken } = this.transactionSync(() =>
				recordWithReview(this.sql, data, pendingReviews),
			);
			if (consumedToken) this.reviewStore.consume(consumedToken);
			return JSON.stringify(response);
		} catch (err) {
			if (err instanceof ChooseError) {
				return JSON.stringify({ status: "choose", candidates: err.candidates });
			}
			if (err instanceof ReclassifyError) {
				const reviewToken = this.reviewStore.issue(err.notes, err.disclosedHidden, Date.now());
				return JSON.stringify({
					status: "reclassify",
					saved: false,
					retry: "本批已回滚。纠正误分类后完整重提原批次，保留其余事件和原事件键。",
					issues: err.issues,
					scopes: err.scopes,
					guidance: err.guidance,
					review_token: reviewToken,
				});
			}
			throw err;
		}
	}

	route(payloadJson: string): string {
		const data = JSON.parse(payloadJson) as Record<string, unknown>;
		try {
			return JSON.stringify(this.transactionSync(() => routeOp(this.sql, data)));
		} catch (err) {
			if (err instanceof ChooseError) {
				return JSON.stringify({ status: "choose", candidates: err.candidates });
			}
			throw err;
		}
	}

	exportData(): string {
		return JSON.stringify(this.transactionSync(() => exportSnapshot(this.sql)));
	}

	importData(payloadJson: string): string {
		const snap = JSON.parse(payloadJson) as Record<string, unknown>;
		return JSON.stringify(this.transactionSync(() => importSnapshot(this.sql, snap)));
	}
}
