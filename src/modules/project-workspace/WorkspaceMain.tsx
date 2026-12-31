import React, { useCallback, useEffect, useRef, type Dispatch, type SetStateAction, useState } from 'react';
import { Settings } from 'lucide-react';

import { ChatInterface } from '@/modules/chat';
import { FileTree } from '@/modules/file-tree';
import { StandaloneShell } from '@/modules/standalone-shell';
import { GitPanel } from '@/modules/git-panel';
import { PluginTabContent } from '@/modules/plugins';
import { BrowserUsePanel, useBrowserUseEnabled } from '@/modules/browser-use';
import { usePaletteOpsRegister } from '@/modules/command-palette';
import { TaskMasterPanel, useTaskMasterProjectSync, useTasksSettings } from '@/modules/task-master';
import type { AppTab, DirectoryRevealRequest, Project, ProjectSession, SessionEstablishedContext, SessionNavigationOptions, SettingsMainTab } from '@/shared/types';
import { useUiPreferences } from '@/shared/context/UiPreferencesContext';
import { useUiMode } from '@/shared/uiMode';
import { useFileOpenResolver } from '@/modules/project-workspace/hooks/useFileOpenResolver';
import { subscribeFileOpen } from '@/shared/fileOpenEvents';
import { EditorSidebar, useEditorSidebar } from '@/modules/code-editor';
import WorkspaceHeader from '@/modules/project-workspace/WorkspaceHeader';
import WorkspaceStateView from '@/modules/project-workspace/WorkspaceStateView';
import SimpleProjectPicker from '@/modules/project-workspace/SimpleProjectPicker';
import WorkspaceErrorBoundary from '@/modules/project-workspace/WorkspaceErrorBoundary';
import {
  SIDEBAR_SESSION_MIME,
  SPLIT_PANES_STORAGE_KEY,
  addSplitPane,
  deserializeSplitPanes,
  excludeSessionFromSplitPanes,
  parseSplitPanePayload,
  removeSplitPane,
  resizeSplitPane,
  serializeSplitPanes,
  type SplitPane,
} from '@/modules/project-workspace/utils/splitPanes';

type WorkspaceMainProps = {
  selectedProject: Project | null;
  selectedSession: ProjectSession | null;
  activeTab: AppTab;
  setActiveTab: Dispatch<SetStateAction<AppTab>>;
  /** 「文件」标签是左侧文件树的开关，不切换右侧视图。 */
  filesPanelOpen: boolean;
  setFilesPanelOpen: Dispatch<SetStateAction<boolean>>;
  ws: WebSocket | null;
  sendMessage: (message: unknown) => void;
  isMobile: boolean;
  onMenuClick: () => void;
  isLoading: boolean;
  onNavigateToSession: (targetSessionId: string, options?: SessionNavigationOptions) => void;
  onSessionEstablished: (sessionId: string, context: SessionEstablishedContext) => void;
  onShowSettings: (tab?: SettingsMainTab) => void;
  externalMessageUpdate: number;
  newSessionTrigger: number;
  /** Switches the app to another project — used by the git panel's Worktrees view. */
  onProjectSelect: (project: Project) => void;
  /** Silently re-syncs the sidebar project list after worktree projects change. */
  onProjectsRefresh: () => void;
  /** Persists a new title for a session; resolves false when the backend refuses it. Used by the header's inline rename. */
  onRenameSession: (sessionId: string, summary: string) => Promise<boolean>;
};

/** Rendered by ProjectMainRegion to show the selected project's active tab: chat, files, shell, git, tasks, browser or a plugin. */
function WorkspaceMain({
  selectedProject,
  selectedSession,
  activeTab,
  setActiveTab,
  filesPanelOpen,
  setFilesPanelOpen,
  ws,
  sendMessage,
  isMobile,
  onMenuClick,
  isLoading,
  onNavigateToSession,
  onSessionEstablished,
  onShowSettings,
  externalMessageUpdate,
  newSessionTrigger,
  onProjectSelect,
  onProjectsRefresh,
  onRenameSession,
}: WorkspaceMainProps) {
  const preferences = useUiPreferences();
  const { showRawParameters, showThinking, sendByCtrlEnter } = preferences;

  const { tasksEnabled, isTaskMasterInstalled } = useTasksSettings();
  const browserUseEnabled = useBrowserUseEnabled();
  const { ui_mode } = useUiMode();
  const is_simple_mode = ui_mode === 'simple';

  useTaskMasterProjectSync(selectedProject);
  // The folder an in-chat `path/` reference asked to reveal. Held as an object
  // so that re-clicking the same folder is a new request the tree acts on.
  const [revealDirectory, setRevealDirectory] = useState<DirectoryRevealRequest | null>(null);

  // 多会话分屏：最多 4 个窗格（主窗格 + 最多 3 个附加窗格）。只持久化非敏感标识，
  // 启动时不自动恢复，历史分屏需通过「恢复分屏」入口手动恢复。
  const [splitPanes, setSplitPanes] = useState<SplitPane[]>([]);
  // 上次会话保存的分屏记录：只在启动时读取用于展示手动恢复入口，不会被自动渲染。
  const [savedSplitPanes, setSavedSplitPanes] = useState<SplitPane[]>(() => {
    try {
      return deserializeSplitPanes(localStorage.getItem(SPLIT_PANES_STORAGE_KEY));
    } catch {
      return [];
    }
  });
  const [splitNotice, setSplitNotice] = useState<string | null>(null);
  // 正在把侧栏会话拖进工作区：用来高亮主窗格并提示「松开即可分屏」。
  const [isSessionDragOver, setIsSessionDragOver] = useState(false);
  // 拖拽结束时（松手或按 Esc 取消）统一清掉高亮提示，即使拖到了工作区外。
  useEffect(() => {
    const clearDragHint = () => setIsSessionDragOver(false);
    document.addEventListener('dragend', clearDragHint);
    return () => document.removeEventListener('dragend', clearDragHint);
  }, []);
  // 窄屏折叠为可切换标签，不丢失草稿
  const [isNarrowScreen, setIsNarrowScreen] = useState(() => (
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1000px)').matches : false
  ));
  const [activeSplitPaneId, setActiveSplitPaneId] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const media = window.matchMedia('(max-width: 1000px)');
    const handleChange = (event: MediaQueryListEvent) => setIsNarrowScreen(event.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);
  const splitPanesRef = useRef(splitPanes);
  splitPanesRef.current = splitPanes;
  const paneRefs = useRef(new Map<string, HTMLDivElement>());
  // 分屏行的容器宽度用于把拖动像素换算成百分比。
  const splitContainerRef = useRef<HTMLDivElement>(null);

  // 所有分屏变更都经由这里同步状态与 localStorage，避免启动时用空数组覆盖历史记录。
  const commitSplitPanes = useCallback((next: SplitPane[]) => {
    splitPanesRef.current = next;
    setSplitPanes(next);
    try {
      localStorage.setItem(SPLIT_PANES_STORAGE_KEY, serializeSplitPanes(next));
    } catch {
      // 本地存储不可用时仅影响记忆，不影响当前分屏
    }
  }, []);

  // 同一会话只允许出现在一个窗格：主窗格选中的会话已经开在副窗格时，
  // 关闭对应副窗格，让会话回到主窗格，而不是两个窗格同时显示。
  useEffect(() => {
    const projectId = selectedProject?.projectId;
    const sessionId = selectedSession?.id;
    if (!projectId || !sessionId) return;
    const current = splitPanesRef.current;
    const duplicate = current.find((pane) => pane.projectId === projectId && pane.sessionId === sessionId);
    if (!duplicate) return;
    commitSplitPanes(excludeSessionFromSplitPanes(current, projectId, sessionId));
    setActiveSplitPaneId((active) => (active === duplicate.paneId ? null : active));
    setSplitNotice('该会话已在主窗格中打开，相关副窗格已关闭');
  }, [selectedProject?.projectId, selectedSession?.id, commitSplitPanes]);

  // 只有仍然存在于当前分屏中的窗格才能作为窄屏活动标签，防止关闭后残留的标签 id 隐藏主窗格。
  const activePaneId = activeSplitPaneId
    && splitPanes.some((pane) => pane.paneId === activeSplitPaneId)
    ? activeSplitPaneId
    : null;

  const handleWorkspaceDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer.types || []);
    if (types.includes(SIDEBAR_SESSION_MIME)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      setIsSessionDragOver(true);
    }
  }, []);

  // 把侧栏会话拖进工作区任意位置（主窗格或空白处）都切出新窗格；
  // 拖到某个已有副窗格上则替换该窗格的会话（见 handlePaneDrop）。
  const handleWorkspaceDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    const raw = event.dataTransfer.getData(SIDEBAR_SESSION_MIME);
    if (!raw) return;
    event.preventDefault();
    setIsSessionDragOver(false);
    const payload = parseSplitPanePayload(raw);
    if (!payload) return;
    if (payload.sessionId === selectedSession?.id && payload.projectId === selectedProject?.projectId) {
      setSplitNotice('该会话已在主窗格中打开');
      return;
    }
    const result = addSplitPane(splitPanesRef.current, payload);
    if (result.added) {
      commitSplitPanes(result.panes);
      setSavedSplitPanes([]);
      setSplitNotice(null);
      setActiveTab('chat');
    } else if (result.reason === 'duplicate') {
      setSplitNotice('该会话已在其他窗格中打开');
    } else if (result.reason === 'max') {
      setSplitNotice('最多同时显示 4 个窗格，请先关闭一个窗格');
    }
  }, [commitSplitPanes, selectedProject?.projectId, selectedSession?.id, setActiveTab]);

  /** 把拖来的会话放到指定附加窗格的中央：替换该窗格的会话，不新增窗格。 */
  const handlePaneDrop = useCallback((event: React.DragEvent<HTMLDivElement>, paneId: string) => {
    const raw = event.dataTransfer.getData(SIDEBAR_SESSION_MIME);
    if (!raw) return;
    event.preventDefault();
    event.stopPropagation();
    setIsSessionDragOver(false);
    const payload = parseSplitPanePayload(raw);
    if (!payload) return;
    if (payload.sessionId === selectedSession?.id && payload.projectId === selectedProject?.projectId) {
      setSplitNotice('该会话已在主窗格中打开');
      return;
    }
    const panes = splitPanesRef.current;
    if (panes.some((pane) => pane.paneId !== paneId
      && pane.projectId === payload.projectId
      && pane.sessionId === payload.sessionId)) {
      setSplitNotice('该会话已在其他窗格中打开');
      return;
    }
    commitSplitPanes(panes.map((pane) => (
      pane.paneId === paneId ? { ...pane, ...payload } : pane
    )));
    setSavedSplitPanes([]);
    setSplitNotice(null);
  }, [commitSplitPanes, selectedProject?.projectId, selectedSession?.id]);

  const handlePaneDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer.types || []);
    if (types.includes(SIDEBAR_SESSION_MIME)) {
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
      setIsSessionDragOver(true);
    }
  }, []);

  const closeSplitPane = useCallback((paneId: string) => {
    commitSplitPanes(removeSplitPane(splitPanesRef.current, paneId));
    // 关闭的是当前活动窗格时切回主窗格；否则窄屏下主窗格会因残留的活动 id 一直隐藏。
    setActiveSplitPaneId((current) => (current === paneId ? null : current));
  }, [commitSplitPanes]);

  const startPaneResize = useCallback((event: React.MouseEvent, paneId: string) => {
    event.preventDefault();
    const containerWidth = splitContainerRef.current?.clientWidth || window.innerWidth;
    if (!containerWidth) return;
    const startX = event.clientX;
    const startWidth = splitPanesRef.current.find((pane) => pane.paneId === paneId)?.widthPercent;
    if (startWidth === undefined) return;
    const onMove = (moveEvent: MouseEvent) => {
      // 分隔线贴附加窗格左侧：向左拖分隔线时该窗格变宽，所以用「起点 - 当前」计算位移，
      // 并始终基于拖动起点计算总位移，避免每次小位移被取整吞掉。
      const deltaPercent = ((startX - moveEvent.clientX) / containerWidth) * 100;
      commitSplitPanes(resizeSplitPane(splitPanesRef.current, paneId, startWidth + deltaPercent));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [commitSplitPanes]);

  /** 手动恢复上次保存的分屏记录（启动时不自动恢复）。 */
  const restoreSavedSplitPanes = useCallback(() => {
    const restored = selectedProject?.projectId && selectedSession?.id
      ? excludeSessionFromSplitPanes(savedSplitPanes, selectedProject.projectId, selectedSession.id)
      : savedSplitPanes;
    setSavedSplitPanes([]);
    setActiveSplitPaneId(null);
    commitSplitPanes(restored);
    setSplitNotice(null);
    setActiveTab('chat');
  }, [commitSplitPanes, savedSplitPanes, selectedProject, selectedSession, setActiveTab]);

  /** 放弃历史分屏记录，同时清掉本地存储，下次启动不再提示。 */
  const dismissSavedSplitPanes = useCallback(() => {
    setSavedSplitPanes([]);
    try {
      localStorage.removeItem(SPLIT_PANES_STORAGE_KEY);
    } catch {
      // 本地存储不可用时仅影响记忆，不影响当前分屏
    }
  }, []);

  const paneProject = (pane: SplitPane): Project => (
    selectedProject?.projectId === pane.projectId
      ? selectedProject
      : {
        projectId: pane.projectId,
        displayName: pane.projectName || pane.projectId,
        fullPath: pane.projectPath,
        path: pane.projectPath,
      }
  );
  const paneSession = (pane: SplitPane): ProjectSession => ({
    id: pane.sessionId,
    summary: pane.summary,
    __provider: pane.provider as ProjectSession['__provider'],
    __projectId: pane.projectId,
  });

  const shouldShowTasksTab = Boolean(tasksEnabled && isTaskMasterInstalled);
  const shouldShowBrowserTab = browserUseEnabled;

  const {
    editingFile,
    editorWidth,
    editorExpanded,
    hasManualWidth,
    resizeHandleRef,
    handleFileOpen,
    handleCloseEditor,
    handleToggleEditorExpand,
    handleResizeStart,
    handleUnsavedChangesChange,
  } = useEditorSidebar({
    selectedProject,
    isMobile,
  });

  // Resolves bare/partial file references (e.g. links inside chat messages) to
  // real project files before opening them in the in-app editor.
  const resolvedFileOpen = useFileOpenResolver(selectedProject, handleFileOpen);

  // 侧栏的文件树通过自定义事件请求打开文件，这里转交编辑区自己的打开逻辑
  useEffect(() => subscribeFileOpen((path) => resolvedFileOpen(path)), [resolvedFileOpen]);

  useEffect(() => {
    if (!shouldShowTasksTab && activeTab === 'tasks') {
      setActiveTab('chat');
    }
  }, [shouldShowTasksTab, activeTab, setActiveTab]);

  useEffect(() => {
    if (!shouldShowBrowserTab && activeTab === 'browser') {
      setActiveTab('chat');
    }
  }, [shouldShowBrowserTab, activeTab, setActiveTab]);

  // 简洁模式没有标签栏，切换标签的副作用也就不会跑，这里直接强制回到聊天。
  useEffect(() => {
    if (is_simple_mode && activeTab !== 'chat') {
      setActiveTab('chat');
    }
  }, [activeTab, is_simple_mode, setActiveTab]);

  // Stable so React.memo(ChatInterface) can bail out: an inline arrow here made
  // every WorkspaceMain render re-render the whole chat tree, including during
  // an editor-divider drag.
  const showAllTasks = useCallback(() => {
    setActiveTab('tasks');
  }, [setActiveTab]);

  const openFile = useCallback((filePath: string) => {
    if (handleFileOpen(filePath)) {
      setActiveTab('files');
    }
  }, [handleFileOpen, setActiveTab]);

  // Opens the editor side panel in place, keeping the current tab (e.g. chat).
  const openFileInEditor = useCallback((filePath: string, line?: number | null) => {
    resolvedFileOpen(filePath, undefined, line);
  }, [resolvedFileOpen]);

  // Directories cannot be read as text: reveal them in the file tree instead.
  const openDirectory = useCallback((directoryPath: string) => {
    setActiveTab('files');
    setRevealDirectory({ path: directoryPath });
  }, [setActiveTab]);

  // Stable arguments keep usePaletteOpsRegister's effect from tearing down and
  // rewriting the whole palette registry on every render.
  usePaletteOpsRegister({ openFile, openFileInEditor, openDirectory });

  if (isLoading) {
    return <WorkspaceStateView mode="loading" isMobile={isMobile} onMenuClick={onMenuClick} />;
  }

  if (!selectedProject) {
    // 简洁模式没有侧栏，空状态改成自动选择项目，避免出现「从侧栏选择」的死路。
    if (is_simple_mode) {
      return <SimpleProjectPicker />;
    }
    return <WorkspaceStateView mode="empty" isMobile={isMobile} onMenuClick={onMenuClick} />;
  }

  return (
    <div
      className="flex h-full flex-col"
      onDragOver={handleWorkspaceDragOver}
      onDrop={handleWorkspaceDrop}
    >
      {is_simple_mode ? (
        <div className="flex flex-shrink-0 items-center justify-between gap-3 border-b border-border/40 px-4 py-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="text-sm font-semibold text-foreground">Visual Claude Code</span>
            <span className="truncate text-xs text-muted-foreground">{selectedProject.displayName}</span>
          </div>
          <button
            type="button"
            onClick={() => onShowSettings()}
            aria-label="设置"
            title="设置"
            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <WorkspaceHeader
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          filesPanelOpen={filesPanelOpen}
          setFilesPanelOpen={setFilesPanelOpen}
          selectedProject={selectedProject}
          selectedSession={selectedSession}
          shouldShowTasksTab={shouldShowTasksTab}
          shouldShowBrowserTab={shouldShowBrowserTab}
          isMobile={isMobile}
          onMenuClick={onMenuClick}
          onRenameSession={onRenameSession}
        />
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className={`flex min-h-0 min-w-[200px] flex-col overflow-hidden ${editorExpanded ? 'hidden' : ''} flex-1`}>
          <div className={`h-full ${is_simple_mode || activeTab === 'chat' ? 'block' : 'hidden'}`}>
            {!is_simple_mode && splitPanes.length === 0 && savedSplitPanes.length > 0 && (
              <div
                data-testid="split-restore-banner"
                className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-3 py-1 text-xs text-muted-foreground"
              >
                <span>上次保存了 {savedSplitPanes.length} 个分屏窗格，启动时不会自动恢复。</span>
                <span className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={restoreSavedSplitPanes}
                    className="rounded px-2 py-0.5 text-primary hover:bg-accent"
                  >
                    恢复分屏
                  </button>
                  <button
                    type="button"
                    onClick={dismissSavedSplitPanes}
                    className="rounded px-2 py-0.5 hover:bg-accent"
                  >
                    忽略
                  </button>
                </span>
              </div>
            )}
            {isSessionDragOver && !is_simple_mode && (
              <div
                data-testid="split-drop-hint"
                className="border-b border-primary/40 bg-primary/10 px-3 py-1 text-xs text-primary"
              >
                松开即可把会话拖成分屏窗格；拖到已有副窗格上会替换该窗格的会话
              </div>
            )}
            {splitNotice && (
              <div className="border-b border-border/60 bg-muted/40 px-3 py-1 text-xs text-muted-foreground">
                {splitNotice}
              </div>
            )}
            {isNarrowScreen && !is_simple_mode && splitPanes.length > 0 && (
              <div className="flex items-center gap-1 overflow-x-auto border-b border-border/60 px-2 py-1 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveSplitPaneId(null)}
                  className={`shrink-0 rounded px-2 py-0.5 ${
                    activePaneId === null ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-accent'
                  }`}
                >
                  主窗格
                </button>
                {splitPanes.map((pane) => (
                  <button
                    key={pane.paneId}
                    type="button"
                    onClick={() => setActiveSplitPaneId(pane.paneId)}
                    className={`max-w-40 shrink-0 truncate rounded px-2 py-0.5 ${
                      activePaneId === pane.paneId ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-accent'
                    }`}
                    title={pane.summary}
                  >
                    {pane.summary}
                  </button>
                ))}
              </div>
            )}
            <div ref={splitContainerRef} className="flex h-full min-h-0">
              <div
                data-split-primary="true"
                onDragOver={handlePaneDragOver}
                className={`min-h-0 min-w-0 flex-col ${
                  isNarrowScreen && !is_simple_mode && activePaneId !== null ? 'hidden' : 'flex flex-1'
                } ${isSessionDragOver && !isNarrowScreen && !is_simple_mode ? 'outline outline-2 -outline-offset-2 outline-primary/50' : ''}`}
              >
                <WorkspaceErrorBoundary showDetails>
                  <ChatInterface
                    isActive={activeTab === 'chat'}
                    selectedProject={selectedProject}
                    selectedSession={selectedSession}
                    ws={ws}
                    sendMessage={sendMessage}
                    onFileOpen={handleFileOpen}
                    onNavigateToSession={onNavigateToSession}
                    onSessionEstablished={onSessionEstablished}
                    onShowSettings={onShowSettings}
                    showRawParameters={showRawParameters}
                    showThinking={showThinking}
                    sendByCtrlEnter={sendByCtrlEnter}
                    externalMessageUpdate={externalMessageUpdate}
                    newSessionTrigger={newSessionTrigger}
                    onShowAllTasks={tasksEnabled ? showAllTasks : null}
                  />
                </WorkspaceErrorBoundary>
              </div>
              {!is_simple_mode && splitPanes.map((pane) => (
                <div
                  key={pane.paneId}
                  ref={(element) => {
                    if (element) paneRefs.current.set(pane.paneId, element);
                    else paneRefs.current.delete(pane.paneId);
                  }}
                  onDragOver={handlePaneDragOver}
                  onDrop={(event) => handlePaneDrop(event, pane.paneId)}
                  className={`min-h-0 shrink-0 ${
                    isNarrowScreen
                      ? (activePaneId === pane.paneId ? 'flex flex-1' : 'hidden')
                      : 'flex'
                  }`}
                  // 宽度必须给这个 flex item 本身：之前写在内部子 div 上，百分比相对
                  // 自动宽度的外层解析不出来，副窗格会撑满整行把主窗格挤成 0 宽。
                  style={isNarrowScreen ? undefined : { width: `${pane.widthPercent}%`, minWidth: 240, maxWidth: '70%' }}
                >
                  {!isNarrowScreen && (
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      title="拖动调整宽度"
                      onMouseDown={(event) => startPaneResize(event, pane.paneId)}
                      className="w-1 cursor-col-resize bg-border/50 hover:bg-primary/40"
                    />
                  )}
                  <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col">
                    <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-2 py-1 text-xs">
                      <span className="truncate font-medium text-foreground" title={pane.summary}>{pane.summary}</span>
                      <button
                        type="button"
                        aria-label="关闭窗格"
                        onClick={() => closeSplitPane(pane.paneId)}
                        className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        ×
                      </button>
                    </div>
                    <div className="min-h-0 flex-1 overflow-hidden">
                      <WorkspaceErrorBoundary showDetails>
                        <ChatInterface
                          isActive={activeTab === 'chat'}
                          selectedProject={paneProject(pane)}
                          selectedSession={paneSession(pane)}
                          ws={ws}
                          sendMessage={sendMessage}
                          onFileOpen={handleFileOpen}
                          onNavigateToSession={onNavigateToSession}
                          onSessionEstablished={onSessionEstablished}
                          onShowSettings={onShowSettings}
                          showRawParameters={showRawParameters}
                          showThinking={showThinking}
                          sendByCtrlEnter={sendByCtrlEnter}
                          externalMessageUpdate={0}
                          newSessionTrigger={0}
                          onShowAllTasks={null}
                          isPrimaryPane={false}
                          shouldHandleEscape={() => paneRefs.current.get(pane.paneId)?.contains(document.activeElement) ?? false}
                        />
                      </WorkspaceErrorBoundary>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {!is_simple_mode && activeTab === 'files' && (
            <div className="h-full overflow-hidden">
              <FileTree
                selectedProject={selectedProject}
                onFileOpen={handleFileOpen}
                revealDirectory={revealDirectory}
              />
            </div>
          )}

          {!is_simple_mode && activeTab === 'shell' && (
            <div className="h-full w-full overflow-hidden">
              <StandaloneShell
                project={selectedProject}
                session={selectedSession}
                showHeader={false}
                isActive={activeTab === 'shell'}
              />
            </div>
          )}

          {!is_simple_mode && activeTab === 'git' && (
            <div className="h-full overflow-hidden">
              <GitPanel
                selectedProject={selectedProject}
                isMobile={isMobile}
                onFileOpen={handleFileOpen}
                onProjectSelect={onProjectSelect}
                onProjectsRefresh={onProjectsRefresh}
              />
            </div>
          )}

          {!is_simple_mode && shouldShowTasksTab && <TaskMasterPanel isVisible={activeTab === 'tasks'} />}

          {!is_simple_mode && shouldShowBrowserTab && activeTab === 'browser' && (
            <div className="h-full overflow-hidden">
              <BrowserUsePanel isVisible={activeTab === 'browser'} onShowSettings={onShowSettings} />
            </div>
          )}

          {activeTab.startsWith('plugin:') && (
            <div className="h-full overflow-hidden">
              <PluginTabContent
                pluginName={activeTab.replace('plugin:', '')}
                selectedProject={selectedProject}
                selectedSession={selectedSession}
              />
            </div>
          )}
        </div>

        {!is_simple_mode && <EditorSidebar
          editingFile={editingFile}
          isMobile={isMobile}
          editorExpanded={editorExpanded}
          editorWidth={editorWidth}
          hasManualWidth={hasManualWidth}
          resizeHandleRef={resizeHandleRef}
          onResizeStart={handleResizeStart}
          onCloseEditor={handleCloseEditor}
          onToggleEditorExpand={handleToggleEditorExpand}
          onUnsavedChangesChange={handleUnsavedChangesChange}
          projectPath={selectedProject.path}
          fillSpace={activeTab === 'files'}
        />}
      </div>
    </div>
  );
}

export default React.memo(WorkspaceMain);
