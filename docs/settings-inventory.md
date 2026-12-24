# 设置项盘点（v1.2.0）

| 设置项 | 适用模式 | 存储位置 | 消费代码 | 实际效果 |
| --- | --- | --- | --- | --- |
| 界面模式（简洁/正常/专业） | 全部 | 用户偏好 `uiMode` | `uiMode.ts`、`Settings.tsx` | 控制入口可见性，不改权限/模型 |
| 界面字号 90/100/110/125% | 全部 | 用户偏好 `uiPreferences.uiScale` | `UiPreferencesContext.tsx` | 调整根字号，rem 单位随之缩放；重启保持、可恢复默认 |
| 主题 浅/深/跟随系统 | 全部 | 用户偏好 `theme` | `ThemeContext.tsx` | 切换明暗与系统状态栏颜色 |
| 浅色/深色自定义底色 | 全部 | `uiPreferences.lightBackground/darkBackground` | `UiPreferencesContext.tsx` | 应用 `--background/--card/--foreground` 并自动匹配可读前景色 |
| 青岛四季（点缀/风景/季节/半球） | 全部 | 本地 `coast` 偏好 | `src/modules/coast/` | 仅边角渐隐绘制；首次启用/换季生长一次 |
| 项目排序 | 全部 | 本地偏好 | `AppearanceSettingsTab` / 侧栏 | 按名称或最近活动排序 |
| 侧栏保持展开 | 全部 | `uiPreferences.keepProjectsExpanded` | 侧栏 | 刷新后记住已展开项目 |
| 代码编辑器（换行/缩略图/行号/字号） | 正常/专业 | `codeEditorSettings` | 代码编辑器 | 仅影响编辑器，不影响全局字号 |
| 发送键 Ctrl+Enter | 全部 | `uiPreferences.sendByCtrlEnter` | 输入框 | 切换发送快捷键 |
| 显示思考/原始参数 | 正常/专业 | `uiPreferences.showThinking/showRawParameters` | 消息渲染 | 控制思考块与工具原始参数显示 |
| 语音输入 | 全部 | `uiPreferences.voiceEnabled` | 输入框 | 启用语音录制/转写 |
| 通知 Webhook | 全部 | `auth.db` 设置 | 通知设置页/后端 | 保存、测试、启用/停用并显示脱敏状态 |
| CC Switch 用量与余额 | 全部 | 只读 CC Switch 数据库（支持 `CC_SWITCH_DB_PATH`） | `cc_switch` 模块 | 展示供应商、余额、自然日用量与趋势图 |
| 开发环境检测 | 全部 | 无（60 秒缓存，可手动刷新） | `environment.service.ts`、关于页 | 展示 Git/Node/Python/Conda/Claude CLI 版本与路径 |
| 服务诊断中心 | 桌面端 | 无（运行时状态） | `localServer.getServerStatus()`、关于页 | 服务状态/端口/重试/最后错误/脱敏复制/重试启动 |
| 应用内更新 | 桌面正式版 | 无（下载包存于用户数据目录） | `electron/updater.js`、关于页 | 检查、下载、取消、摘要校验、确认安装 |
| 插件设置 | 正常/专业 | 本地已安装插件 | `PluginSettingsTab.tsx` | 仅管理本地已安装插件；商店/在线安装入口已移除 |
| 项目记忆 | 全部 | 项目根目录 `CLAUDE.md` | `/memory`、`MemoryModal.tsx` | 查看/确认创建/保存/哈希冲突检测 |

> 正式包已移除网页打开、复制网页地址、云端环境选择与局域网暴露设置；旧配置中的局域网暴露开关会在正式包启动时被忽略。
