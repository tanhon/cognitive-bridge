import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BENCHMARK_QUERIES, buildDistractors, CORE_TARGETS } from "./rag_dataset.mjs";

const require = createRequire(import.meta.url);
const cfPkgPath = require.resolve("cf/package.json");
const cfBin = path.join(
	path.dirname(cfPkgPath),
	JSON.parse(fs.readFileSync(cfPkgPath, "utf8")).bin.cf,
);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_PATH = path.join(__dirname, ".cache_bge_m3.json");

const GENERIC_TOKENS = new Set([
	"机制",
	"系统",
	"流程",
	"原理",
	"概念",
	"问题",
	"方法",
	"方式",
	"东西",
	"内容",
	"情况",
	"时候",
	"怎么",
	"什么",
	"如何",
	"为什么",
	"为何",
	"是否",
	"可以",
	"能够",
	"需要",
	"应该",
	"比较",
	"选择",
	"分析",
	"判断",
	"理解",
	"设计",
	"实现",
	"解释",
	"介绍",
	"一下",
	"一个",
	"这个",
	"那个",
	"这些",
]);

function folded(value) {
	return String(value ?? "")
		.normalize("NFKC")
		.trim()
		.replace(/\s+/g, " ")
		.toLowerCase()
		.replace(/ß/g, "ss");
}

function extractTokens(text) {
	const norm = folded(text);
	const tokens = new Set();
	for (const m of norm.matchAll(/[a-z0-9][a-z0-9_+-]{1,}/g)) {
		if (!GENERIC_TOKENS.has(m[0])) tokens.add(m[0]);
	}
	for (const m of norm.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
		const run = m[0];
		if (run.length <= 4 && !GENERIC_TOKENS.has(run)) tokens.add(run);
		for (let i = 0; i < run.length - 1; i++) {
			const bg = run.slice(i, i + 2);
			if (!GENERIC_TOKENS.has(bg)) tokens.add(bg);
		}
	}
	return [...tokens];
}

function lexicalSearch(targets, query, usePrinciple) {
	const qNorm = folded(query);
	const qTokens = extractTokens(query);
	const scored = [];
	for (const t of targets) {
		const labelNorm = folded(t.label);
		const prinNorm = usePrinciple ? folded(t.principle) : "";
		const exNorm = folded(t.example);
		let score = 0,
			labelHits = 0,
			prinHits = 0,
			ctxHits = 0,
			distinctive = false;
		if (
			labelNorm === qNorm ||
			(qNorm.length >= 2 && labelNorm.includes(qNorm)) ||
			(labelNorm.length >= 2 && qNorm.includes(labelNorm))
		) {
			score += 12;
		} else {
			for (const tok of qTokens) {
				const isDist = /[a-z0-9]/.test(tok) || tok.length >= 3;
				if (labelNorm.includes(tok)) {
					labelHits++;
					score += isDist ? 4 : 3;
					if (isDist) distinctive = true;
				} else if (prinNorm && prinNorm.includes(tok)) {
					prinHits++;
					score += isDist ? 4 : 3;
					if (isDist) distinctive = true;
				} else if (exNorm.includes(tok)) {
					ctxHits++;
					score += 1;
				}
			}
			const total = labelHits + prinHits + ctxHits;
			const ok =
				distinctive ||
				labelHits >= 2 ||
				prinHits >= 2 ||
				(labelHits + prinHits >= 1 && total >= 2) ||
				total >= 3;
			if (!ok) continue;
		}
		scored.push({ id: t.id, score, label: t.label });
	}
	scored.sort((a, b) => b.score - a.score || a.id - b.id);
	return scored.slice(0, 3);
}

function loadCache() {
	if (fs.existsSync(CACHE_PATH)) return JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
	return {};
}

function saveCache(cache) {
	fs.writeFileSync(CACHE_PATH, JSON.stringify(cache), "utf8");
}

function runCfEmbedBatch(texts) {
	const t0 = performance.now();
	const body = JSON.stringify({ text: texts });
	const raw = execFileSync(
		process.execPath,
		[cfBin, "ai", "run", "@cf/baai/bge-m3", "--body", body],
		{
			encoding: "utf8",
			maxBuffer: 32 * 1024 * 1024,
			cwd: path.resolve(__dirname, ".."),
		},
	);
	const ms = performance.now() - t0;
	const start = raw.indexOf("{");
	const parsed = JSON.parse(raw.slice(start));
	const vectors = parsed.data ?? parsed.result?.data;
	if (!Array.isArray(vectors) || vectors.length !== texts.length) {
		throw new Error(`Unexpected bge-m3 output shape: keys=${Object.keys(parsed).join(",")}`);
	}
	return { vectors, ms };
}

function normalizeVec(v) {
	let norm = 0;
	for (let i = 0; i < v.length; i++) norm += v[i] * v[i];
	norm = Math.sqrt(norm) || 1;
	return v.map((x) => x / norm);
}

function dot(a, b) {
	let s = 0;
	for (let i = 0; i < a.length; i++) s += a[i] * b[i];
	return s;
}

function ensureEmbeddings(texts, cache, timings) {
	const missing = [...new Set(texts)].filter((t) => !cache[t]);
	for (let i = 0; i < missing.length; i += 16) {
		const chunk = missing.slice(i, i + 16);
		const { vectors, ms } = runCfEmbedBatch(chunk);
		timings.push({ batchSize: chunk.length, ms });
		for (let j = 0; j < chunk.length; j++) {
			cache[chunk[j]] = normalizeVec(vectors[j]);
		}
		saveCache(cache);
	}
}

function vectorSearch(targets, textFn, queryVec, cache, minSim) {
	const scored = [];
	for (const t of targets) {
		const vec = cache[textFn(t)];
		const sim = dot(queryVec, vec);
		if (sim >= minSim) scored.push({ id: t.id, score: sim, label: t.label });
	}
	scored.sort((a, b) => b.score - a.score || a.id - b.id);
	return scored.slice(0, 3);
}

function hybridSearch(targets, textFn, query, queryVec, cache, minSim) {
	const lex = lexicalSearch(targets, query, true);
	const vec = vectorSearch(targets, textFn, queryVec, cache, minSim);
	const byId = new Map();
	for (const r of lex)
		byId.set(r.id, { id: r.id, label: r.label, lex: r.score, vec: 0, both: false });
	for (const r of vec) {
		const cur = byId.get(r.id);
		if (cur) {
			cur.vec = r.score;
			cur.both = true;
		} else byId.set(r.id, { id: r.id, label: r.label, lex: 0, vec: r.score, both: false });
	}
	const merged = [...byId.values()].sort(
		(a, b) =>
			Number(b.both) - Number(a.both) ||
			b.vec + (b.lex > 0 ? 0.15 : 0) - (a.vec + (a.lex > 0 ? 0.15 : 0)) ||
			b.lex - a.lex,
	);
	return merged.slice(0, 3);
}

function evalMethod(name, fn) {
	const groups = { same_domain: [], cross_domain: [], surface_trap: [], no_anchor: [] };
	const details = [];
	const t0 = performance.now();
	for (const q of BENCHMARK_QUERIES) {
		const hits = fn(q);
		const hitIds = hits.map((h) => h.id);
		if (q.expected.length > 0) {
			const hit = q.expected.some((e) => hitIds.includes(e));
			const top1 = q.expected.includes(hitIds[0]);
			groups[q.group].push({ hit, top1 });
		} else {
			groups[q.group].push({ fp: hitIds.length > 0, count: hitIds.length });
		}
		details.push({
			qid: q.id,
			group: q.group,
			expected: q.expected,
			hits: hits.map(
				(h) =>
					`${h.id}:${h.label.slice(0, 10)}(${typeof h.score === "number" ? h.score.toFixed(2) : (h.vec || h.lex).toFixed(2)})`,
			),
		});
	}
	const scanMs = performance.now() - t0;
	const rate = (arr, k) => `${arr.filter((x) => x[k]).length}/${arr.length}`;
	return {
		name,
		sameRecall3: rate(groups.same_domain, "hit"),
		sameTop1: rate(groups.same_domain, "top1"),
		crossRecall3: rate(groups.cross_domain, "hit"),
		crossTop1: rate(groups.cross_domain, "top1"),
		trapFP: rate(groups.surface_trap, "fp"),
		noAnchorFP: rate(groups.no_anchor, "fp"),
		scanMs: Number(scanMs.toFixed(2)),
		details,
	};
}

function main() {
	const targets20 = CORE_TARGETS;
	const targets120 = [...CORE_TARGETS, ...buildDistractors(100)];
	const txtBasic = (t) => `${t.label}\n领域：${t.domain}\n例子：${t.example}`;
	const txtPrinciple = (t) => `${t.label}\n原则：${t.principle}`;

	const allTexts = [
		...BENCHMARK_QUERIES.map((q) => q.query),
		...targets120.map(txtBasic),
		...targets120.map(txtPrinciple),
	];
	const cache = loadCache();
	const timings = [];
	ensureEmbeddings(allTexts, cache, timings);

	// Measure single-query real remote embedding latency (3 fresh probes not in cache if needed, or 1 live probe)
	const probeTexts = [
		"单次查询延迟实测：如何判断因果与相关？",
		"单次查询延迟实测：合同重复履行核对编号",
		"单次查询延迟实测：期权时间价值衰减",
	];
	const singleLatencies = probeTexts.map((p) => Number(runCfEmbedBatch([p]).ms.toFixed(0)));

	for (const [label, pool] of /** @type {const} */ ([
		["N=20 (当前小库)", targets20],
		["N=120 (成长中规模库)", targets120],
	])) {
		console.log(`\n==================== ${label} ====================`);
		const rows = [
			evalMethod("M1 词法(label+example)", (q) => lexicalSearch(pool, q.query, false)),
			evalMethod("M2 P1词法(+principle)", (q) => lexicalSearch(pool, q.query, true)),
			evalMethod("M3 bge-m3(label+ex) >=0.55", (q) =>
				vectorSearch(pool, txtBasic, cache[q.query], cache, 0.55),
			),
			evalMethod("M4 bge-m3(label+ex) >=0.60", (q) =>
				vectorSearch(pool, txtBasic, cache[q.query], cache, 0.6),
			),
			evalMethod("M5 bge-m3(+principle) >=0.55", (q) =>
				vectorSearch(pool, txtPrinciple, cache[q.query], cache, 0.55),
			),
			evalMethod("M6 bge-m3(+principle) >=0.60", (q) =>
				vectorSearch(pool, txtPrinciple, cache[q.query], cache, 0.6),
			),
			evalMethod("M7 混合(P1+原理向量>=0.58)", (q) =>
				hybridSearch(pool, txtPrinciple, q.query, cache[q.query], cache, 0.58),
			),
		];
		console.table(rows.map(({ details: _details, ...summary }) => summary));

		if (label.startsWith("N=120")) {
			console.log(
				"\n--- 关键差异案例明细 (N=120: M2 P1词法 vs M5 原理向量>=0.55 vs M6 >=0.60 vs M3 常规向量>=0.55) ---",
			);
			const m2 = rows[1].details,
				m3 = rows[2].details,
				m5 = rows[4].details,
				m6 = rows[5].details;
			for (let i = 0; i < BENCHMARK_QUERIES.length; i++) {
				const q = BENCHMARK_QUERIES[i];
				console.log(
					`[${q.id}/${q.group}] exp=${JSON.stringify(q.expected)} | M2=${JSON.stringify(m2[i].hits)} | M3=${JSON.stringify(m3[i].hits)} | M5=${JSON.stringify(m5[i].hits)} | M6=${JSON.stringify(m6[i].hits)}`,
				);
			}
		}
	}
	console.log("\n=== 真实单次远程 bge-m3 推理延迟 (ms, via cf ai run) ===", singleLatencies);
	if (timings.length) console.log("=== 批量回填延迟样本 ===", timings.slice(0, 5));
}

main();
