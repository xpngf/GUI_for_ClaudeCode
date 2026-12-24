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
  // 启动时不自动恢复，历史分屏可手动恢复。
  const [splitPanes, setSplitPanes] = useState<SplitPane[]>(() => {
    try {
      return deserializeSplitPanes(localStorage.getItem(SPLIT_PANES_STORAGE_KEY));
    } catch {
      return [];
    }
  });
  const [splitNotice, setSplitNotice] = useState<string | null>(null);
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

  useEffect(() => {
    try {
      localStorage.setItem(SPLIT_PANES_STORAGE_KEY, serializeSplitPanes(splitPanes));
    } catch {
      // 本地存储不可用时仅影响记忆，不影响当前分屏
    }
  }, [splitPanes]);

  const handleWorkspaceDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer.types || []);
    if (types.includes(SIDEBAR_SESSION_MIME)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    }
  }, []);

  const handleWorkspaceDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    const raw = event.dataTransfer.getData(SIDEBAR_SESSION_MIME);
    if (!raw) return;
    event.preventDefault();
    const payload = parseSplitPanePayload(raw);
    if (!payload) return;
    // 拖到当前主会话上不重复开窗格
    if (payload.sessionId === selectedSession?.id && payload.projectId === selectedProject?.projectId) {
      return;
    }
    // 主窗格分两种落点：靠左右边缘（25% 区域）切出新窗格；落在中央则切换当前主会话。
    const target = event.target as HTMLElement | null;
    const primaryElement = target?.closest?.('[data-split-primary="true"]') as HTMLElement | null;
    if (primaryElement) {
      const rect = primaryElement.getBoundingClientRect();
      const edge_zone = Math.max(64, rect.width * 0.25);
      const near_edge = event.clientX - rect.left < edge_zone
        || rect.right - event.clientX < edge_zone;
      if (!near_edge) {
        if (payload.projectId === selectedProject?.projectId && onNavigateToSession) {
          onNavigateToSession(payload.sessionId);
          setActiveTab('chat');
          setSplitNotice(null);
          return;
        }
        if (payload.projectId !== selectedProject?.projectId) {
          setSplitNotice('不同项目的会话请拖到左右边缘切出新窗格');
          return;
        }
      }
    }
    const result = addSplitPane(splitPanesRef.current, payload);
    if (result.added) {
      setSplitPanes(result.panes);
      setSplitNotice(null);
      setActiveTab('chat');
    } else if (result.reason === 'duplicate') {
      setSplitNotice('该会话已在其他窗格中打开');
    } else if (result.reason === 'max') {
      setSplitNotice('最多同时显示 4 个窗格，请先关闭一个窗格');
    }
  }, [onNavigateToSession, selectedProject?.projectId, selectedSession?.id, setActiveTab]);

  /** 把拖来的会话放到指定附加窗格的中央：替换该窗格的会话，不新增窗格。 */
  const handlePaneDrop = useCallback((event: React.DragEvent<HTMLDivElement>, paneId: string) => {
    const raw = event.dataTransfer.getData(SIDEBAR_SESSION_MIME);
    if (!raw) return;
    event.preventDefault();
    event.stopPropagation();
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
    setSplitPanes((current) => current.map((pane) => (
      pane.paneId === paneId ? { ...pane, ...payload } : pane
    )));
    setSplitNotice(null);
  }, [selectedProject?.projectId, selectedSession?.id]);

  const handlePaneDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer.types || []);
    if (types.includes(SIDEBAR_SESSION_MIME)) {
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
    }
  }, []);

  const closeSplitPane = useCallback((paneId: string) => {
    setSplitPanes((current) => removeSplitPane(current, paneId));
  }, []);

  const startPaneResize = useCallback((event: React.MouseEvent, paneId: string) => {
    event.preventDefault();
    const containerWidth = event.currentTarget.parentElement?.parentElement?.clientWidth || window.innerWidth;
    let lastX = event.clientX;
    const onMove = (moveEvent: MouseEvent) => {
      const deltaPercent = ((moveEvent.clientX - lastX) / containerWidth) * 100;
      lastX = moveEvent.clientX;
      setSplitPanes((current) => {
        const pane = current.find((item) => item.paneId === paneId);
        if (!pane) return current;
        return resizeSplitPane(current, paneId, pane.widthPercent + deltaPercent);
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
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
                    activeSplitPaneId === null ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-accent'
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
                      activeSplitPaneId === pane.paneId ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-accent'
                    }`}
                    title={pane.summary}
                  >
                    {pane.summary}
                  </button>
                ))}
              </div>
            )}
            <div className="flex h-full min-h-0">
              <div
                data-split-primary="true"
                onDragOver={handlePaneDragOver}
                className={`min-h-0 min-w-0 flex-col ${isNarrowScreen && !is_simple_mode && activeSplitPaneId !== null ? 'hidden' : 'flex flex-1'}`}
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
                      ? (activeSplitPaneId === pane.paneId ? 'flex flex-1' : 'hidden')
                      : 'flex'
                  }`}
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
                  <div
                    className={isNarrowScreen ? 'flex min-h-0 w-full flex-1 flex-col' : 'flex min-h-0 flex-col'}
                    style={isNarrowScreen ? undefined : { width: `${pane.widthPercent}%`, minWidth: 240, maxWidth: '70%' }}
                  >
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
