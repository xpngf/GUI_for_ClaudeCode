# Visual Claude Code v1.2.0 交付与验收记录

2026-12-24 · Windows x64 桌面端优先

## 已完成的代码变更（对应开发清单）

| 编号 | 状态 | 实现位置 | 自动化验证 |
| --- | --- | --- | --- |
| 01 同名模型绑定 | 已实现，待桌面端到端验证 | `cc_switch_providers.service.ts`、`cc-switch-models.ts`、`claude-runtime.provider.ts` | `server/modules/providers/tests/cc-switch-model-binding.test.ts`、`cc-switch-catalog-path.test.ts` |
| 02 统一 CC Switch 数据源 | 已实现 | `cc_switch_db.ts`（带状态只读访问） | 同上（`CC_SWITCH_DB_PATH` 覆盖测试） |
| 20 项目独立模型 | 已实现 | `provider-models.service.ts`、`POST /api/providers/:provider/project-selection`、`ComposerModelMenu.tsx` | `cc-switch-model-binding.test.ts`（项目偏好优先、显式 default） |
| 03 用量自然日统计 | 已实现 | `cc_switch_usage.service.ts` | `server/modules/cc_switch/tests/cc_switch_usage.test.ts` |
| 21 Token 趋势图 | 已实现 | `CcSwitchUsageTab.tsx`（悬停显示输入/输出/缓存/请求/费用） | 构建通过 |
| 04 服务状态机与重试 | 已实现 | `electron/localServer.js`（状态机、同代去重、手动重试、退出取消定时器） | `electron/tests/localServer.test.mjs` |
| 11 启动直达 Local 与失败重试 | 已实现 | `electron/main.js`、`viewHost.js`（带重试与诊断按钮的启动页） | 桌面测试 + 人工验收待做 |
| 12 恢复上次项目 | 已有实现（保留） | `useProjectsState.ts` | 既有测试 |
| 13 正式版移除网页/云端入口 | 已实现 | `desktopWindow.js`（按 `isPackaged` 过滤菜单/托盘）、`main.js`（IPC 拒绝）、`localServer.js`（正式包强制回环） | 人工验收待做 |
| 26 服务诊断中心 | 已实现 | `localServer.getDiagnosticsText()`、脱敏函数、`AboutTab.tsx` 诊断面板 | `localServer.test.mjs`（脱敏用例） |
| 05 截图取消与预览确认 | 已实现 | `main.js` 截图任务 + Esc 全局取消、`useChatComposerState.ts` 待确认预览 | 人工验收待做 |
| 06 文件名编码 | 已实现 | `image-assets.service.ts`（latin1→UTF-8 还原、清洗） | `server/modules/assets/tests/filename-encoding.test.ts` |
| 07 拖入输入框 | 已实现 | 文件去重、忽略内部会话拖动、空文件提示、遮罩不拦截事件 | 人工验收待做 |
| 08 新建项目目录树 | 已实现 | `FolderBrowserModal.tsx`（多层树、缓存、键盘、手动输入、新建目录） | 人工验收待做 |
| 09 Claude Code 指令 | 部分实现 | `/api/commands/list` 增加 `commandMatrix`；`/btw` 既有逻辑复核 | `docs/command-matrix.md`；逐条复核待做 |
| 10 应用内更新 | 已实现核心链路 | `electron/updater.js`（检查/下载/摘要校验/取消/安装）、IPC 限定操作、About 页更新面板 | `electron/tests/updater.test.mjs`；真实升级待用测试发布源验证 |
| 14 设置清理 | 已建立盘点表 | `docs/settings-inventory.md`；外观/诊断/更新/插件入口已整理 | 人工逐项验收待做 |
| 15 取消插件商店 | 已实现 | `PluginSettingsTab.tsx` 仅保留本地已安装插件管理 | 构建通过 |
| 16 界面字体 | 已实现 | `uiPreferences.ts`（uiScale 90/100/110/125）、`UiPreferencesContext.tsx`、外观页 | 需在 100%/150% 缩放下人工检查 |
| 17 背景颜色 | 已实现 | 浅/深色独立底色、自动可读前景色、预览与恢复默认 | 需人工检查 |
| 18 青岛四季 | 保持不变 | `src/modules/coast/` | 既有测试 |
| 19 拖动会话分屏 | 已实现基础能力 | `splitPanes.ts`、侧栏 `draggable`、`WorkspaceMain.tsx`（最多 4 窗格、调宽、关闭、持久化、窄屏折叠为标签） | `splitPanes.test.ts`；并发输出/权限隔离待人工验收 |
| 22 逐文件对比 | 已实现 | `operations.service.ts`、Git 面板新增「操作」视图 `src/modules/operations/OperationsView.tsx` | `operations.service.test.ts`；人工验收待做 |
| 23 撤销本次修改 | 已实现 | 三方合并、冲突停止、新建文件保护、失败回滚、只读快照目录；Git 面板「操作」视图支持预览撤销与确认撤销 | `operations.service.test.ts` |
| 24 开发环境检测 | 已实现 | `environment.service.ts`、`GET /api/system/environment`、About 页面板 | 需人工在两台环境验证 |
| 25 项目记忆 | 已实现 | `GET/POST /api/commands/memory`、`MemoryModal.tsx`（查看/确认创建/保存/冲突提示） | 人工验收待做 |
| 27 可复现测试基线 | 已建立 | `scripts/run-desktop-tests.mjs`、`electron/tests/*.test.mjs`、`npm run test:desktop` | 发现 0 测试时非零退出 |
| 28 Windows 签名与来源 | 流程已配置（需提供证书密钥） | `.github/workflows/build-desktop.yml` | 无证书时仅记录为测试构建 |
| 29 安装包精简 | 已实现暂存排除 | `prepare-desktop-app.js`（剔除 tests/snapshots/map/d.ts/tsbuildinfo） | 需重新测量包体 |
| 30 版本与流水线 | 已统一 v1.2.0 | `package.json`、`package-lock.json`、`CHANGELOG.md`、工作流 | 构建通过 |
| 31 安装与回归验收 | 待人工执行 | 见开发清单第 31 节 | 未执行 |
| 32 交付归档 | 本文档 + 变更集 | 待打包后补充 SHA-256 与签名状态 | 未执行 |

## 已知限制

1. 操作快照目前只覆盖 Claude 运行时中 `Write` / `Edit` / `MultiEdit` / `NotebookEdit` 工具；Bash 等不透明外部命令不会生成可撤销快照，只应展示可验证差异。
2. 操作级对比与撤销面板位于 Git 面板的「操作」标签，只覆盖 Claude 运行时的文件写入类工具。
3. 项目记忆弹窗通过 `/memory` 命令打开；外部编辑器同时修改时以冲突提示处理，不自动合并。
4. 应用内更新在开发模式禁用；Windows 静默安装使用 NSIS `/S`，首次从 1.1.2 升级需用 1.2.0 安装包覆盖安装，之后才可用应用内更新。
5. 正式包关闭了云端环境、网页打开与局域网暴露入口；开发模式仍保留回环地址调试能力。
6. 分屏窗格共享同一个 WebSocket 连接，服务端按会话分发流式结果；窄屏（≤1000px）折叠为标签切换，简洁模式隐藏分屏。

## 首次升级与回退

1. 升级前备份 `~/.cloudcli`（项目/会话数据库、`desktop-settings.json`）与 `%APPDATA%/Visual Claude Code`（用户数据）。
2. 使用 `VisualClaudeCode-1.2.0-win-x64.exe` 覆盖安装；启动后应直接进入本地页面并恢复上次项目的新空白会话。
3. 回退：退出应用，卸载 1.2.0 后安装 1.1.2，并用备份恢复用户数据；不可直接降级的迁移（如有）需按备份覆盖。
4. 旧版 `desktop-settings.json` 中的 `exposeLocalServerOnNetwork: true` 在 1.2.0 正式包中会被忽略并强制回环绑定。
