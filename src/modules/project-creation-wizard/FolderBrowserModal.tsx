import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Plus,
  X,
} from 'lucide-react';

import { Button, Input } from '@/shared/ui';
import { browseFilesystemFolders, createFolderInFilesystem } from '@/modules/project-creation-wizard/utils/workspaceApi';
import { joinFolderPath } from '@/modules/project-creation-wizard/utils/pathUtils';
import type { FolderSuggestion } from '@/shared/types';

type FolderBrowserModalProps = {
  isOpen: boolean;
  autoAdvanceOnSelect: boolean;
  onClose: () => void;
  onFolderSelected: (folderPath: string, advanceToConfirm: boolean) => void;
};

/** 每个节点保存完整路径、展开状态、加载状态与子节点缓存。 */
type TreeState = Record<string, {
  expanded: boolean;
  loading: boolean;
  loaded: boolean;
  children: FolderSuggestion[];
  error: string | null;
}>;

/**
 * 多层目录树浏览器：
 * - 点击箭头只加载一级子目录并缓存；
 * - 点击名称选中该目录（不立即进入下一步）；
 * - 「使用此文件夹」确认后进入下一步；
 * - 保留新建目录、隐藏项开关、键盘操作与手动输入路径。
 */
export default function FolderBrowserModal({
  isOpen,
  autoAdvanceOnSelect,
  onClose,
  onFolderSelected,
}: FolderBrowserModalProps) {
  const { t } = useTranslation();
  const [rootPath, setRootPath] = useState('~');
  const [rootFolders, setRootFolders] = useState<FolderSuggestion[]>([]);
  const [nodes, setNodes] = useState<TreeState>({});
  const [loadingRoot, setLoadingRoot] = useState(false);
  const [selectedPath, setSelectedPath] = useState('~');
  const [pathInput, setPathInput] = useState('~');
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [showHiddenFolders, setShowHiddenFolders] = useState(false);
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 每个路径的请求序号：快速展开/折叠时丢弃过期响应
  const requestTokensRef = useRef(new Map<string, number>());
  const tokenCounterRef = useRef(0);
  const treeRef = useRef<HTMLDivElement>(null);
  const loadRootRef = useRef<(pathToLoad: string) => Promise<void>>();

  const isHidden = useCallback((name: string) => name.startsWith('.'), []);
  const filterVisible = useCallback(
    (folders: FolderSuggestion[]) => (showHiddenFolders
      ? folders
      : folders.filter((folder) => !isHidden(folder.name))),
    [isHidden, showHiddenFolders],
  );

  const loadRoot = useCallback(async (pathToLoad: string) => {
    setLoadingRoot(true);
    setError(null);
    const token = ++tokenCounterRef.current;
    try {
      const result = await browseFilesystemFolders(pathToLoad);
      if (token !== tokenCounterRef.current) return;
      setRootPath(result.path);
      setRootFolders(result.suggestions);
      setSelectedPath(result.path);
      setPathInput(result.path);
      setNodes({});
      setFocusedPath(null);
    } catch (loadError) {
      if (token !== tokenCounterRef.current) return;
      setError(loadError instanceof Error ? loadError.message : t('folderBrowser.loadFailed'));
    } finally {
      if (token === tokenCounterRef.current) {
        setLoadingRoot(false);
      }
    }
  }, [t]);

  useEffect(() => {
    loadRootRef.current = loadRoot;
  }, [loadRoot]);

  useEffect(() => {
    if (!isOpen) return;
    void loadRootRef.current?.('~');
  }, [isOpen]);

  const loadChildren = useCallback(async (parentPath: string) => {
    const token = (requestTokensRef.current.get(parentPath) ?? 0) + 1;
    requestTokensRef.current.set(parentPath, token);
    setNodes((previous) => ({
      ...previous,
      [parentPath]: {
        expanded: true,
        loading: true,
        loaded: previous[parentPath]?.loaded ?? false,
        children: previous[parentPath]?.children ?? [],
        error: null,
      },
    }));
    try {
      const result = await browseFilesystemFolders(parentPath);
      if (requestTokensRef.current.get(parentPath) !== token) return;
      setNodes((previous) => ({
        ...previous,
        [parentPath]: {
          expanded: true,
          loading: false,
          loaded: true,
          children: result.suggestions,
          error: null,
        },
      }));
    } catch (loadError) {
      if (requestTokensRef.current.get(parentPath) !== token) return;
      const message = loadError instanceof Error ? loadError.message : t('folderBrowser.loadFailed');
      setNodes((previous) => ({
        ...previous,
        [parentPath]: {
          expanded: true,
          loading: false,
          loaded: false,
          children: [],
          error: message,
        },
      }));
    }
  }, [t]);

  const toggleExpand = useCallback((folder: FolderSuggestion) => {
    const node = nodes[folder.path];
    if (node?.expanded) {
      setNodes((previous) => ({
        ...previous,
        [folder.path]: { ...previous[folder.path], expanded: false },
      }));
      return;
    }
    if (node?.loaded) {
      setNodes((previous) => ({
        ...previous,
        [folder.path]: { ...previous[folder.path], expanded: true },
      }));
      return;
    }
    void loadChildren(folder.path);
  }, [loadChildren, nodes]);

  const selectFolder = useCallback((path: string) => {
    setSelectedPath(path);
    setPathInput(path);
    setFocusedPath(path);
  }, []);

  const handleManualPathSubmit = useCallback(() => {
    const target = pathInput.trim();
    if (!target) return;
    void loadRoot(target);
  }, [loadRoot, pathInput]);

  const resetNewFolderState = () => {
    setShowNewFolderInput(false);
    setNewFolderName('');
  };

  const handleClose = () => {
    setError(null);
    resetNewFolderState();
    onClose();
  };

  const handleCreateFolder = useCallback(async () => {
    const name = newFolderName.trim();
    if (!name || /[\\/]/.test(name) || name === '.' || name === '..') {
      setError(t('folderBrowser.invalidName', { defaultValue: '文件夹名称无效' }));
      return;
    }

    setCreatingFolder(true);
    setError(null);

    try {
      const basePath = selectedPath || rootPath;
      const folderPath = joinFolderPath(basePath, name);
      const createdPath = await createFolderInFilesystem(folderPath);
      resetNewFolderState();
      // 若新建在某个已加载节点内，刷新该节点；否则刷新根
      const parentNode = nodes[basePath];
      if (parentNode) {
        requestTokensRef.current.delete(basePath);
        await loadChildren(basePath);
      } else {
        await loadRoot(basePath);
      }
      selectFolder(createdPath);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : t('folderBrowser.createFailed'));
    } finally {
      setCreatingFolder(false);
    }
  }, [loadChildren, loadRoot, newFolderName, nodes, rootPath, selectFolder, selectedPath, t]);

  const renderRows = (folders: FolderSuggestion[], depth: number) => {
    const visible = filterVisible(folders);
    if (visible.length === 0) {
      if (depth === 0) {
        return (
          <div className="py-8 text-center text-gray-500 dark:text-gray-400">
            {t('folderBrowser.noSubfolders')}
          </div>
        );
      }
      return null;
    }

    return visible.map((folder) => {
      const node = nodes[folder.path];
      const expanded = Boolean(node?.expanded);
      const isSelected = selectedPath === folder.path;
      const isLoading = Boolean(node?.loading);
      return (
        <div key={folder.path} className="space-y-1">
          <div
            data-tree-row={folder.path}
            tabIndex={0}
            role="treeitem"
            aria-selected={isSelected}
            aria-expanded={expanded}
            onKeyDown={(event) => {
              // 每行自身也处理 Enter/方向键，父容器再处理上下移动
              if (event.key === 'Enter') {
                event.preventDefault();
                selectFolder(folder.path);
              } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                event.stopPropagation();
                if (!expanded) toggleExpand(folder);
              } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                event.stopPropagation();
                if (expanded) toggleExpand(folder);
              }
            }}
            onFocus={() => setFocusedPath(folder.path)}
            className={`flex items-center gap-1 rounded-lg px-2 py-2 outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              isSelected ? 'bg-blue-50 dark:bg-blue-900/30' : 'hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
            style={{ paddingLeft: `${depth * 20 + 8}px` }}
          >
            <button
              type="button"
              aria-label={expanded ? t('folderBrowser.collapse', { defaultValue: '折叠' }) : t('folderBrowser.expand', { defaultValue: '展开' })}
              onClick={(event) => {
                event.stopPropagation();
                toggleExpand(folder);
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-400 hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-gray-600 dark:hover:text-gray-200"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : expanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => selectFolder(folder.path)}
              onDoubleClick={() => onFolderSelected(folder.path, autoAdvanceOnSelect)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              {expanded ? (
                <FolderOpen className="h-4 w-4 shrink-0 text-blue-500" />
              ) : (
                <Folder className="h-4 w-4 shrink-0 text-blue-500" />
              )}
              <span className="truncate font-medium text-gray-900 dark:text-white">{folder.name}</span>
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onFolderSelected(folder.path, autoAdvanceOnSelect);
              }}
              className="shrink-0 rounded px-2 py-1 text-xs text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/30"
            >
              {t('folderBrowser.select')}
            </button>
          </div>
          {node?.error && (
            <p
              className="text-xs text-red-600 dark:text-red-400"
              style={{ paddingLeft: `${(depth + 1) * 20 + 36}px` }}
            >
              {node.error}
            </p>
          )}
          {expanded && !isLoading && node?.loaded && (
            <div role="group" className="space-y-1">
              {renderRows(node.children, depth + 1)}
            </div>
          )}
        </div>
      );
    });
  };

  const visibleRootCount = useMemo(() => filterVisible(rootFolders).length, [filterVisible, rootFolders]);

  if (!isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div
        className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-lg border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-800"
        onKeyDown={(event) => {
          // 容器只负责上下移动与 Esc；左右和 Enter 由行自身处理
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Escape') {
            if (event.key !== 'Escape') {
              event.preventDefault();
              const container = treeRef.current;
              const rows = container
                ? Array.from(container.querySelectorAll<HTMLElement>('[data-tree-row]'))
                : [];
              const currentIndex = rows.findIndex((row) => row.dataset.treeRow === focusedPath);
              const next = rows[Math.max(0, Math.min(rows.length - 1, currentIndex + (event.key === 'ArrowDown' ? 1 : -1)))];
              if (next) {
                next.focus();
                setFocusedPath(next.dataset.treeRow ?? null);
              }
            } else if (showNewFolderInput) {
              resetNewFolderState();
            } else {
              handleClose();
            }
          }
        }}
      >
        <div className="flex items-center justify-between border-b border-gray-200 p-4 dark:border-gray-700">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900/50">
              <FolderOpen className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{t('folderBrowser.title')}</h3>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowHiddenFolders((previous) => !previous)}
              className={`rounded-md p-2 transition-colors ${
                showHiddenFolders
                  ? 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400'
                  : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300'
              }`}
              title={showHiddenFolders ? t('folderBrowser.hideHidden') : t('folderBrowser.showHidden')}
            >
              {showHiddenFolders ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
            </button>
            <button
              onClick={() => setShowNewFolderInput((previous) => !previous)}
              className={`rounded-md p-2 transition-colors ${
                showNewFolderInput
                  ? 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400'
                  : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300'
              }`}
              title={t('folderBrowser.createNew')}
            >
              <Plus className="h-5 w-5" />
            </button>
            <button
              onClick={handleClose}
              className="rounded-md p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {showNewFolderInput && (
          <div className="border-b border-gray-200 bg-blue-50 px-4 py-3 dark:border-gray-700 dark:bg-blue-900/20">
            <div className="flex items-center gap-2">
              <Input
                type="text"
                value={newFolderName}
                onChange={(event) => setNewFolderName(event.target.value)}
                placeholder={t('folderBrowser.newFolderPlaceholder')}
                className="flex-1"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    handleCreateFolder();
                  }
                  if (event.key === 'Escape') {
                    resetNewFolderState();
                  }
                }}
                autoFocus
              />
              <Button
                size="sm"
                onClick={handleCreateFolder}
                disabled={!newFolderName.trim() || creatingFolder}
              >
                {creatingFolder ? <Loader2 className="h-4 w-4 animate-spin" /> : t('folderBrowser.create')}
              </Button>
              <Button size="sm" variant="ghost" onClick={resetNewFolderState}>
                {t('common:cancel')}
              </Button>
            </div>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {t('folderBrowser.createInside', { path: selectedPath, defaultValue: `将在 ${selectedPath} 中创建` })}
            </p>
          </div>
        )}

        {error && (
          <div className="px-4 pt-3">
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          <div className="mb-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <FolderPlus className="h-3.5 w-3.5" />
            <span className="truncate font-mono">{rootPath}</span>
          </div>
          {loadingRoot ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : (
            <div
              ref={treeRef}
              role="tree"
              aria-label={t('folderBrowser.title')}
              className="space-y-1"
            >
              {visibleRootCount === 0 ? (
                <div className="py-8 text-center text-gray-500 dark:text-gray-400">
                  {t('folderBrowser.noSubfolders')}
                </div>
              ) : (
                renderRows(rootFolders, 0)
              )}
            </div>
          )}
        </div>

        <div className="border-t border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2 bg-gray-50 px-4 py-3 dark:bg-gray-900/50">
            <span className="shrink-0 text-sm text-gray-600 dark:text-gray-400">{t('folderBrowser.pathLabel')}</span>
            <Input
              type="text"
              value={pathInput}
              onChange={(event) => setPathInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  handleManualPathSubmit();
                }
              }}
              aria-label={t('folderBrowser.pathLabel')}
              className="flex-1 font-mono text-sm"
            />
            <Button size="sm" variant="outline" onClick={handleManualPathSubmit}>
              {t('folderBrowser.go', { defaultValue: '前往' })}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2 p-4">
            <div className="min-w-0 text-xs text-gray-500 dark:text-gray-400">
              <span className="mr-1">{t('folderBrowser.selected', { defaultValue: '已选' })}:</span>
              <code className="break-all font-mono text-gray-700 dark:text-gray-200">{selectedPath}</code>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="outline" onClick={handleClose}>
                {t('common:cancel')}
              </Button>
              <Button
                variant="outline"
                onClick={() => onFolderSelected(selectedPath || rootPath, autoAdvanceOnSelect)}
              >
                {t('folderBrowser.useThisFolder')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
