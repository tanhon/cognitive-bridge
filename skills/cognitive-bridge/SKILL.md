---
name: cognitive-bridge
description: Personal cognitive archive and learning assistant stored in local SQLite (~/.cognitive-bridge/knowledge.db). Use when explaining concepts, source code, or problems, weighing decisions, recalling prior understanding or examples, managing learning routes, or capturing new reasoning evidence, gaps, and preferences.
---

# Cognitive Bridge（本地优先个人认知档案）

本 Skill 使用同目录下的自包含脚本 `scripts/cb.mjs` 读写你本机的 SQLite 数据库（默认 `~/.cognitive-bridge/knowledge.db`，可通过环境变量 `COGNITIVE_BRIDGE_DB` 或 `--db <path>` 覆盖）。只需 Node.js >= 22.18，无需安装依赖，也不依赖任何外部服务器。

## 什么时候调用

- **自动读取上下文**：当用户理解概念/原理/源码/题目、权衡方案、日常复盘与决策、找回旧知、表达偏好或困惑时，先调用 `context` 读取与本轮相关的认知记录与执行指南。
- **跳过机械交付**：纯改格式、翻译、重命名、写样板脚本等机械任务直接完成，不调用本工具。
- **自动留档**：本轮出现独立推理、新接触的具体概念/机制、暴露的误解缺口、实操结果或明确的长期偏好/跨轮背景时，在回复前合成一批调用 `record`。
- **先问后练**：默认不主动出考题。仅在完成关键机制、推导或设计交付后，可按需用 `task=checkpoint` 在文末附 1 句轻邀约（每会话最多 1 次）；用户明确同意后才进入 `quiz` 或 `practice`。

## 命令用法

将 `<SKILL_DIR>` 替换为本 `SKILL.md` 所在的目录路径，通过 `node "<SKILL_DIR>/scripts/cb.mjs"` 调用。

### 1. 读取上下文（`context`）

常用快捷参数（默认 `view=brief`、`task=explain`，输出 JSON 并附带 `_guide` 执行要点）：

```bash
node "<SKILL_DIR>/scripts/cb.mjs" context --topic "分布式锁续期机制" --task explain
node "<SKILL_DIR>/scripts/cb.mjs" context --topic "选型权衡" --task decision
node "<SKILL_DIR>/scripts/cb.mjs" context --find "之前举过的水果盘例子"
node "<SKILL_DIR>/scripts/cb.mjs" context --detail 12
node "<SKILL_DIR>/scripts/cb.mjs" context --view full
```

也可以通过 stdin 传入完整 JSON 对象（适合包含数组或中文引号的复杂参数）：

```bash
node "<SKILL_DIR>/scripts/cb.mjs" context <<'EOF'
{"topic":"事件循环","domain":"后端开发","task":"explain","terms":["微任务","宏任务"]}
EOF
```

> Windows PowerShell 建议用单引号 Here-String 管道传参，避免双引号转义问题：
>
> ```powershell
> @'
> {"topic":"事件循环","task":"explain"}
> '@ | node "<SKILL_DIR>/scripts/cb.mjs" context
> ```

### 2. 记录证据 / 撤回 / 冷启动导入（`record`）

始终通过 stdin 或 `--file <path>` 传入 JSON 对象：

```bash
node "<SKILL_DIR>/scripts/cb.mjs" record <<'EOF'
{
  "events": [
    {
      "event": "study/20261221/wal-checkpoint",
      "domain": "后端开发",
      "target": { "new": "SQLite WAL 模式", "kind": "facet", "frame": "slice" },
      "mode": "ai",
      "signal": "touched",
      "basis": "首次接触 SQLite WAL 日志追加与读写并发机制",
      "example": "本地认知库开启 PRAGMA journal_mode=WAL 避免多进程锁冲突"
    }
  ]
}
EOF
```

关键记录规则：

- **通用概念建 `facet`**：具体概念、机制、题目、实验观察和可复用判断方法建 `facet`（名称去掉题号/数字/人物，具体题面放入 `example`）。
- **`note` 仅存偏好与背景**：新增 `note` 必须填写 `note_kind`（`preference` 仅限明确长期偏好；`background` 仅限跨轮有效的阶段目标、学习环境或生活背景）。
- **独立推理严谨判定**：新 `solo` 必须满足 `exposure: "unseen"`（前文未透露关键推理步骤），并在 `basis` 中写清用户的独立推理；复述记 `echo`，提示后完成记 `hint`，明确误解记 `gap`。
- **遇到 `choose` 或 `reclassify` 必须同轮修正重提**：返回 `status: "choose"` 或 `status: "reclassify"` 时，本批已回滚未写入。按提示修正并携带原 `event` 键（以及 `reclassify` 返回的 `review_token`）完整重提原批次。
- **留档回执**：仅当返回 `saved`、`withdrawn` 或 `seeded` 时，在回复末尾附一行 `📝` 简短回执。

### 3. 管理学习路线（`route`）

```bash
node "<SKILL_DIR>/scripts/cb.mjs" route <<'EOF'
{"name":"redis-concurrency","domain":"后端开发","goal":"掌握高并发锁与缓存一致性"}
EOF
```

### 4. 冷启动、状态查看与数据备份

```bash
node "<SKILL_DIR>/scripts/cb.mjs" status
node "<SKILL_DIR>/scripts/cb.mjs" seed-prompt
node "<SKILL_DIR>/scripts/cb.mjs" export --out cognitive-backup.json
node "<SKILL_DIR>/scripts/cb.mjs" import --file cognitive-backup.json
```

当 `context` 返回 `cold_start.empty: true` 时，先正常完成用户当前问题，再在文末用 2～3 句轻提示：可以直接边聊边记，或运行 `seed-prompt` 复制导出提示词到常用 AI 生成脱敏草案，经用户审阅确认后再通过 `record` 的 `seed` 分支入库。

### 5. 执行约定

- 读取 `context` 后，严格按返回结果中的 `_guide` 段落执行当前任务（讲解深度、历史证据边界、防剧透暂停规则）。
- 承接上文追问具体细节或子步骤时，用一行标出主目标到该细节的 2～4 步位置，答完接回主线。
- 数据库完全保存在用户本机，切勿未经用户确认导出或上传用户数据库内容。
