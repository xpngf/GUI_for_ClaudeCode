import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';

import { resolveCoast, useCoast } from '@/modules/coast/hooks/useCoast';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

test('automatic seasons use local month boundaries and opposite hemispheres', () => {
  const north = ['winter','winter','spring','spring','spring','summer','summer','summer','autumn','autumn','autumn','winter'];
  for (let i = 0; i < 12; i++) {
    const date = new Date(2026, i, 1);
    expect(resolveCoast(date, 'Asia/Shanghai', '').season).toBe(north[i]);
    expect(resolveCoast(date, 'Australia/Sydney', '').season).toBe(north[(i + 6) % 12]);
    expect(resolveCoast(date, 'America/Sao_Paulo', '').season).toBe(north[(i + 6) % 12]);
    expect(resolveCoast(date, 'UTC', '{"hemisphere":"south"}').season).toBe(north[(i + 6) % 12]);
    expect(resolveCoast(date, 'Australia/Melbourne', '{"hemisphere":"north"}').season).toBe(north[i]);
  }
});

test('all five scenes rotate once in five local days regardless of season', () => {
  const cycle = Array.from({ length: 6 }, (_, i) => resolveCoast(new Date(2026, 11, 30 + i), 'UTC', '').scene);
  expect(new Set(cycle.slice(0, 5)).size).toBe(5);
  expect(cycle[0]).toBe(cycle[5]);
  expect(resolveCoast(new Date(2026, 11, 30, 23, 59), 'UTC', '').scene).toBe(cycle[0]);
});

test('manual choices take precedence, invalid settings reset safely', () => {
  const date = new Date(2026, 11, 24);
  const fixed = resolveCoast(date, 'Asia/Tokyo', '{"scene":"zhushan","season":"spring"}');
  expect([fixed.scene, fixed.season]).toEqual(['zhushan','spring']);
  expect(resolveCoast(date, 'UTC', '{"scene":"toString","season":"fall"}').season).toBe('winter');
  expect(resolveCoast(date, 'UTC', 'broken').preferences.scene).toBe('daily');
});

test('next on a fixed scene previews other scenes without changing the saved preference', () => {
  localStorage.setItem('visual-claude.coast.v1', '{"scene":"plaza","season":"summer"}');
  const { result, unmount } = renderHook(useCoast);
  expect(result.current.scene).toBe('plaza');

  act(() => result.current.next());
  expect(result.current.scene).toBe('beach');
  expect(result.current.preferences.scene).toBe('plaza');
  expect(JSON.parse(localStorage.getItem('visual-claude.coast.v1') ?? '{}').scene).toBe('plaza');

  // 换季等其它设置变动保留临时预览。
  act(() => result.current.update({ season: 'winter' }));
  expect(result.current.scene).toBe('beach');
  expect(result.current.season).toBe('winter');

  // 主动选择固定地点会清除临时预览并保存新选择。
  act(() => result.current.update({ scene: 'beacon' }));
  expect(result.current.scene).toBe('beacon');
  unmount();
  const reloaded = renderHook(useCoast);
  expect(reloaded.result.current.scene).toBe('beacon');
});

test('midnight updates the season, the next button preserves daily rotation and fixed settings survive remounts', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 30, 23, 59, 59));
  const { result, unmount } = renderHook(useCoast);
  act(() => result.current.update({ hemisphere: 'north' }));
  const initial = result.current.scene;
  expect(result.current.season).toBe('autumn');
  act(() => result.current.next());
  expect(result.current.scene).not.toBe(initial);
  expect(result.current.preferences.scene).toBe('daily');
  const next = result.current.scene;
  act(() => vi.advanceTimersByTime(1500));
  expect(result.current.season).toBe('winter');
  expect(result.current.scene).not.toBe(next);
  act(() => result.current.update({ scene: 'plaza', enabled: false }));
  unmount();
  const second = renderHook(useCoast);
  expect(second.result.current.scene).toBe('plaza');
  expect(second.result.current.preferences.enabled).toBe(false);
});
