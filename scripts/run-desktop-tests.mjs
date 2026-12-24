/**
 * 运行桌面端测试：显式列出 electron/tests 下的 *.test.mjs 并交给 Node 测试运行器。
 * 发现数为 0 时以非零码退出，避免通配符未展开造成「空跑全绿」。
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testsDir = path.join(root, 'electron', 'tests');

function collect(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...collect(full));
    } else if (entry.endsWith('.test.mjs')) {
      files.push(full);
    }
  }
  return files;
}

const files = collect(testsDir).sort();
if (files.length === 0) {
  console.error('没有发现桌面测试文件（electron/tests/*.test.mjs）');
  process.exit(1);
}

console.log(`运行 ${files.length} 个桌面测试文件：`);
for (const file of files) console.log(`  - ${path.relative(root, file)}`);

const result = spawnSync(process.execPath, ['--test', ...files], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
