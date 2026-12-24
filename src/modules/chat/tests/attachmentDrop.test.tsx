import assert from 'node:assert/strict';
import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import '@/modules/i18n';
import { useChatComposerState } from '@/modules/chat/hooks/useChatComposerState';
import type { PermissionMode, Project } from '@/shared/types';

const PROJECT: Project = { projectId: 'project-drop', displayName: 'Drop Project', fullPath: '/tmp/drop-project' };
let latest: ReturnType<typeof useChatComposerState>;

function DropHarness() {
  const state = useChatComposerState({
    selectedProject: PROJECT,
    selectedSession: null,
    currentSessionId: null,
    provider: 'claude',
    permissionMode: 'default',
    cyclePermissionMode: () => undefined,
    resolvePermissionModeForProvider: () => 'default' as PermissionMode,
    currentProviderModel: 'test-model',
    currentProviderEffort: 'medium',
    isLoading: false,
    canAbortSession: false,
    tokenBudget: null,
    sendMessage: () => undefined,
    onSessionEstablished: () => undefined,
    scrollToBottom: () => undefined,
    addMessage: () => undefined,
    setIsUserScrolledUp: () => undefined,
    setPendingPermissionRequests: () => undefined,
  });
  useEffect(() => {
    latest = state;
  });
  return <div data-testid="root" {...state.getRootProps()}><input {...state.getInputProps()} /></div>;
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('[]', { status: 200 }))));
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

/**
 * 回归：Electron 的 Chromium 暴露 getAsFileSystemHandle 但拒绝 getFile()。
 * 文件提取必须直接读取 dataTransfer.files，不能走 File System Access API，
 * 否则从资源管理器拖入会抛 NotAllowedError，文件一个也加不进去。
 */
test('dropping an OS file attaches it even when getAsFileSystemHandle rejects', async () => {
  render(<DropHarness />);
  const file = new File(['hello'], '青岛 项目.md', { type: 'text/markdown' });
  const rejectingItem = {
    kind: 'file',
    type: file.type,
    getAsFile: () => file,
    getAsFileSystemHandle: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
  };
  const dataTransfer = {
    files: [file],
    items: [rejectingItem],
    types: ['Files'],
  };
  const root = screen.getByTestId('root');
  await act(async () => {
    fireEvent.dragEnter(root, { dataTransfer });
    fireEvent.dragOver(root, { dataTransfer });
    fireEvent.drop(root, { dataTransfer });
  });
  await waitFor(() => assert.equal(latest.attachedFiles.length, 1));
  assert.equal(latest.attachedFiles[0].name, '青岛 项目.md');
});

test('dropping the same file twice keeps a single attachment', async () => {
  render(<DropHarness />);
  const file = new File(['hello'], 'same.txt', { type: 'text/plain' });
  const dataTransfer = { files: [file], items: [], types: ['Files'] };
  const root = screen.getByTestId('root');
  await act(async () => {
    fireEvent.drop(root, { dataTransfer });
    fireEvent.drop(root, { dataTransfer });
  });
  await waitFor(() => assert.equal(latest.attachedFiles.length, 1));
  expect(latest.attachedFiles.map((item) => item.name)).toEqual(['same.txt']);
});

test('internal session drags (custom MIME type) do not become attachments', async () => {
  render(<DropHarness />);
  const file = new File(['x'], 'session.txt', { type: 'text/plain' });
  const dataTransfer = {
    files: [file],
    items: [],
    types: ['application/x-visual-claude-session'],
    getData: () => JSON.stringify({ projectId: 'p', sessionId: 's' }),
  };
  const root = screen.getByTestId('root');
  await act(async () => {
    fireEvent.drop(root, { dataTransfer });
  });
  expect(latest.attachedFiles.length).toBe(0);
});
