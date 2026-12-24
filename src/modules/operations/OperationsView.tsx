import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw, Undo2 } from 'lucide-react';

import { api } from '@/shared/api';

type OperationFile = {
  path: string;
  relPath: string;
  kind: 'create' | 'modify' | 'delete' | 'unavailable';
  diff: string;
  undoable: boolean;
  reason?: string;
};

type OperationRecord = {
  id: string;
  projectPath: string;
  sessionId: string | null;
  toolName: string | null;
  createdAt: string;
  status: 'pending' | 'completed' | 'undone' | 'partial';
  files: OperationFile[];
};

type UndoFilePlan = {
  path: string;
  relPath: string;
  action: 'restore' | 'delete' | 'merge' | 'noop' | 'conflict' | 'skip';
  reason?: string;
  diff: string;
};

type UndoPreview = {
  operationId: string;
  canApply: boolean;
  files: UndoFilePlan[];
};

type UndoResult = {
  operationId: string;
  ok: boolean;
  applied: string[];
  failed: Array<{ path: string; reason: string }>;
};

type OperationsViewProps = {
  projectPath: string;
};

const KIND_LABEL: Record<OperationFile['kind'], string> = {
  create: '新增',
  modify: '修改',
  delete: '删除',
  unavailable: '不可用',
};

const ACTION_LABEL: Record<UndoFilePlan['action'], string> = {
  restore: '恢复写前内容',
  delete: '删除新建文件',
  merge: '合并保留后续修改',
  noop: '无需改动',
  conflict: '冲突',
  skip: '不可撤销',
};

/**
 * 操作级修改对比与撤销面板：按工具调用聚合文件级 Diff，与「整个工作区差异」分开；
 * 撤销前先预览逆向差异与冲突，再确认执行。
 */
export default function OperationsView({ projectPath }: OperationsViewProps) {
  const [operations, setOperations] = useState<OperationRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, set_error] = useState<string | null>(null);
  const [expanded, set_expanded] = useState<string | null>(null);
  const [preview, set_preview] = useState<UndoPreview | null>(null);
  const [preview_for, set_preview_for] = useState<string | null>(null);
  const [result, set_result] = useState<UndoResult | null>(null);
  const [busy, set_busy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    set_error(null);
    try {
      const response = await api.operations.list({ projectPath, limit: 50 });
      const body = (await response.json()) as {
        success?: boolean;
        data?: { operations?: OperationRecord[] };
      };
      if (!response.ok || !body.success) throw new Error(`HTTP ${response.status}`);
      setOperations(body.data?.operations ?? []);
    } catch (load_error) {
      set_error(load_error instanceof Error ? load_error.message : '加载操作记录失败');
    } finally {
      setLoading(false);
    }
  }, [projectPath]);

  useEffect(() => {
    void load();
  }, [load]);

  const openPreview = async (operation: OperationRecord) => {
    set_busy(true);
    set_error(null);
    set_result(null);
    try {
      const response = await api.operations.undoPreview(operation.id);
      const body = (await response.json()) as { success?: boolean; data?: { preview?: UndoPreview } };
      if (!response.ok || !body.success || !body.data?.preview) throw new Error(`HTTP ${response.status}`);
      set_preview(body.data.preview);
      set_preview_for(operation.id);
    } catch (preview_error) {
      set_error(preview_error instanceof Error ? preview_error.message : '无法生成撤销预览');
    } finally {
      set_busy(false);
    }
  };

  const applyUndo = async (operationId: string) => {
    if (!preview?.canApply) return;
    if (!window.confirm('撤销本次工具操作？仅会还原该操作写入的改动，后续人工修改会尽量保留；只处理选中操作，不改动暂存区。')) {
      return;
    }
    set_busy(true);
    set_error(null);
    try {
      const response = await api.operations.undo(operationId);
      const body = (await response.json()) as { success?: boolean; data?: { result?: UndoResult } };
      if (body.data?.result) set_result(body.data.result);
      set_preview(null);
      set_preview_for(null);
      await load();
    } catch (undo_error) {
      set_error(undo_error instanceof Error ? undo_error.message : '撤销失败');
    } finally {
      set_busy(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          按本次工具操作聚合，与「工作区差异」分开；不依赖 git reset，不触碰暂存区。
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>

      {error && (
        <p className="mt-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}

      {result && (
        <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${
          result.ok
            ? 'border border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300'
            : 'border border-destructive/30 bg-destructive/5 text-destructive'
        }`}>
          {result.ok
            ? `已恢复 ${result.applied.length} 个文件`
            : `撤销未执行：${result.failed.map((item) => `${item.path}（${item.reason}）`).join('；')}`}
        </p>
      )}

      {!loading && operations.length === 0 && (
        <div className="mt-6 text-center text-xs text-muted-foreground">
          还没有文件写入操作记录。Claude 使用 Write / Edit / MultiEdit / NotebookEdit 修改文件后会出现。
        </div>
      )}

      <div className="mt-3 space-y-2">
        {operations.map((operation) => {
          const is_open = expanded === operation.id;
          return (
            <div key={operation.id} className="rounded-lg border border-border/60 bg-card">
              <button
                type="button"
                onClick={() => set_expanded(is_open ? null : operation.id)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-accent/50"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-foreground">
                    {operation.toolName || '文件操作'} · {operation.files.map((file) => file.relPath).join(', ')}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {new Date(operation.createdAt).toLocaleString()} · 状态：{operation.status === 'undone' ? '已撤销' : operation.status === 'partial' ? '部分撤销' : '可查看'}
                  </div>
                </div>
                <span className="flex shrink-0 gap-1">
                  {operation.files.map((file) => (
                    <span key={file.path} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {KIND_LABEL[file.kind]}
                    </span>
                  ))}
                </span>
              </button>

              {is_open && (
                <div className="space-y-3 border-t border-border/60 px-3 py-2">
                  {operation.files.map((file) => (
                    <div key={file.path}>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-mono text-foreground">{file.relPath}</span>
                        {!file.undoable && (
                          <span className="flex shrink-0 items-center gap-1 text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="h-3 w-3" />
                            {file.reason || '不可自动撤销'}
                          </span>
                        )}
                      </div>
                      {file.diff ? (
                        <pre className="mt-1 max-h-64 overflow-auto rounded bg-muted/50 p-2 text-[11px] leading-relaxed text-muted-foreground">
                          {file.diff}
                        </pre>
                      ) : (
                        <p className="mt-1 text-[11px] text-muted-foreground">没有可展示的文本差异</p>
                      )}
                    </div>
                  ))}

                  {operation.status !== 'undone' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void openPreview(operation)}
                        className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs text-foreground hover:bg-accent disabled:opacity-50"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        预览撤销
                      </button>
                    </div>
                  )}

                  {preview_for === operation.id && preview && (
                    <div className="rounded-lg border border-border/60 bg-muted/30 p-2">
                      <div className="text-xs font-medium text-foreground">撤销预览</div>
                      <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
                        {preview.files.map((plan) => (
                          <li key={plan.path} className={plan.action === 'conflict' || plan.action === 'skip' ? 'text-destructive' : ''}>
                            {plan.relPath}：{ACTION_LABEL[plan.action]}
                            {plan.reason ? `（${plan.reason}）` : ''}
                          </li>
                        ))}
                      </ul>
                      {preview.files.some((plan) => plan.diff) && (
                        <pre className="mt-2 max-h-40 overflow-auto rounded bg-background/60 p-2 text-[11px] text-muted-foreground">
                          {preview.files.map((plan) => plan.diff).filter(Boolean).join('\n\n')}
                        </pre>
                      )}
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy || !preview.canApply}
                          onClick={() => void applyUndo(operation.id)}
                          className="flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          确认撤销
                        </button>
                        {!preview.canApply && (
                          <span className="text-xs text-destructive">存在冲突或不可撤销项，已停止执行</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
