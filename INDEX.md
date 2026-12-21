# Visual Claude Code 代码索引

Claude Code 的第三方 Web 图形界面，用于浏览和续接本地 Claude Code 会话。本仓库由 `siteboon/claudecodeui`（CloudCLI）v1.37.11 复制而来，已删除上游 remote，作为独立项目维护。

许可证：AGPL-3.0-or-later（见 `LICENSE`）。修改后若对外提供网络服务，必须公开源码。

## 一、与原版的差异

| 文件 | 改动内容 |
|---|---|
| `index.html` | 网页标题改为 Visual Claude Code，`lang` 改为 zh-CN，PWA 标题改为 Visual Claude Code |
| `src/index.css` | 主题变量：亮色改为纯白底配粉色（primary `330 81% 55%`），暗色改为近黑底配靛青（primary `239 84% 67%`） |
| `src/modules/i18n/config.ts` | 默认界面语言由 `en` 改为 `zh-CN` |
| `src/modules/i18n/locales/*/sidebar.json` | `app.title` 改为 Visual Claude Code（15 个语言包） |
| `src/modules/i18n/locales/*/*.json` | 界面文案里的 CloudCLI 全部替换为 Visual Claude Code（132 处） |
| `src/modules/sidebar/SidebarHeader.tsx` | 移除 GitHub Star 徽章 |
| `src/modules/sidebar/SidebarFooter.tsx` | 移除 Report Issue、Discord、GitHub 仓库链接，只保留设置入口；版本行改为纯文本 |
| `public/logo.svg`、`public/favicon.svg` | 品牌色由蓝改为粉 |
| `public/logo-*.png`、`public/favicon.png`、`public/icons/*.png` | 按新品牌色重新生成（14 个） |
| `server/index.ts` | 默认监听地址由 `0.0.0.0` 改为 `127.0.0.1` |
| `src/modules/sidebar/SessionOptions.tsx`、`SidebarSessionItem.tsx` | 会话行菜单的写死英文改为翻译键（重命名/派生/归档/删除、会话选项、会话名称等），中英文言包各补 7 个键 |
| `src/modules/chat/composer/PermissionRequestsBanner.tsx` | 工具授权卡片的写死英文改为翻译键（需要授权/工具/允许规则/查看入参/拒绝/仅此次允许/允许并记住） |
| `src/modules/chat/tools/InteractiveRenderers/AskUserQuestionPanel.tsx` | 「可多选」提示改为翻译键 |
| `src/modules/settings/SettingsSidebar.tsx`、`Settings.tsx` | 删除设置页的「语音」「任务」「浏览器」三个标签及其内容，保留「智能体」；后端实现未删，恢复只需把标签加回 |
| `src/modules/quick-settings-panel/QuickSettingsContent.tsx` | 移除快速设置里的语音开关 |
| `src/modules/sidebar/SidebarModeTabs.tsx`、`SidebarContent.tsx` | 侧栏新增「文件」模式：选中项目后在左侧栏显示文件树 |
| `src/modules/file-tree/FileTree.tsx` | 新增 `variant` prop。`sidebar` 时强制简洁视图、隐藏详细列与视图切换按钮，不写回用户偏好；新增 `onSidebarClose`，侧栏模式下在文件树标题右侧渲染关闭按钮，点击切回项目列表 |
| `src/modules/sidebar/SidebarHeader.tsx` | 拆出 `showSidebarTools` 与 `showSearchTools`：文件模式下只隐藏搜索框，模式标签保持可见，否则无法切回其他模式 |
| `server/modules/providers/list/claude/cc-switch-models.ts` | 新增。只读打开 `~/.cc-switch/cc-switch.db`，把各供应商的模型别名映射转成模型下拉框条目；任何异常返回 null |
| `server/modules/providers/list/claude/claude-models.provider.ts` | `getSupportedModels()` 优先返回 CC Switch 目录，取不到时回退内置列表 |
| `server/modules/system/crash_guard.ts` | 新增。进程级兜底：未处理的 Promise 拒绝记录后继续，未捕获异常记录后退出；每分钟写心跳；记录启动、信号与退出码 |
| `server/modules/providers/enabled_providers.ts` | 新增。读取 `ENABLED_PROVIDERS`，默认只启用 `claude`；控制提供商列表、能力上报、会话扫描、目录监听与 OpenCode 残留进程回收 |
| `server/modules/cc_switch/cc_switch_db.ts` | 新增。CC Switch 数据库只读访问，用完即关 |
| `server/modules/cc_switch/cc_switch_providers.service.ts` | 新增。当前供应商、供应商列表、模型到供应商环境变量的映射 |
| `server/modules/cc_switch/cc_switch_usage.service.ts` | 新增。按请求统计 token 与成本，日志为空时回退日汇总表 |
| `server/modules/cc_switch/cc_switch_balance.service.ts` | 新增。DeepSeek、Novita、Ollama 的余额查询 |
| `server/modules/cc_switch/cc_switch.routes.ts` | 新增。`/api/cc-switch/summary`、`/usage`、`/balance` 三个只读接口 |
| `server/index.ts` | 安装崩溃兜底；挂载 `/api/cc-switch`；opencode 未启用时跳过残留进程回收 |
| `server/modules/providers/list/claude/claude-runtime.provider.ts` | 会话级供应商覆盖：模型属于其他供应商时，用该供应商的 `ANTHROPIC_*` 环境变量跑本次会话，不写全局配置 |
| `src/shared/enabledProviders.ts` | 新增。前端启用的提供商，需与后端 `ENABLED_PROVIDERS` 保持一致 |
| `src/modules/settings/tabs/CcSwitchUsageTab.tsx` | 新增。设置页「用量与余额」：当前供应商、余额、1/7/30 天用量与每日明细 |
| `src/shared/api.ts`、`src/shared/types.ts` | 新增 `cc_switch` 接口组与 `usage` 设置标签 |
| `src/shared/api.ts` | 会话过期判定改为「请求发出时确实带着令牌」；未登录时的 401 不再弹「登录已过期」 |
| 聊天、模型库、任务、PRD、编辑器、命令菜单等组件 | 写死的英文界面文案改为中文；登录错误与内置命令说明一并中文化。skills 与通用技术术语保持原文 |
| `src/modules/chat/...`、`src/modules/settings/...`、`src/modules/onboarding/...` | 静态提供商列表改为按启用开关过滤，界面只保留 Claude |
| `electron/localServer.js` | 服务生命周期跟随桌面应用：启动时拉起，退出时结束；运行期间意外退出 3 秒后重启，最多连续 5 次，稳定运行一分钟重置计数；默认端口改为 3002 |
| `electron/main.js` | 应用名改为 Visual Claude Code |
| `package.json` | 打包标识改为 Visual Claude Code：`appId` 为 `com.xpngf.visualclaudecode`，协议 `visualclaudecode`，安装包名 `VisualClaudeCode-<版本>-<系统>-<架构>` |
| `scripts/release/prepare-desktop-app.js` | 桌面暂存脚本改为把服务端一起装进应用：复制 `dist-server` 与全部生产依赖，声明完整 dependencies，并去掉 node-pty 的 Spectre 编译要求 |
| `src/shared/uiMode.ts` | 新增。三档界面模式（简洁 `simple`、正常 `normal`、专业 `professional`），默认 `normal`；偏好存进 `auth.db` 的用户设置，跨浏览器跟随；同时给出设置页可见标签表（简洁与正常只显示「外观」「关于」） |
| `src/shared/types.ts` | 新增 `UiMode` 类型 |
| `src/modules/settings/tabs/AppearanceSettingsTab.tsx` | 「外观」页顶部新增「界面模式」三选一卡片，只改入口可见性，不改权限模式、模型与推理强度 |
| `src/modules/project-workspace/WorkspaceMain.tsx` | 简洁模式只渲染聊天区：不挂文件、终端、Git、任务、浏览器面板，也不挂编辑器侧栏 |
| `src/modules/project-workspace/WorkspaceTabs.tsx` | 正常与简洁模式只保留「聊天」标签；终端标签只对专业模式可见 |
| `src/modules/project-workspace/SimpleProjectPicker.tsx` | 新增。简洁模式没有侧栏时的项目入口：自动进入最近活动的项目；一个项目都没有时给出说明 |
| `src/modules/chat/SimpleLanding.tsx` | 新增。简洁模式的空白新对话页：一句问候、最近 6 个会话、输入框 |
| `src/modules/chat/composer/ChatComposer.tsx` | 推理强度选择器与高级设置只对专业模式显示 |
| `src/modules/settings/Settings.tsx`、`SettingsSidebar.tsx` | 按界面模式裁剪设置标签，简洁与正常只留「外观」「关于」 |
| `src/modules/chat/PengBackground.tsx` | 新增。对话页背景：着色粒子拼成的大鹏剪影在聊天区后方飞行。横飞用 `peng_side.png`、竖飞用 `peng_front.png`，按航向切换；粒子随鼠标轻推开；30fps 上限，页面不可见时暂停；系统开启「减少动态效果」时只画一帧 |
| `src/assets/peng_front.png`、`peng_side.png` | 新增。企鹅（大鹏）正面与侧面剪影，用作粒子背景的形状来源 |
| `src/shared/ui/MarqueeText.tsx` | 新增。悬停时缓慢滚动的单行文字：不溢出不动，溢出时按 45 px/s 滚到末尾、停顿、再回位；「减少动态效果」下保持截断 |
| `src/modules/sidebar/SidebarSessionItem.tsx` | 会话标题改用 `MarqueeText`，长标题在悬停时完整露出；`SidebarRecentConversations.tsx` 同步适配 |
| `src/modules/chat/ChatMessageRail.tsx` | 新增。对话页右侧中部的消息导航条：每条用户消息一个圆点，悬停左侧浮出开头预览，点击跳转；滚动时高亮当前一轮；少于两轮隐藏，最多保留最近 40 轮，顶部「…」继续加载更早消息 |
| `src/modules/chat/utils/messageKeys.ts`、`transcript/MessageComponent.tsx` | 消息元素补 `chat-anchor-<锚点>` id，供导航条定位 |
| `src/modules/chat/hooks/useChatSessionState.ts` | 新增 `revealMessage`：点击尚未渲染的更早消息时先扩大渲染窗口，再滚动过去 |
| `src/modules/chat/GlowCursor.tsx` | 新增。问候页背景：鼠标拖出一条粉色光带，64 个点链式追随，着色器画胶囊光束并叠加光晕；指针静止超过 `linger` 秒或移出容器后淡出；可选点击光波；按 `theme` 选择加色或普通混合；`prefers-reduced-motion` 下不渲染 |
| `src/modules/chat/ChatInterface.tsx` | 接入 `PengBackground` 与 `ChatMessageRail`；没有消息时渲染 `SimpleLanding`，背景由 `ShapeGrid` 换成 `GlowCursor` |
| `src/modules/chat/ChatSessionRail.tsx` | 曾经存在的左侧会话轨道，已被 `ChatMessageRail` 取代并删除 |
| `src/index.css` | 亮色改为纯白底配粉（primary `330 81% 55%`），暗色改为近黑底配靛青（primary `239 84% 67%`）；补充导航玻璃拟态令牌与 `marquee-scroll` 关键帧 |
| `public/logo*`、`public/favicon*`、`public/icons/*`、`electron/assets/logo-windows.ico` | 图标按粉与靛青双主题重做，原占位图标替换 |
| `src/modules/chat/GlowCursor.tsx` | 浅色主题光带的着色器改为非预乘输出，修复白底上呈灰黑色的问题 |
| `src/shared/utils.ts` | `DEFAULT_PAGE_TITLE` 改为 Visual Claude Code |
| `src/modules/auth/AuthLoadingScreen.tsx` | 启动屏品牌名改为 Visual Claude Code |
| `src/modules/chat/utils/pageTitleNotification.ts` | 标签页标题回退值改为 Visual Claude Code |
| `src/modules/mcp/McpServers.tsx` | `Managed by ...` 默认文案改为 Visual Claude Code |
| `electron/*.js`、`electron/launcher/*` | 主进程与 Launcher 的 CloudCLI 文案改为 Visual Claude Code，`Local CloudCLI` 改为 `Local Server` |
| `server/modules/system/crash_guard.ts` | 未捕获异常处理放行 EPIPE，避免日志管道断开导致整个服务退出 |
| `server/shared/utils.ts` | `validateWorkspacePath` 去掉「工作区必须位于 `WORKSPACES_ROOT`（默认家目录）之下」的限制，只保留系统目录黑名单，任意磁盘都能新建项目 |
| `server/modules/file-tree/file-tree.service.ts` | 新增 `listAccessibleDriveRoots`：在工作区根目录或盘符根目录下返回全部可访问盘符，文件夹浏览器因此能切换到其他磁盘；探测结果缓存十秒 |

一次性脚本放在 `scripts/`：

| 文件 | 作用 |
|---|---|
| `scripts/rebrand_title.cjs` | 批量修改各语言包的 `app.title` |
| `scripts/rebrand_text.cjs` | 批量把文案中的 CloudCLI 替换为 Visual Claude Code |
| `scripts/gen_icons.cjs` | 用无头 Chrome 把 SVG 渲染成各尺寸 PNG 图标 |

脚本依赖 `puppeteer-core`。

## 二、目录结构

| 路径 | 作用 |
|---|---|
| `src/` | 前端源码（React + Vite + Tailwind） |
| `src/modules/sidebar/` | 左侧栏：项目列表、会话列表、底部工具区 |
| `src/modules/chat/` | 对话界面与输入框。含消息轨道 `ChatMessageRail`、空白页 `SimpleLanding`、光带背景 `GlowCursor`、粒子背景 `PengBackground` |
| `tools/visual-claude-code/` | 安装版补丁脚本与说明：品牌改名、光带着色器修复、EPIPE 兜底、放开任意盘选择，支持 `--revert` 回滚 |
| `src/shared/uiMode.ts` | 三档界面模式的读写与订阅，以及设置页标签裁剪规则 |
| `src/shared/ui/` | 通用界面组件，如 `MarqueeText` |
| `src/assets/` | 界面用图片，目前是两张企鹅剪影 |
| `src/modules/i18n/` | 多语言配置与语言包 |
| `src/modules/settings/` | 设置页各标签 |
| `src/index.css` | 主题变量与全局样式 |
| `server/` | 后端（Express + TypeScript），负责会话扫描、认证、WebSocket 转发 |
| `server/modules/providers/` | 各家 CLI 适配层，`list/claude/` 是 Claude 相关的模型、认证、会话实现 |
| `public/` | 静态资源与图标 |
| `docs/` | 多语言 README |
| `electron/` | 桌面壳（可选，需要 Electron 二进制） |
| `dist/`、`dist-server/` | 构建产物，由 `npm run build` 生成 |
| `logs/` | 运行日志：`server-<时间戳>.log`、`crash.log`、`server-lifecycle.log`、`heartbeat-3002.txt`、`server-3002.pid`、`watchdog.log` |
| `scripts/server_launcher.mjs` | 无窗口启动服务端，子进程脱离当前控制台，输出写入 `logs/` |
| `scripts/watchdog.mjs` | 看门狗：`/health` 失败且进程确实已死时，用启动器把服务拉起来 |

## 三、入口文件

| 入口 | 说明 |
|---|---|
| `src/main.tsx` | 前端入口 |
| `src/App.tsx` | 前端根组件与路由 |
| `server/index.ts` | 后端入口，含端口、监听地址、静态资源服务 |

## 四、运行方式

依赖 Node.js 22 以上（本机为 24.16.0）。

```bash
npm install                        # 首次安装
npm run build                      # 构建前端与后端
SERVER_PORT=3002 node dist-server/server/index.js   # 生产模式启动
```

开发模式（前端热更新，后端自动重启）：

```bash
npm run dev                        # 前端 5173，后端 3001
```

默认端口 3001，可用环境变量 `SERVER_PORT` 覆盖；监听地址默认 127.0.0.1，可用 `HOST` 覆盖。

注意：本机 3001 端口目前被全局安装的 `cloudcli` 原版占用，改版实例请用 3002。

推荐的后台启动方式（无窗口、日志落盘、脱离终端）：

```bash
node scripts/server_launcher.mjs      # 启动一次
node scripts/watchdog.mjs             # 健康检查，必要时拉起；计划任务每 5 分钟调用
```

启动器写入的环境变量：`SERVER_PORT=3002`、`HOST=127.0.0.1`、`ENABLED_PROVIDERS=claude`。
可选覆盖：`CLAUDE_GUI_LOG_DIR`（日志目录）、`CC_SWITCH_DB_PATH`（CC Switch 数据库路径）、`CLAUDE_GUI_NODE`（Node 可执行文件）。

日志在 `logs/`：

| 文件 | 用途 |
|---|---|
| `server-<时间戳>.log` | 每次启动一个文件，stdout 与 stderr 合并 |
| `crash.log` | 未处理的 Promise 拒绝与未捕获异常，含堆栈 |
| `server-lifecycle.log` | 启动、信号、退出码 |
| `heartbeat-3002.txt` | 每分钟覆盖写，判断最后一次存活时刻 |
| `server-3002.pid` | 服务自己写下的 PID，正常退出时删除 |
| `watchdog.log` | 看门狗的判断与重启记录 |

手动前台启动仍然可用：双击 `启动VisualClaudeCode.bat`（GBK 编码），或跑 `supervise.bat`（崩溃后 3 秒重启）。这两种方式都会留下一个控制台窗口，关掉窗口服务即停止。

停止服务用端口反查进程号：

```bash
netstat -ano | grep ":3002"     # 取最后一列 PID
taskkill /PID <PID> /F
```

服务起来后在浏览器访问 `http://127.0.0.1:3002`。本机默认浏览器是 `D:\Desktop\Open Browser.lnk`。

构建产物有两个目录，不要混淆。`dist-server/` 由 `npm run build` 生成并就地使用；`dist-server.next/` 是防止覆盖正在运行的服务时的中间产物，里面 import 仍是 `@/` 别名，没有解析成相对路径，不能直接部署，用完应删除。

不做开机自启。正式形态是打包后的桌面应用：启动应用时由 Electron 拉起服务，退出应用时一起结束。应用运行期间服务意外退出会自动重启，最多连续 5 次；连续稳定运行一分钟会重置次数。`scripts/watchdog.mjs` 仅作为网页版的手动兜底，不注册计划任务。

本机 VBScript 已被禁用（`HKCR\.vbs` 没有脚本宿主关联），所以启动器用 Node 实现，不要再用 `.vbs`。

## 五、依赖清单

前端：React、Vite、Tailwind CSS、CodeMirror、xterm.js、i18next。

后端：Express、WebSocket、better-sqlite3、`@anthropic-ai/claude-agent-sdk`。

可选：Electron（仅在打包桌面版时需要）。安装时如遇 `electron` 二进制下载失败（ECONNRESET），用 `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install` 跳过，不影响 Web 界面。

## 六、模型列表的来源

`server/modules/providers/list/claude/cc-switch-models.ts` 在每次请求模型目录时读取 CC Switch 数据库（只读、失败即回退），规则如下：

1. 取 `providers` 表里 `app_type='claude'` 的全部供应商，当前供应商排第一。
2. 每个供应商贡献两类条目：`ANTHROPIC_MODEL`（标签写「默认 · 模型名」）和四个别名 `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU,FABLE}_MODEL_NAME`（标签写「Opus · 模型名」）。
3. 去掉模型名末尾的 `[1M]` 这类上下文窗口标记。
4. 跳过名字里带 `embed` 的向量模型。
5. 全局按模型名去重，保留最靠前的一条。
6. 第一项固定为 `default`，表示跟随当前供应商，不在 GUI 里钉死模型。

## 七、桌面应用打包

目标形态：启动应用时由 Electron 拉起服务，退出应用时一起结束；不做开机自启。

打包命令：

```bash
npm run build
npm run desktop:stage
npx electron-builder --projectDir .desktop-build/desktop-app --win nsis
```

下载 Electron 与 electron-builder 的工具时走镜像：

```bash
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
```

已踩过的坑：

1. 上游桌面壳是瘦壳，启动时去下载服务端包。本改版在 `prepare-desktop-app.js` 里把 `dist-server` 和全部生产依赖复制进暂存目录，应用直接跑内置服务。代价是安装包很大，实测约 432MB。
2. `node_modules/electron/install.js` 在本机自动解压只解出 `locales/`。需要用缓存里的 zip 手动解压到 `node_modules/electron/dist`，并写 `dist/version` 与 `path.txt`。二进制本身已验证 `v38.8.6`。
3. `node-pty` 的 `binding.gyp` 要求 MSVC 的 Spectre 缓解库（MSB8040）。暂存脚本会在副本里删掉该编译选项；终端功能不受影响。
4. `bcrypt` 与 `better-sqlite3` 有预编译包，Electron 38 下能直接通过 rebuild。
5. 图标目前仍是上游占位文件，替换后再打包。

产物在 `release/desktop/`，本轮已按要求清理；暂存目录 `.desktop-build/` 也已删除，重新打包会再次生成。

## 八、已知问题

- 非当前供应商的模型现在可以临时使用：runtime 用该供应商的 `ANTHROPIC_*` 环境变量跑这一条会话，不写 `~/.claude/settings.json`。切换只对 GUI 会话生效，终端里的 Claude Code 不受影响。
- 侧栏模型列表不再显示 Anthropic 官方型号。如果 CC Switch 里没有配 Claude 供应商，会整体回退到内置目录。
- 服务端与上游共用 `~/.cloudcli` 数据库，同时运行原版和本改版会争用同一份 SQLite。是否隔离待崩溃日志观察后再定。
- 用量数据只在 CC Switch 运行并同步转录文件时更新。最近同步时间显示在「用量与余额」页，旧数据不当实时数据用。
- 余额只覆盖 DeepSeek 官方、Novita、Ollama 三家；其余供应商显示「—」。其中 Novita 与 Ollama 的返回结构未在本机验证，解析失败会显示「无法识别的结构」。
- 不做开机自启，也不注册计划任务。服务生命周期跟随桌面应用：启动应用时拉起，退出应用时结束，运行期间崩溃由 Electron 自动重启。在这一步完成之前，网页版服务需要手动启动（`node scripts/server_launcher.mjs`），注销后不会自动运行。
- `logs/` 下的服务日志按启动次数累积，没有自动清理；长期运行需要定期清理。
- 消息轨道只统计用户消息，助手的长回复不产生圆点；超过 40 轮只保留最近 40 个，更早的靠顶部「…」加载。
- 简洁模式会跳过项目选择，直接进入最近有活动的项目；想换项目要先切回正常或专业模式。
- 粒子背景限帧 30fps 并在页面不可见时暂停；嫌耗电可把 `ChatInterface` 里 `PengBackground` 那一行去掉。
- 问候页的光带背景在系统开启「减少动态效果」时完全不渲染，页面回到纯静态。`ShapeGrid` 已被替换，文件仍留在 `src/modules/chat/` 但没有任何引用。浅色主题下光带曾因输出二次乘 alpha 呈灰黑色，2026-12-03 已改为非预乘输出。
- 根目录的 `build*.log`、`tc*.log`、`b.log`、`bs.log` 是 11-30 构建与截图调试的临时抓取，已被 `.gitignore` 忽略，可以整批删除。
