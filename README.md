# Cognitive Bridge

本地优先（Local-first）的个人认知档案与学习助手。记录你在任意领域（工程、源码、原理、决策、阅读）的理解深度、已证推理、知识缺口与表达偏好，让 AI 按你的真实认知水位作答，而不是每次都从零讲起。

所有数据都保存在**你自己的设备或你自己的云账号**中，不需要公共服务器，也不存在多用户数据混用。

## 你会得到什么

- **开箱即用的本地模式（默认推荐）**：数据库就是一个本机 SQLite 文件（默认 `~/.cognitive-bridge/knowledge.db`），只需 Node.js >= 22.18，无需安装依赖、无需注册任何云账号。
- **严谨的认知证据分级**：自动区分「只听过（`touched`）」「自述熟悉（`stated`）」「提示下完成（`assisted`）」「独立推演过（`solo_once` / `bridge`）」与未解决的误解缺口（`gap`），防止把“看过答案”当成“已经掌握”。
- **一套核心代码，三种接入方式**：同一套核心逻辑（`src/core.ts` / `context.ts` / `operations.ts` / `vault-service.ts`）同时支持本地 Skill/CLI、本地 stdio MCP，以及自助部署到个人 Cloudflare Workers 实现手机与网页跨端同步。

---

## 快速开始（按上手门槛从低到高）

### 方式 1：作为 Skill / 插件装到本机（零服务器、免 `npm install`）

仓库已内置打包好的零依赖单文件脚本 `skills/cognitive-bridge/scripts/cb.mjs`（依赖 Node.js >= 22.18 原生 `node:sqlite`）。

1. 克隆本仓库到本地：

```bash
git clone https://github.com/tanhon/cognitive-bridge.git
cd cognitive-bridge
```

2. 按你使用的客户端放置目录：
   - **Antigravity 插件模式**：将整个仓库目录放进 `~/.gemini/config/plugins/cognitive-bridge/`（仓库根目录已含 `plugin.json`、`skills/cognitive-bridge/`、`rules/AGENTS.md`）。
   - **通用 Agent Skill 模式（Claude Code / Codex / Cursor 等）**：只需将 `skills/cognitive-bridge/` 复制到对应工具的 `skills/` 目录即可。
3. 验证本机运行（自动初始化 `~/.cognitive-bridge/knowledge.db`）：

```bash
node skills/cognitive-bridge/scripts/cb.mjs status
```

如需自定义数据库位置，设置环境变量 `COGNITIVE_BRIDGE_DB=/path/to/knowledge.db` 或在命令中加 `--db <path>`。

### 方式 2：作为本机 stdio MCP 接入（依然零服务器、纯本机 SQLite）

如果你偏好原生 MCP 工具调用而不是走终端命令，同一个 `cb.mjs` 内置了 `mcp` 子命令，在支持 stdio MCP 的客户端中配置：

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

### 方式 3：自助部署到你自己的 Cloudflare 账号（手机 + 网页 + 电脑同步）

如果你希望在手机端（Gemini / Claude 网页与手机 App）和电脑端共用同一份云端认知库，可以直接将本仓库部署到**你自己的 Cloudflare 账号**（Workers + SQLite-backed Durable Objects + OAuth 2.1）：

```bash
npm install
npx cf auth login
cp .secrets.example.json .secrets.json
# 编辑 .secrets.json，填入你自己的 ADMIN_PASSWORD 与 API_TOKEN（已被 .gitignore 忽略）
npx cf deploy --secrets-file .secrets.json
```

部署完成后将得到专属地址 `https://<your-worker>.workers.dev`：

- **网页 / 手机客户端（Gemini / Claude / ChatGPT）**：添加自定义 MCP 连接器 `https://<your-worker>.workers.dev/mcp`，通过 OAuth 2.1 输入你的 `ADMIN_PASSWORD` 授权即可。
- **电脑编码端（Antigravity / Codex / Claude Code）**：连接 `https://<your-worker>.workers.dev/mcp`，支持 OAuth 或直接携带请求头 `Authorization: Bearer <API_TOKEN>`。

---

## 本地与云端数据迁移

本地模式与自助云端版使用完全一致的数据结构（`targets` / `events` / `routes`），可以随时备份或迁移：

```bash
# 导出本机备份
node skills/cognitive-bridge/scripts/cb.mjs export --out cognitive-backup.json

# 导入到另一台电脑
node skills/cognitive-bridge/scripts/cb.mjs import --file cognitive-backup.json

# 将本机 ~/.cognitive-bridge/knowledge.db 一键迁移到你自己的 Cloudflare Worker
python scripts/migrate_local_db.py --url https://<your-worker>.workers.dev --token <API_TOKEN>
```

---

## 仓库结构与开发说明

```text
├── src/                      # 平台无关核心业务逻辑 + Cloudflare Workers 入口
│   ├── core.ts               # 表结构、SqlLike 抽象、标签校验与匹配打分
│   ├── context.ts            # 上下文召回、预算裁剪、导入导出
│   ├── operations.ts         # 原子记录、撤回、reclassify 审阅与路线操作
│   ├── guide.ts              # 动态任务指南与冷启动提示词模板
│   ├── vault-service.ts      # 平台无关事务与 review token 调度
│   ├── mcp-server.ts         # 平台无关 MCP 工具与资源注册
│   ├── vault.ts / mcp.ts / auth.ts / index.ts  # Cloudflare Workers 薄适配层
├── local/                    # 纯 Node 本地运行时适配与打包脚本
│   ├── sqlite.ts             # node:sqlite 适配 + 跨进程 review_token 持久化
│   ├── cli.ts                # 本地 CLI 与 stdio MCP 单入口
│   ├── build.mjs             # 打包生成 skills/cognitive-bridge/scripts/cb.mjs
│   └── local.test.mjs        # 本地 CLI 与 stdio MCP 端到端测试
├── skills/cognitive-bridge/  # 可独立分发的 Skill 目录（含 SKILL.md 与 scripts/cb.mjs）
├── rules/AGENTS.md           # 插件启用时的轻量自动路由规则
├── plugin.json               # 插件清单
└── test/index.test.ts        # Cloudflare Workers 运行时集成测试
```

### 常用开发命令

```bash
npm install
npm run build:local   # 修改 src/ 或 local/ 后重新打包 skills/cognitive-bridge/scripts/cb.mjs
npm run check         # 生成 Workers 类型 + 格式检查 + Lint + 类型检查
npm run test          # 运行 Cloudflare Workers Vitest 测试
npm run test:local    # 运行本地 CLI 与 stdio MCP 端到端测试
npm run build         # 构建 Cloudflare Worker 产物
npm run deploy        # 部署更新到你自己的 Cloudflare 账号
```

## License

MIT
