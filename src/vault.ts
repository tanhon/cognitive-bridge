import { DurableObject } from "cloudflare:workers";
import { VaultService } from "./vault-service.ts";

export class KnowledgeVault extends DurableObject<Env> {
	private readonly service: VaultService;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.service = new VaultService({
			sql: this.ctx.storage.sql,
			transactionSync: (fn) => this.ctx.storage.transactionSync(fn),
			autoInit: false,
		});
		void ctx.blockConcurrencyWhile(async () => {
			this.service.init();
		});
	}

	async context(payloadJson: string): Promise<string> {
		return this.service.context(payloadJson);
	}

	async record(payloadJson: string): Promise<string> {
		return this.service.record(payloadJson);
	}

	async route(payloadJson: string): Promise<string> {
		return this.service.route(payloadJson);
	}

	async exportData(): Promise<string> {
		return this.service.exportData();
	}

	async importData(payloadJson: string): Promise<string> {
		return this.service.importData(payloadJson);
	}
}
