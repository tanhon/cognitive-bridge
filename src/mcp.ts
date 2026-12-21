import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { exports as workerExports } from "cloudflare:workers";
import { createCognitiveServer } from "./mcp-server.ts";
import type { KnowledgeVault } from "./vault.ts";

export interface AppEnv {
	OAUTH_KV: KVNamespace;
	ADMIN_PASSWORD: string;
	API_TOKEN: string;
}

function getVault(): DurableObjectStub<KnowledgeVault> {
	const props = getMcpAuthContext()?.props as { userId?: string } | undefined;
	const userId =
		typeof props?.userId === "string" && props.userId.trim() ? props.userId.trim() : "owner";
	return workerExports.KnowledgeVault.getByName(userId);
}

const mcpHandlers = new Map<string, ReturnType<typeof createMcpHandler>>();

export function mcpHandler(
	request: Request,
	env: AppEnv,
	ctx: ExecutionContext,
): Promise<Response> {
	const origin = new URL(request.url).origin;
	let handler = mcpHandlers.get(origin);
	if (!handler) {
		const seedPromptUrl = `${origin}/seed-prompt`;
		handler = createMcpHandler(() => createCognitiveServer(getVault, seedPromptUrl));
		mcpHandlers.set(origin, handler);
	}
	return handler(request, env, ctx);
}
