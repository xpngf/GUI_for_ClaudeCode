# Visual Claude Code

基于 [claudecodeui](https://github.com/siteboon/claudecodeui) v1.37.11 的改版，一个跑在本机、用浏览器或桌面应用访问的 Claude Code 图形界面。

A community fork of claudecodeui, focused on a Chinese-first experience, Claude-only workflows, and CC Switch integration. Not affiliated with Anthropic or Siteboon.

## 和上游的关系

本项目的代码来自 claudecodeui v1.37.11，遵循 AGPL-3.0-or-later 许可证，保留 `LICENSE` 与 `NOTICE`。上游的作者和贡献者保留其著作权。

我们做的是改版，不是从零重写。下面是这个改版相对上游的差异，也是这个仓库存在的理由。

## 差异化

### 1. 中文优先

界面默认语言为简体中文，侧栏、设置、聊天、模型库、任务面板、PRD 编辑器、命令菜单、登录错误提示都做了中文化。技能（skills）的名称和描述保持原文，方便和 Claude Code 生态对照。

### 2. 只启用 Claude

通过 `ENABLED_PROVIDERS=claude` 控制启用的 CLI 提供商。未启用的提供商不参与列表、能力上报、会话扫描、目录监听和 Windows 进程探测，启动更安静。想恢复 Codex、Cursor、OpenCode，把它设为逗号分隔的列表即可，不需要改代码。

### 3. CC Switch 集成

[CC Switch](https://github.com/farion1231/cc-switch) 把多家 Claude 供应商的配置存在 `~/.cc-switch/cc-switch.db`。本改版只读这个数据库，并把它接进界面：

- 模型下拉框直接列出各供应商的模型别名，标注属于哪家供应商。
- 设置页新增「用量与余额」：当前供应商、1/7/30 天 token 与费用、每日明细、账户余额。
- **会话级临时切换**：选中其他供应商的模型时，只对这一次会话使用该供应商的接口与令牌，不修改 `~/.claude/settings.json`，也不影响终端里单独跑的 Claude Code。

没有安装 CC Switch 时，模型列表回退到内置目录，用量与余额显示不可用，其余功能不受影响。余额查询目前覆盖 DeepSeek 官方、Novita、Ollama 三家有公开接口的供应商。

### 4. 稳定性

- 进程级崩溃兜底：未处理的 Promise 拒绝记录后继续运行，未捕获异常记录堆栈后退出。
- 每分钟写心跳，记录启动、信号与退出码，事后能判断最后存活时刻。
- 提供无窗口启动器与看门狗：服务意外退出时自动拉起。
- 桌面应用内置服务端：启动应用即启动服务，退出应用即结束；应用运行期间服务崩溃会自动重启，最多连续 5 次。

### 5. 登录体验

未登录时的 401 不再被误判为「登录已过期」。只有请求确实带着令牌、且被服务端拒绝时，才提示会话过期。

## 支持的系统

| 系统 | 安装包 | 状态 |
|---|---|---|
| Windows 10/11 x64 | NSIS 安装程序 | 本机已验证 |
| macOS arm64 / x64 | dmg | 由 GitHub Actions 构建，未签名，首次打开需右键选择「打开」 |
| Linux x64 | AppImage、deb | 由 GitHub Actions 构建 |

网页版不依赖操作系统，只要机器上有 Node.js 22 以上。

## 快速开始

要求 Node.js 22 以上。

```bash
npm install
npm run build
node scripts/server_launcher.mjs
```

打开 `http://127.0.0.1:3002`，首次访问按提示注册本地账号。Windows 用户也可以直接下载 Release 里的安装包，不需要 Node.js。

聊天功能需要本机安装并登录 Claude Code CLI，或者在 CC Switch 里配好一个可用的供应商。会话、项目与用量都来自本机，仓库里不包含任何用户数据。

也可以前台运行，日志直接打在控制台：

```bash
SERVER_PORT=3002 node dist-server/server/index.js
```

## 环境变量

| 变量 | 默认值 | 作用 |
|---|---|---|
| `SERVER_PORT` | `3001` | 监听端口。启动器固定用 `3002` |
| `HOST` | `127.0.0.1` | 监听地址，默认只允许本机访问 |
| `ENABLED_PROVIDERS` | `claude` | 启用的 CLI 提供商，逗号分隔 |
| `DATABASE_PATH` | `~/.cloudcli/auth.db` | 账号、会话索引所在数据库 |
| `CLAUDE_GUI_LOG_DIR` | `<项目>/logs` | 崩溃与心跳日志目录 |
| `CC_SWITCH_DB_PATH` | `~/.cc-switch/cc-switch.db` | CC Switch 数据库路径 |

## 日志与排障

| 文件 | 用途 |
|---|---|
| `logs/server-<时间戳>.log` | 启动器写入的服务输出 |
| `logs/crash.log` | 未处理拒绝与未捕获异常，含堆栈 |
| `logs/server-lifecycle.log` | 启动、信号、退出码 |
| `logs/heartbeat-3002.txt` | 最后存活时刻与内存占用 |
| `logs/server-3002.pid` | 服务自己写下的 PID |
| `logs/watchdog.log` | 看门狗的判断与重启记录 |

## 桌面应用

仓库包含 Electron 38 与 electron-builder 的打包配置。应用会把服务端和运行时依赖一起装进去，启动即运行，不依赖本机 Node。

桌面版额外提供：

- **内置 Claude Code CLI**：安装包带着 `claude.exe`，没装过 Claude Code 的机器也能直接对话和开终端。
- **截图上传**：输入框旁的相机按钮调用系统截图工具，截完自动变成附件；截图时会先隐藏应用窗口，避免拍到界面。
- **自动检查更新**：设置页「关于」定期请求 GitHub Releases，发现新版本给出下载链接。

多平台安装包由 `.github/workflows/build-desktop.yml` 构建：推送 `v*` 标签时，GitHub Actions 分别在 Windows、macOS（arm64 与 x64）和 Linux 上打包，并把安装包附到对应的 Release。

```bash
npm run build
npm run desktop:stage
npx electron-builder --projectDir .desktop-build/desktop-app --win nsis
```

国内网络建议先设置镜像：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
```

打包过程中有两处已知问题：Electron 的安装脚本在部分 Windows 环境只解出 `locales/`，需要手动从缓存解压；`node-pty` 的构建脚本要求 Spectre 缓解库，暂存脚本会在副本里去掉该编译选项。

## 安全说明

- CC Switch 数据库只读打开，用完即关，不写回。
- 供应商令牌只在服务端内存中使用，不写入日志，也不回传前端。
- 服务默认只监听 `127.0.0.1`。
- 仓库不包含任何账号、令牌、会话或用量数据。

## 许可证

AGPL-3.0-or-later，详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。如果你修改后对外提供网络服务，需要公开修改后的源码。

## 致谢

感谢 [siteboon/claudecodeui](https://github.com/siteboon/claudecodeui) 的作者与贡献者，本项目的基础代码来自他们。也感谢 Claude Code、CC Switch 等上游工具。

问题反馈：[Issues](https://github.com/xpngf/GUI_for_ClaudeCode/issues)