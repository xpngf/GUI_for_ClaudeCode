/**
 * 多会话分屏布局：最多 4 个窗格（1 个主窗格 + 最多 3 个附加窗格）。
 * 只持久化非敏感标识（项目、会话、标题、供应商与宽度），启动时不自动恢复，
 * 遵循「上次项目 + 一个空白会话」的启动规则；历史分屏可手动恢复。
 */
export const SIDEBAR_SESSION_MIME = 'application/x-visual-claude-session';
export const MAX_SPLIT_PANES = 4;
export const MIN_PANE_WIDTH_PERCENT = 20;
export const MAX_PANE_WIDTH_PERCENT = 70;
export const SPLIT_PANES_STORAGE_KEY = 'visual-claude.split-panes';

export type SplitPane = {
  paneId: string;
  projectId: string;
  sessionId: string;
  summary: string;
  provider: string;
  projectName: string;
  projectPath: string;
  /** 附加窗格宽度百分比（相对聊天区域）。 */
  widthPercent: number;
};

export type SplitPanePayload = Omit<SplitPane, 'paneId' | 'widthPercent'>;

export type AddSplitPaneResult = {
  panes: SplitPane[];
  added: boolean;
  reason?: 'max' | 'duplicate';
  existingPaneId?: string;
};

/** 从拖动数据解析会话负载；非法数据返回 null。 */
export function parseSplitPanePayload(raw: string | null | undefined): SplitPanePayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SplitPanePayload>;
    if (!parsed || typeof parsed.sessionId !== 'string' || !parsed.sessionId.trim()) return null;
    if (typeof parsed.projectId !== 'string' || !parsed.projectId.trim()) return null;
    return {
      projectId: parsed.projectId,
      sessionId: parsed.sessionId,
      summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 200) : '会话',
      provider: typeof parsed.provider === 'string' ? parsed.provider : 'claude',
      projectName: typeof parsed.projectName === 'string' ? parsed.projectName : '',
      projectPath: typeof parsed.projectPath === 'string' ? parsed.projectPath : '',
    };
  } catch {
    return null;
  }
}

/**
 * 添加一个附加窗格（总窗格数 = 1 个主窗格 + panes.length）。
 * 同一会话已在窗格中时定位原窗格而不是重复添加；达到 4 个时禁止继续切分。
 */
export function addSplitPane(panes: SplitPane[], payload: SplitPanePayload, paneId?: string): AddSplitPaneResult {
  const duplicate = panes.find(
    (pane) => pane.projectId === payload.projectId && pane.sessionId === payload.sessionId,
  );
  if (duplicate) {
    return { panes, added: false, reason: 'duplicate', existingPaneId: duplicate.paneId };
  }
  if (panes.length + 1 >= MAX_SPLIT_PANES) {
    return { panes, added: false, reason: 'max' };
  }
  const next: SplitPane = {
    ...payload,
    paneId: paneId ?? `pane-${Date.now()}-${panes.length}`,
    widthPercent: Math.round(100 / (panes.length + 2)),
  };
  return { panes: [...panes, next], added: true, existingPaneId: next.paneId };
}

export function removeSplitPane(panes: SplitPane[], paneId: string): SplitPane[] {
  return panes.filter((pane) => pane.paneId !== paneId);
}

/**
 * 调整附加窗格宽度并限制在 [20%, 70%]。
 * 保留两位小数精度：缓慢拖动时每次 1px 的位移不能被取整吞掉。
 */
export function resizeSplitPane(panes: SplitPane[], paneId: string, widthPercent: number): SplitPane[] {
  const clamped = Math.max(MIN_PANE_WIDTH_PERCENT, Math.min(MAX_PANE_WIDTH_PERCENT, widthPercent));
  const precise = Math.round(clamped * 100) / 100;
  return panes.map((pane) => (pane.paneId === paneId ? { ...pane, widthPercent: precise } : pane));
}

/** 移除某个项目会话对应的所有副窗格，用于保证同一会话不会同时出现在主窗格和副窗格。 */
export function excludeSessionFromSplitPanes(
  panes: SplitPane[],
  projectId: string,
  sessionId: string,
): SplitPane[] {
  return panes.filter((pane) => pane.projectId !== projectId || pane.sessionId !== sessionId);
}

export function serializeSplitPanes(panes: SplitPane[]): string {
  return JSON.stringify(
    panes.slice(0, MAX_SPLIT_PANES - 1).map((pane) => ({
      paneId: pane.paneId,
      projectId: pane.projectId,
      sessionId: pane.sessionId,
      summary: pane.summary,
      provider: pane.provider,
      projectName: pane.projectName,
      projectPath: pane.projectPath,
      widthPercent: pane.widthPercent,
    })),
  );
}

/** 反序列化并过滤掉项目或会话已不存在的窗格。 */
export function deserializeSplitPanes(
  raw: string | null | undefined,
  isPaneValid: (pane: SplitPane) => boolean = () => true,
): SplitPane[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const panes: SplitPane[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const candidate = item as Partial<SplitPane>;
      if (typeof candidate.projectId !== 'string' || typeof candidate.sessionId !== 'string') continue;
      const pane: SplitPane = {
        paneId: typeof candidate.paneId === 'string' ? candidate.paneId : `pane-${panes.length}`,
        projectId: candidate.projectId,
        sessionId: candidate.sessionId,
        summary: typeof candidate.summary === 'string' ? candidate.summary : '会话',
        provider: typeof candidate.provider === 'string' ? candidate.provider : 'claude',
        projectName: typeof candidate.projectName === 'string' ? candidate.projectName : '',
        projectPath: typeof candidate.projectPath === 'string' ? candidate.projectPath : '',
        widthPercent: typeof candidate.widthPercent === 'number'
          ? Math.max(MIN_PANE_WIDTH_PERCENT, Math.min(MAX_PANE_WIDTH_PERCENT, candidate.widthPercent))
          : 30,
      };
      if (!isPaneValid(pane)) continue;
      // 同一会话只保留第一个窗格，防止历史数据里出现重复窗格。
      if (panes.some((existing) => existing.projectId === pane.projectId && existing.sessionId === pane.sessionId)) {
        continue;
      }
      panes.push(pane);
      if (panes.length >= MAX_SPLIT_PANES - 1) break;
    }
    return panes;
  } catch {
    return [];
  }
}
