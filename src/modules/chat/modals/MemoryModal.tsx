import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, FileText, RefreshCw, Save, X } from 'lucide-react';

import { api } from '@/shared/api';

type MemoryPayload = {
  path: string;
  exists: boolean;
  content: string;
  version: string | null;
  scope: string;
};

type MemoryModalProps = {
  workspacePath: string;
  projectName?: string;
  onOpenFile?: (filePath: string) => void;
  onClose: () => void;
};

/**
 * 项目记忆（CLAUDE.md）编辑器：
 * - 展示当前项目与文件路径，区分项目规则与全局配置；
 * - 文件不存在时经用户确认后才创建；
 * - 保存前比对读取时的版本（内容哈希），外部改动先显示冲突并保留编辑内容。
 */
export default function MemoryModal({ workspacePath, projectName, onOpenFile, onClose }: MemoryModalProps) {
  const [file_path, set_file_path] = useState('');
  const [exists, set_exists] = useState(false);
  const [content, set_content] = useState('');
  const [saved_content, set_saved_content] = useState('');
  const [version, set_version] = useState<string | null>(null);
  const [loading, set_loading] = useState(false);
  const [saving, set_saving] = useState(false);
  const [error, set_error] = useState<string | null>(null);
  const [conflict, set_conflict] = useState<{ currentContent: string; currentVersion: string } | null>(null);
  const [notice, set_notice] = useState<string | null>(null);

  const load = useCallback(async () => {
    set_loading(true);
    set_error(null);
    set_conflict(null);
    try {
      const response = await api.commands.getMemory(workspacePath);
      const body = (await response.json()) as MemoryPayload & { error?: string };
      if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
      set_file_path(body.path);
      set_exists(body.exists);
      set_content(body.content);
      set_saved_content(body.content);
      set_version(body.version);
    } catch (load_error) {
      set_error(load_error instanceof Error ? load_error.message : '读取项目记忆失败');
    } finally {
      set_loading(false);
    }
  }, [workspacePath]);

  useEffect(() => {
    void load();
  }, [load]);

  const create_memory = async () => {
    if (!window.confirm(`项目记忆文件不存在：\n${file_path || 'CLAUDE.md'}\n\n确认创建空文件吗？`)) return;
    set_exists(true);
    set_version(null);
    set_content('');
    set_saved_content('');
    set_notice('已准备创建；点击「保存」后才会写入磁盘。');
  };

  const save = async () => {
    set_saving(true);
    set_error(null);
    set_notice(null);
    try {
      const response = await api.commands.saveMemory({
        workspacePath,
        content,
        expectedVersion: version,
        create: !version,
      });
      const body = (await response.json()) as MemoryPayload & {
        error?: string;
        code?: string;
        currentContent?: string;
        currentVersion?: string;
      };
      if (response.status === 409 && body.code === 'MEMORY_CONFLICT') {
        set_conflict({
          currentContent: body.currentContent ?? '',
          currentVersion: body.currentVersion ?? '',
        });
        set_error(body.error || '文件在读取后被外部修改，请先查看冲突内容。');
        return;
      }
      if (response.status === 409 && body.code === 'MEMORY_NOT_FOUND') {
        set_error('项目记忆文件尚不存在，请先确认创建。');
        return;
      }
      if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
      set_file_path(body.path);
      set_exists(true);
      set_content(body.content);
      set_saved_content(body.content);
      set_version(body.version);
      set_conflict(null);
      set_notice('已保存。项目规则对当前项目生效；新会话与后续回复会读取最新内容。');
    } catch (save_error) {
      set_error(save_error instanceof Error ? save_error.message : '保存失败，编辑内容已保留');
    } finally {
      set_saving(false);
    }
  };

  const dirty = content !== saved_content;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border p-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <FileText className="h-4 w-4" />
              项目记忆（CLAUDE.md）
            </h3>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              项目：{projectName || workspacePath} · 文件：<code className="font-mono">{file_path || 'CLAUDE.md'}</code>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-4">
          <div className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            这是<strong className="text-foreground">项目级规则</strong>（仅对当前项目生效，区别于
            <code>~/.claude/CLAUDE.md</code> 全局配置）。保存后对新会话和后续回复生效。
          </div>

          {loading && <div className="mt-3 text-sm text-muted-foreground">读取中…</div>}
          {error && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="mt-3 rounded-lg border border-green-500/30 bg-green-500/10 px-3 py-2 text-xs text-green-700 dark:text-green-300">
              {notice}
            </div>
          )}

          {!loading && !exists && version === null && (
            <div className="mt-4 rounded-lg border border-dashed border-border p-6 text-center">
              <p className="text-sm text-muted-foreground">该项目还没有 CLAUDE.md。</p>
              <button
                type="button"
                onClick={() => void create_memory()}
                className="mt-3 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                创建 CLAUDE.md
              </button>
            </div>
          )}

          {(exists || version === null) && !loading && (exists || content !== '' || notice) && (
            <textarea
              aria-label="CLAUDE.md 内容"
              value={content}
              onChange={(event) => set_content(event.target.value)}
              spellCheck={false}
              className="mt-3 min-h-[280px] w-full resize-y rounded-lg border border-input bg-background p-3 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
              placeholder="在此填写当前项目的规则与上下文…"
            />
          )}

          {conflict && (
            <div className="mt-4 rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 text-xs">
              <div className="font-medium text-amber-700 dark:text-amber-300">检测到外部修改冲突</div>
              <p className="mt-1 text-muted-foreground">
                文件在你读取之后被外部修改。下方是当前磁盘内容；你的编辑内容仍保留在上方输入框中。
              </p>
              <pre className="mt-2 max-h-48 overflow-auto rounded bg-background/70 p-2 font-mono text-[11px] text-foreground">
                {conflict.currentContent}
              </pre>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    // 采用磁盘上的最新版本，并保留编辑内容供用户重新编辑
                    set_version(conflict.currentVersion);
                    set_saved_content(conflict.currentContent);
                    set_conflict(null);
                    set_error(null);
                    set_notice('已载入磁盘最新版本作为基线；你的编辑内容仍在输入框中，确认后可再次保存。');
                  }}
                  className="rounded-md border border-border px-2.5 py-1 text-foreground hover:bg-accent"
                >
                  以磁盘版本为基线，保留我的编辑
                </button>
                <button
                  type="button"
                  onClick={() => {
                    set_content(conflict.currentContent);
                    set_saved_content(conflict.currentContent);
                    set_version(conflict.currentVersion);
                    set_conflict(null);
                    set_error(null);
                  }}
                  className="rounded-md border border-border px-2.5 py-1 text-foreground hover:bg-accent"
                >
                  放弃我的编辑，载入磁盘版本
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {dirty && <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-amber-700 dark:text-amber-300">有未保存修改</span>}
            {file_path && exists && onOpenFile && (
              <button
                type="button"
                onClick={() => onOpenFile(file_path)}
                className="rounded-md border border-border px-2 py-1 hover:bg-accent hover:text-foreground"
              >
                在编辑器中打开
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || saving}
              onClick={() => void load()}
              className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              重新加载
            </button>
            <button
              type="button"
              disabled={saving || !exists}
              onClick={() => void save()}
              className="flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? '保存中…' : '保存'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
