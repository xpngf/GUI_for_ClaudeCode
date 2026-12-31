import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import type { Project, ProjectSession } from '@/shared/types';

vi.mock('@/shared/context/ThemeContext', () => ({
  useTheme: () => ({ isDarkMode: false, toggleDarkMode: () => {} }),
}));

const { default: SimpleLanding } = await import('@/modules/chat/SimpleLanding');

const project: Project = {
  projectId: 'p1',
  displayName: '示例项目',
  fullPath: 'D:/p1',
  path: 'D:/p1',
  sessions: [
    { id: 's1', summary: '旧对话一' },
    { id: 's2', summary: '旧对话二' },
  ] as ProjectSession[],
};

afterEach(() => {
  localStorage.clear();
});

function renderLanding() {
  const onNavigate = vi.fn();
  render(<SimpleLanding project={project} onNavigate={onNavigate} />);
  const details = document.querySelector<HTMLDetailsElement>('details.coast-recents');
  if (!details) throw new Error('recent sessions menu not rendered');
  const summary = details.querySelector<HTMLElement>('summary');
  if (!summary) throw new Error('recent sessions summary not rendered');
  return { onNavigate, details, summary };
}

test('clicking outside the recent sessions menu closes it', () => {
  const { details, summary } = renderLanding();
  expect(details.hasAttribute('open')).toBe(false);

  fireEvent.click(summary);
  expect(details.hasAttribute('open')).toBe(true);

  fireEvent.mouseDown(document.body);
  expect(details.hasAttribute('open')).toBe(false);

  fireEvent.click(summary);
  expect(details.hasAttribute('open')).toBe(true);
  fireEvent.touchStart(document.body);
  expect(details.hasAttribute('open')).toBe(false);
});

test('Escape closes the menu even when focus has moved outside it', () => {
  const { details, summary } = renderLanding();
  fireEvent.click(summary);
  expect(details.hasAttribute('open')).toBe(true);

  const seasonSelect = screen.getByLabelText('选择季节') as HTMLSelectElement;
  seasonSelect.focus();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(details.hasAttribute('open')).toBe(false);
  expect(document.activeElement).toBe(seasonSelect);
});

test('Escape inside the menu closes it and returns focus to the summary', () => {
  const { details, summary } = renderLanding();
  fireEvent.click(summary);
  expect(details.hasAttribute('open')).toBe(true);

  const firstConversation = screen.getByText('旧对话一').closest('button') as HTMLButtonElement;
  firstConversation.focus();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(details.hasAttribute('open')).toBe(false);
  expect(document.activeElement).toBe(summary);
});

test('choosing a recent conversation navigates and closes the menu', () => {
  const { onNavigate, details, summary } = renderLanding();
  fireEvent.click(summary);
  fireEvent.click(screen.getByText('旧对话一').closest('button') as HTMLButtonElement);
  expect(onNavigate).toHaveBeenCalledWith('s1');
  expect(details.hasAttribute('open')).toBe(false);
});
