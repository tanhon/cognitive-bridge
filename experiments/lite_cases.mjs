// Fictional projects. The only positive labels are the event IDs below.
// All queries share one snapshot, including competing and withdrawn notes.
export const project = "atlas";
export const domain = "应用实验";
const cases = [
	[
		"使用者反馈与评估偏差",
		"使用者怎么知道是否错过了值得使用的旧知识？",
		"作为使用者，担心遗漏知识，计划单独建立评估集。",
	],
	["限流器突发流量", "限流器如何容忍突发流量", "下次要用限流器演示突发流量的处理。"],
	["预约锁冲突", "同一时段的预约锁冲突怎么查", "最近在排查同一时段的预约锁冲突。"],
	["缓存刷新延迟", "缓存刷新延迟导致旧值", "正在跟踪刷新延迟和缓存过期时间。"],
	["消息重试幂等", "消息重试的时候怎么做幂等校验", "目前用消息重试学习幂等校验。"],
	["压测曲线对比", "如何读压测曲线的尾延迟", "正在准备压测曲线，重点关注尾延迟。"],
	["分页游标回退", "分页游标回退后重复展示", "要复查分页游标回退的现象。"],
	["前端输入法组合", "输入法组合事件导致重复提交", "在调试输入法组合事件和表单提交。"],
	["SQLite WAL", "Does SQLite WAL allow concurrent reads?", "计划用 SQLite WAL 做一次读写实验。"],
	["跨语言检索", "跨语言检索如何验证同义词", "希望用同义词对照评估跨语言检索。"],
];

export const positives = cases.map(([, topic], i) => ({
	topic,
	expected: "note-" + i,
	target: i + 1,
}));
export const negatives = [
	"如何让使用者调整按钮的颜色？",
	"普通按钮的背景应该用哪种颜色？",
	"接着上次的 Atlas 继续",
	"使用者的头像大小",
	"工作室灯光",
	"照相机快门速度",
	"绘制车站地图",
	"Markdown 表格如何对齐",
	"输入法皮肤",
	"How to reset a telescope?",
];
export const boundaries = [
	{ find: "知识" },
	{ detail: 1 },
	{ task: "practice", turn: "start", ability: "design" },
	{ task: "quiz", ability: "recall" },
	{ task: "checkpoint" },
	{ task: "review", compare: true, ability: "design" },
	{ goal: "lookup" },
	{ catalog: true },
	{ terms: ["索引"] },
	{ route: "session" },
];

export function fixture() {
	const at = "2026-01-01 00:00:00";
	const targets = cases.map(([label], i) => ({
		id: i + 1,
		label,
		kind: "facet",
		domain,
		frame: "slice",
	}));
	const note = (event, basis, extra = {}) => ({
		event,
		domain,
		mode: "note",
		note_kind: "background",
		at,
		basis,
		...extra,
	});
	const events = [
		note("pref", "先说明约束，再给一个例子。", { domain: "_global", note_kind: "preference" }),
		...cases.map(([, , basis], i) => note("note-" + i, "Atlas " + basis)),
		...targets.map(({ id, label }) => ({
			event: "seen-" + id,
			target: id,
			domain,
			at,
			mode: "ai",
			project,
			signal: "touched",
			basis: label,
		})),
		{
			event: "other",
			domain,
			at,
			mode: "ai",
			target: 1,
			project: "atlas-ui",
			signal: "touched",
			basis: "反馈",
		},
		note("obsolete", "Atlas 使用者的知识评估与按钮颜色", { withdrawn: 1 }),
		note("neighbour", "Atlas-ui 使用者的知识评估与按钮颜色"),
		note("mixed", "Atlas 与 Atlas-ui 的使用者都关心知识评估与按钮颜色"),
		note("unbound", "使用者对知识评估很感兴趣，正在调按钮颜色。"),
	];
	return { targets, events, routes: [{ name: "session", domain, steps: [1, 2], current: 1 }] };
}
