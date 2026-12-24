import { describe, expect, it } from 'vitest';

import {
  MAX_SPLIT_PANES,
  addSplitPane,
  deserializeSplitPanes,
  parseSplitPanePayload,
  removeSplitPane,
  resizeSplitPane,
  serializeSplitPanes,
  type SplitPane,
  type SplitPanePayload,
} from '../utils/splitPanes';

const payload = (sessionId: string): SplitPanePayload => ({
  projectId: 'project-1',
  sessionId,
  summary: `会话 ${sessionId}`,
  provider: 'claude',
  projectName: '示例项目',
  projectPath: '/tmp/project-1',
});

describe('splitPanes', () => {
  it('parses drag payloads and rejects malformed data', () => {
    const parsed = parseSplitPanePayload(JSON.stringify(payload('s1')));
    expect(parsed?.sessionId).toBe('s1');
    expect(parseSplitPanePayload('not-json')).toBeNull();
    expect(parseSplitPanePayload(JSON.stringify({ projectId: 'p' }))).toBeNull();
  });

  it('adds panes up to the maximum of 4 total panes (1 primary + 3 extra)', () => {
    let panes: SplitPane[] = [];
    for (let index = 0; index < 10; index += 1) {
      const result = addSplitPane(panes, payload(`s${index}`), `pane-${index}`);
      panes = result.panes;
      if (!result.added) {
        expect(result.reason).toBe('max');
        break;
      }
    }
    expect(panes.length).toBe(MAX_SPLIT_PANES - 1);
    const rejected = addSplitPane(panes, payload('extra'), 'pane-x');
    expect(rejected.added).toBe(false);
    expect(rejected.reason).toBe('max');
  });

  it('locates the existing pane instead of duplicating the same session', () => {
    const first = addSplitPane([], payload('s1'), 'pane-1');
    const second = addSplitPane(first.panes, payload('s1'), 'pane-2');
    expect(second.added).toBe(false);
    expect(second.reason).toBe('duplicate');
    expect(second.existingPaneId).toBe('pane-1');
  });

  it('removes and resizes panes within bounds', () => {
    let panes = addSplitPane([], payload('s1'), 'pane-1').panes;
    panes = addSplitPane(panes, payload('s2'), 'pane-2').panes;
    panes = resizeSplitPane(panes, 'pane-1', 5);
    expect(panes.find((pane) => pane.paneId === 'pane-1')?.widthPercent).toBe(20);
    panes = resizeSplitPane(panes, 'pane-1', 200);
    expect(panes.find((pane) => pane.paneId === 'pane-1')?.widthPercent).toBe(70);
    panes = removeSplitPane(panes, 'pane-1');
    expect(panes.map((pane) => pane.paneId)).toEqual(['pane-2']);
  });

  it('serializes non-sensitive identifiers and drops panes whose session vanished', () => {
    const panes = addSplitPane(
      addSplitPane([], payload('s1'), 'pane-1').panes,
      payload('s2'),
      'pane-2',
    ).panes;
    const raw = serializeSplitPanes(panes);
    expect(raw).not.toContain('password');
    const restored = deserializeSplitPanes(raw, (pane) => pane.sessionId === 's1');
    expect(restored).toHaveLength(1);
    expect(restored[0].sessionId).toBe('s1');
    expect(deserializeSplitPanes('not-json')).toEqual([]);
  });
});
