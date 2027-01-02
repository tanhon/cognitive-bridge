# Cognitive Bridge

记录你在对话里怎么理解一个知识点，让 AI 从你已经想通的地方接着讲，必要时用你熟悉的旧经验解释新概念。

> [!WARNING]
> 本分支为 `v0.8.0-dev.3`。查看 [新版设计、接续与实验](docs/adaptive-coaching.md)。日常查询沿用 `brief`。可选 [Markdown 个人笔记与项目交接](docs/markdown-memory.md) 或 [轻量查询、遗漏检查和多端进度校验](docs/lite-recall.md)。

数据默认存在本机 SQLite 里，只需要 Node.js >= 22.18，不用搭服务器。如果想在手机、网页和电脑之间共用同一份记录，也可以部署到你自己的 Cloudflare 账号。

[为什么做这个Skills](#为什么做这个Skills) · [用起来是什么样](#用起来是什么样) · [快速开始](#快速开始) · [工作原理](#它如何判断旧记录该怎么用)

---

## 一段学习经历如何影响下次对话

如果老师把问题拆成三步，你独立推导出了最后一步，这份表现值得保留。下次带练可以给你一个小需求，让你自己选择切入点。你如果只想查某个 API，直接看约定就够了。遇到陌生概念或几次卡在同一个地方，可以先看一个不同的小例子。

本地 Markdown 保存个人思路和项目交接，SQLite 留下可核实的作答、当时的帮助与后续变化。模型结合这些材料决定怎样帮你。你可以用 `npm run demo:coach` 查看三个虚构案例，实验不会打开个人数据库。

## 为什么做这个Skills

最开始，我只是对那些很会学习的人感兴趣。在听了不少学霸分享的方法论以后，发现别人的学习方法往往并不适合每个人，真要照着做到也没有那么容易。

后来读了一些关于认知和方法论的书，我慢慢明白了一件更底层的东西：**人总是通过自己已有的认知，去一步步理解陌生事物的；但已有认知和新事物之间的联系，未必能靠自己自然发现。**

从那以后，我一直在琢磨几个问题：人的认知水平该怎么划分？怎么判断一个人对某件事到底理解到了哪一步？又怎么在真正了解他当前水平的前提下，结合他已经懂的东西，给出对他有帮助的回答？

这几年 AI 变得越来越强，很多人都在用 AI 提升自己、抬高自己的下限。可真用下来会发现一个尴尬的地方：AI 自带的记忆虽然能记住很多零碎事实，却分不清你是**刚听它讲完跟着点头**，还是**自己真的想明白了**。于是它要么每次新开对话都把你当零基础重头科普，要么因为记着你“学过”，恰好跳过你最没弄懂的那一步，也很难真的按你的旧知给出个性化的讲解。

虽然现在市面上已经有不少成熟的 Skill，我还是想认真做出这一个——让它有针对性地帮你和 AI 建立起**认知桥梁**，把过去花时间理解的东西真正留下来、用起来，让更多人（也包括我自己）能把 AI 用在实打实的成长上。

---

## 用起来是什么样

下面两组对话按仓库里的测试用例整理，用来说明装上之后和平时直接聊天有什么不同。

### 1. 不只记得你聊过什么，还记得你“怎么懂的”

**第一次对话**

> **你**：有一个能放五个水果的盘子，爸爸放苹果，妈妈放橘子，两个孩子分别只吃其中一种水果。这道信号量题应该怎么分析？
>
> **AI**：先不急着写代码。假设盘子里现在有三个苹果、两个橘子，爸爸还能继续放苹果吗？……

这一轮是 AI 带着推完的。档案会把具体题面（“五格水果盘”）和通用知识点（“多类生产者消费者问题”）分开存，同时标明关键步骤由 AI 给出，只算接触过，不算独立掌握。

**几天后，换了一个新对话**

> **你**：之前那个五格水果盘的例子，讲的是什么来着？我忘了专业名词。
>
> **AI**：你说的是操作系统里的多类生产者消费者问题。当时我们用五格水果盘拆解了共享容量和不同种类产品之间的同步。我们可以接着那个盘子看：如果盘子里现在全是五个苹果，只吃橘子的孩子能取走水果吗？

忘了术语时，用“五格水果盘”也能找回对应的知识点。AI 看到上次只是听过讲解，不会跳过关键推导。

**又过了一阵子，你在没有提示的新问题里自己想明白了核心约束**

> **你**：我明白为什么不能只用一个总数信号量了——因为盘子里“有水果”，但没有说明里面有“我能吃的那一种水果”，水果的种类也是信号量。

如果关键步骤没有提前泄露，这种自己推出的结论会记成一次独立推理。之后在几个不同场景下都独立验证过，下次碰到机制相近的新问题（比如消息队列按消费组积压，或其他带容量和类别约束的资源调度），AI 就可以借这段旧经验开讲，同时指出新旧场景不同的地方。

---

### 2. 同一个问题，为什么会得到不同的讲解起点？

同样问一句“为什么这个订单接口需要做幂等处理？”

档案里的记录不同，AI 接话的起点也不同（下面只示意策略差异，具体表述看实际模型）：

| 过去的记录                           | 这次怎么讲                                                 |
| :----------------------------------- | :--------------------------------------------------------- |
| 只在文章或对话里听过“幂等”这个词     | 从重复提交可能产生两笔订单的具体现象讲起                   |
| 曾跟着 AI 写过防重复提交的代码       | 沿用当时那段请求示例，重点补讲每个判断条件为什么存在       |
| 曾独立分析过请求超时后重试的问题     | 直接接上之前验证过的重试场景，往下推进业务状态怎么防重     |
| 曾误以为“禁用前端按钮就能防重复”     | 先补齐这个误解：讲清网络重试、多端并发下前端限制为何失效   |
| 已在多个不同场景下独立分析过幂等机制 | 遇到消息队列重复消费等新问题时，借此做类比，并点明边界差异 |

---

### 3. 熟悉一个项目，怎么知道自己会到哪一步？

> 带我熟悉预约流程。我想自己讲清设计并验证它。先讲一小段业务，让我试，卡住再给一个提示。

AI 先说明业务目标，例如“同一间会议室的同一时段只能有一笔有效预约”，然后只问你会怎么实现，停下来等你回答。你提出方案后，它可以换一个并发场景，让你自己判断哪里可能失效。如果你想直接看完整方案，随时可以说。

能口述设计、能追到写入点、能动手修改、能验证结果，分别留证据。上次需要具体反例，下次换题先让你独立想，卡住时争取只给方向。路线保留当前练习，答对一项不会自动跳到下一项。只需要讲解或整理面试材料时，直接交付。

详细例子、路线配置和验证方法见 [project-practice.md](skills/cognitive-bridge/references/project-practice.md)。提示是否恰当、回答后能否及时停下，还取决于接入的模型。

## 平时还可以怎么用

日常照常问问题、读源码、聊方案就行，不用专门整理笔记。

| 你可以这样说                                       | 它能帮到什么                                                                   |
| :------------------------------------------------- | :----------------------------------------------------------------------------- |
| “我记得之前举过一个水果盘的例子，那叫什么？”       | 按文字线索找回对应的知识点和旧例，不把不同次经历混在一起                       |
| “以后讲源码，先告诉我它要解决什么问题，再看代码。” | 记下明确的长期讲解偏好，在后续对话里沿用                                       |
| “这两个技术方案帮我权衡一下。”                     | 结合已有背景先给建议，再列出关键约束、代价和可能反转结论的条件                 |
| “接着上次的 Redis 学习路线继续。”                  | 读取已保存的有序学习路线，从当前步骤继续推进                                   |
| “我这次比上次进步在哪，可以停了吗？”               | 进入复盘模式，对照两次同动作的尝试，说明已能自己做的步骤和还缺的依据，说完就停 |
| “这份测试是 AI 写的，我只跑了一遍。”               | 把成品来源和本人实际操作分开记，不把 AI 写出的测试通过算成你的独立掌握         |
| “换个条件出题考考我，看看我是不是真懂了。”         | 先确认答案未泄露，再换新条件一次出一题；等你说出结论和依据后一起复盘           |
| “刚才那条记录不准，帮我撤回。”                     | 撤回对应事件，后续判断按剩余证据重新计算                                       |

> 默认直接回答问题，不主动出题。交付完关键机制或设计后，最多问一句要不要核对理解；你可以直接跳过，不影响正常记录。平时讨论里主动指出的隐含前提或核心因果，也会记作独立推理，不一定要靠做题才能攒记录。

---

## 快速开始

默认只用本机的 SQLite 文件，不需要服务器、账号或 `npm install`，装有 Node.js >= 22.18 就能跑。

### 1. 下载并安装到本地客户端

```bash
git clone https://github.com/tanhon/cognitive-bridge.git
cd cognitive-bridge
```

按你常用的工具放到对应目录：

- Antigravity 插件模式：把整个仓库目录放到 `~/.gemini/config/plugins/cognitive-bridge/`（根目录已包含 `plugin.json`、`skills/cognitive-bridge/` 和 `rules/AGENTS.md`）。
- 通用 Agent Skill 模式（Claude Code / Codex / Cursor 等）：把 `skills/cognitive-bridge/` 复制到对应客户端的 `skills/` 目录。

### 2. 验证本机脚本可用

```bash
node skills/cognitive-bridge/scripts/cb.mjs status
```

首次运行会自动初始化 `~/.cognitive-bridge/knowledge.db`。想换路径的话，设置环境变量 `COGNITIVE_BRIDGE_DB` 或加 `--db <path>`。

### 3. 发第一句话，确认已经接通

直接在 AI 客户端里开聊，比如先交代你的偏好：

> 我最近在学操作系统。以后给我讲新概念时，先举一个具体的例子，再结合例子拆解原理。

聊完一轮后，新开一个对话，问它：

> 我之前说过，希望你怎么给我讲一个新概念？

如果它按你刚才的说法回应，或者跑 `cb.mjs status` 能看到记录数增加了，就说明已经接通。

> **冷启动导入（可选）**：空库直接开聊就行。想把常用 AI 里已有的背景导过来，可以运行 `node skills/cognitive-bridge/scripts/cb.mjs seed-prompt` 拿到脱敏提示词，让常用 AI 生成草案，自己核对删改后再导入。导入通道只接收“自述熟悉”和“偏好/背景”，不会生成独立掌握记录。

---

## 它如何判断旧记录该怎么用？

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 360}}}%%
flowchart LR
    A["你提出问题"] --> B["检索相关旧知<br/>旧例与偏好"]
    B --> C["按证据与缺口<br/>派生使用规则"]
    C --> D["结合旧知讲解<br/>或给出建议"]
    D --> E["整理本轮新推理<br/>实操或误解"]
    E --> F[("个人认知档案<br/>SQLite / 云端")]
    F --> B
```

每次回答前，它会返回相关的历史记录和本轮的使用指引。判断逻辑主要遵守下面四条：

1. 分开记录“做过什么”和“现在怎么用”：即使某个知识点以前在项目里用过，只要后来暴露了未解决的误解，还是会要求先补前提，不跳过。
2. 换数字不算换情境：同一道题改参数做对两次，不能算跨情境验证；只有在不同关键条件下独立解决且没有未解决的缺口，才适合用来类比新问题。
3. 按动作和提示时点算变化：解释、应用、排错各自记录，不把“会讲”当成“能排错”。首答前就被提示、先卡住后得到帮助、全程独立完成分开保存；只有同一动作连续两次独立通过且间隔至少 24 小时（试验参数，不代表遗忘判定），才记为隔次保持。
4. 只搭用得上的桥：旧知识和新问题的机制与前提都对得上，才拿来类比并点明差异；对不上就直接讲当前问题。

<details>
<summary>展开查看内部证据模型与使用规则（面向开发者与进阶定制）</summary>

- 目标与记录拆分：具体概念、机制、实验观察和可复用判断方法建通用名 `facet`；具体题面放 `example`，决定解法的关键条件放 `scenario`，可迁移规律放 `principle`；长期偏好（`preference`）和跨轮阶段背景（`background`）单独存为 `note`。
- 写入门禁：新记录 `solo` 必须显式标记 `exposure="unseen"`（前文未暴露关键步骤）；`seed` 冷启动导入通道只允许 `self+stated` 和 `note`。
- 派生证据等级（`evidence_level`）与使用方式（`use_as`）：
  - `bridge`（多情境独立验证且无未关闭缺口）→ `analogy`（可跨领域类比，仍须核对前提与边界）
  - `solo_once`（单情境独立推理）→ `scenario_example`（只引用已证步骤）
  - `used`（真实项目实操）→ `conditional_reuse`（复用操作经验，关键原理仍讲）
  - `stated`（自述或冷启动导入）→ `background_clue`（可调起点，不当作已验证掌握）
  - `assisted` / `touched`（提示下完成或首次接触）→ `continue_scaffold` / `recall_only`（接续引导或找回旧例，不作锚点）
  - 任意未关闭的 `open_gaps` → 覆盖为 `address_gap`（先补齐受影响前提）
- `v0.6.0` 学习尝试与复盘（详见 [attempts.md](skills/cognitive-bridge/references/attempts.md)）：
  - 查询支持按 `ability`（`recognize` / `recall` / `explain` / `express` / `apply` / `diagnose` / `transfer` / `boundary`）与本轮 `goal`（`reference` / `lookup` / `independent` / `retain` / `transfer`）收敛范围；复盘用 `task=review`，边练边比用 `task=practice` 加 `compare=true`。
  - 事件支持可选 `attempt` 字段，区分首答结果（`first`）、首答后干预（`after`）、成品作者（`author`）、新例与可比性（`fresh` / `comparable`），据此分开计算帮助后首次独立、隔次保持（`delayed_pass`）和自主迁移（`transfer_pass`）。
  - 限制：校验只约束入库字段和状态派生，提示时点、作者与可比性依赖客户端如实填写；未记录的外部帮助无法识别。

</details>

---

## 用 Markdown 接续个人学习和项目工作

在私人索引里链接个人笔记和仓库现有的交接页。问“继续”时分别显示个人接续和团队交接。问具体问题时只返回相关小节，长段落可以再展开。下列两条命令只读仓库里的示例，不会打开 SQLite。

```bash
node skills/cognitive-bridge/scripts/cb.mjs markdown --memory-index examples/markdown/personal/Index.md --project Atlas --topic "继续"
node skills/cognitive-bridge/scripts/cb.mjs markdown --memory-index examples/markdown/personal/Index.md --project Atlas --topic "最后一个名额如何防止超卖"
```

纯 Markdown 读取适合查看资料。有学习证据和多端进度时，可以给本地 MCP 加上 `--memory-index`。想在 Obsidian 里查看 SQL 记了什么，用 `journal` 生成单向索引。[查看接入说明、模板与 token 实测](docs/markdown-memory.md)

## 轻量查询与遗漏检查

普通讲解或方案权衡可以传 `view: "lite"`。系统会保留偏好、命中的知识点和证据用途，最多补一条相关背景。带练、复盘和指定记录查询会自动保留原简报。没有明确路线时，旧缺口不能说明上次学到了哪里。

```bash
node experiments/lite_demo.mjs
```

演示只使用临时数据库。本地 MCP 可加 `--view lite --audit`，让这条连接默认使用轻量查询并独立检查遗漏。检查状态单独写到标准错误。更新路线时，将上次读取的版本号填入 `expected_revision`，就能发现其他窗口的修改。[试用方法与成本实测](docs/lite-recall.md)

## 数据位置、备份与迁移

- 本机存放：默认保存在 `~/.cognitive-bridge/knowledge.db`。数据库只存在本地，但对话和查询到的上下文会发给哪个模型，取决于你当前用的客户端。
- 备份与换机：

```bash
# 导出全量 JSON 备份
node skills/cognitive-bridge/scripts/cb.mjs export --out cognitive-backup.json

# 导入到另一台电脑
node skills/cognitive-bridge/scripts/cb.mjs import --file cognitive-backup.json
```

---

## 其他接入方式（按需选用）

本地和云端共用同一套核心代码。多数情况用上面的本地 Skill 就够了，有其他需求再看下面两种。

### 本地 stdio MCP（依然零服务器、纯本机 SQLite）

习惯用 MCP 工具调用而不是命令行的话，同一个 `cb.mjs` 也能以 stdio 模式启动：

```json
{
	"mcpServers": {
		"cognitive-bridge": {
			"command": "node",
			"args": ["/绝对路径/skills/cognitive-bridge/scripts/cb.mjs", "mcp"]
		}
	}
}
```

### 部署到你自己的 Cloudflare 账号（手机 + 网页 + 电脑共用）

需要在手机、网页和电脑之间共用同一份档案时，可以把仓库部署到你自己的 Cloudflare 账号（Workers + SQLite Durable Objects + OAuth 2.1）：

```bash
npm install
npx cf auth login
cp .secrets.example.json .secrets.json
# 编辑 .secrets.json，填入你自己的 ADMIN_PASSWORD 与 API_TOKEN（已被 .gitignore 忽略）
npx cf deploy --secrets-file .secrets.json
```

部署后会得到 `https://<your-worker>.workers.dev/mcp`：

- 网页 / 手机端（Gemini / Claude / ChatGPT）：添加自定义 MCP 连接器，通过 OAuth 2.1 输入 `ADMIN_PASSWORD` 授权。
- 电脑编码端（Antigravity / Codex / Claude Code）：可走 OAuth 或带 `Authorization: Bearer <API_TOKEN>`。
- 从本地迁移到个人云端（一次性快照导入）：

```bash
python scripts/migrate_local_db.py --url https://<your-worker>.workers.dev --token <API_TOKEN>
```

---

## 仓库结构与开发命令

```text
├── src/                      # 平台无关核心逻辑 + Cloudflare Workers 适配层
│   ├── core.ts               # 表结构、SqlLike 抽象、证据派生与标签校验
│   ├── learning.ts           # 动作级学习尝试、复盘对比、保持与迁移判定
│   ├── context.ts            # 上下文召回、预算裁剪、导入导出
│   ├── operations.ts         # 原子记录、撤回、分类复核与学习路线
│   ├── guide.ts              # 动态任务指南与冷启动提示词模板
│   ├── vault-service.ts      # 平台无关事务与 review_token 调度
│   ├── mcp-server.ts         # 平台无关 MCP 工具与资源注册
│   └── vault.ts / mcp.ts / auth.ts / index.ts
├── local/                    # 纯 Node 本地运行时适配、打包与端到端测试
├── skills/cognitive-bridge/  # 可独立分发的 Skill 目录（含 SKILL.md、references/ 与 scripts/cb.mjs）
├── rules/AGENTS.md           # 插件启用时的自动路由规则
├── docs/                     # 版本迭代记录、教学对照与改进说明
├── experiments/              # 临时库演示脚本与离线评测用例
├── plugin.json               # 插件清单
└── test/index.test.ts        # Cloudflare Workers 集成测试
```

```bash
npm install
npm run build:local   # 修改 src/ 或 local/ 后重新打包 skills/cognitive-bridge/scripts/cb.mjs
npm run check         # 生成 Workers 类型 + 格式检查 + Lint + 类型检查
npm run test          # 运行 Cloudflare Workers Vitest 测试
npm run test:local    # 运行本地 CLI、学习证据与 stdio MCP 测试
npm run demo:project  # 用临时库检查项目带练、提示变化与路线接续
npm run demo:progress # 在临时库重放从提示到独立完成的过程
npm run demo:learning # 在临时库重放上一轮教学场景样例
npm run deploy        # 部署更新到你自己的 Cloudflare 账号
```

## License

MIT
