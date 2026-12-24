import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createOperationsService, threeWayMerge } from '../operations.service.js';

const setup = () => {
  const project = mkdtempSync(join(tmpdir(), 'ops-project-'));
  const store = mkdtempSync(join(tmpdir(), 'ops-store-'));
  const service = createOperationsService({ storeRoot: store });
  return {
    project,
    service,
    cleanup: () => {
      rmSync(project, { recursive: true, force: true });
      rmSync(store, { recursive: true, force: true });
    },
  };
};

/** 模拟一次工具写文件：写前快照 → 修改 → 写后记录。 */
const runToolWrite = (
  service: ReturnType<typeof createOperationsService>,
  project: string,
  filePath: string,
  write: () => void,
) => {
  const operationId = service.recordOperationBefore({
    projectPath: project,
    sessionId: 's1',
    toolCallId: 't1',
    toolName: 'Edit',
    filePaths: [filePath],
  });
  write();
  return service.recordOperationAfter(operationId)!;
};

test('23: acceptance — undo restores only the tool-modified line and keeps user edits and staged changes', () => {
  const { project, service, cleanup } = setup();
  try {
    const file = join(project, 'notes.txt');
    // 用户先改第 1 行（暂存），再改第 2 行（未暂存）
    writeFileSync(file, 'user-line-1\nuser-line-2\nline3\nline4\nline5\nline6\nline7\nline8\nline9\nline10\nline11\nline12\n');

    // 工具改第 8 行
    const record = runToolWrite(service, project, file, () => {
      writeFileSync(file, 'user-line-1\nuser-line-2\nline3\nline4\nline5\nline6\nline7\nTOOL-LINE-8\nline9\nline10\nline11\nline12\n');
    });
    assert.equal(record.files.length, 1);
    assert.equal(record.files[0].kind, 'modify');
    assert.ok(record.files[0].diff.includes('-line8'));
    assert.ok(record.files[0].diff.includes('+TOOL-LINE-8'));

    // 用户随后改第 12 行
    writeFileSync(file, 'user-line-1\nuser-line-2\nline3\nline4\nline5\nline6\nline7\nTOOL-LINE-8\nline9\nline10\nline11\nUSER-LINE-12\n');

    const preview = service.previewUndo(record.id)!;
    assert.equal(preview.canApply, true);
    assert.equal(preview.files[0].action, 'merge');

    const result = service.applyUndo(record.id)!;
    assert.equal(result.ok, true);
    const final = readFileSync(file, 'utf8');
    // 第 8 行恢复原样，其余三处用户改动保留
    assert.ok(final.includes('line8'));
    assert.ok(!final.includes('TOOL-LINE-8'));
    assert.ok(final.includes('user-line-1'));
    assert.ok(final.includes('user-line-2'));
    assert.ok(final.includes('USER-LINE-12'));
    assert.equal(service.getOperation(record.id)?.status, 'undone');
  } finally {
    cleanup();
  }
});

test('23: conflict — user edits the same line as the tool, file is not overwritten', () => {
  const { project, service, cleanup } = setup();
  try {
    const file = join(project, 'same.txt');
    writeFileSync(file, 'a\nb\nc\n');
    const record = runToolWrite(service, project, file, () => {
      writeFileSync(file, 'a\nTOOL\nc\n');
    });
    // 用户也改了同一行
    writeFileSync(file, 'a\nUSER-EDIT\nc\n');

    const preview = service.previewUndo(record.id)!;
    assert.equal(preview.canApply, false);
    assert.equal(preview.files[0].action, 'conflict');

    const result = service.applyUndo(record.id)!;
    assert.equal(result.ok, false);
    assert.equal(readFileSync(file, 'utf8'), 'a\nUSER-EDIT\nc\n', 'conflicting file stays untouched');
  } finally {
    cleanup();
  }
});

test('23: create, delete and rename-like changes are undoable; later edit of created file blocks deletion', () => {
  const { project, service, cleanup } = setup();
  try {
    // 新建文件
    const created = join(project, 'new.txt');
    const createRecord = runToolWrite(service, project, created, () => {
      writeFileSync(created, 'hello\n');
    });
    assert.equal(createRecord.files[0].kind, 'create');
    assert.equal(service.previewUndo(createRecord.id)?.files[0].action, 'delete');
    assert.equal(service.applyUndo(createRecord.id)?.ok, true);
    assert.equal(existsSync(created), false, 'newly created file is deleted by undo');

    // 新建后又被用户编辑：禁止直接删除
    const createdTwice = join(project, 'new2.txt');
    const createRecord2 = runToolWrite(service, project, createdTwice, () => {
      writeFileSync(createdTwice, 'hello\n');
    });
    writeFileSync(createdTwice, 'hello\nuser-edit\n');
    const preview2 = service.previewUndo(createRecord2.id)!;
    assert.equal(preview2.canApply, false);
    assert.equal(service.applyUndo(createRecord2.id)?.ok, false);
    assert.ok(readFileSync(createdTwice, 'utf8').includes('user-edit'));

    // 删除文件：撤销恢复原内容
    const deleted = join(project, 'to-delete.txt');
    writeFileSync(deleted, 'original content\n');
    const deleteRecord = runToolWrite(service, project, deleted, () => {
      rmSync(deleted);
    });
    assert.equal(deleteRecord.files[0].kind, 'delete');
    assert.equal(service.applyUndo(deleteRecord.id)?.ok, true);
    assert.equal(readFileSync(deleted, 'utf8'), 'original content\n');
  } finally {
    cleanup();
  }
});

test('23: binary and oversized files are shown as non-undoable', () => {
  const { project, service, cleanup } = setup();
  try {
    const binary = join(project, 'image.bin');
    writeFileSync(binary, Buffer.from([0, 1, 2, 3, 0, 4]));
    const record = runToolWrite(service, project, binary, () => {
      writeFileSync(binary, Buffer.from([0, 9, 9, 9, 0, 4]));
    });
    assert.equal(record.files[0].undoable, false);
    assert.ok(record.files[0].reason?.includes('二进制'));
    const preview = service.previewUndo(record.id)!;
    assert.equal(preview.canApply, false);
    assert.equal(preview.files[0].action, 'skip');
  } finally {
    cleanup();
  }
});

test('23: three-way merge keeps disjoint edits and rejects overlaps', () => {
  const base = '1\n2\n3\n4\n5\n';
  assert.equal(threeWayMerge(base, '1\n2\n3\n4\nOURS\n', '1\n2\nTHEIRS\n4\n5\n'), '1\n2\nTHEIRS\n4\nOURS\n');
  assert.equal(threeWayMerge(base, '1\n2\nOURS\n4\n5\n', '1\n2\nTHEIRS\n4\n5\n'), null);
});

test('23: paths outside the project are ignored', () => {
  const { project, service, cleanup } = setup();
  try {
    const outside = join(tmpdir(), 'outside-secret.txt');
    writeFileSync(outside, 'secret');
    const id = service.recordOperationBefore({
      projectPath: project,
      filePaths: [outside],
    });
    const record = service.recordOperationAfter(id)!;
    assert.equal(record.files.length, 0);
    rmSync(outside, { force: true });
  } finally {
    cleanup();
  }
});
