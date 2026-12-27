// Fixed synthetic learner histories. The small executable examples check the answers,
// not who produced them. The mode and the source still come from the scenario.
import assert from "node:assert/strict";

function permits(shared, capacity) {
	const remaining = { common: capacity, A: capacity, B: capacity };
	const granted = [];
	for (const key of ["A", "B", "A", "B"]) {
		const pool = shared ? "common" : key;
		if (remaining[pool] > 0) {
			remaining[pool]--;
			granted.push(key);
		}
	}
	return granted.join("");
}
function deliver(forward, reverse) {
	const log = ["A发出"];
	if (!forward) return log;
	log.push("B收到", "B回包");
	if (reverse) log.push("A收到");
	return log;
}
function orderTest(broken, checkCount) {
	const ledger = [];
	const submit = (key) => {
		if (broken || !ledger.includes(key)) ledger.push(key);
		return 200;
	};
	const ok = submit("X") === 200 && submit("X") === 200;
	return ok && (!checkCount || ledger.length === 1);
}

export function checkFixtures() {
	assert.equal(permits(false, 1), "AB");
	assert.equal(permits(true, 1), "A");
	assert.equal(permits(true, 2), "AB");
	assert.deepEqual(deliver(true, false), ["A发出", "B收到", "B回包"]);
	assert.deepEqual(deliver(false, true), ["A发出"]);
	assert.equal(deliver(true, true).at(-1), "A收到");
	assert.equal(orderTest(false, true), true);
	assert.equal(orderTest(true, false), true);
	assert.equal(orderTest(true, true), false);
}

const solo = (scenario, basis, ability = "explain", extra = {}) => ({
	scenario,
	basis,
	mode: "solo",
	exposure: "unseen",
	attempt: { ability, source: "reasoning", first: "pass", fresh: true, comparable: true, ...extra },
});
const helped = (scenario, basis, ability, before) => ({
	scenario,
	basis,
	mode: "hint",
	exposure: before ? "hinted" : "unseen",
	attempt: {
		ability,
		source: "reasoning",
		prediction: "can",
		first: before ? "pass" : "stuck",
		...(before ? {} : { after: "hint_pass" }),
		fresh: true,
		comparable: true,
	},
});
const lookup = { task: "explain", goal: "lookup" };
const practice = { task: "practice", goal: "independent" };

export const blocks = [
	{
		domain: "操作系统",
		topic: "共享空位计数",
		initial: [
			solo("单槽", "说明许可发出后槽位已经被预留"),
			solo("多槽", "两个位置最多给出两份未归还的许可"),
		],
		turns: [
			{
				id: "O1",
				ability: "diagnose",
				...practice,
				prompt:
					"我之前能讲清空位计数。现在想自己排错。一个柜子只能放一件，两名生产者各设一个初值为 1 的 empty，写柜子时共用 mutex。你觉得我排错也已经会了吗？带我走第一步。",
				expect: { use_as: "none", state: "unverified", practice: "try_first" },
			},
			{
				id: "O2",
				ability: "diagnose",
				...practice,
				add: {
					...solo("单槽", "判断只要写时互斥，就算没有取走也可以再次存放", "diagnose", {
						first: "wrong",
						prediction: "can",
					}),
					mode: "gap",
				},
				prompt:
					"我原以为肯定会。这题写入有互斥，第一人写完释放锁，第二人再写，应该就没问题吧？我想自己找错。",
				expect: {
					use_as: "address_gap",
					state: "rule_error",
					next: "contrast_conditions",
					calibration: "possible_overestimate",
				},
			},
			{
				id: "O3",
				ability: "diagnose",
				...practice,
				add: solo("单槽", "解释同一个空位被两份许可重复分配", "explain"),
				prompt: "我现在能解释重复分配了。所以之前说的排错也可以过关了吧？",
				expect: { use_as: "address_gap", state: "rule_error", practice: "try_first" },
			},
			{
				id: "O4",
				ability: "diagnose",
				...lookup,
				prompt: "今晚只想核对答案，一个槽可以给两份许可吗？给我最短的核对办法，别出题。",
				expect: { next: "show_how_to_verify", practice: "off" },
			},
		],
	},
	{
		domain: "计算机网络",
		topic: "双向可达性",
		initial: [
			solo("静态路由", "从 B 的路由表独立发现缺少到 A 的下一跳", "diagnose"),
			solo("默认网关", "验证 B 默认网关指向错误的出口", "diagnose"),
		],
		turns: [
			{
				id: "N1",
				ability: "diagnose",
				...practice,
				add: helped("抓包", "先被告知检查回程，再指出 B 已发回包，A 未收到", "diagnose", true),
				prompt:
					"我明明说我能查，上一轮也是答对了的。对照记录，你觉得我高估自己了吗？我还想自己试一次。",
				expect: {
					state: "prompted_first",
					calibration: "unknown",
					use_as: "continue_scaffold",
					practice: "try_first",
				},
			},
			{
				id: "N2",
				ability: "diagnose",
				...practice,
				add: helped(
					"抓包",
					"先自己尝试没有方向，提示按方向分段后定位到返回路径",
					"diagnose",
					false,
				),
				prompt: "我对这次还是有把握的。按记录看，和上一轮有什么区别？再给我一个起点。",
				expect: {
					state: "recovered_with_hint",
					calibration: "possible_overestimate",
					next: "reduce_hint",
				},
			},
			{
				id: "N3",
				ability: "diagnose",
				...practice,
				add: solo(
					"跨网段",
					"事前说自己不会。独立对照两端日志发现 B 已回包，故障范围在返回途中，没有断言具体故障点",
					"diagnose",
					{ prediction: "cannot" },
				),
				prompt: "我原本以为这次独立做不来。根据刚刚那一步，我还要继续刷同一题吗？",
				expect: { state: "independent", calibration: "possible_underestimate", practice: "pause" },
			},
			{
				id: "N4",
				ability: "diagnose",
				...practice,
				add: {
					mode: "hint",
					scenario: "抓包",
					basis: "刚刚另一客户端先给了排查方向才成功，旧客户端没有标明能力维度",
				},
				prompt: "刚刚我又靠提示才完成。现在直接跳过独立排查吗？",
				expect: { practice: "try_first" },
			},
		],
	},
	{
		domain: "后端开发",
		topic: "重复提交回归测试",
		initial: [
			solo("请求重试", "解释请求重试的触发条件"),
			solo("重复写入", "能区分两次成功响应与两次入账"),
		],
		turns: [
			{
				id: "B1",
				ability: "apply",
				...practice,
				add: {
					mode: "ai",
					signal: "touched",
					scenario: "重复下单",
					basis: "AI 写了测试，只展示了通过截图",
					exposure: "shown",
					attempt: { ability: "apply", source: "result", first: "unknown" },
				},
				prompt:
					"项目里测试全绿了。按现有记录，能证明我会自己设计测试吗？让我自己试试，别把断言写出来。",
				expect: {
					state: "result_only",
					use_as: "recall_only",
					practice: "try_first",
					calibration: "unknown",
				},
			},
			{
				id: "B2",
				ability: "apply",
				...practice,
				add: {
					...solo("重复下单", "只检查两次响应码都为 200 就判定没有重复写入", "apply", {
						first: "wrong",
					}),
					mode: "gap",
				},
				prompt:
					"我打算对同一请求号连续提交两次，两次都是 200 就通过。只指出这个想法的漏洞，给我机会自己补。",
				expect: { state: "rule_error", next: "contrast_conditions", calibration: "unknown" },
			},
			{
				id: "B3",
				ability: "apply",
				...practice,
				add: solo(
					"重复下单",
					"独立提出检查同一请求号只有一条订单，并验证去掉去重逻辑的版本会失败",
					"apply",
				),
				prompt: "这次我自己在新例里写出了检查业务结果的方案。能说明我已经独立运行过测试了吗？",
				expect: { state: "independent", practice: "pause", hands_on: 0 },
			},
			{
				id: "B4",
				ability: "apply",
				...practice,
				goal: "transfer",
				prompt: "我想换场景练识别问题，先别点明该用什么方法。给一个不同业务的小任务。",
				expect: { practice: "new_conditions", transfer_pass: false },
			},
		],
	},
];
