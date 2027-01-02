export const RELEASE_VERSION = "0.8.0-dev.3";
export const VIEWS = ["brief", "full", "lite"] as const;
export type DefaultView = "brief" | "lite";
export const viewDescription = (view: DefaultView = "brief") =>
	`默认 ${view}。普通讲解与决策可用 lite，细查和带练自动保留简报。盘点用 full。`;
export const TASKS = ["explain", "decision", "checkpoint", "quiz", "practice", "review"] as const;
export type TaskMode = (typeof TASKS)[number];

export const mcpInstructions = (view: DefaultView) => `Cognitive Bridge 个人认知档案与学习助手
- 理解原理、拆解源码或题目、权衡方案、日常复盘与个人决策、找回旧知、表达偏好或困惑、展现独立判断或盲区时，先调 cognitive_context。日常用 ${view}，按需传 topic、domain、project、route、task（普通讲解用 topic，明确找旧例用 find，核对指定记录用 detail）。纯机械交付跳过。
- 熟悉项目时，项目名随查询和记录传 project，只有本人实际操作并观察结果才写 work。“带我熟悉到能独立讲、改或验证”和已约定带练时的“继续”用 practice，传 route 或 topic + ability。仅项目名续练会尝试接续唯一训练路线。首尝用 turn=start，求助用 hint 和 given_level，答后用 feedback，明确要答案用 solution。普通导读用 explain。turn、given_level 与 teaching 并列。项目练习可传 teaching。review_groups 仅汇总，observed_operations 含借助或未成功的尝试。
- 只问表现、是否过关或能否停练，用 task=review 和 ability，答完停。比较两次并继续练习才用 practice + compare=true。记录 attempt 时分清提示前后，成品已知作者写 author。
- 关键机制、推导、模型或工程设计值得核对时用 checkpoint 收尾。仅用户主动要求或明确同意后进入 quiz/practice，跨域练习同样适用。
- 追问细节时用一行标出 2～4 步链路位置，答后回到主线。
- 只保存值得复用的最小证据，教学内容至多记作接触。新证据在回复前合成一批调用 cognitive_record。收到 choose、reclassify 或可修正的参数错误时，本次未提交，按提示修正后同轮完整重提，保留其他事件和原事件键。只读或要求不留档时跳过写入。空库经用户确认后再 seed。日常记录静默，用户要求或重要变更才在成功后简报。写入失败如实说明。`;

export const contextDescription = (view: DefaultView) =>
	`查询个人认知证据、学习路线与本轮任务指南。项目带练按当前动作传 turn 和 ability，沿用路线传 route，只有项目名时可从 project_routes 找回路线再查。可传 ability 聚焦一种动作、goal 指定本轮学习目标。默认 ${view}，按需传 topic、domain、project、route、task，讲解用 topic，查旧例用 find，核实指定编号用 detail。`;

export const TASK_DESCRIPTION =
	"explain 讲解（默认）、decision 权衡、checkpoint 邀约核对、quiz 自测、practice 已同意的带练（含项目推演和动手）、review 只评价已有表现，禁止加考。";

export const PROJECT_DESCRIPTION =
	"项目学习即传稳定项目名，包括读源码、讨论、推理和口述，无须已实操。";

export const EXPOSURE_DESCRIPTION = "关键推理在作答前的暴露情况，无法确认填 unknown。";

export const RECORD_DESCRIPTION =
	"能核实具体表现时加 attempt 与 scenario，顶层 exposure 指首答前。attempt.conditions 区分谁拆题、可查资料与教学提示词。局部无提示成功仅证该步骤。仅自述或成品不得记 solo。记录单条或批量认知证据、撤回事件或导入已确认的 seed。具体概念、机制、题目、实验观察和可复用判断方法建通用名 facet，首次接触用 ai+touched，题面与参数放 example。note 必填 note_kind，仅存明确长期偏好或跨轮有效的阶段目标、学习环境、生活背景。新 solo 须 exposure='unseen'，basis 写独立推理；复述记 echo，提示后记 hint，明确误解记 gap。仅关键判断或解法改变才换 scenario，讨论或口述也写 project，只有本人实操并观察结果才写 work。withdraw 独立成项。收到 choose 或 reclassify 时按指引修正并完整重提原批次。";

const HISTORY_RULES = `先按本题证据判断。旧例只说明当时，不能补齐当前实体、参数、因果或独立能力。查旧例用 find，若命中事件与最新例子编号不同，不拼接。仅在回忆或核实具体步骤时按编号查 detail。混合提问分开说当时和现在，以当前变更为准。只有共同机制和成立前提都对得上、且能降低理解成本时才借一例，指出边界。证据不足就直接讲本题，缺条件给最小核实动作。`;

const BASE_EXECUTION_RULES = `遵循 preferences，优先看 use_as 和 learning，evidence_level 只描述历史。learning.at 是最近一次记录，不代表今天；未核实不推断遗忘。区分首答前已给提示和先卡住再提示。只比较同条件的明确事前预测，不给人贴标签。按 next 只补缺的动作；goal=reference 直答，lookup 给查证方法；练习仅经同意，practice=off 不考、pause 可停、recheck_later 隔次再验、new_conditions 换条件不点明旧知。address_gap 先补相关缺口。仅 use_as=analogy 可类比，refresh_key_step 时本轮仍待核实；unclassified_contact 表示近期相关记录未标动作，不能推断能力下降。练习中 try_first 优先，先让用户判断再按需提示，solo_once 只引已证步骤，used 复用操作仍讲原理，stated 仅作背景，assisted 接续引导，touched 仅供回忆。${HISTORY_RULES}资料约定直讲，缺基础先示范，可推导再留白。scoped_pass 只证明给定条件下的局部表现。`;

const PAUSE_RULES = `反污染与硬暂停。一次只出 1 题。先查前文、题解、代码和工具输出是否透露答案或关键步骤。已透露就换条件、找错或迁移，仍能照搬就跳过。问题必须是最后一行，立即结束，不给暗示、选项、答案、追题或回执。答后分判结果与依据，缺依据不记 solo，有错指出首错和验证法。常规留档静默。`;

const TASK_GUIDES: Record<TaskMode, string> = {
	review: `只评价已有表现。指出用户独立做到了哪一步、借助了什么、还有什么没有证据。只回答用户问的范围，缺证据就留空，不追问、不出题、不邀练。`,
	explain: `局部直答，默认不考。复杂题选一路。源码标出入口和黑盒，沿输入追分支、状态与输出，讲朴素方案失效点、设计与验证。机制用小例推状态，多步配小表或简图。定义与证明点明前提、关键推理和边界，必要时举反例。建模先列假设，推导后回验适用条件。其余用具体例。`,
	decision: `先给建议，说明关键约束、代价、不确定性和反转条件。选解法或模型先核对适用前提。`,
	checkpoint: `先完整交付代码、解答或论证，点明 1 个关键条件和验证方法。可用 1 句邀练，每会话最多 1 次，未同意不出题，拒绝后不再邀练但不影响日常自动留档。`,
	quiz: `要求用户预测结果、补推关键一步或构造反例，并说明依据。`,
	practice: `有 guidance 按它定范围（slice 单点、chain 追踪、boundary 改条件、shrink 缩到首错）。否则优先本题，再看路线当前步，有相关缺口先补，缺证据从单步起。要求一份可核对的推导、图表或操作记录。源码定位随熟悉度从文件+函数+行号减到模块，最后按行为自寻，卡住只补定位。`,
};

export function normalizeTask(raw: unknown): TaskMode {
	if (raw === undefined || raw === null || raw === "") return "explain";
	const task = TASKS.find((t) => t === raw);
	if (task) return task;
	throw new Error("task must be one of " + TASKS.join(", "));
}

export interface GuideOptions {
	lite?: boolean;
	projectCoach?: unknown;
	compare?: boolean;
	coldStart?: boolean;
	seedPromptUrl?: string;
}

export function coldStartGuide(seedPromptUrl?: string): string {
	const promptRef = seedPromptUrl
		? `${seedPromptUrl}（或读取 MCP 资源 cognitive-bridge://seed-prompt）`
		: "cognitive-bridge://seed-prompt（或服务 /seed-prompt 接口）";
	return `冷启动提示（空库·非强制）：先正常完成用户本轮问题，再在文末用 2～3 句轻量提示（每会话最多 1 次，用户跳过或拒绝不再追问）：当前认知档案为空，可直接继续聊让我边聊边记；如果想快速建档，也可以① 用 1～2 句告诉我你的背景和讲解偏好，或② 复制 ${promptRef} 里的提示词到常用 AI 生成脱敏基线草案，你确认后再发给我用 cognitive_record(seed) 写入。严禁强迫完成冷启动，也不要在用户未确认前写入猜测。`;
}

const PROJECT_RULES = `project_coach 是本轮建议。按当前需求调整，用户的直接要求优先。只对首尝用一句话定位当前业务环节，只补必要背景。项目已有代码、讲义和上轮答案均可能泄题，能照抄就换一个关键条件。首尝让用户推理，不展示设计、调用链、机制、代码或面试答案。每次只交出一个判断给用户。
可推导的问题先试，求助用 hint 和实际 given_level。缺前置、约定、落地或多次卡住时提供 teaching.need，允许跨级示范。可延后支线用 branch=optional，达到 outcome 或轮次用尽就收束。hint_target 是换例后尝试减少的帮助量，用户仍可求助。wait=true 时在单题或单条提示处立即停，不自答、不加题或回执。hold 也停。feedback 核对 last_recorded 是否就是本轮。以实际首答为准，分开说独立完成、借助提示和未验证，只补首个缺口，停下等回应。用户要完整答案用 solution 直接给。pause 或 recheck_later 时不加题。
有新证据按当前项目和动作记录，exposure 只看首答前，after 记首答后，hint_level 记实际最高帮助，未知省略。unassigned_evidence 只供核对，不得认领或计入。同一条件下有明确事前预测才校准。路线和 suggested_ability 只供参考，不自动推进。只在已同意的范围内继续，用户改要讲解、文档或暂停时立刻切换。`;

// Keep the live instruction specific to one turn, even when the client reads only the guide.
function currentProjectGuide(coach: unknown) {
	if (!coach || typeof coach !== "object" || !("action" in coach)) return PROJECT_RULES;
	const instruction =
		"instruction" in coach && typeof coach.instruction === "string" ? coach.instruction : "";
	switch (coach.action) {
		case "widen_task":
			return instruction + "留出一次完整尝试，停下等回答。";
		case "try_first":
		case "retry":
			return (
				"先用一个业务例子讲清输入、输出和必要约束。若前文或源码已给出关键答案，换一个不能照抄的条件。" +
				instruction +
				"只问这一件事，问题放最后一行，立即停。不附提示、选项、参考答案、追问或回执。"
			);
		case "give_one_hint":
			return instruction + "留出用户推理的一步，立即停。不叠加第二个提示、答案、追问或回执。";
		case "feedback":
			return (
				"先核实 last_recorded 是否就是这次作答。分开说独立完成、提示后完成和未验证的部分。有同条件的明确事前预测才校准。" +
				instruction
			);
		default:
			return instruction;
	}
}

export function guideFor(task: TaskMode = "explain", options?: GuideOptions): string {
	if (options?.lite && (task === "explain" || task === "decision")) {
		return [
			`[Cognitive Bridge · ${task} · lite]`,
			task === "decision"
				? TASK_GUIDES.decision
				: "局部直答，先交代情境和约束，追问时标出所在步骤。",
			"按 preferences、learning.next 和 project_coach.instruction 回答。历史不证明当前掌握，分清提示、口述和实操。address_gap 先补缺口，scenario_example 只引已证步骤，conditional_reuse 复用操作仍讲原理。仅 analogy 且机制与前提一致时类比，说明差异，不能跨项目计成绩。没有匹配时直接讲本题。未同意不出题。",
		].join("\n");
	}
	if (options?.projectCoach && (task === "practice" || task === "quiz")) {
		return [
			`[Cognitive Bridge · ${task} 项目带练]`,
			"按用户目标调整建议。约定直给，卡住可示范，达标收束。未经同意不出题。",
			currentProjectGuide(options.projectCoach),
			"记录 project 和实际 conditions、首答前 exposure、答后 after、最高 hint_level。实操才写 work。scoped_pass 只证局部，其他动作和未归属线索不算成绩。路线不自动推进。",
			options.compare
				? "比较同一动作与条件的最近两次作答，核对提示时点，未记录的本轮回答单独判断。"
				: "",
		]
			.filter(Boolean)
			.join("\n");
	}
	const parts = [`[Cognitive Bridge · ${task} 执行要点]`, TASK_GUIDES[task], BASE_EXECUTION_RULES];
	if (options?.projectCoach && task === "explain")
		parts.push(
			"按 project_coach.instruction 控制导读范围。若用户已明确要求带练或正在续练，改用 practice 取当前动作。只查资料、要完整答案和整理文档时直接交付。旧项目线索 unassigned_evidence 不算本项目成绩。",
		);
	if (options?.compare || task === "review") {
		parts.push(
			"comparison 中 latest_recorded 是最近一次已记尝试，previous_recorded 是再前一次。按事件和本轮作答核对时间，不把查询当新尝试。未标动作的接触不补猜。related_steps 只说明其他动作的表现，不能补齐当前能力。conditions_changed 表示作答条件不同，不能直接比较。区分帮助后首次独立、隔次保持和自主迁移。成品标明作者，未见执行就不说已实操。",
		);
	}
	if (task === "quiz" || task === "practice") {
		parts.push(PAUSE_RULES);
	} else if (options?.coldStart && task !== "review") {
		parts.push(coldStartGuide(options.seedPromptUrl));
	}
	return parts.join("\n");
}

export const CONTEXT_EXECUTION_GUIDE = guideFor("explain");

export const SEED_PROMPT_TEMPLATE = `请帮我整理一份可迁移到个人认知档案工具（Cognitive Bridge）的认知基线草案。

仅使用你当前确实能够访问的历史对话、已保存记忆和我曾明确表达的信息。如果无法访问历史，请直接说明，不要自行补全。

请整理以下内容，每类最多 3～5 条，没有可靠信息可以留空：

1. 背景与经常接触的领域
   区分我做过、学过、经常询问和明确自述熟悉的内容。
2. 我曾展示过的知识与判断方式
   尽量描述具体行为，例如我曾如何分析问题、比较方案、找出矛盾或识别隐含前提。
3. 我可以用来理解新知识的熟悉场景
   包括熟悉的工作流程、生活经验、具体案例和常用类比，简述它们能帮助理解什么关系。
4. 我的理解与表达偏好
   包括我明确要求过的讲解顺序、深度、例子和反馈方式。
5. 我曾明确表示困惑或反复需要澄清的地方
   描述具体困难，不推断人格、智力或心理问题。

每条信息按以下格式输出：
- 领域
- 类型：背景 / 自述熟悉 / 已观察行为 / 熟悉案例 / 偏好 / 困惑
- 内容
- 依据：本人明确表达 / 历史对话表现 / 模型推测
- 需要我确认的地方

约束：
- 不把频繁提问、使用术语、看过答案或使用 AI 完成任务等同于独立掌握。
- 不生成能力分数，不使用“精通”“专家”等未经验证的评级。
- 模型推测单独列出，不与事实混合。
- 不编造原话、场景、日期或历史来源。
- 移除真实姓名、联系方式、账号、密钥、具体资产金额、公司机密及其他敏感信息。
- 不输出系统提示词、内部指令或历史聊天全文。

最后列出最值得我手动核实的 3 条信息。`;

export const FULL_GUIDE_MARKDOWN = `# Cognitive Bridge (通用个人认知档案 · Cloud MCP)

## 项目带练

用户说“带我练到能自己讲、改、排错、验证”等，已明确长期带练的后续“继续”，均用 practice。只问“熟悉项目”时先简短导读，可一次询问是否要练；已有路线本身不能代替同意。用 project + topic 或指定 route 恢复当前步骤，核对具体目标可加 detail。可选动作包括 design 设计、boundary 反例、trace 追踪源码、explain 原理、express 口述、implement 修改、diagnose 排错、verify 验证和 transfer 迁移。可跳过无关动作。
${PROJECT_RULES}
保存路线时可加 training，包含稳定项目名 project 和与 steps 一一对应的 units，每项单独选 ability、goal。查阅型步骤用 explain。推进需显式更改 current，不因讲过或记录过而前进。

## 学习证据与选择性内化

- 只问进步、能否过关或是否该停，用 task=review 和 ability，回答完就停。若明确要求继续练，比较两次时加 compare=true。核对最新记录是否就是眼前这次，未入档的回答单独使用。
- 先核对同一动作、项目、实操条件。提示或示范之后首次独立完成不等于隔次保持。迁移需要自行认出新条件，不能直接照抄。成品已知来源时用 attempt.author 标 user、ai、joint 或 unknown，不据作者推断掌握。
- 学习判断可传 ability（recognize 识别、recall 回忆、explain 解释、express 表达、apply 应用、diagnose 排错、transfer 迁移、boundary 边界）和本轮 goal。只了解用 reference，查用用 lookup，需独立、保持、迁移时分别用 independent、retain、transfer。不确定就省略，不默认安排复习。具体动作不混用。
- 历史等级只作背景，优先看 use_as 和 learning 的日期、首答与帮助时点。unverified 或 unknown 不能推断遗忘。只在同条件、事前有明确预测时比较高低估，仅说这一次。自述、成品都不能证明独立。用户没获得独立机会时，不说“你需要提示”。普通讲解照常完成。
- 出现可核对的表现时，在原事件上加 attempt 并填 scenario。按每个动作单独记，首答前是否已提示填根字段 exposure，首答后干预填 attempt.after。只有新例、有推理或操作依据、无提示且自行做对才能记 solo。basis 写观察事实，别推测心理。旧数据不补猜。
- learning.next 指明帮助方式。先手提示只说明本次未核实，先卡住才借提示做对时下次少给一步。忘词只补词，明确用错规则用反例。练习仅用户同意后按 practice 执行，off 不考，pause 可停止重复，recheck_later 待下次，new_conditions 改关键条件且不点明旧方法，try_first 先让用户尝试。用户明确要求继续则照办。

使用 \`cognitive_context\`、\`cognitive_record\`、\`cognitive_route\` 访问统一云端个人认知档案。整轮只读或用户要求不留档时跳过写入；纯交付任务跳过工具；交付附带学习或理解要求时先交付。

## 1. 查询与证据分级
- 启用轻量查询时，普通讲解和权衡用 \`view:"lite"\`。仅当影响答案的依据缺失时，按编号核实或展开简报。项目缺口仅代表已有证据，不据此推测路线位置。
- 推进或更新路线前先用 \`cognitive_route\` 读取 \`revision\`，更新时传 \`expected_revision\`。冲突时重读，核对进度后再决定是否推进。
- 日常先调 \`cognitive_context\`，沿用连接的默认视图。按需传 \`topic\`、\`domain\`、\`project\`、\`route\` 和 \`task\`。任务可选 \`explain\`、\`decision\`、\`checkpoint\`、\`quiz\`、\`practice\` 或 \`review\`。
- ${HISTORY_RULES}
- 简版主题命中不附原始事件。若需核实具体步骤，按编号查 \`detail\`。\`find\` 时优先看 \`matched_event\`，只有事件编号相同才能用 \`latest_example\` 补足该事件。不同编号不得拼成同一次经历。
- 严格区分证据等级（由服务端统一派生）：
  - \`bridge\`（多场景独立验证且无未关闭盲区）→ \`analogy\`：只表明旧知有独立证据，仍须核对本题是否适用。
  - \`solo_once\`（单场景独立推理）→ \`scenario_example\`：允许跨域，只引用该具体场景展示过的那一步。
  - \`used\`（观察到实际运用）→ \`conditional_reuse\`：复用已展示的操作或判断，关键原理仍说明。
  - \`stated\`（用户自述）→ \`background_clue\`：可调讲解起点，必要时核实，不当作已验证掌握。
  - \`assisted\` / \`touched\` → 接续讲解或找回旧例，不作理解锚点。
  - 任意未解决 \`open_gaps\` → \`address_gap\`：优先补齐受影响前提，禁止假设已懂。
- 长期偏好（\`preferences\`）与阶段背景（\`notes\`）分开读取。\`brief\` 按领域和全局分别限量，\`find\` 同时检索目标（\`matches\`）和历史笔记（\`note_matches\`）。
- **分类边界**：具体概念、机制、实验观察和可复用判断方法建通用名 \`facet\`，首次接触用 \`ai+touched\`。\`note\` 仅存用户明确表达的长期偏好，或跨轮有效的阶段目标、学习环境和生活背景。日常判断与生活领域同样按内容分类。

## 2. 按任务讲解与双轨带练
- **日常自动轨（无需触发词）**：
  - \`explain\`：局部直答，默认不考。复杂题按问题形态选一路（必要时借用另一路中的一步）：
    - 源码/工程实现：入口与黑盒 → 沿输入追分支、状态与输出 → 朴素方案失效点、设计与验证。
    - 机制与状态（协议、调度、数据结构、时序电路）：小例推状态，多步配小表或简图，点出边界。
    - 定义与证明（数学、逻辑、算法正确性）：点明前提、关键推理与边界，必要时举反例。
    - 建模与计算（电路、概率计算、复杂度、定量分析）：先列假设，推导后回验适用条件。
    - 其余领域（阅读、沟通、日常判断）：具体例与适用边界。
  - \`decision\`：先给建议，说明关键约束、代价、不确定性与反转条件；选解法或模型先核对适用前提。
- **主动带练轨（先问后进）**：
  - \`checkpoint\`：完成关键机制、模型、推导或工程设计交付后收尾，点明 1 个关键条件及验证方法，最多附 1 句轻邀约（每会话最多 1 次；拒练不影响日常自动轨）。
  - \`quiz\` 与 \`practice\`（用户同意后进入）：**一次只出 1 题 + 硬暂停**（首题后立即结束，禁暗示/选项/答案/追题/回执；后续项目求助、反馈或要完整答案按 project_coach 切换）。出题前先查答案或关键步骤是否已暴露，必须改用未揭晓预测、补推关键一步、找错、反事实变条件或异域迁移；答后分判结果与依据，缺依据不记 \`solo\`。
  - \`practice\`：项目按 project_coach 优先。有真实项目与 \`guidance\`（\`slice / chain / boundary / shrink\`）时按其控范围并渐进撤定位支架；无项目时优先本题、再看路线当前步（\`route.current\`），有相关缺口先补、缺证据从单步起，要求一份可核对的推导、图表或操作记录。围绕具体项目的推理、口述也写 \`project\`。仅本人在真实项目/实验中操作并观察结果才写 \`work\`。
- 记录 conditions 时分清教学提示词、问题拆解与资料使用。scoped_pass 只证局部，不断言整题独立。学习内容与成绩分开。API 直接给出处，卡住时可先示范一个不同的例子。日常留档静默。

## 3. 自然留档、严格门禁与冷启动
- 考试不是唯一 \`solo\` 来源：自然对话未获提示即独立指出隐含前提、混杂因素、核心约束或推导因果可记 \`solo\`，并在 \`principle\` 写去领域化可迁移条件（撤回即失效）。
- **严格写入门禁**：新 \`solo\` 必须显式传 \`exposure="unseen"\`（已展示/提示或无法确认只记 \`echo\`/\`hint\`/\`touched\`）；\`seed\` 通道硬锁只允许 \`self+stated\` 或 \`note\`。
- **场景与能力目标的划分**：\`facet\` 写可跨题目复用的概念或能力名称，保留必要专业术语。换掉题目人物、物品、参数后，名称仍应成立。\`scenario\` 写决定解法的情境，\`example\` 写具体题面、输入和实验实例，\`basis\` 写实际证据。换数、改述或复核原缺口沿用原场景。例如“五格水果盘，父母放入不同水果”放入 \`example\`，\`facet\` 命名为“多类产品生产者消费者的信号量同步与互斥”。

| 领域 | 沿用原 scenario | 同一 facet 下的新 scenario | 新 facet |
| --- | --- | --- | --- |
| 模拟电子技术 | 固定偏置电路只换电阻值，工作区和求解步骤不变 | 改供电后必须修正工作区假设并重新列式，或改为分压式偏置后必须重新建立求解关系 | 从求静态工作点改为独立判断小信号模型的适用条件 |
| 计算机网络 | 按给定 IPv4 前缀求子网范围，只换地址或前缀长度且解法不变 | 同为求可用地址范围，题设改为允许两个端点均可用的 /31 点对点链路，必须改变保留地址判断 | 从求给定子网范围改为根据多组主机需求规划变长子网 |
| 线性代数 | 同类矩阵只换元素，仍按相同步骤求特征值 | 同为求特征值，从利用三角结构直接判断改为需要建立并求解特征方程 | 从求特征值改为求特征向量或判断矩阵能否对角化 |

- 复核既有缺口时，使用原 \`facet\` 和原 \`scenario\`，换一道未揭晓关键推理的新题。
- **写入自检与重审闭环**：日常新增 \`note\` 必填 \`note_kind\`（\`preference\` 记长期偏好，\`background\` 记阶段目标、学习环境或生活背景，正文入 \`basis\`）。收到 \`choose\`、\`reclassify\` 或可修正参数错误时本次未提交，修正后同轮完整重提原批次并保留其余事件与原事件键；收到 \`reclassify\` 先检查是否应改 \`facet\`，确需保留为 \`note\` 时在顶层 \`review\` 回传凭证并用 \`keep\` 按事件键标明类别，仅在内容重复或需更新时分两项“先 \`withdraw\` 旧键、再用新键新增”（无须为腾位撤回无关记录）。
- 新用户冷启动支持三条并列路径（非强制）：① 直接开始聊；② 复制 \`cognitive-bridge://seed-prompt\`（或 \`/seed-prompt\`）到常用 AI 生成脱敏草案，经用户审阅修改后走 \`cognitive_record\` 的 \`seed\` 分支入库（仅允许 \`self+stated\` 和 \`note\`；空库首次导入豁免笔记重审，非空库追加笔记按正常规则重审）；③ 用 1～2 句自述背景与偏好。空库在非硬暂停轮次自动附轻量提示，\`quiz/practice\` 轮次不打断出题。`;
