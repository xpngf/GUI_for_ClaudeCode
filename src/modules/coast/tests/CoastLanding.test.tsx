import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { CoastLanding } from '@/modules/coast/CoastLanding';
import { useCoast } from '@/modules/coast/hooks/useCoast';
import { paintBranches } from '@/modules/coast/utils/branches';
import { paintMotion } from '@/modules/coast/utils/motion';

vi.mock('@/modules/coast/utils/branches', () => ({ paintBranches: vi.fn() }));
vi.mock('@/modules/coast/utils/motion', () => ({ paintMotion: vi.fn() }));
vi.mock('@/modules/coast/utils/landscape', () => ({ paintCoast: () => ({}) }));

function Landing() {
  const coast = useCoast();
  if (!coast.preferences.enabled) return null;
  return <CoastLanding coast={coast} dark={false}>新会话</CoastLanding>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

test('branches grow once, motion continues, only a new season restarts growth', () => {
  let elapsed = 0;
  let tick: FrameRequestCallback = () => {};
  const initial = performance.now();
  vi.spyOn(performance, 'now').mockImplementation(() => initial + elapsed);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { tick = cb; return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(850);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(560);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return { canvas: this, setTransform: vi.fn() } as unknown as CanvasRenderingContext2D;
  });
  localStorage.setItem('visual-claude.coast.v1', '{"scene":"beach","season":"winter"}');
  const current = () => vi.mocked(paintBranches).mock.calls.slice(-1)[0]?.[4];
  const draw = (ms: number) => { elapsed += ms; act(() => tick(performance.now())); };
  const screen = render(<Landing />);
  expect(current()).toBe(0);
  draw(2800);
  expect(current()).toBeCloseTo(.5);
  fireEvent.click(screen.getByLabelText('换一景'));
  expect(current()).toBeCloseTo(.5);
  draw(3200);
  expect(current()).toBe(1);
  vi.mocked(paintBranches).mockClear();
  vi.mocked(paintMotion).mockClear();
  draw(20000);
  expect(paintMotion).toHaveBeenCalled();
  expect(paintBranches).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('换一景'));
  expect(current()).toBe(1);
  screen.unmount();
  const again = render(<Landing />);
  expect(current()).toBe(1);
  fireEvent.change(again.getByLabelText('选择季节'), { target: { value: 'spring' } });
  expect(current()).toBe(0);
  draw(5900);
  expect(current()).toBe(1);
  act(() => {
    localStorage.setItem('visual-claude.coast.v1', '{"enabled":false}');
    window.dispatchEvent(new Event('coast:changed'));
  });
  expect(again.container.querySelector('canvas')).toBeNull();
  expect(cancelAnimationFrame).toHaveBeenCalled();
});
