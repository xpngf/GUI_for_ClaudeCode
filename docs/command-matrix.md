# Claude Code 指令兼容矩阵（v1.2.0）

本矩阵对应 `server/modules/commands/commands.routes.ts` 的 `/api/commands/list` 返回的 `commandMatrix`。
判定原则：不能把未知命令静默当聊天正文发送；交互式终端专用命令必须明确标注并提供可用终端入口。

| 指令 | 入口 / 处理方 | 需要已有会话 | 说明 |
| --- | --- | --- | --- |
| `/help` | GUI 内置 | 否 | 展示内置命令与自定义命令说明 |
| `/models` | GUI 内置 | 否 | 查看并切换当前提供商可用模型（按供应商 ID 绑定） |
| `/clear` | GUI 内置 | 是 | 清空本会话上下文，保留历史 |
| `/cost` | GUI 内置 | 否 | 显示 token 用量信息 |
| `/memory` | GUI 内置 | 否 | 定位项目 `CLAUDE.md`；后端 `GET/POST /api/commands/memory` 支持查看、确认创建、保存与基于内容哈希的冲突检测 |
| `/config` | GUI 内置 | 否 | 打开设置 |
| `/status` | GUI 内置 | 否 | 显示版本与运行状态 |
| `/btw` | GUI 侧问 | 是 | 普通发送前识别；已有会话时作为临时提问（不占主队列、不修改主对话）；空白会话或能力未启用时保留输入并提示先建立上下文 |
| `/compact` `/init` `/doctor` | Claude CLI | 视情况 | 原样交给 Claude Code CLI 处理 |
| `/vim` `/permissions` | 仅交互式终端 | — | 聊天中不执行，请使用内置终端 |

## 自定义命令

- 项目级：`<project>/.claude/commands/*.md`
- 用户级：`~/.claude/commands/*.md`
- 支持 `$ARGUMENTS`、`$1`、`$2`… 参数替换（单遍替换，插入文本中的 `$&`/`$1` 不会被再次展开）。

## 验证方式

`POST /api/commands/list` 返回 `builtIn`、`custom` 与 `commandMatrix`，可用于逐条核对菜单点选与直接输入的行为。
