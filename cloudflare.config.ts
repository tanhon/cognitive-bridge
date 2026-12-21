import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "cognitive-bridge-mcp",
		compatibilityDate: "2026-12-07",
		compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
		entrypoint,
		env: {
			OAUTH_KV: bindings.kv(),
			ADMIN_PASSWORD: bindings.secret(),
			API_TOKEN: bindings.secret(),
		},
		exports: {
			KnowledgeVault: exports.durableObject({ storage: "sqlite" }),
		},
	},
});
