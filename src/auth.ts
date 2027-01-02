import { z } from "zod";
import { turnSchema, givenSchema, trainingSchema, teachingSchema } from "./project.ts";
import { abilitySchema, goalSchema, attemptSchema } from "./learning.ts";
import { AuthorizationError, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { exports as workerExports } from "cloudflare:workers";
import {
	EXPOSURE_DESCRIPTION,
	guideFor,
	normalizeTask,
	RELEASE_VERSION,
	TASKS,
	PROJECT_DESCRIPTION,
	RECORD_DESCRIPTION,
	SEED_PROMPT_TEMPLATE,
	TASK_DESCRIPTION,
	VIEWS,
	viewDescription,
} from "./guide.ts";
import type { AppEnv } from "./mcp.ts";

export interface AuthEnv extends AppEnv {
	OAUTH_PROVIDER: OAuthHelpers;
}

export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
	const enc = new TextEncoder();
	const [ha, hb] = await Promise.all([
		crypto.subtle.digest("SHA-256", enc.encode(a)),
		crypto.subtle.digest("SHA-256", enc.encode(b)),
	]);
	return crypto.subtle.timingSafeEqual(ha, hb);
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function renderConsentPage(
	details: { clientName: string; redirectHost: string; scope: string[] },
	handle: string,
	errorMsg?: string,
): string {
	const scopes = details.scope.length ? details.scope.join(", ") : "mcp:read, mcp:write";
	const errHtml = errorMsg
		? `<p style="color:#c62828;font-weight:600">${escapeHtml(errorMsg)}</p>`
		: "";
	return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>授权 Cognitive Bridge MCP</title>
<style>body{font-family:system-ui,sans-serif;max-width:440px;margin:48px auto;padding:24px;color:#1f2937}
.card{border:1px solid #d1d5db;border-radius:12px;padding:24px}label{display:block;margin:14px 0 6px;font-weight:600}
input[type=password]{width:100%;padding:10px;border:1px solid #9ca3af;border-radius:8px;box-sizing:border-box}
.row{display:flex;gap:10px;margin-top:18px}button{flex:1;padding:10px;border:none;border-radius:8px;cursor:pointer;font-size:15px}
.ok{background:#111827;color:#fff}.no{background:#e5e7eb;color:#111827}</style></head><body><div class="card">
<h2>授权连接 Cognitive Bridge</h2>
<p>客户端：<strong>${escapeHtml(details.clientName)}</strong><br>回调主机：<code>${escapeHtml(details.redirectHost)}</code><br>权限：<code>${escapeHtml(scopes)}</code></p>
${errHtml}
<form method="POST" action="/authorize">
<input type="hidden" name="handle" value="${escapeHtml(handle)}">
<label for="pass">个人管理口令</label>
<input id="pass" name="password" type="password" autocomplete="current-password" required autofocus>
<div class="row">
<button class="ok" type="submit" name="decision" value="approve">允许连接</button>
<button class="no" type="submit" name="decision" value="deny" formnovalidate>拒绝</button>
</div></form></div></body></html>`;
}

function openApiSpec(origin: string) {
	return {
		openapi: "3.1.0",
		info: {
			title: "Cognitive Bridge API",
			version: RELEASE_VERSION,
			description:
				"个人通用认知档案接口：支持双轨触发、topic/project/task 跨域检索、exposure 严格 solo 门禁与冷启动 seed 导入。",
		},
		servers: [{ url: origin }],
		components: {
			securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
			schemas: {
				Attempt: z.toJSONSchema(attemptSchema, { target: "draft-2020-12" }),
				ContextRequest: {
					type: "object",
					properties: {
						ability: { type: "string", enum: abilitySchema.options },
						turn: {
							type: "string",
							enum: turnSchema.options,
							description: "项目带练时的本轮动作，默认 start。",
						},
						teaching: z.toJSONSchema(teachingSchema, { target: "draft-2020-12" }),
						given_level: z.toJSONSchema(givenSchema, { target: "draft-2020-12" }),
						compare: { type: "boolean", description: "对照同一能力最近两次表现，review 自动开启" },
						goal: { type: "string", enum: goalSchema.options },
						topic: {
							type: "string",
							description: "本轮问题短线索，召回 topic_matches 与相关跨域 anchor_pool",
						},
						task: {
							type: "string",
							enum: TASKS,
							description: TASK_DESCRIPTION,
						},
						domain: { type: "string", description: "领域名，优先复用 known_domains" },
						project: { type: "string", description: PROJECT_DESCRIPTION },
						view: { type: "string", enum: VIEWS, description: viewDescription() },
						catalog: { type: "boolean", description: "跨域查看 anchors 与分级 familiar" },
						find: { type: "string", description: "忘词或找旧例短线索" },
						detail: { type: "integer", minimum: 0, description: "按目标 ID 查看近期事件" },
						terms: { type: "array", items: { type: "string" }, description: "本轮拟用术语数组" },
						route: { type: "string", description: "学习路线名" },
					},
					additionalProperties: true,
				},
				TargetSpec: {
					oneOf: [
						{ type: "integer", minimum: 0 },
						{
							type: "object",
							required: ["new"],
							properties: {
								new: {
									type: "string",
									description:
										"facet 填可跨题复用的概念或能力名，保留专业术语，具体题面放 example；term 填术语原名",
								},
								kind: { type: "string", enum: ["facet", "term"] },
								frame: { type: "string", enum: ["slice", "chain", "boundary"] },
								distinct_from: {
									type: "array",
									items: { oneOf: [{ type: "integer", minimum: 0 }, { type: "string" }] },
								},
							},
							additionalProperties: false,
						},
					],
				},
				RecordEvent: {
					type: "object",
					properties: {
						withdraw: { type: "string", description: "撤回已有事件，单独成项" },
						event: { type: "string", description: "唯一事件键，重提原批次时沿用原键" },
						domain: { type: "string", description: "所属领域，跨领域通用填 _global" },
						target: { $ref: "#/components/schemas/TargetSpec" },
						mode: {
							type: "string",
							enum: ["solo", "hint", "echo", "self", "ai", "gap", "gloss_on", "gloss_off", "note"],
						},
						scenario: {
							type: "string",
							description: "决定判断或解法的情境，仅换数字或改述沿用原名",
						},
						signal: { type: "string", enum: ["touched", "stated", "used"] },
						basis: { type: "string", description: "实际证据；note 在此写完整偏好或背景" },
						example: { type: "string", description: "具体题面、人物、物品、参数或实验实例" },
						principle: { type: "string", description: "绑定目标的一句话可迁移原则" },
						note_kind: {
							type: ["string", "null"],
							enum: ["preference", "background", null],
							description:
								"日常新增 note 必填（preference 长期偏好；background 阶段目标/学习环境/生活背景）",
						},
						attempt: { $ref: "#/components/schemas/Attempt" },
						exposure: {
							type: "string",
							enum: ["unseen", "hinted", "shown", "unknown"],
							description: EXPOSURE_DESCRIPTION,
						},
						project: { type: "string", description: PROJECT_DESCRIPTION },
						work: {
							type: "string",
							description: "本人实际完成的操作及观察结果。口述、推理或仅有成品时省略。",
						},
						kind: { type: "string", enum: ["facet", "term"] },
						frame: { type: "string", enum: ["slice", "chain", "boundary"] },
					},
					additionalProperties: false,
				},
				SeedEntry: {
					type: "object",
					required: ["event", "domain", "mode", "basis"],
					properties: {
						event: { type: "string" },
						domain: { type: "string" },
						mode: { type: "string", enum: ["self", "note"] },
						signal: { type: "string", enum: ["stated"] },
						target: { $ref: "#/components/schemas/TargetSpec" },
						basis: { type: "string" },
						note_kind: {
							type: "string",
							enum: ["preference", "background"],
							description: "mode='note' 时默认 background",
						},
						example: { type: "string" },
						principle: { type: "string" },
					},
					additionalProperties: false,
				},
				RecordReview: {
					type: "object",
					required: ["token", "keep"],
					properties: {
						token: { type: "string", description: "原样回传 reclassify 返回的 review_token" },
						keep: {
							type: "object",
							additionalProperties: {
								type: "string",
								enum: ["stage_goal", "learning_environment", "life_context", "explicit_preference"],
							},
							description: "仍需保留为 note 的事件键到宏观类别的映射",
						},
					},
					additionalProperties: false,
				},
				RecordRequest: {
					type: "object",
					properties: {
						withdraw: { type: "string" },
						event: { type: "string" },
						domain: { type: "string" },
						target: { $ref: "#/components/schemas/TargetSpec" },
						mode: {
							type: "string",
							enum: ["solo", "hint", "echo", "self", "ai", "gap", "gloss_on", "gloss_off", "note"],
						},
						scenario: { type: "string" },
						signal: { type: "string", enum: ["touched", "stated", "used"] },
						basis: { type: "string" },
						example: { type: "string" },
						principle: { type: "string", description: "可选：去领域化的可迁移原则" },
						note_kind: { type: ["string", "null"], enum: ["preference", "background", null] },
						exposure: {
							type: "string",
							enum: ["unseen", "hinted", "shown", "unknown"],
							description: EXPOSURE_DESCRIPTION,
						},
						project: { type: "string", description: PROJECT_DESCRIPTION },
						work: {
							type: "string",
							description: "本人实际完成的操作及观察结果。口述、推理或仅有成品时省略。",
						},
						kind: { type: "string", enum: ["facet", "term"] },
						frame: { type: "string", enum: ["slice", "chain", "boundary"] },
						attempt: { $ref: "#/components/schemas/Attempt" },
						events: { type: "array", items: { $ref: "#/components/schemas/RecordEvent" } },
						seed: {
							type: "array",
							items: { $ref: "#/components/schemas/SeedEntry" },
							description: "冷启动导入分支（仅允许 self+stated 或 note）",
						},
						review: { $ref: "#/components/schemas/RecordReview" },
					},
					additionalProperties: false,
				},
				RouteRequest: {
					type: "object",
					required: ["name"],
					properties: {
						name: { type: "string" },
						domain: { type: "string" },
						goal: { type: "string" },
						training: z.toJSONSchema(trainingSchema, { target: "draft-2020-12" }),
						steps: { type: "array", items: {} },
						current: { type: "integer", minimum: 0 },
						expected_revision: {
							type: "integer",
							minimum: 0,
							description: "更新用最近读取的 revision，仅新建用 0。冲突时重读。",
						},
					},
					additionalProperties: true,
				},
			},
		},
		security: [{ bearerAuth: [] }],
		paths: {
			"/api/context": {
				post: {
					operationId: "cognitiveContext",
					summary: "读取个人认知档案（推荐 view='brief'，按需传 topic/task/domain）",
					requestBody: {
						required: true,
						content: {
							"application/json": { schema: { $ref: "#/components/schemas/ContextRequest" } },
						},
					},
					responses: { "200": { description: "JSON 认知上下文与按 task 生成的 _guide" } },
				},
			},
			"/api/record": {
				post: {
					operationId: "cognitiveRecord",
					summary: "记录单条/批量认知证据、撤回事件或走 seed 分支导入冷启动草案",
					description: RECORD_DESCRIPTION,
					requestBody: {
						required: true,
						content: {
							"application/json": { schema: { $ref: "#/components/schemas/RecordRequest" } },
						},
					},
					responses: {
						"200": { description: "保存回执或 choose 候选" },
						"400": { description: "参数不合法，本次未提交" },
						"409": { description: "reclassify：本批已回滚，修正或确认后完整重提" },
					},
				},
			},
			"/api/route": {
				post: {
					operationId: "cognitiveRoute",
					summary: "读取、创建或推进学习路线",
					requestBody: {
						required: true,
						content: {
							"application/json": { schema: { $ref: "#/components/schemas/RouteRequest" } },
						},
					},
					responses: {
						"200": { description: "路线、revision 与各步状态" },
						"409": { description: "进度冲突，未写入，请重读路线" },
					},
				},
			},
		},
	};
}

async function checkApiToken(request: Request, env: AuthEnv): Promise<boolean> {
	if (!env.API_TOKEN) return false;
	const auth = request.headers.get("Authorization") ?? "";
	if (!auth.startsWith("Bearer ")) return false;
	const token = auth.slice(7).trim();
	return token.length > 0 && timingSafeEqual(token, env.API_TOKEN);
}

export const DefaultHandler = {
	async fetch(request: Request, env: AuthEnv): Promise<Response> {
		const url = new URL(request.url);
		if ((url.pathname === "/" || url.pathname === "/health") && request.method === "GET") {
			return Response.json({
				service: "cognitive-bridge-mcp",
				version: RELEASE_VERSION,
				status: "ok",
				mcp: "/mcp",
				openapi: "/openapi.json",
				seed_prompt: "/seed-prompt",
			});
		}
		if (url.pathname === "/openapi.json" && request.method === "GET") {
			return Response.json(openApiSpec(url.origin));
		}
		if (url.pathname === "/seed-prompt" && request.method === "GET") {
			return new Response(SEED_PROMPT_TEMPLATE, {
				headers: { "Content-Type": "text/plain; charset=utf-8" },
			});
		}

		if (url.pathname === "/authorize") {
			const oauth = env.OAUTH_PROVIDER;
			if (request.method === "GET") {
				try {
					const authReq = await oauth.parseAuthRequest(request);
					const details = await oauth.describeConsent(authReq);
					const consent = await oauth.beginConsent(authReq);
					consent.headers.set("Content-Type", "text/html; charset=utf-8");
					return new Response(renderConsentPage(details, consent.handle), {
						headers: consent.headers,
					});
				} catch (err) {
					if (err instanceof AuthorizationError) {
						if (err.redirectTo) return Response.redirect(err.redirectTo, 302);
						return new Response(err.description, { status: 400 });
					}
					throw err;
				}
			}
			if (request.method === "POST") {
				const form = await request.formData();
				const value = (key: string) => {
					const item = form.get(key);
					return typeof item === "string" ? item : "";
				};
				const handle = value("handle");
				const decision = value("decision");
				if (decision !== "approve") {
					const denied = await oauth.denyConsent(request, handle);
					return new Response(null, { status: 302, headers: denied.headers });
				}
				const password = value("password");
				if (!env.ADMIN_PASSWORD || !(await timingSafeEqual(password, env.ADMIN_PASSWORD))) {
					return new Response("口令错误，请返回重新发起授权。", {
						status: 403,
						headers: { "Content-Type": "text/plain; charset=utf-8" },
					});
				}
				const approved = await oauth.approveConsent(request, handle);
				const { redirectTo } = await oauth.completeAuthorization({
					request: approved.request,
					userId: "owner",
					metadata: { label: "Cognitive Bridge Owner" },
					scope: approved.request.scope.length ? approved.request.scope : ["mcp:read", "mcp:write"],
					props: { userId: "owner" },
				});
				approved.headers.set("Location", redirectTo);
				return new Response(null, { status: 302, headers: approved.headers });
			}
			return new Response("Method Not Allowed", { status: 405 });
		}

		if (url.pathname.startsWith("/api/")) {
			if (!(await checkApiToken(request, env))) {
				return Response.json({ error: "unauthorized" }, { status: 401 });
			}
			const vault = workerExports.KnowledgeVault.getByName("owner");
			const jsonHeaders = { "Content-Type": "application/json; charset=utf-8" };
			try {
				if (url.pathname === "/api/export" && request.method === "GET") {
					return new Response(await vault.exportData(), { headers: jsonHeaders });
				}
				if (request.method !== "POST")
					return Response.json({ error: "method not allowed" }, { status: 405 });
				const body = (await request.json()) as Record<string, unknown>;
				if (!body || typeof body !== "object" || Array.isArray(body)) {
					return Response.json({ error: "expected one JSON object" }, { status: 400 });
				}
				const payload = JSON.stringify(body);
				if (url.pathname === "/api/context") {
					const task = normalizeTask(body.task);
					const ctxObj = JSON.parse(await vault.context(payload)) as Record<string, unknown>;
					const coldStartObj = ctxObj.cold_start as Record<string, unknown> | undefined;
					const isColdStart = Boolean(coldStartObj?.empty);
					const seedPromptUrl = `${url.origin}/seed-prompt`;
					if (isColdStart && coldStartObj) coldStartObj.seed_prompt_url = seedPromptUrl;
					ctxObj._guide = guideFor(task, {
						lite: ctxObj.view === "lite",
						coldStart: isColdStart,
						projectCoach: ctxObj.project_coach,
						seedPromptUrl,
						compare: body.compare === true,
					});
					return new Response(JSON.stringify(ctxObj), { headers: jsonHeaders });
				}
				if (url.pathname === "/api/record") {
					const raw = await vault.record(payload);
					const parsed = JSON.parse(raw) as { status?: string };
					return new Response(raw, {
						headers: jsonHeaders,
						status: parsed.status === "reclassify" ? 409 : 200,
					});
				}
				if (url.pathname === "/api/route") {
					const raw = await vault.route(payload);
					return new Response(raw, {
						headers: jsonHeaders,
						status: JSON.parse(raw).status === "conflict" ? 409 : 200,
					});
				}
				if (url.pathname === "/api/import")
					return new Response(await vault.importData(payload), { headers: jsonHeaders });
				return Response.json({ error: "not found" }, { status: 404 });
			} catch (err) {
				const msg = err instanceof Error ? err.message : String(err);
				return Response.json({ error: msg }, { status: 400 });
			}
		}

		return new Response("Not Found", { status: 404 });
	},
};
