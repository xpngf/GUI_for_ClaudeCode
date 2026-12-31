import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Project, ProjectSession } from '@/shared/types';

vi.mock('@/modules/chat', () => ({
  ChatInterface: (props: {
    selectedSession?: ProjectSession | null;
    isPrimaryPane?: boolean;
  }) => (
    <div
      data-testid="chat-stub"
      data-session={props.selectedSession?.id ?? ''}
      data-primary={String(props.isPrimaryPane !== false)}
    />
  ),
}));
vi.mock('@/modules/file-tree', () => ({ FileTree: () => null }));
vi.mock('@/modules/standalone-shell', () => ({ StandaloneShell: () => null }));
vi.mock('@/modules/git-panel', () => ({ GitPanel: () => null }));
vi.mock('@/modules/plugins', () => ({ PluginTabContent: () => null }));
vi.mock('@/modules/browser-use', () => ({
  BrowserUsePanel: () => null,
  useBrowserUseEnabled: () => false,
}));
vi.mock('@/modules/command-palette', () => ({ usePaletteOpsRegister: () => {} }));
vi.mock('@/modules/task-master', () => ({
  TaskMasterPanel: () => null,
  useTaskMasterProjectSync: () => {},
  useTasksSettings: () => ({ tasksEnabled: false, isTaskMasterInstalled: false }),
}));
vi.mock('@/modules/code-editor', () => ({
  EditorSidebar: () => null,
  useEditorSidebar: () => ({
    editingFile: null,
    editorWidth: 400,
    editorExpanded: false,
    hasManualWidth: false,
    resizeHandleRef: { current: null },
    handleFileOpen: () => false,
    handleCloseEditor: () => {},
    handleToggleEditorExpand: () => {},
    handleResizeStart: () => {},
    handleUnsavedChangesChange: () => {},
  }),
}));
vi.mock('@/shared/context/UiPreferencesContext', () => ({
  useUiPreferences: () => ({ showRawParameters: false, showThinking: false, sendByCtrlEnter: false }),
}));
vi.mock('@/shared/uiMode', () => ({
  useUiMode: () => ({ ui_mode: 'normal', set_ui_mode: () => {} }),
}));
vi.mock('@/modules/project-workspace/hooks/useFileOpenResolver', () => ({
  useFileOpenResolver: () => () => false,
}));
vi.mock('@/shared/fileOpenEvents', () => ({ subscribeFileOpen: () => () => {} }));
vi.mock('@/modules/project-workspace/WorkspaceHeader', () => ({ default: () => null }));
vi.mock('@/modules/project-workspace/WorkspaceStateView', () => ({ default: () => null }));
vi.mock('@/modules/project-workspace/SimpleProjectPicker', () => ({ default: () => null }));
vi.mock('@/modules/project-workspace/WorkspaceErrorBoundary', () => ({
  default: ({ children }: { children: unknown }) => children,
}));

const { default: WorkspaceMain } = await import('@/modules/project-workspace/WorkspaceMain');
const { SPLIT_PANES_STORAGE_KEY } = await import('@/modules/project-workspace/utils/splitPanes');

const project: Project = {
  projectId: 'p1',
  displayName: '示例项目',
  fullPath: 'D:/p1',
  path: 'D:/p1',
};

const session = (id: string): ProjectSession => ({ id, summary: `会话 ${id}` });

const savedPane = (sessionId: string, overrides: Record<string, unknown> = {}) => ({
  paneId: `pane-${sessionId}`,
  projectId: 'p1',
  sessionId,
  summary: `会话 ${sessionId}`,
  provider: 'claude',
  projectName: '示例项目',
  projectPath: 'D:/p1',
  widthPercent: 50,
  ...overrides,
});

const seedHistory = (panes: ReturnType<typeof savedPane>[]) => {
  localStorage.setItem(SPLIT_PANES_STORAGE_KEY, JSON.stringify(panes));
};

const originalMatchMedia = window.matchMedia;

function setNarrowScreen(narrow: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: narrow && query.includes('1000'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

function renderWorkspace(overrides: Partial<Parameters<typeof WorkspaceMain>[0]> = {}) {
  const props = {
    selectedProject: project,
    selectedSession: session('main'),
    activeTab: 'chat' as const,
    setActiveTab: vi.fn(),
    filesPanelOpen: false,
    setFilesPanelOpen: vi.fn(),
    ws: null,
    sendMessage: vi.fn(),
    isMobile: false,
    onMenuClick: vi.fn(),
    isLoading: false,
    onNavigateToSession: vi.fn(),
    onSessionEstablished: vi.fn(),
    onShowSettings: vi.fn(),
    externalMessageUpdate: 0,
    newSessionTrigger: 0,
    onProjectSelect: vi.fn(),
    onProjectsRefresh: vi.fn(),
    onRenameSession: vi.fn(async () => true),
    ...overrides,
  };
  const view = render(<WorkspaceMain {...props} />);
  return { ...view, props };
}

const primaryPane = () => document.querySelector<HTMLElement>('[data-split-primary="true"]');
const paneChatStubs = () => screen.queryAllByTestId('chat-stub').filter((node) => node.getAttribute('data-primary') === 'false');

beforeEach(() => {
  localStorage.clear();
  setNarrowScreen(false);
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  localStorage.clear();
});

test('closing the last split pane in a narrow window brings the primary pane back', () => {
  setNarrowScreen(true);
  seedHistory([savedPane('s1')]);
  renderWorkspace();

  fireEvent.click(screen.getByRole('button', { name: '恢复分屏' }));
  expect(primaryPane()?.className).not.toContain('hidden');

  // 窄屏下点击副窗格标签后主窗格隐藏，再关闭最后一个副窗格。
  fireEvent.click(screen.getByRole('button', { name: '会话 s1' }));
  expect(primaryPane()?.className).toContain('hidden');
  fireEvent.click(screen.getByRole('button', { name: '关闭窗格' }));

  expect(paneChatStubs()).toHaveLength(0);
  expect(screen.queryByRole('button', { name: '关闭窗格' })).toBeNull();
  expect(primaryPane()?.className).not.toContain('hidden');
  expect(primaryPane()?.className).toContain('flex-1');
  expect(localStorage.getItem(SPLIT_PANES_STORAGE_KEY)).toBe('[]');
});

test('selecting a session that is already open in a split pane closes the duplicate pane', () => {
  seedHistory([savedPane('s1'), savedPane('s9', { projectId: 'p2', paneId: 'pane-s9' })]);
  const { rerender, props } = renderWorkspace();

  fireEvent.click(screen.getByRole('button', { name: '恢复分屏' }));
  expect(paneChatStubs()).toHaveLength(2);

  rerender(<WorkspaceMain {...props} selectedSession={session('s1')} />);

  const remaining = paneChatStubs();
  expect(remaining).toHaveLength(1);
  expect(remaining[0].getAttribute('data-session')).toBe('s9');
  const primaryStubs = screen.queryAllByTestId('chat-stub').filter((node) => node.getAttribute('data-primary') === 'true');
  expect(primaryStubs.map((node) => node.getAttribute('data-session'))).toContain('s1');
  expect(screen.getByText('该会话已在主窗格中打开，相关副窗格已关闭')).toBeTruthy();
  const saved = JSON.parse(localStorage.getItem(SPLIT_PANES_STORAGE_KEY) ?? '[]') as Array<{ sessionId: string; projectId: string }>;
  expect(saved).toEqual([expect.objectContaining({ projectId: 'p2', sessionId: 's9' })]);

  // 跨项目：主窗格切到另一个项目里的同一会话，同样去重。
  rerender(<WorkspaceMain {...props} selectedProject={{ ...project, projectId: 'p2', displayName: '项目二' }} selectedSession={session('s9')} />);
  expect(paneChatStubs()).toHaveLength(0);
});

test('dragging the divider left widens the split pane and keeps fractional widths', () => {
  seedHistory([savedPane('s1', { widthPercent: 50 })]);
  renderWorkspace();
  fireEvent.click(screen.getByRole('button', { name: '恢复分屏' }));

  const separator = screen.getByRole('separator');
  // 宽度百分比必须写在 flex item（窗格外层）上，否则副窗格会撑满整行、把主窗格挤成 0 宽。
  const paneWrapper = separator.parentElement as HTMLElement;
  const row = primaryPane()?.parentElement as HTMLElement;
  Object.defineProperty(row, 'clientWidth', { configurable: true, value: 1000 });
  expect(paneWrapper.style.width).toBe('50%');

  fireEvent.mouseDown(separator, { clientX: 600 });
  // 向左拖 100px：分隔线左移，副窗格变宽 10%。
  fireEvent.mouseMove(window, { clientX: 500 });
  expect(paneWrapper.style.width).toBe('60%');
  // 向右拖回 200px：副窗格变窄为 40%。
  fireEvent.mouseMove(window, { clientX: 700 });
  expect(paneWrapper.style.width).toBe('40%');
  fireEvent.mouseUp(window);

  // 缓慢拖动：当前 40%，1px = 0.1%，不能被取整吞掉。
  fireEvent.mouseDown(separator, { clientX: 600 });
  fireEvent.mouseMove(window, { clientX: 599 });
  expect(paneWrapper.style.width).toBe('40.1%');
  fireEvent.mouseMove(window, { clientX: 598 });
  expect(paneWrapper.style.width).toBe('40.2%');
  fireEvent.mouseMove(window, { clientX: 0 });
  expect(paneWrapper.style.width).toBe('70%');
  fireEvent.mouseMove(window, { clientX: 1000 });
  expect(paneWrapper.style.width).toBe('20%');
  fireEvent.mouseUp(window);
});

test('dropping a session anywhere in the workspace opens a split pane and shows a drop hint', () => {
  renderWorkspace();
  const primary = primaryPane() as HTMLElement;
  const payload = {
    projectId: 'p1',
    sessionId: 's1',
    summary: '会话 s1',
    provider: 'claude',
    projectName: '示例项目',
    projectPath: 'D:/p1',
  };
  const dataTransfer = {
    types: ['application/x-visual-claude-session'],
    getData: () => JSON.stringify(payload),
    dropEffect: '',
  };

  fireEvent.dragOver(primary, { dataTransfer });
  expect(screen.getByTestId('split-drop-hint')).toBeTruthy();
  fireEvent.drop(primary, { dataTransfer });
  expect(screen.queryByTestId('split-drop-hint')).toBeNull();

  const separator = screen.getByRole('separator');
  expect(separator.parentElement?.style.width).toBe('50%');
  expect(paneChatStubs()).toHaveLength(1);
  expect(JSON.parse(localStorage.getItem(SPLIT_PANES_STORAGE_KEY) ?? '[]')).toHaveLength(1);
});

test('dragging the session already in the primary pane explains why nothing split', () => {
  renderWorkspace();
  const primary = primaryPane() as HTMLElement;
  const dataTransfer = {
    types: ['application/x-visual-claude-session'],
    getData: () => JSON.stringify({
      projectId: 'p1',
      sessionId: 'main',
      summary: '会话 main',
      provider: 'claude',
      projectName: '示例项目',
      projectPath: 'D:/p1',
    }),
    dropEffect: '',
  };

  fireEvent.drop(primary, { dataTransfer });

  expect(screen.queryByRole('separator')).toBeNull();
  expect(screen.getByText('该会话已在主窗格中打开')).toBeTruthy();
});

test('saved split history is kept on startup and only restored manually', () => {
  seedHistory([savedPane('s1')]);
  const { unmount } = renderWorkspace();

  // 启动时不自动恢复，也不覆盖已保存的历史记录。
  expect(screen.queryByRole('separator')).toBeNull();
  expect(paneChatStubs()).toHaveLength(0);
  expect(screen.getByTestId('split-restore-banner')).toBeTruthy();
  expect(JSON.parse(localStorage.getItem(SPLIT_PANES_STORAGE_KEY) ?? '[]')).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: '恢复分屏' }));
  expect(screen.getByRole('separator')).toBeTruthy();
  expect(paneChatStubs()).toHaveLength(1);
  expect(screen.queryByTestId('split-restore-banner')).toBeNull();

  // 重新挂载等同于重新加载：历史记录保留用于手动恢复，但不会自动展开。
  unmount();
  renderWorkspace();
  expect(screen.queryByRole('separator')).toBeNull();
  expect(screen.getByTestId('split-restore-banner')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: '忽略' }));
  expect(screen.queryByTestId('split-restore-banner')).toBeNull();
  expect(localStorage.getItem(SPLIT_PANES_STORAGE_KEY)).toBeNull();
});
