import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { DefaultHandler, timingSafeEqual, type AuthEnv } from "./auth.ts";
import { mcpHandler, type AppEnv } from "./mcp.ts";

export { KnowledgeVault } from "./vault.ts";

const providers = new Map<string, OAuthProvider<AppEnv>>();

function getProvider(origin: string): OAuthProvider<AppEnv> {
	let provider = providers.get(origin);
	if (!provider) {
		provider = new OAuthProvider<AppEnv>({
			authorizeEndpoint: "/authorize",
			tokenEndpoint: "/oauth/token",
			clientRegistrationEndpoint: "/oauth/register",
			apiRoute: "/mcp",
			apiHandler: {
				fetch(request: Request, env: AppEnv, ctx: ExecutionContext) {
					return mcpHandler(request, env, ctx);
				},
			},
			defaultHandler: DefaultHandler as unknown as ExportedHandler<AppEnv>,
			scopesSupported: ["mcp:read", "mcp:write", "offline_access"],
			resourceMetadata: {
				resource: `${origin}/mcp`,
				authorization_servers: [origin],
			},
			clientIdMetadataDocumentEnabled: true,
			async resolveExternalToken({ token, env }) {
				if (env.API_TOKEN && (await timingSafeEqual(token, env.API_TOKEN))) {
					return { props: { userId: "owner" }, audience: `${origin}/mcp` };
				}
				return null;
			},
		});
		providers.set(origin, provider);
	}
	return provider;
}

export default {
	fetch(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
		const origin = new URL(request.url).origin;
		return getProvider(origin).fetch(request, env, ctx);
	},
} satisfies ExportedHandler<AppEnv>;
