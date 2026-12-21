# Visual Claude Code 安装版补丁

对已安装的 Visual Claude Code 桌面版做四类修正。补丁直接改安装目录里的文件，不依赖源码构建，也不需要重新打包。

## 背景

Visual Claude Code 基于 CloudCLI 的桌面版。外层改了名字，但内部还有大量 CloudCLI 文案没有替换。新会话页的流体背景在浅色主题下会发灰发黑，看起来像一团墨迹。

补丁解决两个现象，另加一道防止本地服务崩溃的兜底，以及一处放开磁盘选择范围的修正。

## 问题与根因

### 1. 界面仍显示 CloudCLI

改名只做了一半：

| 位置 | 改名前 | 来源 |
|---|---|---|
| 桌面快捷方式、exe 文件名 | Visual Claude Code | 安装包 |
| 网页 title | Visual Claude Code | 已改 |
| 窗口标题 | CloudCLI Desktop | `electron/launcher/index.html` 的 title |
| Launcher 页面 | CloudCLI、Open Local CloudCLI | `electron/launcher/launcher.js` |
| 主进程菜单与对话框 | Local CloudCLI | `electron/*.js` |
| 网页品牌常量 | CloudCLI UI | 前端打包文件 |

### 2. 流体背景发灰发黑

WebGL 上下文创建时用的是 `premultipliedAlpha: false`，浏览器合成会按非预乘处理，把 RGB 再乘一次 alpha。但浅色分支的片段着色器输出的是预乘颜色：

```glsl
outColor = vec4(ink * density, density);
```

颜色被乘了两次。粉色 `#f472b6` 在白底上就变成灰黑色。

修正为非预乘输出，让浏览器按 alpha 正常混合：

```glsl
outColor = vec4(ink, density);
```

### 3. 本地服务因 EPIPE 退出

服务在 WebSocket 鉴权时会打日志。日志管道断开后，`console.log` 抛出的 `EPIPE` 没有被捕获，整个 Node 进程退出。桌面版的服务是按需启动的，崩了不会自己回来，界面停在 Launcher 的 idle 状态。

源码里的崩溃兜底 `crash_guard.ts` 对未捕获异常的处理是记录后退出。补丁在它的 `uncaughtException` 回调开头放行 `EPIPE`，其他异常保持原行为。

### 4. 新建项目只能选 C 盘用户目录

`shared/utils.ts` 里的 `WORKSPACES_ROOT` 默认取 `os.homedir()`，`validateWorkspacePath` 又强制要求工作区路径位于它之下。在 Windows 上，家目录是 `C:\Users\<用户名>`，于是 D 盘、E 盘一律被拒绝，报错为 `Workspace path must be within the allowed workspace root`。

文件夹浏览器同样从家目录起步，`getParentPath` 在 `C:\` 处返回空，向上最多到盘符根，Windows 又没有统一根节点，所以界面上根本切不到其他磁盘。

补丁做两件事：

| 位置 | 修改 |
|---|---|
| `dist-server/server/shared/utils.js` | 删掉家目录包含性检查，保留 `FORBIDDEN_WORKSPACE_PATHS` 系统目录黑名单 |
| `dist-server/server/modules/file-tree/file-tree.service.js` | 在工作区根目录或盘符根目录下，把可访问盘符作为文件夹条目一并返回 |

盘符用逐个探测 `A:` 到 `Z:` 的方式列出，未插盘的盘符会抛错并被跳过，结果缓存十秒。前端零改动，盘符条目按普通文件夹渲染。

## 源码与安装版的关系

本仓库的源码已经同步修好同样的问题，重新构建不会再退回：

| 文件 | 修改 |
|---|---|
| `src/modules/chat/GlowCursor.tsx` | 着色器改为非预乘输出 |
| `src/shared/utils.ts` | `DEFAULT_PAGE_TITLE` 改为 Visual Claude Code |
| `src/modules/auth/AuthLoadingScreen.tsx` | 启动屏品牌名 |
| `src/modules/chat/utils/pageTitleNotification.ts` | 标签页标题回退值 |
| `src/modules/mcp/McpServers.tsx` | `Managed by ...` 默认文案 |
| `server/modules/system/crash_guard.ts` | 放行 EPIPE |
| `server/shared/utils.ts` | 去掉工作区必须位于家目录之下的限制 |
| `server/modules/file-tree/file-tree.service.ts` | 文件夹浏览器列出全部可访问盘符 |
| `electron/*.js`、`electron/launcher/*` | 品牌改名 |

`tools/visual-claude-code/patch.mjs` 是给已经安装的版本用的，不重新构建也能生效。

## 补丁内容

| 文件 | 修改 |
|---|---|
| `electron/main.js` 等 7 个主进程文件 | `CloudCLI` 改 `Visual Claude Code`，`Local CloudCLI` 改 `Local Server` |
| `electron/launcher/launcher.js` | 同上，含按钮与提示文案 |
| `electron/launcher/index.html` | 窗口标题 |
| `dist/assets/index-*.js` | 前端品牌常量、文档标题、`Managed by ...` 提示、流体着色器 |
| `dist-server/server/modules/system/crash_guard.js` | 未捕获异常处理里放行 EPIPE |
| `dist-server/server/shared/utils.js` | 去掉家目录包含性检查，只保留系统目录黑名单 |
| `dist-server/server/modules/file-tree/file-tree.service.js` | 工作区根与盘符根列表附带全部可访问盘符 |

`prismCloudCLI` 这类插件标识和第三方 GitHub 地址保持原样，替换会破坏插件加载。

## 使用方法

```bash
# 1. 先检查会改哪些地方，不写文件
node patch.mjs --dry-run

# 2. 应用补丁（自动扫描 %LOCALAPPDATA%\Programs 下的安装目录）
node patch.mjs

# 安装目录不在默认位置时手动指定
node patch.mjs --app-dir "D:\Apps\Visual Claude Code"

# 3. 完全退出应用再重新打开
```

界面文案没变化时，在页面里强制刷新一次，清掉 Service Worker 缓存。

### 回滚

```bash
node patch.mjs --revert
```

回滚到最近一次备份。备份在 `~/.visual-claude-code-patch/backup-<时间戳>/`，每个目录里有 `manifest.json` 记录原始文件位置。

## 注意

- 补丁改的是安装目录。应用升级或重装会覆盖修改，需要重新运行。
- 脚本幂等。已经打过补丁时不会重复修改，也不会新建备份。
- 只处理 Windows 安装版。目录结构要求存在 `resources\app\dist-server\server\index.js`。
- 脚本不依赖第三方包，Node 18 及以上可运行。
