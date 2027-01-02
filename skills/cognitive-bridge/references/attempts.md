# 一次尝试能证明什么

## 怎么看变化

只问“我这次比上次好在哪”时，查询 `{"topic":"共享容量计数","ability":"explain","task":"review"}`。即使此前在带练，也只回答本轮的复盘问题。用户明确要继续练并对照时才用 `task=practice` 加 `compare=true`。

1. 先看 comparison.latest_recorded 与 previous_recorded。它们指最近入档和再前一次同动作、同项目、同为实操或非实操的记录。没有上一条就不比较。若今天尚未入档，用眼前回答对照最近记录，不能把眼前表现算两次。basis 只给短摘录，关键条件不完整时核对原记录。
2. last_help 与 first_independent_after_help 是最近帮助和随后首次可比独立成功的事件编号。若中间另有未标动作的帮助，仍待核实。independent_after_help 的 within_interval 表示间隔不足 24 小时，spaced 表示至少 24 小时，都只代表最近一次表现。先前的提示记录不能充当独立复测基线。
3. delayed_pass 要求同一动作连续两次独立通过、后一次可比且间隔足够。transfer_pass 还需用户自行识别新条件，旧场景不能换个名字就当迁移。保持和迁移互不替代。
4. 只有成品时填 source=result，可选 author 为 ai、joint、user 或 unknown。即使用户是作者也不能凭成品推断独立完成。设计思路记 reasoning，亲自执行且观察结果才记 operation，不把前者升级为后者。

先确定这次需要用户做的那个动作。例如“会说为什么要共用一个 empty”和“能从并发执行顺序中找出超卖”分开查。正常答疑先解决原问题，不为凑记录追问。没有可核对的过程就保留未知。只有自述时照旧用 self，别虚构题目和预测。

## 先选投入程度

| 用户的实际目标         | 本轮 goal   | 什么时候停                             |
| ---------------------- | ----------- | -------------------------------------- |
| 一次性了解             | reference   | 给结论和必要限制                       |
| 低频、容易查且能验证   | lookup      | 示范去哪查、怎样判断结果有效           |
| 近期必须自己做关键判断 | independent | 能在新例中独立完成该步                 |
| 以后仍会反复用         | retain      | 下次有真实机会时看能否隔段时间独立完成 |
| 需要识别陌生问题       | transfer    | 场景改变后能主动找到适用原理并解释边界 |

听用户的具体用途。目标不清就留空。重要且出错代价高的判断可以建议本人练，易查的参数仍可查用。目标只对这次查询有效，用户愿意练才传 task=practice 或 quiz。只查资料和普通讲解不出题。

## 记录一条可核对的尝试

用户事前说“我可以自己解释单槽为什么互斥”，新例中先说想不出，随后听到“两个生产者各自拿到了什么”才解释了冲突。下面是 record 的模拟输入。

```json
{
	"event": "trial-slot-01",
	"domain": "并发",
	"target": { "new": "共享容量计数" },
	"scenario": "单槽共用",
	"mode": "hint",
	"exposure": "unseen",
	"basis": "事前说能独立解释。先想不出，提示检查两个生产者的许可后，指出各设一个 empty 会重复分配同一空位。",
	"attempt": {
		"ability": "explain",
		"source": "reasoning",
		"first": "stuck",
		"after": "hint_pass",
		"prediction": "can",
		"comparable": true,
		"fresh": true
	}
}
```

- 顶层 exposure 只描述首答之前。AI 已点明关键方向填 hinted，已给答案填 shown，不清楚填 unknown。若 AI 抢先提示后用户完成，mode=hint，first=pass，exposure=hinted，省略 after。无法判断无提示会怎样。
- ability 填实际观察到的动作。recognize 识别、recall 回忆、explain 解释原理、express 组织表达、apply 应用、diagnose 排错、transfer 迁移、boundary 判断边界、design 设计、trace 追踪、implement 实际修改、verify 验证。讲清现象却忘了术语时区分 explain 和 recall。
- source 填 reasoning 或 operation 时，basis 应能定位到本人说出的关键判断或实际操作。operation 另需 project 和 work。只见成品用 result，配 ai + touched。自述用 report 配 self。外部代做无法排除，不把“有仓库、有截图”当成独立证据。
- first 记录 pass、stuck、wrong 或 unknown。明确套错规则才用 gap + wrong，写出错用的条件。卡住没答案可用 ai + touched 和 stuck。首答卡住或错误才有 after，可填 hint_pass、shown 或 self_corrected。自行纠正须未被提示，后续用同一场景的新例再验。
- fresh 表示不能照搬已知答案。独立做对新例、有直接依据、未提前透露关键步骤才记 solo。prediction 仅在事前明确说能或不能独立完成该动作时填 can 或 cannot。comparable 只在对照的动作、难度和帮助条件相符时填 true。缺项宁可不判断。
- 变式真正改变关键条件时，主动联系原理记 transfer=spontaneous，被点明联系记 prompted。仅换数字不算。沿用同一动作比较跨场景表现，避免把一次解释升级为独立实操。

项目里的口述、推理也传 `project`。`implement` 的独立通过需本人操作并写 `work`，只提出测试设计可用 `verify` 和 `reasoning`，没有实操次数。`attempt.hint_level` 可选，指实际最高帮助。首答前已提示与首答后才得到提示分开记录，详见 [project-practice.md](project-practice.md)。

## 怎么接着帮

按 ability 查询 detail_state.learning。at 是最后一次相关证据的时间。历史成功保留，historical_only=true 或 next=refresh_key_step 时，简短接回关键一步，当前是否能做仍待观察。24 小时只用于试验里划分间隔，不是遗忘判定。

先卡住就给一个线索，提示后做对下次少给一步，独立成功后让用户先做判断，AI 只核对。用错规则就对照两个条件只差一处的场景。只有观察到真实表现才继续更新。用户要求直接给答案时照办，禁止把 AI 给出的答案再计作独立表现。

## 一步答对可以说明什么

老师指定了要分析的两个读写动作，学员自行构造了新例的交错顺序。只要没有泄露这一步的关键答案，允许单独记录该步的无提示成功。

```json
{
	"event": "demo/step",
	"project": "示例",
	"domain": "后端",
	"target": { "new": "条件检查" },
	"scenario": "两个请求竞争",
	"mode": "solo",
	"basis": "老师已选好读写动作，学员自行给出交错顺序。",
	"exposure": "unseen",
	"attempt": {
		"ability": "boundary",
		"first": "pass",
		"fresh": true,
		"source": "reasoning",
		"hint_level": 0,
		"conditions": { "decomposition": "provided", "protocol": "guided" }
	}
}
```

查询结果为 `scoped_pass`。若老师给出了交错顺序的关键步骤，应改用 `hint` 和实际的曝光条件。若看过本题完整解法，标明 `materials=answer` 和 `exposure=shown` 或 `after=shown`。仅仅在开头要求循序渐进不会增加提示等级。

`comparison.prior_independent` 是较早的整项独立证据。前后条件变化会显示 `conditions_changed`，不能直接解释为水平提升或下降。旧档案缺字段时不补猜。
