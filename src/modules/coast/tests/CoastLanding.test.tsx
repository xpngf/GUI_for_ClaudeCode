import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { CoastLanding } from '@/modules/coast/CoastLanding';
import { resolveCoast, useCoast } from '@/modules/coast/hooks/useCoast';

function Landing({ dark = false }: { dark?: boolean }) {
  const coast = useCoast();
  if (!coast.preferences.enabled) return null;
  return <CoastLanding coast={coast} dark={dark}>新会话</CoastLanding>;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

test('every location and season has a distinct local WebP in the bundle', () => {
  const assets = import.meta.glob('@/modules/coast/images/*.webp');
  const date = new Date(2026, 11, 31);
  const { scenes, seasons } = resolveCoast(date, 'Asia/Shanghai', '');
  const urls = new Set<string>();
  for (const scene of Object.keys(scenes)) {
    for (const season of Object.keys(seasons)) {
      const { landscapeUrl } = resolveCoast(date, 'Asia/Shanghai', JSON.stringify({ scene, season }));
      const fileName = `${scene}-${season}.webp`;
      expect(Object.keys(assets).some(path => path.endsWith('/' + fileName))).toBe(true);
      expect(landscapeUrl).toContain(fileName);
      urls.add(landscapeUrl);
    }
  }
  expect(urls.size).toBe(20);
});

test('season and location switches replace one static landscape, keeping the greeting and theme independent', () => {
  localStorage.setItem('visual-claude.coast.v1', '{"scene":"beach","season":"winter"}');
  const screen = render(<Landing />);
  const photo = () => screen.container.querySelector<HTMLElement>('.coast-landscape')?.style.backgroundImage;
  expect(photo()).toContain('beach-winter.webp');
  expect(screen.container.querySelector('canvas')).toBeNull();
  fireEvent.change(screen.getByLabelText('选择季节'), { target: { value: 'spring' } });
  expect(photo()).toContain('beach-spring.webp');
  fireEvent.click(screen.getByLabelText('换一景'));
  expect(photo()).toContain('laoshan-spring.webp');
  fireEvent.change(screen.getByLabelText('选择青岛风景'), { target: { value: 'beacon' } });
  expect(photo()).toContain('beacon-spring.webp');
  screen.rerender(<Landing dark />);
  expect(screen.container.querySelector('[data-night="true"]')).not.toBeNull();
  expect(photo()).toContain('beacon-spring.webp');
  expect(screen.container.querySelectorAll('.coast-landscape')).toHaveLength(1);
  expect(screen.getByText('新会话')).toBeTruthy();
  screen.unmount();
  const reopened = render(<Landing />);
  expect(reopened.container.querySelector<HTMLElement>('.coast-landscape')?.style.backgroundImage).toContain('beacon-spring.webp');
});

test('disabling landscapes does not mount an image or scene controls', () => {
  localStorage.setItem('visual-claude.coast.v1', '{"enabled":false}');
  const screen = render(<Landing />);
  expect(screen.container.querySelector('.coast-landscape')).toBeNull();
  expect(screen.queryByLabelText('选择季节')).toBeNull();
});

test('换一景 on a fixed scene cycles temporarily without overwriting the fixed preference', () => {
  localStorage.setItem('visual-claude.coast.v1', '{"scene":"beach","season":"spring"}');
  const screen = render(<Landing />);
  const photo = () => screen.container.querySelector<HTMLElement>('.coast-landscape')?.style.backgroundImage;
  const nextButton = screen.getByLabelText('换一景');
  expect(nextButton.getAttribute('title')).toContain('不改变固定的景点');

  // beach → laoshan → zhushan → beacon → plaza → 回到固定的 beach
  const expected = ['beach', 'laoshan', 'zhushan', 'beacon', 'plaza', 'beach'];
  for (const scene of expected.slice(1)) {
    fireEvent.click(nextButton);
    expect(photo()).toContain(`${scene}-spring.webp`);
    expect((screen.getByLabelText('选择青岛风景') as HTMLSelectElement).value).toBe('beach');
    expect(JSON.parse(localStorage.getItem('visual-claude.coast.v1') ?? '{}').scene).toBe('beach');
  }

  // 换一个后重新加载，仍显示保存的固定地点而不是临时预览。
  fireEvent.click(nextButton);
  expect(photo()).toContain('laoshan-spring.webp');
  screen.unmount();
  const reloaded = render(<Landing />);
  expect(reloaded.container.querySelector<HTMLElement>('.coast-landscape')?.style.backgroundImage).toContain('beach-spring.webp');
});
