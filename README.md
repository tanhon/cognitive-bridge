# Cognitive Bridge

**让 AI 从你已经想通的那一步讲起。**

Cognitive Bridge 是一款本地优先的 AI 学习助手，可以作为 Skill 或通过 MCP 接入。它把你独立推导过的步骤、动手验证过的结果和还没弄懂的地方，整理成一份个人学习档案。换一段对话，AI 也可以据此判断从哪里讲起、哪一步值得深入，以及以前的哪个例子能帮上忙。

[快速开始](#快速开始) · [使用示例](#可以怎样用) · [证据分级](#怎样区分看过和独立做过) · [备份与迁移](#备份与迁移)

## 为什么做这个项目

我以前一直很好奇，为什么有些人接触一个陌生概念，很快就能想到「这和我学过的那个东西很像」？我也学过那个东西，可往往要等别人把联系点出来，才恍然大悟。

用 AI 学习时，我又遇到了一个更难判断的问题。对着文档，每一步我都看得懂。合上文档，让我自己解释为什么这样设计，或者改一个条件再做一遍，我才发现有些地方根本讲不清楚。

这两件事放在一起，就是我想做 Cognitive Bridge 的原因。**如果 AI 能记住我当时是怎么想通的，下次遇到新问题时，能不能帮我认出同样的思路？** 而当那一步其实是 AI 替我想的，它也应该知道我还需要帮助。

我把这个目标叫作**认知迁移**。理想的结果是，有一天再碰到陌生问题，我自己就能看出哪些经验用得上，哪些条件变了，需要重新推一遍。

## 从五格水果盘到数据库连接池

假设你学操作系统时做过一道题，盘子有五个格子，两个人都可以往里放水果。在看到答案之前，你自己发现了一个容易忽略的问题。

> 盘子还剩两个空位，两个人可以各拿到一个放水果的名额。可他们还是可能同时选中左边那个格子。知道还有空位，并不能决定每个人往哪儿放。

过了几天，你在做后端项目时遇到了另一个问题。

> 连接池有五条连接，我已经用信号量限制了并发数，为什么还要管线程怎么从空闲列表里取连接？

如果档案里有你当时的推理，AI 就可以从这里接着讲。

> 你在水果盘那道题里，已经把「还有几个空位」和「具体用哪个格子」分开了。这里也可以分两步看。
>
> 假设池里还剩 A、B 两条连接，两个线程各拿到一个许可。如果它们都先读列表头，再分别删除，就可能同时读到 A。计数信号量只分配了名额，还需要保证一条连接只会被一个线程取走。
>
> 再看你的代码。如果空闲列表本身就提供线程安全的原子取出操作，这一步可能已经有保障了。是否还需要额外加锁，要看还有哪些共享状态必须一起更新。

从旧例里带过来的是一个检查方法——先看谁在控制数量，再看谁在分配具体资源。**如果你上次只看过水果盘的答案**，AI 应该先演示两个线程怎样读到同一个 A，不能跳过最关键的那一步。

换到日常判断，迁移的也可以是一个提问习惯。比如，你曾经发现，只知道活动到场人数增加，少了邀请人数这个分母，就无法判断到场率是否提高。下次分析「面试邀请变多了，简历通过率提高了吗」，AI 就可以提醒你沿用同一个问题——两次各投了多少份？

## 可以怎样用

接入后直接跟 AI 对话就行。下面这些说法都可以按自己的问题改写。

| 你可以这样问 | AI 可以怎样帮你 |
| --- | --- |
| 「我记得以前问过一个放水果的题，当时卡在哪儿？」 | 找回当时的题面、推理和困惑，区分那次记录和后来的例子。 |
| 「带我读一次请求从入口到数据库的过程。」 | 沿着输入、分支和状态变化追到输出。追问某个方法时，标出它在整条路径里的位置。 |
| 「这两个方案怎么选？什么条件变了，你会改主意？」 | 结合项目背景解释关键约束、代价和建议会改变的条件。 |
| 「我觉得我懂了，换个场景考考我。」 | 避开已经给过答案的步骤，一次只问一题，等你说完，再分别看结论和依据。 |
| 「这次我自己排错，先别告诉我改哪行。」 | 根据已有实操记录安排一个能验证的小任务。卡住时缩小范围，熟悉后逐步减少提示。 |
| 「上次的学习路线走到哪了？下一步练什么？」 | 查看路线的目标、当前步骤、独立推理和未解决的问题，按需要推进。 |

日常提问默认直接讲解。你主动要求或同意后才进入自测和带练。只想翻译、改格式或做简单重命名时，按默认规则跳过档案读写。也可以明确说「这次只读，不留档」。

## 怎样区分看过和独立做过

AI 根据对话或操作结果记录具体事件，Cognitive Bridge 按规则汇总这些记录。对同一个知识点，下面几种经历会影响下一次讲解。

| 留下的证据 | 下次可以怎样用 |
| --- | --- |
| 接触过 `touched` | 帮你找回旧例，关键推理仍要讲。 |
| 自述熟悉 `stated` | 调整讲解起点，必要时再核实。 |
| 在提示下完成或复述过 `assisted` | 从上次需要帮助的地方继续。 |
| 实际用过 `used` | 沿用已经展示过的操作，解释背后的原理。 |
| 有独立推理记录 `solo_once` | 只引用你在那个场景里独立推出来的步骤。 |
| 至少两种不同场景中独立推理过，且没有未解决的缺口 `bridge` | 核对新旧问题的共同机制和前提后，可以借用旧知来讲新问题。 |

**什么算独立？** 自然聊天里主动发现一个隐含条件也算证据。关键在于你能说清依据，而且作答前没有得到关键提示或答案。把五个格子换成十个，解法没变，仍然算同一场景。

**后来又发现自己理解错了呢？** 系统会单独保留具体误解（`gap`），下次优先处理相关缺口。记录有误可以撤回。即使过去独立做对过，也不能据此断定今天还记得。

## 当前能做到哪一步

现有版本能跨对话保存和检索学习证据，按主题或项目找出可能相关的旧经验，并给 AI 提供讲解和练习指引。只有在客户端调用了工具、且相关经历已留档时，这些信息才可用。最终由 AI 判断类比是否合适，也可能漏掉联系或判断失误。

我希望它能把问题调到一个合适的难度，让你用已有经验再往前走一步，卡住时只补必要的提示。目前它能根据记录调整练习范围，还不能精确测量你的真实水平，也无法保证一次讲解就能让你独立迁移。

## 快速开始

如果只在一台电脑上使用，推荐本地 Skill。客户端支持 MCP 时，也可以选择本机 stdio MCP。两种方式默认读写同一个 SQLite 文件。需要多台设备共用档案时，可以自托管云端服务。

### 1. 本地 Skill

安装 Node.js 22.18 或更高版本。仓库已包含打包好的脚本，无需运行 `npm install`。在终端中执行以下命令。

~~~bash
git clone https://github.com/tanhon/cognitive-bridge.git
cd cognitive-bridge
node skills/cognitive-bridge/scripts/cb.mjs status
~~~

看到数据库路径和记录统计，说明本地脚本可以运行。首次使用时记录数为 0 属于正常情况。接下来让你的 AI 客户端加载 Skill。

- **支持 Agent Skills 的客户端**（如 Codex、Claude Code）可以将整个 [skills/cognitive-bridge](skills/cognitive-bridge/) 目录复制到客户端的 Skills 目录。保留 `SKILL.md` 和 `scripts/cb.mjs` 的相对位置。
- **Antigravity 插件模式**可以将整个仓库放到 `~/.gemini/config/plugins/cognitive-bridge/`，保留根目录的 `plugin.json`、`skills/` 和 `rules/`。

默认数据库是 `~/.cognitive-bridge/knowledge.db`。可通过环境变量 `COGNITIVE_BRIDGE_DB` 或命令行参数 `--db <path>` 指定其他位置。

### 2. 本地 MCP

完成上面的克隆和脚本验证后，在支持 stdio MCP 的客户端中添加以下配置。把示例路径换成本机脚本的绝对路径。

~~~json
{
	"mcpServers": {
		"cognitive-bridge": {
			"command": "node",
			"args": ["/绝对路径/skills/cognitive-bridge/scripts/cb.mjs", "mcp"]
		}
	}
}
~~~

### 3. 自托管云端 MCP

需要手机、网页和电脑共用一份档案时，可以在自己的 Cloudflare 账号部署 Workers 和 SQLite-backed Durable Objects。在仓库根目录执行以下命令。

~~~bash
npm install
npx cf auth login
cp .secrets.example.json .secrets.json
# 编辑 .secrets.json，设置自己的 ADMIN_PASSWORD 和 API_TOKEN，勿提交密钥
npx cf deploy --secrets-file .secrets.json
~~~

在支持远程 MCP 的客户端中添加 `https://<your-worker>.workers.dev/mcp`，将域名替换为实际部署地址。可通过 OAuth 授权，也可在支持自定义请求头的客户端使用 `Authorization: Bearer <API_TOKEN>`。

所有连接到同一服务的客户端共用一份个人档案。**本地数据库与云端数据库不会自动双向同步。** 想在多端接着学，请让这些客户端连接同一个云端服务。

### 验证跨对话记忆

第一次使用可以直接提问，边聊边积累记录。想验证客户端是否真的接上了档案，可以先告诉 AI 你的偏好。

> 请用 Cognitive Bridge 记住我的长期偏好。读源码时，先给我看整体调用链，再解释局部实现。

等 AI 确认已保存后，在连接同一数据库的新对话中核对。

> 查一下 Cognitive Bridge，我之前说过希望怎样读源码？请只根据记录回答。

如果已有很多历史对话，可运行 `node skills/cognitive-bridge/scripts/cb.mjs seed-prompt`，把输出的提示词交给能访问相关历史的 AI，生成脱敏草稿。核对后再请接入 Cognitive Bridge 的 AI 导入。初始导入只接受自述和笔记，不能直接生成独立推理记录。

本地模式将档案保存在本机。工具返回的相关内容会进入当前 AI 客户端的上下文，是否发送到远程模型取决于客户端配置。

## 备份与迁移

建议导入到空库。导入遇到冲突会跳过相应记录，不会自动合并两套独立积累的档案。备份可能含有个人背景和项目细节，请妥善保管。

~~~bash
# 导出本地备份
node skills/cognitive-bridge/scripts/cb.mjs export --out cognitive-backup.json

# 在另一台电脑上导入
node skills/cognitive-bridge/scripts/cb.mjs import --file cognitive-backup.json

# 将本机档案迁移到自己的 Cloudflare Worker，运行前替换两个占位符
python scripts/migrate_local_db.py --url "https://<your-worker>.workers.dev" --token "<API_TOKEN>"
~~~

## 仓库结构与开发说明

~~~text
├── src/                      # 平台无关核心业务逻辑 + Cloudflare Workers 入口
│   ├── core.ts               # 表结构、SqlLike 抽象、标签校验与证据分级
│   ├── context.ts            # 上下文检索、跨领域匹配、导入导出
│   ├── operations.ts         # 原子记录、撤回、reclassify 审阅与路线操作
│   ├── guide.ts              # 动态任务指南与冷启动提示词模板
│   ├── vault-service.ts      # 平台无关事务与 review token 调度
│   ├── mcp-server.ts         # 平台无关 MCP 工具与资源注册
│   └── vault.ts / mcp.ts / auth.ts / index.ts  # Cloudflare Workers 薄适配层
├── local/                    # 纯 Node 本地运行时适配与打包脚本
│   ├── sqlite.ts             # node:sqlite 适配 + 跨进程 review_token 持久化
│   ├── cli.ts                # 本地 CLI 与 stdio MCP 单入口
│   ├── build.mjs             # 打包生成 skills/cognitive-bridge/scripts/cb.mjs
│   └── local.test.mjs        # 本地 CLI 与 stdio MCP 端到端测试
├── skills/cognitive-bridge/  # 可独立分发的 Skill 目录（含 SKILL.md 与 scripts/cb.mjs）
├── experiments/              # 历史记录检索的离线对照实验
├── rules/AGENTS.md           # 插件启用时的轻量自动路由规则
├── plugin.json               # 插件清单
└── test/index.test.ts        # Cloudflare Workers 运行时集成测试
~~~

### 常用开发命令

~~~bash
npm install
npm run build:local   # 修改 src/ 或 local/ 后重新打包 skills/cognitive-bridge/scripts/cb.mjs
npm run check         # 生成 Workers 类型 + 格式检查 + Lint + 类型检查
npm run test          # 运行 Cloudflare Workers Vitest 测试
npm run test:local    # 运行本地 CLI 与 stdio MCP 端到端测试
npm run build         # 构建 Cloudflare Worker 产物
npm run deploy        # 部署更新到你自己的 Cloudflare 账号
~~~

## License

MIT
