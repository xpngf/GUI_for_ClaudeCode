/**
 * 操作级文件快照与安全撤销。
 *
 * 每次文件写入类工具调用（Write / Edit / MultiEdit / NotebookEdit）在写入前
 * 记录目标文件的存在状态与内容快照，写入后记录写后指纹和逐文件差异。撤销时
 * 先预览逆向差异：
 * - 当前内容等于写后版本 → 直接恢复写前内容（写前不存在则删除新建的文件）；
 * - 当前内容在写后又被修改 → 尝试三方合并（base=写后，ours=当前，theirs=写前）；
 *   改动区域重叠时停止并报告冲突，绝不覆盖用户文件；
 * - 外部命令、二进制、超限文件或缺少可靠快照 → 只展示可验证的差异，不自动撤销。
 *
 * 存储只限本机当前用户读取，容量与保留期由外部清理负责；不得用 git reset/
 * checkout 或清空工作目录实现撤销，也不触碰暂存区。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 单文件快照上限；超过则标记为不可自动撤销。 */
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
const MAX_RECORDS = 500;

export type SnapshotEncoding = 'utf8' | 'binary' | 'too-large';

type SnapshotRef = {
  exists: boolean;
  hash: string | null;
  size: number;
  encoding: SnapshotEncoding | null;
  /** 内容 blob 文件名（内容寻址，sha256）。 */
  blob: string | null;
};

export type OperationFile = {
  path: string;
  relPath: string;
  kind: 'create' | 'modify' | 'delete' | 'unavailable';
  before: SnapshotRef;
  after: SnapshotRef;
  diff: string;
  undoable: boolean;
  reason?: string;
};

export type OperationRecord = {
  id: string;
  projectPath: string;
  sessionId: string | null;
  turnId: string | null;
  toolCallId: string | null;
  toolName: string | null;
  createdAt: string;
  completedAt: string | null;
  status: 'pending' | 'completed' | 'undone' | 'partial';
  files: OperationFile[];
};

export type UndoFileAction = 'restore' | 'delete' | 'merge' | 'noop' | 'conflict' | 'skip';

export type UndoFilePlan = {
  path: string;
  relPath: string;
  action: UndoFileAction;
  reason?: string;
  currentHash: string | null;
  /** 计划写入的最终内容（UTF-8 文本），二进制文件不提供。 */
  mergedContent?: string;
  diff: string;
};

export type UndoPreview = {
  operationId: string;
  canApply: boolean;
  files: UndoFilePlan[];
};

export type UndoResult = {
  operationId: string;
  ok: boolean;
  applied: string[];
  failed: Array<{ path: string; reason: string }>;
};

const sha256 = (data: Buffer | string): string => crypto.createHash('sha256').update(data).digest('hex');

const emptySnapshot = (): SnapshotRef => ({
  exists: false,
  hash: null,
  size: 0,
  encoding: null,
  blob: null,
});

const isLikelyBinary = (buffer: Buffer): boolean => {
  const sample = buffer.subarray(0, 8000);
  for (const byte of sample) {
    if (byte === 0) return true;
  }
  return false;
};

/** 把路径解析到项目目录内；越界返回 null。 */
function resolveInsideProject(projectPath: string, targetPath: string): string | null {
  try {
    const root = path.resolve(projectPath);
    const resolved = path.isAbsolute(targetPath)
      ? path.resolve(targetPath)
      : path.resolve(root, targetPath);
    const rel = path.relative(root, resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
    return resolved;
  } catch {
    return null;
  }
}

/** 简单的行级 diff（LCS）。大文件或超限时返回简短摘要。 */
export function buildUnifiedDiff(label: string, before: string, after: string): string {
  if (before === after) return '';
  const a = before.split('\n');
  const b = after.split('\n');
  const header = `--- a/${label}\n+++ b/${label}`;
  if (a.length * b.length > 1_500_000) {
    return `${header}\n@@ -1,${a.length} +1,${b.length} @@\n（文件较大，仅展示行数变化）`;
  }
  // LCS 表
  const n = a.length;
  const m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lines: string[] = [header];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      lines.push(` ${a[i]}`);
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push(`-${a[i]}`);
      i += 1;
    } else {
      lines.push(`+${b[j]}`);
      j += 1;
    }
  }
  while (i < n) { lines.push(`-${a[i]}`); i += 1; }
  while (j < m) { lines.push(`+${b[j]}`); j += 1; }
  while (lines.length > 600) lines.splice(40, 1);
  return lines.join('\n');
}

type DiffHunk = { baseStart: number; baseEnd: number; lines: string[] };

/** 计算 base→target 的差异块；超出复杂度上限时返回 null（视为无法合并）。 */
function computeHunks(base: string[], target: string[]): DiffHunk[] | null {
  const n = base.length;
  const m = target.length;
  if (n * m > 4_000_000) return null;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = base[i] === target[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: Array<{ type: 'equal' | 'del' | 'ins'; line?: string }> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (base[i] === target[j]) {
      ops.push({ type: 'equal' });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'del' });
      i += 1;
    } else {
      ops.push({ type: 'ins', line: target[j] });
      j += 1;
    }
  }
  while (i < n) { ops.push({ type: 'del' }); i += 1; }
  while (j < m) { ops.push({ type: 'ins', line: target[j] }); j += 1; }

  const hunks: DiffHunk[] = [];
  let baseIndex = 0;
  let current: DiffHunk | null = null;
  for (const op of ops) {
    if (op.type === 'equal') {
      if (current) { hunks.push(current); current = null; }
      baseIndex += 1;
    } else if (op.type === 'del') {
      if (!current) current = { baseStart: baseIndex, baseEnd: baseIndex, lines: [] };
      baseIndex += 1;
      current.baseEnd = baseIndex;
    } else {
      if (!current) current = { baseStart: baseIndex, baseEnd: baseIndex, lines: [] };
      current.lines.push(op.line ?? '');
    }
  }
  if (current) hunks.push(current);
  return hunks;
}

function hunksOverlap(a: DiffHunk, b: DiffHunk): boolean {
  const aEmpty = a.baseStart === a.baseEnd;
  const bEmpty = b.baseStart === b.baseEnd;
  if (aEmpty && bEmpty) return a.baseStart === b.baseStart;
  if (aEmpty) return a.baseStart > b.baseStart && a.baseStart < b.baseEnd;
  if (bEmpty) return b.baseStart > a.baseStart && b.baseStart < a.baseEnd;
  return a.baseStart < b.baseEnd && b.baseStart < a.baseEnd;
}

/**
 * 三方合并：base=写后内容，ours=当前内容，theirs=写前内容。
 * 两个方向的改动块在 base 坐标上不重叠时合并成功，否则返回 null 表示冲突。
 */
export function threeWayMerge(baseText: string, oursText: string, theirsText: string): string | null {
  const base = baseText.split('\n');
  const ours = oursText.split('\n');
  const theirs = theirsText.split('\n');
  const oursHunks = computeHunks(base, ours);
  const theirsHunks = computeHunks(base, theirs);
  if (!oursHunks || !theirsHunks) return null;

  for (const oh of oursHunks) {
    for (const th of theirsHunks) {
      if (hunksOverlap(oh, th)) return null;
    }
  }

  // 按 base 坐标从后往前应用，避免偏移失效
  const all = [
    ...oursHunks.map((hunk) => ({ hunk, source: 'ours' as const })),
    ...theirsHunks.map((hunk) => ({ hunk, source: 'theirs' as const })),
  ].sort((a, b) => b.hunk.baseStart - a.hunk.baseStart || b.hunk.baseEnd - a.hunk.baseEnd);

  const result = [...base];
  for (const { hunk } of all) {
    result.splice(hunk.baseStart, hunk.baseEnd - hunk.baseStart, ...hunk.lines);
  }
  return result.join('\n');
}

export type OperationsServiceOptions = {
  storeRoot?: string;
  now?: () => Date;
};

export function createOperationsService(options: OperationsServiceOptions = {}) {
  const storeRoot = options.storeRoot
    ?? process.env.CLAUDE_GUI_OPERATIONS_DIR?.trim()
    ?? path.join(os.homedir(), '.cloudcli', 'operation-snapshots');
  const operationsDir = path.join(storeRoot, 'operations');
  const blobsDir = path.join(storeRoot, 'blobs');
  const backupsDir = path.join(storeRoot, 'undo-backups');
  const now = options.now ?? (() => new Date());

  const ensureDirs = () => {
    fs.mkdirSync(operationsDir, { recursive: true });
    fs.mkdirSync(blobsDir, { recursive: true });
    // 快照目录仅当前用户可读写
    try { fs.chmodSync(storeRoot, 0o700); } catch { /* 平台不支持时忽略 */ }
  };

  const blobPath = (hash: string) => path.join(blobsDir, hash);

  const writeBlob = (buffer: Buffer): string => {
    const hash = sha256(buffer);
    const target = blobPath(hash);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, buffer);
      try { fs.chmodSync(target, 0o600); } catch { /* ignore */ }
    }
    return hash;
  };

  const readBlob = (hash: string | null): Buffer | null => {
    if (!hash) return null;
    try {
      return fs.readFileSync(blobPath(hash));
    } catch {
      return null;
    }
  };

  const recordPath = (id: string) => path.join(operationsDir, `${id}.json`);

  const saveRecord = (record: OperationRecord) => {
    ensureDirs();
    fs.writeFileSync(recordPath(record.id), JSON.stringify(record, null, 2), 'utf8');
    pruneRecords();
  };

  const pruneRecords = () => {
    try {
      const files = fs.readdirSync(operationsDir)
        .filter((name) => name.endsWith('.json'))
        .map((name) => ({ name, mtime: fs.statSync(path.join(operationsDir, name)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const stale of files.slice(MAX_RECORDS)) {
        fs.rmSync(path.join(operationsDir, stale.name), { force: true });
      }
    } catch {
      /* 清理失败不影响记录写入 */
    }
  };

  const getOperation = (id: string): OperationRecord | null => {
    try {
      return JSON.parse(fs.readFileSync(recordPath(id), 'utf8')) as OperationRecord;
    } catch {
      return null;
    }
  };

  const captureSnapshot = (filePath: string): { ref: SnapshotRef; buffer: Buffer | null } => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return { ref: emptySnapshot(), buffer: null };
    }
    if (!stat.isFile()) {
      return {
        ref: { exists: true, hash: null, size: 0, encoding: 'binary', blob: null },
        buffer: null,
      };
    }
    if (stat.size > MAX_SNAPSHOT_BYTES) {
      return {
        ref: { exists: true, hash: null, size: stat.size, encoding: 'too-large', blob: null },
        buffer: null,
      };
    }
    let buffer: Buffer;
    try {
      buffer = fs.readFileSync(filePath);
    } catch {
      return {
        ref: { exists: true, hash: null, size: stat.size, encoding: 'binary', blob: null },
        buffer: null,
      };
    }
    const hash = writeBlob(buffer);
    const encoding: SnapshotEncoding = isLikelyBinary(buffer) ? 'binary' : 'utf8';
    return {
      ref: { exists: true, hash, size: buffer.length, encoding, blob: hash },
      buffer,
    };
  };

  /** 工具写入前调用：为涉及的文件保存写前快照，返回操作 ID。 */
  const recordOperationBefore = (input: {
    projectPath: string;
    sessionId?: string | null;
    turnId?: string | null;
    toolCallId?: string | null;
    toolName?: string | null;
    filePaths: string[];
  }): string => {
    ensureDirs();
    const id = crypto.randomUUID();
    const files: OperationFile[] = [];
    for (const filePath of input.filePaths) {
      const resolved = resolveInsideProject(input.projectPath, filePath);
      if (!resolved) continue;
      const { ref } = captureSnapshot(resolved);
      files.push({
        path: resolved,
        relPath: path.relative(path.resolve(input.projectPath), resolved).replace(/\\/g, '/'),
        kind: 'modify',
        before: ref,
        after: emptySnapshot(),
        diff: '',
        undoable: true,
      });
    }
    const record: OperationRecord = {
      id,
      projectPath: path.resolve(input.projectPath),
      sessionId: input.sessionId ?? null,
      turnId: input.turnId ?? null,
      toolCallId: input.toolCallId ?? null,
      toolName: input.toolName ?? null,
      createdAt: now().toISOString(),
      completedAt: null,
      status: 'pending',
      files,
    };
    saveRecord(record);
    return id;
  };

  /** 工具写入后调用：记录写后指纹、变化类型与差异。 */
  const recordOperationAfter = (id: string, extraFilePaths: string[] = []): OperationRecord | null => {
    const record = getOperation(id);
    if (!record) return null;
    const known = new Set(record.files.map((file) => file.path));
    for (const filePath of extraFilePaths) {
      const resolved = resolveInsideProject(record.projectPath, filePath);
      if (!resolved || known.has(resolved)) continue;
      record.files.push({
        path: resolved,
        relPath: path.relative(record.projectPath, resolved).replace(/\\/g, '/'),
        kind: 'modify',
        before: emptySnapshot(),
        after: emptySnapshot(),
        diff: '',
        undoable: false,
      });
    }

    for (const file of record.files) {
      const { ref: after } = captureSnapshot(file.path);
      file.after = after;
      if (!file.before.exists && after.exists) file.kind = 'create';
      else if (file.before.exists && !after.exists) file.kind = 'delete';
      else if (file.before.exists && after.exists) file.kind = 'modify';
      else file.kind = 'unavailable';

      const beforeEncodingOk = !file.before.exists || file.before.encoding === 'utf8';
      const afterEncodingOk = !after.exists || after.encoding === 'utf8';
      if (!beforeEncodingOk || !afterEncodingOk) {
        file.undoable = false;
        file.reason = file.before.encoding === 'too-large' || after.encoding === 'too-large'
          ? '文件超过快照上限，无法自动撤销'
          : '二进制文件无法自动撤销';
        continue;
      }
      const beforeText = file.before.exists ? (readBlob(file.before.hash)?.toString('utf8') ?? null) : '';
      const afterText = after.exists ? (readBlob(after.hash)?.toString('utf8') ?? null) : '';
      if (beforeText === null || afterText === null) {
        file.undoable = false;
        file.reason = '缺少可靠的写前或写后快照';
        continue;
      }
      file.diff = buildUnifiedDiff(file.relPath, beforeText, afterText);
      file.undoable = true;
    }

    record.completedAt = now().toISOString();
    record.status = 'completed';
    saveRecord(record);
    return record;
  };

  const listOperations = (filter: { sessionId?: string; projectPath?: string; limit?: number } = {}): OperationRecord[] => {
    try {
      ensureDirs();
      const records = fs.readdirSync(operationsDir)
        .filter((name) => name.endsWith('.json'))
        .map((name) => getOperation(name.replace(/\.json$/, '')))
        .filter((record): record is OperationRecord => Boolean(record))
        .filter((record) => !filter.sessionId || record.sessionId === filter.sessionId)
        .filter((record) => !filter.projectPath || record.projectPath === path.resolve(filter.projectPath))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return records.slice(0, filter.limit ?? 100);
    } catch {
      return [];
    }
  };

  const readUtf8State = (filePath: string): { exists: boolean; text: string | null; hash: string | null } => {
    try {
      const buffer = fs.readFileSync(filePath);
      if (isLikelyBinary(buffer)) return { exists: true, text: null, hash: sha256(buffer) };
      const text = buffer.toString('utf8');
      return { exists: true, text, hash: sha256(buffer) };
    } catch {
      return { exists: false, text: null, hash: null };
    }
  };

  const planUndoForFile = (file: OperationFile): { plan: UndoFilePlan; content?: string } => {
    const current = readUtf8State(file.path);
    const basePlan: UndoFilePlan = {
      path: file.path,
      relPath: file.relPath,
      action: 'skip',
      currentHash: current.hash,
      diff: '',
    };
    if (!file.undoable) {
      return {
        plan: { ...basePlan, reason: file.reason ?? '该变更没有可靠快照，无法自动撤销' },
      };
    }
    if (current.exists && current.text === null) {
      return {
        plan: { ...basePlan, action: 'conflict', reason: '当前文件已变为二进制内容，无法自动撤销' },
      };
    }

    // 目标：恢复到写前状态
    const beforeText = file.before.exists ? (readBlob(file.before.hash)?.toString('utf8') ?? null) : '';
    if (beforeText === null) {
      return { plan: { ...basePlan, reason: '写前快照缺失，无法自动撤销' } };
    }

    if (!current.exists) {
      if (!file.before.exists) {
        return { plan: { ...basePlan, action: 'noop', reason: '写前写后均不存在' } };
      }
      return {
        plan: {
          ...basePlan,
          action: 'restore',
          mergedContent: beforeText,
          diff: buildUnifiedDiff(file.relPath, '', beforeText),
        },
        content: beforeText,
      };
    }

    // 当前内容与写后版本完全一致：直接恢复写前
    if (current.hash === file.after.hash) {
      if (!file.before.exists) {
        return {
          plan: {
            ...basePlan,
            action: 'delete',
            reason: '该文件由本次操作新建，撤销将删除它',
            diff: buildUnifiedDiff(file.relPath, current.text ?? '', ''),
          },
        };
      }
      return {
        plan: {
          ...basePlan,
          action: 'restore',
          mergedContent: beforeText,
          diff: buildUnifiedDiff(file.relPath, current.text ?? '', beforeText),
        },
        content: beforeText,
      };
    }

    // 新建的文件后来被用户编辑过：禁止直接删除或自动改写
    if (!file.before.exists) {
      return {
        plan: {
          ...basePlan,
          action: 'conflict',
          reason: '该文件由本次操作新建且后来被用户编辑，禁止直接删除',
          diff: buildUnifiedDiff(file.relPath, current.text ?? '', ''),
        },
      };
    }

    // 当前内容已被后续修改：尝试三方合并
    const afterText = file.after.exists ? (readBlob(file.after.hash)?.toString('utf8') ?? '') : '';
    if (afterText === null) {
      return { plan: { ...basePlan, action: 'conflict', reason: '写后快照缺失，无法合并' } };
    }
    const merged = threeWayMerge(afterText, current.text ?? '', beforeText);
    if (merged === null) {
      return {
        plan: {
          ...basePlan,
          action: 'conflict',
          reason: '当前内容在写后又被修改，且与本次撤销的区域重叠，需人工确认',
          diff: buildUnifiedDiff(file.relPath, current.text ?? '', beforeText),
        },
      };
    }
    if (!file.before.exists && merged === '') {
      // 新建文件后来被用户编辑过：禁止直接删除
      return {
        plan: {
          ...basePlan,
          action: 'conflict',
          reason: '该文件由本次操作新建且后来被用户编辑，禁止直接删除',
          diff: buildUnifiedDiff(file.relPath, current.text ?? '', ''),
        },
      };
    }
    return {
      plan: {
        ...basePlan,
        action: 'merge',
        mergedContent: merged,
        diff: buildUnifiedDiff(file.relPath, current.text ?? '', merged),
      },
      content: merged,
    };
  };

  const previewUndo = (id: string): UndoPreview | null => {
    const record = getOperation(id);
    if (!record) return null;
    const plans: UndoFilePlan[] = [];
    for (const file of record.files) {
      plans.push(planUndoForFile(file).plan);
    }
    const canApply = plans.length > 0
      && plans.every((plan) => plan.action !== 'conflict' && plan.action !== 'skip');
    return { operationId: id, canApply, files: plans };
  };

  const applyUndo = (id: string): UndoResult | null => {
    const record = getOperation(id);
    if (!record) return null;
    const preview = previewUndo(id);
    if (!preview) return null;
    if (!preview.canApply) {
      return {
        operationId: id,
        ok: false,
        applied: [],
        failed: preview.files
          .filter((plan) => plan.action === 'conflict' || plan.action === 'skip')
          .map((plan) => ({ path: plan.path, reason: plan.reason ?? plan.action })),
      };
    }

    const backupDir = path.join(backupsDir, `${id}-${now().getTime()}`);
    ensureDirs();
    fs.mkdirSync(backupDir, { recursive: true });
    const written: Array<{ filePath: string; backupPath: string | null }> = [];
    const applied: string[] = [];
    const failed: Array<{ path: string; reason: string }> = [];

    const restoreWritten = () => {
      for (const entry of written.reverse()) {
        try {
          if (entry.backupPath === null) {
            fs.rmSync(entry.filePath, { force: true });
          } else {
            fs.copyFileSync(entry.backupPath, entry.filePath);
          }
        } catch {
          /* 回滚尽力而为；失败项已在 failed 中报告 */
        }
      }
    };

    try {
      for (const plan of preview.files) {
        const file = record.files.find((item) => item.path === plan.path);
        if (!file) continue;
        if (plan.action === 'noop') {
          applied.push(plan.path);
          continue;
        }
        // 执行前逐文件再次校验版本，防止预览与写入之间文件被改动
        const current = readUtf8State(plan.path);
        if (current.hash !== plan.currentHash) {
          failed.push({ path: plan.path, reason: '文件在预览后被修改，已停止撤销' });
          break;
        }

        // 写入前保留恢复副本（保护用户当前内容）
        let backupPath: string | null = null;
        if (current.exists) {
          const relativeBackup = path.relative(record.projectPath, plan.path).replace(/[\\/]/g, '__');
          backupPath = path.join(backupDir, relativeBackup);
          fs.copyFileSync(plan.path, backupPath);
        }

        try {
          if (plan.action === 'delete') {
            fs.rmSync(plan.path, { force: true });
            written.push({ filePath: plan.path, backupPath });
          } else if (plan.action === 'restore' || plan.action === 'merge') {
            if (typeof plan.mergedContent !== 'string') {
              throw new Error('缺少可写入的目标内容');
            }
            fs.mkdirSync(path.dirname(plan.path), { recursive: true });
            fs.writeFileSync(plan.path, plan.mergedContent, 'utf8');
            written.push({ filePath: plan.path, backupPath });
          }
          applied.push(plan.path);
        } catch (error) {
          failed.push({
            path: plan.path,
            reason: error instanceof Error ? error.message : String(error),
          });
          break;
        }
      }
    } finally {
      // 任一项失败时回滚本次撤销已写入的文件（只回滚一次）
      if (failed.length > 0) {
        restoreWritten();
      }
    }

    const ok = failed.length === 0;
    record.status = ok ? 'undone' : 'partial';
    saveRecord(record);
    return { operationId: id, ok, applied: ok ? applied : [], failed };
  };

  return {
    storeRoot,
    recordOperationBefore,
    recordOperationAfter,
    listOperations,
    getOperation,
    previewUndo,
    applyUndo,
  };
}

export const operationsService = createOperationsService();
