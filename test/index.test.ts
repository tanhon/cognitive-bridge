import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

function vault(name = `test-${crypto.randomUUID()}`) {
	const stub = exports.KnowledgeVault.getByName(name);
	return {
		context: async (data: Record<string, unknown>) =>
			JSON.parse(await stub.context(JSON.stringify(data))) as Record<string, unknown>,
		record: async (data: Record<string, unknown>) =>
			JSON.parse(await stub.record(JSON.stringify(data))) as Record<string, unknown>,
		route: async (data: Record<string, unknown>) =>
			JSON.parse(await stub.route(JSON.stringify(data))) as Record<string, unknown>,
		exportData: async () => JSON.parse(await stub.exportData()) as Record<string, unknown>,
		importData: async (data: Record<string, unknown>) =>
			JSON.parse(await stub.importData(JSON.stringify(data))) as Record<string, unknown>,
	};
}

it("restores a project route in Workers without promoting oral evidence to execution", async () => {
	const v = vault();
	const result = await v.route({
		name: "排查",
		domain: "工具",
		steps: [{ new: "重复排队" }],
		training: { project: "queue", units: [{ ability: "design", goal: "independent" }] },
	});
	expect(result.project).toBe("queue");
	await v.record({
		project: "queue",
		domain: "工具",
		target: result.current,
		mode: "hint",
		exposure: "unseen",
		event: "assisted-design",
		scenario: "双击",
		basis: "卡住后在给出反例时补上判断",
		attempt: {
			ability: "design",
			source: "reasoning",
			first: "stuck",
			after: "hint_pass",
			hint_level: 2,
		},
	});
	const w = vault();
	await w.importData(await v.exportData());
	expect(await w.context({ route: "排查", task: "practice" })).toMatchObject({
		project_scope: { hands_on: 0 },
		project_coach: { action: "retry", level: 0, hint_target: 1, wait: true },
	});
});

it("stores attempts in Workers and round-trips exposure and ability through snapshots", async () => {
	const v = vault();
	const ev = {
		event: "learning-worker",
		target: { new: "比较操作的适用条件" },
		domain: "实验",
		mode: "solo",
		scenario: "重复提交",
		basis: "指出需要比对业务标识",
		exposure: "unseen",
		attempt: {
			ability: "boundary",
			source: "reasoning",
			first: "pass",
			fresh: true,
			transfer: "spontaneous",
		},
	};
	await v.record(ev);
	const w = vault();
	await w.importData(await v.exportData());
	expect(
		(await w.context({ detail: 1, ability: "boundary", task: "practice", goal: "transfer" }))
			.detail_state,
	).toMatchObject({ learning: { transfer_pass: true, practice: "pause" } });
	expect(
		(await w.context({ detail: 1, ability: "boundary", task: "review" })).detail_state,
	).toMatchObject({
		learning: {
			practice: "off",
			next: "feedback_only",
			comparison: { previous_recorded: null, latest_recorded: { first: "pass" } },
		},
	});
	expect((await w.context({ detail: 1, ability: "explain" })).detail_state).toMatchObject({
		learning: { state: "unverified" },
	});
});
it("serves health, OpenAPI spec, OAuth metadata, and rejects unauthenticated API/MCP", async () => {
	const health = await exports.default.fetch("https://example.com/health");
	expect(health.status).toBe(200);
	expect(await health.json()).toMatchObject({
		service: "cognitive-bridge-mcp",
		status: "ok",
		version: "0.8.0-dev.3",
	});

	const specRes = await exports.default.fetch("https://example.com/openapi.json");
	expect(await specRes.clone().json()).toMatchObject({ info: { version: "0.8.0-dev.3" } });
	expect(specRes.status).toBe(200);
	const spec = (await specRes.json()) as { openapi: string; paths: Record<string, unknown> };
	expect(spec.openapi).toBe("3.1.0");
	expect(spec).toMatchObject({
		components: {
			schemas: {
				Attempt: { type: "object" },
				ContextRequest: {
					properties: {
						ability: { type: "string" },
						compare: { type: "boolean" },
						task: { enum: expect.arrayContaining(["review"]) },
					},
				},
			},
		},
	});
	expect(Object.keys(spec.paths)).toEqual(["/api/context", "/api/record", "/api/route"]);

	const prm = await exports.default.fetch(
		"https://example.com/.well-known/oauth-protected-resource/mcp",
	);
	expect(prm.status).toBe(200);
	const asMeta = await exports.default.fetch(
		"https://example.com/.well-known/oauth-authorization-server",
	);
	expect(asMeta.status).toBe(200);

	expect((await exports.default.fetch("https://example.com/mcp", { method: "POST" })).status).toBe(
		401,
	);
	expect(
		(await exports.default.fetch("https://example.com/api/context", { method: "POST", body: "{}" }))
			.status,
	).toBe(401);
});

it("enforces normalization, atomic Choose rollback, idempotent replay, and example replacement", async () => {
	const v = vault();
	const first = await v.record({
		events: [
			{
				event: "e1",
				domain: "订单",
				target: { new: "ＦＯＯ Straße" },
				mode: "ai",
				signal: "touched",
				basis: "首讲",
				example: "旧例",
			},
			{
				event: "e2",
				domain: "订单",
				target: { new: "foo STRASSE", frame: "chain" },
				mode: "self",
				signal: "stated",
				basis: "自述",
			},
		],
	});
	const receipts = first.receipts as Array<{ target: number; status: string }>;
	expect(receipts[0].target).toBe(receipts[1].target);
	const tid = receipts[0].target;

	const choose = await v.record({
		events: [
			{ event: "b1", domain: "订单", target: { new: "payment route" }, mode: "ai", basis: "a" },
			{ event: "b2", domain: "订单", target: { new: "payment routes" }, mode: "ai", basis: "b" },
		],
	});
	expect(choose.status).toBe("choose");
	expect((choose.candidates as Array<{ id: number | null }>)[0].id).toBeNull();
	const afterRollback = await v.context({ domain: "订单" });
	expect((afterRollback.facets as Array<{ id: number }>).map((f) => f.id)).toEqual([tid]);

	const saved = await v.record({
		events: [
			{ event: "b1", domain: "订单", target: { new: "payment route" }, mode: "ai", basis: "a" },
			{
				event: "b2",
				domain: "订单",
				target: { new: "payment routes", distinct_from: ["payment route"] },
				mode: "ai",
				basis: "b",
			},
			{
				event: "e3",
				domain: "订单",
				target: tid,
				mode: "ai",
				signal: "touched",
				basis: "换讲",
				example: "新例",
			},
		],
	});
	expect((saved.receipts as Array<{ status: string }>).every((r) => r.status === "saved")).toBe(
		true,
	);
	const detail = await v.context({ domain: "订单", detail: tid });
	expect(detail.latest_example).toEqual({ event: "e3", example: "新例" });

	const replay = await v.record({
		event: "e1",
		domain: "订单",
		target: { new: "foo strasse" },
		mode: "ai",
		signal: "touched",
		basis: "首讲",
		example: "旧例",
	});
	expect(replay.status).toBe("already_saved");
	await expect(
		v.record({
			event: "e1",
			domain: "订单",
			target: tid,
			mode: "ai",
			signal: "touched",
			basis: "篡改",
		}),
	).rejects.toThrow("different facts");
});

it("computes brief view caps, hidden-gap shrink guidance, ranked find, detail_state, and export/import", async () => {
	const v = vault();
	const batch: Array<Record<string, unknown>> = [];
	for (let i = 1; i <= 15; i++) {
		const lbl = `${String.fromCharCode(0x4e00 + i * 19)}${String.fromCharCode(0x5600 + i * 23)}-${i}`;
		batch.push({
			event: `init-${i}`,
			domain: "订单",
			target: { new: lbl },
			mode: "ai",
			basis: "背景",
		});
	}
	batch.push({
		event: "p-gap",
		domain: "核心",
		target: { new: "深层断点" },
		mode: "gap",
		scenario: "重试",
		project: "shop",
		basis: "重复",
		work: "计数为2",
	});
	for (let i = 1; i <= 6; i++) {
		batch.push({
			event: `paper-${i}`,
			domain: "核心",
			target: { new: "深层断点" },
			mode: "gap",
			scenario: `边界${i}`,
			project: "shop",
			basis: "漏判",
		});
	}
	batch.push({
		event: "g-note",
		domain: "_global",
		mode: "note",
		note_kind: "background",
		basis: "全局备注",
	});
	batch.push({
		event: "net-note",
		domain: "网络",
		mode: "note",
		note_kind: "background",
		basis: "仅备注域",
	});
	const noteReview = await v.record({ events: batch });
	expect(noteReview.status).toBe("reclassify");
	await v.record({
		events: batch,
		review: {
			token: String(noteReview.review_token),
			keep: { "g-note": "life_context", "net-note": "learning_environment" },
		},
	});

	const brief = await v.context({ domain: "订单", project: "shop", view: "brief" });
	expect((brief.facets as unknown[]).length).toBe(12);
	expect(brief.guidance).toBe("shrink");
	expect((brief.project_scope as { gaps: Array<{ event: string }> }).gaps.length).toBe(6);
	expect(
		(brief.project_scope as { gaps: Array<{ event: string }> }).gaps.map((g) => g.event),
	).not.toContain("p-gap");
	expect(brief.known_domains).toEqual(["核心", "网络", "订单"]);

	const coreBrief = await v.context({ domain: "核心", project: "shop", view: "brief" });
	const f0 = (coreBrief.facets as Array<{ id: number; gaps: string[]; gap_count: number }>)[0];
	expect(f0.gap_count).toBe(7);
	expect(f0.gaps.length).toBe(4);

	const snap = await v.exportData();
	const v2 = vault();
	const imp = await v2.importData(snap);
	expect(imp.status).toBe("imported");
	const v2Brief = await v2.context({ domain: "核心", project: "shop", view: "brief" });
	expect(v2Brief.guidance).toBe("shrink");
	expect((v2Brief.facets as Array<{ gap_count: number }>)[0].gap_count).toBe(7);
});

async function mcpRpc(method: string, params: Record<string, unknown>, id = 1) {
	const res = await exports.default.fetch("https://example.com/mcp", {
		method: "POST",
		headers: {
			Authorization: "Bearer test-bearer-token",
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
	});
	expect(res.status).toBe(200);
	const ct = res.headers.get("Content-Type") ?? "";
	const raw = await res.text();
	if (ct.includes("text/event-stream")) {
		const dataLine = raw.split(/\r?\n/).find((l) => l.startsWith("data: "));
		return JSON.parse((dataLine ?? "").slice(6)) as {
			result?: Record<string, unknown>;
			error?: unknown;
		};
	}
	return JSON.parse(raw) as { result?: Record<string, unknown>; error?: unknown };
}

it("shares one unified Durable Object database across Streamable HTTP /mcp and REST /api/*", async () => {
	const init = await mcpRpc("initialize", {
		protocolVersion: "2025-03-26",
		capabilities: {},
		clientInfo: { name: "test-client", version: "1.0.0" },
	});
	expect(init.result?.serverInfo).toMatchObject({
		name: "cognitive-bridge",
		version: "0.8.0-dev.3",
	});
	expect(init.result?.instructions).toContain("Cognitive Bridge");
	expect(init.result?.instructions).toContain("2～4 步链路位置");

	const listed = await mcpRpc("tools/list", {}, 2);
	const toolNames = ((listed.result?.tools ?? []) as Array<{ name: string }>)
		.map((t) => t.name)
		.sort();
	expect(toolNames).toEqual(["cognitive_context", "cognitive_record", "cognitive_route"]);
	expect(listed.result?.tools).toEqual(
		expect.arrayContaining([
			expect.objectContaining({
				name: "cognitive_context",
				inputSchema: expect.objectContaining({
					properties: expect.objectContaining({
						compare: expect.any(Object),
						view: expect.objectContaining({ enum: expect.arrayContaining(["lite"]) }),
						task: expect.objectContaining({ enum: expect.arrayContaining(["review"]) }),
					}),
				}),
			}),
			expect.objectContaining({
				name: "cognitive_record",
				inputSchema: expect.objectContaining({
					properties: expect.objectContaining({ attempt: expect.any(Object) }),
				}),
			}),
		]),
	);
	const review = await mcpRpc(
		"tools/call",
		{
			name: "cognitive_context",
			arguments: { task: "review", ability: "diagnose", compare: true, view: "brief" },
		},
		20,
	);
	const blocks = review.result?.content as Array<{ text: string }>;
	expect(JSON.parse(blocks[0].text)).toMatchObject({ task: "review", ability: "diagnose" });
	expect(blocks[1].text).toContain("不出题");
	expect(blocks[1].text).not.toContain("冷启动提示");

	// Empty vault -> both /mcp and /api/context emit optional cold_start metadata and non-forcing hint
	const emptyMcpCtx = await mcpRpc(
		"tools/call",
		{
			name: "cognitive_context",
			arguments: { view: "brief" },
		},
		21,
	);
	const emptyMcpBlocks = emptyMcpCtx.result?.content as Array<{ text: string }>;
	expect(JSON.parse(emptyMcpBlocks[0].text)).toMatchObject({
		cold_start: {
			empty: true,
			required: false,
			seed_prompt_resource: "cognitive-bridge://seed-prompt",
			seed_prompt_path: "/seed-prompt",
			seed_prompt_url: "https://example.com/seed-prompt",
		},
	});
	expect(emptyMcpBlocks[1].text).toContain("冷启动提示（空库·非强制）");
	expect(emptyMcpBlocks[1].text).toContain("https://example.com/seed-prompt");
	expect(emptyMcpBlocks[1].text).toContain("严禁强迫完成冷启动");

	const emptyApiCtx = await exports.default.fetch("https://example.com/api/context", {
		method: "POST",
		headers: { Authorization: "Bearer test-bearer-token", "Content-Type": "application/json" },
		body: JSON.stringify({ view: "brief" }),
	});
	expect(emptyApiCtx.status).toBe(200);
	const emptyApiJson = (await emptyApiCtx.json()) as {
		cold_start?: Record<string, unknown>;
		_guide: string;
	};
	expect(emptyApiJson.cold_start).toEqual({
		empty: true,
		required: false,
		seed_prompt_resource: "cognitive-bridge://seed-prompt",
		seed_prompt_path: "/seed-prompt",
		seed_prompt_url: "https://example.com/seed-prompt",
	});
	expect(emptyApiJson._guide).toContain("冷启动提示（空库·非强制）");
	expect(emptyApiJson._guide).toContain("https://example.com/seed-prompt");

	// Empty vault + quiz/practice keeps cold_start JSON metadata but omits cold-start text hint so hard pause stays last
	for (const pauseTask of ["quiz", "practice"] as const) {
		const pauseMcp = await mcpRpc(
			"tools/call",
			{
				name: "cognitive_context",
				arguments: { view: "brief", task: pauseTask },
			},
			pauseTask === "quiz" ? 22 : 23,
		);
		const pauseBlocks = pauseMcp.result?.content as Array<{ text: string }>;
		expect(JSON.parse(pauseBlocks[0].text)).toMatchObject({
			cold_start: {
				empty: true,
				required: false,
				seed_prompt_url: "https://example.com/seed-prompt",
			},
		});
		expect(pauseBlocks[1].text).toContain("反污染与硬暂停");
		expect(pauseBlocks[1].text).not.toContain("冷启动提示");
		expect(pauseBlocks[1].text.trimEnd().endsWith("常规留档静默。")).toBe(true);
	}

	// Write via /mcp
	const rec = await mcpRpc(
		"tools/call",
		{
			name: "cognitive_record",
			arguments: {
				event: "mcp-unified-1",
				domain: "数据库",
				target: { new: "唯一索引兜底防重复写" },
				mode: "ai",
				signal: "touched",
				basis: "演示并发重复请求",
				example: "两次提交同一请求号只落库一行订单",
			},
		},
		3,
	);
	const recPayload = JSON.parse(
		((rec.result?.content ?? []) as Array<{ text: string }>)[0].text,
	) as {
		status: string;
		target: number;
	};
	expect(recPayload.status).toBe("saved");

	// Read via /mcp -> content[0] pure JSON, content[1] dynamic task execution guide
	const mcpCtx = await mcpRpc(
		"tools/call",
		{
			name: "cognitive_context",
			arguments: { find: "只落库一行", view: "brief", task: "decision" },
		},
		4,
	);
	const mcpBlocks = mcpCtx.result?.content as Array<{ text: string }>;
	expect(mcpBlocks.length).toBe(2);
	expect(JSON.parse(mcpBlocks[0].text)).toMatchObject({
		matches: [{ latest_example: { example: "两次提交同一请求号只落库一行订单" } }],
	});
	expect(JSON.parse(mcpBlocks[0].text).cold_start).toBeUndefined();
	expect(mcpBlocks[1].text).toContain("[Cognitive Bridge · decision 执行要点]");
	expect(mcpBlocks[1].text).not.toContain("冷启动提示");

	// Read immediately via REST /api/context -> same unified DB + matching dynamic _guide!
	const apiCtx = await exports.default.fetch("https://example.com/api/context", {
		method: "POST",
		headers: { Authorization: "Bearer test-bearer-token", "Content-Type": "application/json" },
		body: JSON.stringify({ find: "只落库一行", view: "brief", task: "decision" }),
	});
	expect(apiCtx.status).toBe(200);
	const ctxJson = (await apiCtx.json()) as {
		matches: Array<{ latest_example: { example: string } }>;
		cold_start?: unknown;
		_guide: string;
	};
	expect(ctxJson.matches[0].latest_example.example).toBe("两次提交同一请求号只落库一行订单");
	expect(ctxJson.cold_start).toBeUndefined();
	expect(ctxJson._guide).toContain("[Cognitive Bridge · decision 执行要点]");
	expect(ctxJson._guide).not.toContain("冷启动提示");

	const liteArgs = { view: "lite", task: "decision", topic: "唯一索引兜底防重复写" };
	const compact = await mcpRpc(
		"tools/call",
		{ name: "cognitive_context", arguments: liteArgs },
		41,
	);
	const liteBlocks = compact.result?.content as Array<{ text: string }>;
	expect(liteBlocks).toHaveLength(2);
	expect(JSON.parse(liteBlocks[0].text)).toMatchObject({
		view: "lite",
		topic_matches: [{ id: recPayload.target }],
	});
	expect(liteBlocks[1].text).toContain("decision · lite");
	const compactApi = await exports.default.fetch("https://example.com/api/context", {
		method: "POST",
		headers: { Authorization: "Bearer test-bearer-token", "Content-Type": "application/json" },
		body: JSON.stringify(liteArgs),
	});
	expect(await compactApi.json()).toEqual({
		...JSON.parse(liteBlocks[0].text),
		_guide: liteBlocks[1].text,
	});
	const fallback = await mcpRpc(
		"tools/call",
		{
			name: "cognitive_context",
			arguments: { view: "lite", find: "只落库一行", task: "decision" },
		},
		42,
	);
	expect(fallback.result?.content).toEqual(mcpBlocks);

	const routeApi = (args: Record<string, unknown>) =>
		exports.default.fetch("https://example.com/api/route", {
			method: "POST",
			headers: { Authorization: "Bearer test-bearer-token", "Content-Type": "application/json" },
			body: JSON.stringify({ name: "共享进度", ...args }),
		});
	const created = await routeApi({
		domain: "数据库",
		steps: [recPayload.target],
		expected_revision: 0,
	});
	expect(await created.json()).toMatchObject({ revision: 1 });
	const updated = await mcpRpc(
		"tools/call",
		{
			name: "cognitive_route",
			arguments: { name: "共享进度", goal: "检查并发", expected_revision: 1 },
		},
		43,
	);
	const updateBlocks = updated.result?.content as Array<{ text: string }>;
	expect(JSON.parse(updateBlocks[0].text)).toMatchObject({
		revision: 2,
	});
	const stale = await routeApi({ goal: "旧端写入", expected_revision: 1 });
	expect(stale.status).toBe(409);
	expect(await stale.json()).toMatchObject({ status: "conflict", revision: 2 });
	expect(await (await routeApi({})).json()).toMatchObject({ goal: "检查并发", revision: 2 });

	const projectHint = await exports.default.fetch("https://example.com/api/context", {
		method: "POST",
		headers: { Authorization: "Bearer test-bearer-token", "Content-Type": "application/json" },
		body: JSON.stringify({
			project: "playground",
			ability: "verify",
			task: "practice",
			turn: "hint",
			given_level: 1,
		}),
	});
	expect(projectHint.status).toBe(200);
	expect(await projectHint.json()).toMatchObject({
		project_coach: { action: "give_one_hint", level: 2, wait: true },
		_guide: expect.stringContaining("项目带练"),
	});
	const factRequest = {
		project: "playground",
		task: "practice",
		turn: "hint",
		teaching: { need: "fact", pace: "fast" },
	};
	const factResponse = await exports.default.fetch("https://example.com/api/context", {
		method: "POST",
		headers: { Authorization: "Bearer test-bearer-token", "Content-Type": "application/json" },
		body: JSON.stringify(factRequest),
	});
	expect(await factResponse.json()).toMatchObject({
		project_coach: { action: "direct_reference", wait: false },
		_guide: expect.stringContaining("查证入口"),
	});
	const factRpc = await mcpRpc(
		"tools/call",
		{ name: "cognitive_context", arguments: factRequest },
		49,
	);
	const factBlocks = factRpc.result?.content as Array<{ text: string }>;
	expect(JSON.parse(factBlocks[0].text)).toMatchObject({
		project_coach: { action: "direct_reference", advisory: true },
	});
	expect(factBlocks[1].text).not.toContain("只问这一件事");
	const seedPromptRes = await exports.default.fetch("https://example.com/seed-prompt");
	expect(seedPromptRes.status).toBe(200);
	expect(await seedPromptRes.text()).toContain("认知基线草案");
});

it("enforces 7-tier evidence grading, fixes single-solo & gap bugs, separates preferences, supports principle/topic/anchor_pool, and locks down seed", async () => {
	const v = vault();
	// 7 distinct evidence levels + preferences/background
	const setupEvents = [
		{
			event: "ev-a",
			domain: "逻辑与判断",
			target: { new: "样本偏差识别" },
			mode: "ai",
			signal: "touched",
			basis: "首次讲解",
		},
		{
			event: "ev-b",
			domain: "逻辑与判断",
			target: { new: "贝叶斯更新直觉" },
			mode: "self",
			signal: "stated",
			basis: "用户自述学过",
		},
		{
			event: "ev-c",
			domain: "后端工程",
			target: { new: "连接池上限控制" },
			mode: "ai",
			signal: "used",
			basis: "讨论中主动用它分析超时",
		},
		{
			event: "ev-d",
			domain: "逻辑与判断",
			target: { new: "识别相关关系中的混杂因素" },
			mode: "solo",
			exposure: "unseen",
			scenario: "早起与高收入报道",
			basis: "用户独立指出工作性质同时影响早起和收入",
			principle: "两个现象共同变化时先检查是否存在同时影响两者的第三个因素",
		},
		{
			event: "ev-e1",
			domain: "后端工程",
			target: { new: "幂等键防重复执行" },
			mode: "solo",
			exposure: "unseen",
			scenario: "订单支付超时重试",
			basis: "独立提出复用请求号防重复扣款",
			principle: "先识别是否为同一件事，再判断是否已经执行，避免重复产生不可逆结果",
		},
		{
			event: "ev-e2",
			domain: "后端工程",
			target: { new: "幂等键防重复执行" },
			mode: "solo",
			exposure: "unseen",
			scenario: "消息队列重复消费",
			basis: "独立提出按消息唯一键去重",
		},
		{
			event: "ev-f1",
			domain: "金融常识",
			target: { new: "区分名义利率与实际利率" },
			mode: "ai",
			signal: "used",
			basis: "曾经正确区分",
		},
		{
			event: "ev-f2",
			domain: "金融常识",
			target: { new: "区分名义利率与实际利率" },
			mode: "gap",
			scenario: "通胀上升期债市定价",
			basis: "漏算通胀扣减",
		},
		{
			event: "ev-f3",
			domain: "金融常识",
			target: { new: "区分名义利率与实际利率" },
			mode: "self",
			signal: "stated",
			basis: "自述记得大概",
		},
		{
			event: "pref-1",
			domain: "_global",
			mode: "note",
			note_kind: "preference",
			basis: "陌生主题先用通俗例子进门，再补齐省略的关键深度",
		},
		{ event: "bg-1", domain: "_global", mode: "note", note_kind: "background", basis: "临时背景1" },
		{ event: "bg-2", domain: "_global", mode: "note", note_kind: "background", basis: "临时背景2" },
		{ event: "bg-3", domain: "_global", mode: "note", note_kind: "background", basis: "临时背景3" },
		{ event: "bg-4", domain: "_global", mode: "note", note_kind: "background", basis: "临时背景4" },
	];
	const setupRev = await v.record({ events: setupEvents });
	expect(setupRev.status).toBe("reclassify");
	await v.record({
		events: setupEvents,
		review: {
			token: String(setupRev.review_token),
			keep: {
				"bg-1": "life_context",
				"bg-2": "life_context",
				"bg-3": "life_context",
				"bg-4": "life_context",
			},
		},
	});

	// Seed channel: blocks solo/gap/ai, allows self(stated) and note
	await expect(
		v.record({
			seed: [
				{
					event: "bad-seed",
					domain: "逻辑与判断",
					target: { new: "伪造掌握" },
					mode: "solo",
					scenario: "x",
					basis: "非法",
				},
			],
		}),
	).rejects.toThrow("seed import");

	const seeded = await v.record({
		seed: [
			{
				event: "seed-1",
				domain: "沟通管理",
				target: { new: "先给结论再展开背景" },
				mode: "self",
				basis: "从旧平台草案确认熟悉",
			},
			{
				event: "seed-2",
				domain: "_global",
				mode: "note",
				note_kind: "preference",
				basis: "回答保持克制，少空话",
			},
		],
	});
	expect(seeded.status).toBe("seeded");

	// Catalog fixes: single solo is visible; open gap on used is flagged as address_gap; later stated does not overwrite used
	const cat = await v.context({ view: "brief", catalog: true });
	const anchors = cat.anchors as Array<{ label: string; evidence_level: string; use_as: string }>;
	expect(anchors.map((a) => a.label)).toEqual(["幂等键防重复执行"]);
	expect(anchors[0].evidence_level).toBe("bridge");
	expect(anchors[0].use_as).toBe("analogy");

	const familiar = cat.familiar as Array<{
		label: string;
		evidence_level: string;
		use_as: string;
		open_gaps: unknown[];
	}>;
	const byLabel = Object.fromEntries(familiar.map((f) => [f.label, f]));
	expect(byLabel["识别相关关系中的混杂因素"]).toMatchObject({
		evidence_level: "solo_once",
		use_as: "scenario_example",
	});
	expect(byLabel["连接池上限控制"]).toMatchObject({
		evidence_level: "used",
		use_as: "conditional_reuse",
	});
	expect(byLabel["区分名义利率与实际利率"]).toMatchObject({
		evidence_level: "used",
		use_as: "address_gap",
	});
	expect(byLabel["区分名义利率与实际利率"].open_gaps.length).toBe(1);
	expect(byLabel["先给结论再展开背景"]).toMatchObject({
		evidence_level: "stated",
		use_as: "background_clue",
	});

	// Bare {"view":"brief"} returns intact preferences (not evicted by 4 backgrounds) + safe anchor_pool (no touched/stated/gap)
	const bare = await v.context({ view: "brief" });
	expect((bare.preferences as Array<{ event: string }>).map((p) => p.event)).toEqual([
		"seed-2",
		"pref-1",
	]);
	expect((bare.notes as unknown[]).length).toBe(3);
	const poolLabels = (bare.anchor_pool as Array<{ label: string }>).map((p) => p.label);
	expect(poolLabels).toContain("幂等键防重复执行");
	expect(poolLabels).toContain("识别相关关系中的混杂因素");
	expect(poolLabels).toContain("连接池上限控制");
	expect(poolLabels).not.toContain("样本偏差识别");
	expect(poolLabels).not.toContain("贝叶斯更新直觉");
	expect(poolLabels).not.toContain("先给结论再展开背景");
	expect(poolLabels).not.toContain("区分名义利率与实际利率");

	// Topic retrieval via principle + empty result on unrelated topic
	const principleHit = await v.context({ view: "brief", topic: "避免重复产生不可逆结果" });
	expect(
		(principleHit.topic_matches as Array<{ label: string; match_source: string }>)[0],
	).toMatchObject({
		label: "幂等键防重复执行",
		match_source: "principle",
	});
	const unrelated = await v.context({ view: "brief", topic: "期权的时间价值如何衰减" });
	expect(unrelated.topic_matches).toEqual([]);

	// Withdrawing the event carrying principle removes principle immediately
	await v.record({ withdraw: "ev-d" });
	const afterWithdraw = await v.context({ domain: "逻辑与判断", view: "full" });
	const confounder = (
		afterWithdraw.facets as Array<{
			label: string;
			evidence_level: string;
			principle: string | null;
		}>
	).find((f) => f.label === "识别相关关系中的混杂因素");
	expect(confounder?.evidence_level).toBe("none");
	expect(confounder?.principle).toBeNull();
});

it("enforces strict exposure gate on solo, protects bridge principles, fixes project anchor_pool, and serves two-track checkpoint guides", async () => {
	const v = vault();
	// Reject solo when exposure is missing or not 'unseen'
	for (const badExposure of [undefined, "shown", "hinted", "unknown"]) {
		const payload: Record<string, unknown> = {
			event: `bad-solo-${String(badExposure)}`,
			domain: "后端工程",
			target: { new: "事务边界控制" },
			mode: "solo",
			scenario: "重复扣款",
			basis: "未验证曝光",
		};
		if (badExposure !== undefined) payload.exposure = badExposure;
		await expect(v.record(payload)).rejects.toThrow("exposure='unseen'");
	}

	// Self-stated principle does NOT get promoted onto a bridge target whose solo events lacked principle
	await v.record({
		events: [
			{
				event: "wp-1",
				domain: "后端工程",
				target: { new: "乐观锁版本号" },
				mode: "self",
				signal: "stated",
				basis: "自述看过",
				principle: "未验证自述原则",
			},
			{
				event: "wp-2",
				domain: "后端工程",
				target: { new: "乐观锁版本号" },
				mode: "solo",
				exposure: "unseen",
				scenario: "并发更新",
				basis: "独立写出版本号校验",
				project: "localhub",
			},
			{
				event: "wp-3",
				domain: "后端工程",
				target: { new: "乐观锁版本号" },
				mode: "solo",
				exposure: "unseen",
				scenario: "重试冲突",
				basis: "独立发现更新行数为0需重读",
				project: "localhub",
			},
			{
				event: "wp-4",
				domain: "后端工程",
				target: { new: "连接池上限" },
				mode: "ai",
				signal: "touched",
				basis: "讲过",
			},
			{
				event: "wp-5",
				domain: "后端工程",
				target: { new: "超时熔断" },
				mode: "ai",
				signal: "touched",
				basis: "讲过",
			},
			{
				event: "xd-1",
				domain: "系统设计",
				target: { new: "状态比对再更新" },
				mode: "solo",
				exposure: "unseen",
				scenario: "并发状态覆盖",
				basis: "独立指出更新前必须校验前置版本是否变化",
				principle: "修改共享状态前先校验前置版本或条件是否仍然成立",
				project: "localhub",
			},
			{
				event: "xd-2",
				domain: "烹饪",
				target: { new: "低温慢煮控温" },
				mode: "solo",
				exposure: "unseen",
				scenario: "牛排受热",
				basis: "独立控制水浴温度不变",
				principle: "保持热源上限低于目标熟度即可避免外部过熟",
			},
		],
	});

	// Idempotent replay of solo works without re-requiring exposure metadata check failure
	const replay = await v.record({
		event: "wp-2",
		domain: "后端工程",
		target: { new: "乐观锁版本号" },
		mode: "solo",
		scenario: "并发更新",
		basis: "独立写出版本号校验",
		project: "localhub",
	});
	expect(replay.status).toBe("already_saved");

	const fullBackend = await v.context({ domain: "后端工程", view: "full" });
	const occ = (
		fullBackend.facets as Array<{ label: string; evidence_level: string; principle: string | null }>
	).find((f) => f.label === "乐观锁版本号");
	expect(occ?.evidence_level).toBe("bridge");
	expect(occ?.principle).toBeNull();

	// Mature domain (>=3 facets) + project + no topic returns cross-domain relevant anchor_pool (excludes unrelated烹饪 & current domain)
	const projCtx = await v.context({
		view: "brief",
		domain: "后端工程",
		project: "localhub",
		task: "practice",
	});
	const projPool = projCtx.anchor_pool as Array<{ domain: string; label: string }>;
	expect(projPool.map((a) => a.label)).toEqual(["状态比对再更新"]);

	// Unrelated topic returns empty anchor_pool rather than irrelevant noise
	const unrelatedPoolCtx = await v.context({
		view: "brief",
		domain: "后端工程",
		topic: "量子比特退相干",
	});
	expect(unrelatedPoolCtx.anchor_pool).toEqual([]);

	// MCP defaults view='brief' and supports checkpoint + quiz pause guide
	const ckptMcp = await mcpRpc(
		"tools/call",
		{
			name: "cognitive_context",
			arguments: { domain: "后端工程", task: "checkpoint" },
		},
		20,
	);
	const ckptBlocks = ckptMcp.result?.content as Array<{ text: string }>;
	expect(JSON.parse(ckptBlocks[0].text)).toHaveProperty("summary.facets");
	expect(ckptBlocks[1].text).toContain("[Cognitive Bridge · checkpoint 执行要点]");
	expect(ckptBlocks[1].text).toContain("拒绝后不再邀练但不影响日常自动留档");

	const quizApi = await exports.default.fetch("https://example.com/api/context", {
		method: "POST",
		headers: { Authorization: "Bearer test-bearer-token", "Content-Type": "application/json" },
		body: JSON.stringify({ domain: "后端工程", task: "quiz", view: "brief" }),
	});
	expect(quizApi.status).toBe(200);
	const quizJson = (await quizApi.json()) as { _guide: string };
	expect(quizJson._guide).toContain("[Cognitive Bridge · quiz 执行要点]");
	expect(quizJson._guide).toContain("反污染与硬暂停");
});

it("clears cold_start as soon as any active note or route exists, and restores it if all events are withdrawn", async () => {
	const v = vault();
	const initial = await v.context({ domain: "后端开发", view: "brief" });
	expect(initial.cold_start).toEqual({
		empty: true,
		required: false,
		seed_prompt_resource: "cognitive-bridge://seed-prompt",
		seed_prompt_path: "/seed-prompt",
	});

	await v.record({
		event: "only-note",
		domain: "_global",
		mode: "note",
		note_kind: "preference",
		basis: "先给输入输出再看代码",
	});
	const afterNote = await v.context({ domain: "后端开发", view: "brief" });
	expect(afterNote.cold_start).toBeUndefined();

	await v.record({ withdraw: "only-note" });
	const afterWithdraw = await v.context({ domain: "后端开发", view: "brief" });
	expect(afterWithdraw.cold_start).toMatchObject({ empty: true, required: false });

	await v.route({
		name: "net-1",
		domain: "计算机网络",
		goal: "理清路由与子网",
		steps: [{ new: "子网掩码划分" }],
	});
	const afterRoute = await v.context({ domain: "后端开发", view: "brief" });
	expect(afterRoute.cold_start).toBeUndefined();
});

it("ranks topic_matches by relevance and evidence rank and handles STEM compound tokens with word boundaries", async () => {
	const v = vault();
	const setup = await v.record({
		events: [
			// Older exact match with stronger evidence must outrank 3 newer weak/noise entries
			{
				event: "stem-1",
				domain: "数据结构",
				target: { new: "O(n log n) 归并排序复杂度", frame: "chain" },
				mode: "solo",
				exposure: "unseen",
				scenario: "递归树展开",
				basis: "独立按层数与每层工作量推出 n log n",
			},
			{
				event: "stem-2",
				domain: "后端开发",
				target: { new: "Redis backlog 排队" },
				mode: "ai",
				signal: "touched",
				basis: "看过队列积压",
			},
			{
				event: "stem-3",
				domain: "后端开发",
				target: { new: "catalog 查询缓存" },
				mode: "ai",
				signal: "touched",
				basis: "看过目录查询",
			},
			{
				event: "stem-4",
				domain: "后端开发",
				target: { new: "日志 logging 脱敏" },
				mode: "ai",
				signal: "touched",
				basis: "看过日志脱敏",
			},
			// Same-score evidence rank tie-breaker: stronger older evidence beats newer weaker evidence
			{
				event: "tie-1",
				domain: "操作系统",
				target: { new: "就绪队列 process 抢占调度机制", frame: "chain" },
				mode: "solo",
				exposure: "unseen",
				scenario: "时间片耗尽",
				basis: "独立追踪就绪队列切换",
			},
			{
				event: "tie-2",
				domain: "操作系统",
				target: { new: "多级反馈 process 队列调度优先级", frame: "slice" },
				mode: "ai",
				signal: "touched",
				basis: "粗略看过",
			},
			// Higher relevance score beats 3 newer weak-score matches (guards b.score - a.score sort)
			{
				event: "rank-exact",
				domain: "操作系统",
				target: { new: "页面置换", frame: "chain" },
				mode: "ai",
				signal: "touched",
				basis: "演示 LRU 置换",
			},
			{
				event: "rank-weak-1",
				domain: "操作系统",
				target: { new: "虚拟内存页表", frame: "slice" },
				mode: "ai",
				signal: "touched",
				basis: "提到页面置换触发缺页中断",
			},
			{
				event: "rank-weak-2",
				domain: "操作系统",
				target: { new: "缺页中断处理", frame: "chain" },
				mode: "ai",
				signal: "touched",
				basis: "提到页面置换换入物理帧",
			},
			{
				event: "rank-weak-3",
				domain: "操作系统",
				target: { new: "工作集模型", frame: "boundary" },
				mode: "ai",
				signal: "touched",
				basis: "提到页面置换抖动问题",
			},
			// STEM compound expressions, mixed CJK+ASCII, and short CJK concept
			{
				event: "stem-5",
				domain: "计算机网络",
				target: { new: "10.0.0.0/26 子网范围计算", frame: "chain" },
				mode: "ai",
				signal: "touched",
				basis: "演示 /26 掩码",
			},
			{
				event: "stem-6",
				domain: "日常判断",
				target: { new: "2026 年度计划复盘" },
				mode: "ai",
				signal: "touched",
				basis: "第26题记录",
			},
			{
				event: "stem-7",
				domain: "模拟电子技术",
				target: { new: "直流偏置 V_BE 判定", frame: "boundary" },
				mode: "ai",
				signal: "touched",
				basis: "讲过导通压降",
			},
			{
				event: "stem-8",
				domain: "模拟电子技术",
				target: { new: "PN 结单向导电性", frame: "slice" },
				mode: "ai",
				signal: "touched",
				basis: "讲过耗尽层",
			},
			{
				event: "stem-9",
				domain: "后端开发",
				target: { new: "VPN 与 pnpm 代理排错" },
				mode: "ai",
				signal: "touched",
				basis: "看过代理排错",
			},
			{
				event: "stem-10",
				domain: "数据结构",
				target: { new: "B+ 树范围查询", frame: "chain" },
				mode: "ai",
				signal: "touched",
				basis: "讲过叶子链表",
			},
			{
				event: "stem-11",
				domain: "计算机组成原理",
				target: { new: "有符号补码表示", frame: "slice" },
				mode: "ai",
				signal: "touched",
				basis: "讲过符号位权值",
			},
			{
				event: "stem-12",
				domain: "后端开发",
				target: { new: "shipments 物流单状态" },
				mode: "ai",
				signal: "touched",
				basis: "看过订单物流",
			},
			{
				event: "stem-13",
				domain: "计算机网络",
				target: { new: "IP 地址分类与转发" },
				mode: "ai",
				signal: "touched",
				basis: "讲过 IP 前缀",
			},
			{
				event: "stem-14",
				domain: "ai agent工程",
				target: { new: "使用Qdrant检索规则" },
				mode: "ai",
				signal: "touched",
				basis: "讲过规则向量库",
			},
		],
	});
	expect((setup.receipts as Array<{ status: string }>).every((r) => r.status === "saved")).toBe(
		true,
	);

	const compHit = await v.context({ view: "brief", topic: "O(nlogn)" });
	expect((compHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"O(n log n) 归并排序复杂度",
	]);

	const procHit = await v.context({ view: "brief", topic: "process 调度" });
	expect((procHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"就绪队列 process 抢占调度机制",
		"多级反馈 process 队列调度优先级",
	]);

	const rankHit = await v.context({ view: "brief", topic: "页面置换" });
	expect((rankHit.topic_matches as Array<{ label: string }>)[0].label).toBe("页面置换");

	const cidrHit = await v.context({ view: "brief", topic: "/26" });
	expect((cidrHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"10.0.0.0/26 子网范围计算",
	]);

	const numHit = await v.context({ view: "brief", topic: "26" });
	expect(numHit.topic_matches).toEqual([]);

	const vbeHit = await v.context({ view: "brief", topic: "V_{BE}" });
	expect((vbeHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"直流偏置 V_BE 判定",
	]);

	const pnHit = await v.context({ view: "brief", topic: "PN结" });
	expect((pnHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"PN 结单向导电性",
	]);

	const pnShortHit = await v.context({ view: "brief", topic: "pn" });
	expect((pnShortHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"PN 结单向导电性",
	]);

	const bplusHit = await v.context({ view: "brief", topic: "B+树" });
	expect((bplusHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"B+ 树范围查询",
	]);

	const compCodeHit = await v.context({ view: "brief", topic: "补码怎么算？" });
	expect((compCodeHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"有符号补码表示",
	]);

	const ipHit = await v.context({ view: "brief", topic: "ip" });
	expect((ipHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"IP 地址分类与转发",
	]);

	const qdrantHit = await v.context({ view: "brief", topic: "Qdrant" });
	expect((qdrantHit.topic_matches as Array<{ label: string }>).map((m) => m.label)).toEqual([
		"使用Qdrant检索规则",
	]);

	// Same scenario across repeated textbook exercises stays solo_once, never promotes to bridge
	await v.record({
		events: [
			{
				event: "ex-1",
				domain: "模拟电子技术",
				target: { new: "根据偏置电路求解静态工作点", frame: "chain" },
				mode: "solo",
				exposure: "unseen",
				scenario: "固定偏置直流工作点求解",
				basis: "独立列回路方程并回验放大区",
				example: "Rb=300k, Rc=2k",
			},
			{
				event: "ex-2",
				domain: "模拟电子技术",
				target: { new: "根据偏置电路求解静态工作点", frame: "chain" },
				mode: "solo",
				exposure: "unseen",
				scenario: "固定偏置直流工作点求解",
				basis: "换阻值后独立求解并回验放大区",
				example: "Rb=470k, Rc=3k",
			},
		],
	});
	const analogFull = await v.context({ domain: "模拟电子技术", view: "full" });
	const qpoint = (
		analogFull.facets as Array<{ label: string; evidence_level: string; solo: number }>
	).find((f) => f.label === "根据偏置电路求解静态工作点");
	expect(qpoint).toMatchObject({ evidence_level: "solo_once", solo: 2 });
});

it("protects domain notes and preferences from _global eviction, searches notes via find, and hides fully-withdrawn targets in brief/search", async () => {
	const v = vault();
	const floodEvents = [
		{
			event: "algo-bg-1",
			domain: "算法与数据结构",
			mode: "note",
			note_kind: "background",
			basis: "仅刷过哈希表和滑动窗口",
		},
		{
			event: "net-pref-1",
			domain: "计算机网络",
			mode: "note",
			note_kind: "preference",
			basis: "要求展开二进制计算步骤",
		},
		{
			event: "life-bg-1",
			domain: "日常判断",
			mode: "note",
			note_kind: "background",
			basis: "晚睡复盘：睡前刷短视频导致入睡推迟",
		},
		// Flood _global with 7 newer preferences and 4 newer background notes
		...Array.from({ length: 7 }, (_, i) => ({
			event: `g-pref-${i + 1}`,
			domain: "_global",
			mode: "note",
			note_kind: "preference",
			basis: `全局偏好-${i + 1}`,
		})),
		...Array.from({ length: 4 }, (_, i) => ({
			event: `g-bg-${i + 1}`,
			domain: "_global",
			mode: "note",
			note_kind: "background",
			basis: `全局背景-${i + 1}`,
		})),
		{
			event: "dead-t-1",
			domain: "废弃域",
			target: { new: "将被撤回的旧例题外壳" },
			mode: "ai",
			signal: "touched",
			basis: "旧记录",
		},
	];
	const floodRev = await v.record({ events: floodEvents });
	expect(floodRev.status).toBe("reclassify");
	await v.record({
		events: floodEvents,
		review: {
			token: String(floodRev.review_token),
			keep: {
				"algo-bg-1": "stage_goal",
				"life-bg-1": "life_context",
				"g-bg-1": "life_context",
				"g-bg-2": "life_context",
				"g-bg-3": "life_context",
				"g-bg-4": "life_context",
				"g-pref-1": "explicit_preference",
				"g-pref-2": "explicit_preference",
				"g-pref-3": "explicit_preference",
				"g-pref-4": "explicit_preference",
				"g-pref-5": "explicit_preference",
				"g-pref-6": "explicit_preference",
				"g-pref-7": "explicit_preference",
			},
		},
	});

	// Domain-specific notes and preferences survive _global flood in brief mode
	const algoBrief = await v.context({ domain: "算法与数据结构", view: "brief" });
	expect((algoBrief.notes as Array<{ event: string }>).map((n) => n.event)).toEqual([
		"algo-bg-1",
		"g-bg-4",
		"g-bg-3",
	]);

	const netBrief = await v.context({ domain: "计算机网络", view: "brief" });
	expect((netBrief.preferences as Array<{ event: string }>)[0].event).toBe("net-pref-1");
	expect((netBrief.preferences as Array<{ event: string }>).length).toBe(7);

	// Full view returns all active notes/preferences without LIMIT truncation
	const globalFull = await v.context({ view: "full" });
	expect((globalFull.preferences as unknown[]).length).toBe(7);
	expect((globalFull.notes as unknown[]).length).toBe(4);

	// find retrieves older/life notes via note_matches even across domains
	const findLife = await v.context({ view: "brief", find: "短视频" });
	expect(
		(findLife.note_matches as Array<{ event: string; domain: string }>).map((n) => n.event),
	).toEqual(["life-bg-1"]);

	// Withdrawing the sole event of a target hides it from known_domains, brief.facets, topic_matches, and find.matches
	await v.record({ withdraw: "dead-t-1" });
	const afterDeadBrief = await v.context({
		domain: "废弃域",
		view: "brief",
		topic: "旧例题外壳",
		find: "旧例题外壳",
	});
	expect(afterDeadBrief.known_domains).not.toContain("废弃域");
	expect(afterDeadBrief.facets).toEqual([]);
	expect(afterDeadBrief.topic_matches).toEqual([]);
	expect(afterDeadBrief.matches).toEqual([]);
});

it("enforces write guardrails: note whitelist, atomic reclassify token, (V0-W)-V1 eviction math, facet label hygiene, and MCP/REST wrappers", async () => {
	const v = vault();

	// 1. Hard validation: missing note_kind, forbidden fields, mixed withdraw/event shape, and invalid facet labels
	await expect(
		v.record({ event: "n-null", domain: "计算机网络", mode: "note", basis: "漏传分类" }),
	).rejects.toThrow("NOTE_KIND_REQUIRED");
	await expect(
		v.record({
			event: "n-ex",
			domain: "计算机网络",
			mode: "note",
			note_kind: "background",
			basis: "带例题",
			example: "题1",
		}),
	).rejects.toThrow("NOTE_FIELDS_FORBIDDEN");
	await expect(
		v.record({
			event: "n-proj",
			domain: "计算机网络",
			mode: "note",
			note_kind: "preference",
			basis: "带项目",
			project: "p1",
			principle: "规律",
		}),
	).rejects.toThrow("NOTE_FIELDS_FORBIDDEN");
	await expect(
		v.record({
			withdraw: "x",
			event: "y",
			domain: "_global",
			mode: "note",
			note_kind: "preference",
			basis: "混写",
		}),
	).rejects.toThrow("MIXED_EVENT_SHAPE");
	for (const badLabel of [
		"第12题 信号量同步顺序",
		"【第三题】子网计算",
		"例题1：静态工作点求解",
		"选择题：RIP 跳数判断",
		"OSPF Area 0 是什么？",
		"换\n行",
		"超".repeat(49),
	]) {
		await expect(
			v.record({
				event: `bad-${badLabel.slice(0, 3)}`,
				domain: "操作系统",
				target: { new: badLabel },
				mode: "ai",
				basis: "讲",
			}),
		).rejects.toThrow("INVALID_FACET_LABEL");
	}
	await expect(
		v.record({
			event: "dup-ex",
			domain: "操作系统",
			target: { new: "信号量互斥" },
			mode: "ai",
			basis: "讲",
			example: "信号量互斥",
		}),
	).rejects.toThrow("INVALID_FACET_LABEL");
	// Legitimate labels with numbers/terms pass
	const okLabels = await v.record({
		events: [
			{
				event: "ok-1",
				domain: "数据库",
				target: { new: "第一范式与函数依赖" },
				mode: "ai",
				signal: "touched",
				basis: "讲",
			},
			{
				event: "ok-2",
				domain: "日常判断",
				target: { new: "选择题命题质量分析" },
				mode: "ai",
				signal: "touched",
				basis: "讲",
			},
		],
	});
	expect((okLabels.receipts as Array<{ status: string }>).every((r) => r.status === "saved")).toBe(
		true,
	);

	// 2. Forged token rejected & full batch rollback when background note triggers reclassify, then partial convert-to-facet succeeds
	const forged = await v.record({
		events: [
			{ withdraw: "ok-1" },
			{
				event: "f-new",
				domain: "操作系统",
				target: { new: "多类产品生产者消费者的信号量同步与互斥" },
				mode: "ai",
				signal: "touched",
				basis: "首讲",
				example: "五格水果盘爸妈放水果",
			},
			{
				event: "n1",
				domain: "计算机网络",
				mode: "note",
				note_kind: "background",
				basis: "首次讲解 OSPF Area 0 骨干区域要求",
			},
			{
				event: "n2",
				domain: "计算机网络",
				mode: "note",
				note_kind: "background",
				basis: "本学期使用 Packet Tracer 完成网络实验",
			},
		],
		review: { token: "forged-token", keep: { n1: "stage_goal", n2: "learning_environment" } },
	});
	expect(forged.status).toBe("reclassify");
	expect(forged.saved).toBe(false);
	expect((forged.issues as Array<{ event: string }>).map((x) => x.event)).toEqual(["n1", "n2"]);
	// Verify atomic rollback: ok-1 was NOT withdrawn and f-new was NOT created
	expect(((await v.context({ domain: "数据库" })).facets as unknown[]).length).toBe(1);
	expect(((await v.context({ domain: "操作系统" })).facets as unknown[]).length).toBe(0);

	// Mutating n2 basis invalidates review_token; wrong keep enum for background also rejected
	const token1 = String(forged.review_token);
	expect(
		(
			await v.record({
				event: "n2",
				domain: "计算机网络",
				mode: "note",
				note_kind: "background",
				basis: "篡改后的实验环境描述",
				review: { token: token1, keep: { n2: "learning_environment" } },
			})
		).status,
	).toBe("reclassify");
	expect(
		(
			await v.record({
				event: "n2",
				domain: "计算机网络",
				mode: "note",
				note_kind: "background",
				basis: "本学期使用 Packet Tracer 完成网络实验",
				review: { token: token1, keep: { n2: "explicit_preference" } },
			})
		).status,
	).toBe("reclassify");

	// Partial reclassification: n1 converted to facet, n2 confirmed as learning_environment using token1
	const fixedBatch = await v.record({
		events: [
			{
				event: "f-new",
				domain: "操作系统",
				target: { new: "多类产品生产者消费者的信号量同步与互斥" },
				mode: "ai",
				signal: "touched",
				basis: "首讲",
				example: "五格水果盘爸妈放水果",
			},
			{
				event: "n1",
				domain: "计算机网络",
				target: { new: "OSPF Area 0 骨干区域要求" },
				mode: "ai",
				signal: "touched",
				basis: "首次讲解 OSPF Area 0 骨干区域要求",
			},
			{
				event: "n2",
				domain: "计算机网络",
				mode: "note",
				note_kind: "background",
				basis: "本学期使用 Packet Tracer 完成网络实验",
			},
		],
		review: { token: token1, keep: { n2: "learning_environment" } },
	});
	expect((fixedBatch.receipts as Array<{ status: string }>).map((r) => r.status)).toEqual([
		"saved",
		"saved",
		"saved",
	]);
	// Replaying n2 after token1 is consumed returns already_saved without needing review
	expect(
		(
			await v.record({
				event: "n2",
				domain: "计算机网络",
				mode: "note",
				note_kind: "background",
				basis: "本学期使用 Packet Tracer 完成网络实验",
			})
		).status,
	).toBe("already_saved");
	expect(
		(
			(await v.context({ domain: "计算机网络", topic: "OSPF Area 0" })).topic_matches as Array<{
				label: string;
			}>
		)[0].label,
	).toContain("OSPF Area 0");
	expect(
		((await v.context({ find: "五格水果盘" })).matches as Array<{ label: string }>)[0].label,
	).toContain("生产者消费者");

	// 3. Over-quota (8 historical preferences + legacy null note_kind): withdrawing visible p3 + adding p9 passes in 1 call; withdrawing hidden p1 + adding p10 triggers BRIEF_WOULD_HIDE on p4
	const vHist = vault();
	await vHist.importData({
		targets: [],
		routes: [],
		events: [
			{
				event: "legacy-null",
				domain: "计算机网络",
				target: null,
				mode: "note",
				scenario: "",
				signal: null,
				basis: "历史无分类笔记",
				example: null,
				principle: null,
				note_kind: null,
				project: "",
				work: null,
				at: "2026-12-01 00:00:00",
				withdrawn: 0,
			},
			...Array.from({ length: 8 }, (_, i) => ({
				event: `p${i + 1}`,
				domain: "_global",
				target: null,
				mode: "note",
				scenario: "",
				signal: null,
				basis: `历史偏好-${i + 1}`,
				example: null,
				principle: null,
				note_kind: "preference",
				project: "",
				work: null,
				at: "2026-12-01 00:00:00",
				withdrawn: 0,
			})),
		],
	});
	expect(
		(
			await vHist.record({
				event: "legacy-null",
				domain: "计算机网络",
				mode: "note",
				note_kind: null,
				basis: "历史无分类笔记",
			})
		).status,
	).toBe("already_saved");
	const mergeVisible = await vHist.record({
		events: [
			{ withdraw: "p3" },
			{
				event: "p9",
				domain: "_global",
				mode: "note",
				note_kind: "preference",
				basis: "合并p3后的新偏好",
			},
		],
	});
	expect((mergeVisible.receipts as Array<{ status: string }>).map((r) => r.status)).toEqual([
		"withdrawn",
		"saved",
	]);

	const mergeHidden = await vHist.record({
		events: [
			{ withdraw: "p1" },
			{
				event: "p10",
				domain: "_global",
				mode: "note",
				note_kind: "preference",
				basis: "仅撤隐藏p1仍会挤掉p4",
			},
		],
	});
	expect(mergeHidden.status).toBe("reclassify");
	expect((mergeHidden.scopes as Array<{ would_hide: string[] }>)[0].would_hide).toEqual(["p4"]);
	// Non-empty vault seed adding a background note also triggers reclassify (no seed bypass); empty-vault seed is exempt
	expect(
		(
			await vHist.record({
				seed: [
					{ event: "sneak-seed", domain: "计算机网络", mode: "note", basis: "试图借seed绕过重审" },
				],
			})
		).status,
	).toBe("reclassify");
	const vEmptySeed = vault();
	expect(
		(
			await vEmptySeed.record({
				seed: [
					{ event: "cold-bg-1", domain: "计算机网络", mode: "note", basis: "大三在修计算机网络" },
				],
			})
		).status,
	).toBe("seeded");

	// _global background dual-window disclosure (limit 2 in domain brief vs limit 3 in global brief)
	const vGlobalWin = vault();
	await vGlobalWin.importData({
		targets: [],
		routes: [],
		events: [1, 2, 3].map((i) => ({
			event: `g${i}`,
			domain: "_global",
			target: null,
			mode: "note",
			scenario: "",
			signal: null,
			basis: `全局背景${i}`,
			example: null,
			principle: null,
			note_kind: "background",
			project: "",
			work: null,
			at: "2026-12-01 00:00:00",
			withdrawn: 0,
		})),
	});
	const dualWin = await vGlobalWin.record({
		event: "g4",
		domain: "_global",
		mode: "note",
		note_kind: "background",
		basis: "全局背景4",
	});
	expect(dualWin.status).toBe("reclassify");
	expect(
		(dualWin.scopes as Array<{ windows: Array<{ window: string; would_hide: string[] }> }>)[0]
			.windows,
	).toEqual([
		{ window: "global_with_domain", limit: 2, would_hide: ["g2"], new_hidden: [] },
		{ window: "global_only", limit: 3, would_hide: ["g1"], new_hidden: [] },
	]);

	// 4. MCP isError:true and REST 409/400/200 wire contract on shared owner vault
	const mcpRev = await mcpRpc(
		"tools/call",
		{
			name: "cognitive_record",
			arguments: {
				event: "wire-bg-1",
				domain: "计算机网络",
				mode: "note",
				note_kind: "background",
				basis: "线上链路重审验证",
			},
		},
		90,
	);
	expect(mcpRev.result?.isError).toBe(true);
	const wireBody = JSON.parse(
		((mcpRev.result?.content ?? []) as Array<{ text: string }>)[0].text,
	) as {
		status: string;
		review_token: string;
	};
	expect(wireBody.status).toBe("reclassify");

	const rest409 = await exports.default.fetch("https://example.com/api/record", {
		method: "POST",
		headers: { Authorization: "Bearer test-bearer-token", "Content-Type": "application/json" },
		body: JSON.stringify({
			event: "wire-bg-1",
			domain: "计算机网络",
			mode: "note",
			note_kind: "background",
			basis: "线上链路重审验证",
		}),
	});
	expect(rest409.status).toBe(409);
	const restRev = (await rest409.json()) as { review_token: string };

	const rest400 = await exports.default.fetch("https://example.com/api/record", {
		method: "POST",
		headers: { Authorization: "Bearer test-bearer-token", "Content-Type": "application/json" },
		body: JSON.stringify({
			event: "wire-bad",
			domain: "计算机网络",
			mode: "note",
			basis: "无分类",
		}),
	});
	expect(rest400.status).toBe(400);

	const mcpSaved = await mcpRpc(
		"tools/call",
		{
			name: "cognitive_record",
			arguments: {
				event: "wire-bg-1",
				domain: "计算机网络",
				mode: "note",
				note_kind: "background",
				basis: "线上链路重审验证",
				review: { token: restRev.review_token, keep: { "wire-bg-1": "learning_environment" } },
			},
		},
		91,
	);
	expect(mcpSaved.result?.isError).toBeFalsy();
	expect(
		JSON.parse(((mcpSaved.result?.content ?? []) as Array<{ text: string }>)[0].text).status,
	).toBe("saved");
});

it("restores scoped evidence and reference-only advice without changing the cloud route", async () => {
	const v = vault();
	const r = await v.route({
		name: "验证",
		domain: "实训",
		steps: [{ new: "扣减边界" }],
		training: {
			project: "test-shop",
			pace: "fast",
			units: [{ ability: "design", goal: "independent", outcome: "构造冲突", later: ["回收"] }],
		},
	});
	await v.record({
		project: "test-shop",
		domain: "实训",
		target: r.current,
		event: "step",
		mode: "solo",
		basis: "独立给出最后一步时序",
		scenario: "同时提交",
		exposure: "unseen",
		attempt: {
			ability: "design",
			first: "pass",
			source: "reasoning",
			fresh: true,
			conditions: { decomposition: "provided", protocol: "guided" },
		},
	});
	const q = { task: "practice", project: "test-shop" };
	const before = await v.exportData();
	expect(await v.context(q)).toMatchObject({
		project_coach: { action: "widen_task", outcome: "构造冲突" },
		route: { unit: { later: ["回收"] } },
	});
	expect(await v.context({ ...q, teaching: { need: "fact" } })).toMatchObject({
		project_coach: { action: "direct_reference", wait: false },
	});
	expect(await v.exportData()).toEqual(before);
});
