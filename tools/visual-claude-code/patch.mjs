#!/usr/bin/env node
/**
 * Visual Claude Code 安装版补丁脚本
 *
 * 作用：对已安装的桌面版做四类修改
 *   1. 品牌改名：把界面里残留的 CloudCLI 文案改成 Visual Claude Code
 *   2. 流体修复：修正浅色主题下鼠标光带发灰发黑的问题
 *   3. EPIPE 兜底：日志管道断开时不让整个本地服务退出
 *   4. 任意盘：新建项目可以选任意磁盘，文件夹浏览器列出全部盘符
 *
 * 用法：
 *   node patch.mjs                    # 应用补丁（自动查找安装目录）
 *   node patch.mjs --dry-run          # 只检查，不写文件
 *   node patch.mjs --app-dir <路径>   # 手动指定安装目录
 *   node patch.mjs --revert           # 从最近一次备份回滚
 *
 * 所有被修改的文件都会先备份到 ~/.visual-claude-code-patch/ 下，按时间戳分目录。
 * 不依赖任何第三方包，Node 18 及以上可直接运行。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ---------- 参数解析 ----------

const argv = process.argv.slice(2);

const is_dry_run = argv.includes('--dry-run');
const is_revert = argv.includes('--revert');

function read_option(name) {
  const index = argv.indexOf(name);
  if (index < 0) return null;
  return argv[index + 1] || null;
}

const app_dir_option = read_option('--app-dir');

// ---------- 补丁规则 ----------

// 电子层文案：先处理带 Local 的短语，再处理剩余的独立品牌名。
// 顺序不能反，否则 Local CloudCLI 会先变成 Local Visual Claude Code。
const electron_rules = [
  ['Local CloudCLI', 'Local Server'],
  ['local CloudCLI', 'local server'],
  ['CloudCLI', 'Visual Claude Code'],
];

const launcher_title_rules = [
  ['<title>CloudCLI Desktop</title>', '<title>Visual Claude Code</title>'],
];

// 前端只替换确定是展示文案的字符串。prismCloudCLI 这类插件标识必须保留，
// 改了会导致插件市场无法识别。
const frontend_rules = [
  ['"CloudCLI UI"', '"Visual Claude Code"'],
  ['"CloudCLI"', '"Visual Claude Code"'],
  ['"Managed by CloudCLI."', '"Managed by Visual Claude Code."'],
  // WebGL 上下文是 premultipliedAlpha:false，但着色器输出的是预乘颜色，
  // 浏览器会再乘一次 alpha，浅色底上的粉色光带就变成了灰黑色。
  ['outColor = vec4(ink * density, density);', 'outColor = vec4(ink, density);'],
];

// 崩溃兜底对未捕获异常的处理是「记录后退出」。EPIPE 只说明日志管道断了，
// 进程状态是好的，在这里提前返回，不让它触发退出。
const crash_guard_rules = [
  [
    "    process.on('uncaughtException', (error) => {\n        append_log_line(crash_log_file,",
    "    process.on('uncaughtException', (error) => {\n"
      + "        // [visual-claude-code-patch] stdout 管道断开（例如父进程先退出）时，\n"
      + "        // console 写入会抛 EPIPE。这只是日志通道断了，不能把整个服务带走。\n"
      + "        if (error && error.code === 'EPIPE') return;\n"
      + "        append_log_line(crash_log_file,",
  ],
];

// 任意盘补丁的第一半：validateWorkspacePath 原来要求工作区必须位于
// WORKSPACES_ROOT（默认家目录）之下，在 Windows 上等于只能选 C 盘用户目录。
// 这里删掉这层包含性检查，只保留 FORBIDDEN_WORKSPACE_PATHS 系统目录黑名单。
const workspace_validation_rules = [
  [
    "        const resolvedWorkspaceRoot = normalizeProjectPath(await realpath(WORKSPACES_ROOT));\n"
      + "        if (!resolvedPath.startsWith(`${resolvedWorkspaceRoot}${path.sep}`)\n"
      + "            && resolvedPath !== resolvedWorkspaceRoot) {\n"
      + "            return {\n"
      + "                valid: false,\n"
      + "                error: `Workspace path must be within the allowed workspace root: ${WORKSPACES_ROOT}`,\n"
      + "            };\n"
      + "        }",
    "        // [visual-claude-code-patch] 允许任意磁盘作为工作区：只保留系统目录黑名单，\n"
      + "        // 不再要求路径位于 WORKSPACES_ROOT（默认家目录）之下。\n"
      + "        const resolvedWorkspaceRoot = normalizeProjectPath(await realpath(WORKSPACES_ROOT));",
  ],
  [
    "                const realSymlinkPath = await realpath(resolvedSymlinkPath);\n"
      + "                if (!realSymlinkPath.startsWith(`${resolvedWorkspaceRoot}${path.sep}`)\n"
      + "                    && realSymlinkPath !== resolvedWorkspaceRoot) {\n"
      + "                    return {\n"
      + "                        valid: false,\n"
      + "                        error: 'Symlink target is outside the allowed workspace root',\n"
      + "                    };\n"
      + "                }",
    "                // [visual-claude-code-patch] 符号链接目标同样放开，\n"
      + "                // 系统目录黑名单已在 realpath 之后的真实路径上检查过。\n"
      + "                await realpath(resolvedSymlinkPath);",
  ],
  // 放开任意盘之后要补回这一条：系统临时目录仍然不能当工作区。
  // FORBIDDEN_WORKSPACE_PATHS 里只有 Unix 的 /tmp，Windows 的临时目录不在其中，
  // 而它通常位于家目录之下，必须按实际的 os.tmpdir() 判断。
  [
    "        return {\n"
      + "            valid: true,\n"
      + "            resolvedPath,\n"
      + "        };",
    "        // [visual-claude-code-patch] 系统临时目录仍然不能当工作区。\n"
      + "        let systemTempRoot = normalizeProjectPath(os.tmpdir());\n"
      + "        try {\n"
      + "            systemTempRoot = normalizeProjectPath(await realpath(os.tmpdir()));\n"
      + "        }\n"
      + "        catch {\n"
      + "            // 临时目录无法解析时保留字面值继续判断。\n"
      + "        }\n"
      + "        if (resolvedPath === systemTempRoot\n"
      + "            || resolvedPath.startsWith(`${systemTempRoot}${path.sep}`)) {\n"
      + "            return {\n"
      + "                valid: false,\n"
      + "                error: 'Cannot use the system temporary directory as a workspace location',\n"
      + "            };\n"
      + "        }\n"
      + "        return {\n"
      + "            valid: true,\n"
      + "            resolvedPath,\n"
      + "        };",
    // 这条同样有插入型锚点，避免重复插入临时目录检查。
    { skip_if_present: 'systemTempRoot' },
  ],
];

// 任意盘补丁的第二半：文件夹浏览器从家目录启动，向上最多到盘符根就停住，
// Windows 又没有统一根节点，所以原本切不到其他磁盘。
// 在工作区根目录或任意盘符根目录下，把可访问盘符作为文件夹条目一并返回。
// Node 没有枚举驱动器的接口，逐个探测 A: 到 Z:，未插盘的盘符直接跳过。
const drive_probe_helper = [
  '',
  'const DRIVE_ROOT_PATTERN = /^[A-Za-z]:[\\\\/]?$/;',
  '// 路径自动补全每敲一下就会列一次目录，探测二十六个盘符太频繁，缓存十秒。',
  'const DRIVE_ROOT_PROBE_CACHE_MS = 10000;',
  'let cachedAccessibleDriveRoots = null;',
  '/**',
  ' * [visual-claude-code-patch] 列出本机可访问的盘符根目录。',
  ' */',
  'async function listAccessibleDriveRoots(fileSystem) {',
  "    if (process.platform !== 'win32') {",
  '        return [];',
  '    }',
  '    if (cachedAccessibleDriveRoots && cachedAccessibleDriveRoots.expiresAt > Date.now()) {',
  '        return cachedAccessibleDriveRoots.entries;',
  '    }',
  '    const probes = Array.from({ length: 26 }, async (_, index) => {',
  '        const letter = String.fromCharCode(65 + index);',
  '        const drivePath = `${letter}:\\\\`;',
  '        try {',
  '            const driveStats = await fileSystem.stat(drivePath);',
  "            return driveStats.isDirectory()",
  "                ? { path: drivePath, name: `${letter}:`, type: 'directory' }",
  '                : null;',
  '        }',
  '        catch {',
  '            return null;',
  '        }',
  '    });',
  '    const entries = (await Promise.all(probes)).filter((entry) => entry !== null);',
  '    cachedAccessibleDriveRoots = { expiresAt: Date.now() + DRIVE_ROOT_PROBE_CACHE_MS, entries };',
  '    return entries;',
  '}',
  '',
].join('\n');

const drive_listing_rules = [
  [
    '\nfunction expandWorkspacePath(workspaceRoot, inputPath) {',
    drive_probe_helper + 'function expandWorkspacePath(workspaceRoot, inputPath) {',
    // 插入型规则：锚点插入后仍然存在，靠这个标记保证只插一次。
    { skip_if_present: 'listAccessibleDriveRoots' },
  ],
  [
    "            const suggestions = resolvedPath === resolvedWorkspaceRoot\n"
      + "                ? [\n"
      + "                    ...directories.filter((directory) => COMMON_WORKSPACE_DIRECTORY_NAMES.includes(directory.name)),\n"
      + "                    ...directories.filter((directory) => !COMMON_WORKSPACE_DIRECTORY_NAMES.includes(directory.name)),\n"
      + "                ]\n"
      + "                : directories;\n"
      + "            return { path: resolvedPath, suggestions };",
    "            const suggestions = resolvedPath === resolvedWorkspaceRoot\n"
      + "                ? [\n"
      + "                    ...directories.filter((directory) => COMMON_WORKSPACE_DIRECTORY_NAMES.includes(directory.name)),\n"
      + "                    ...directories.filter((directory) => !COMMON_WORKSPACE_DIRECTORY_NAMES.includes(directory.name)),\n"
      + "                ]\n"
      + "                : [...directories];\n"
      + "            // [visual-claude-code-patch] 在工作区根或盘符根目录附带全部可访问盘符，\n"
      + "            // 没有这段，文件夹浏览器只能在家目录的子树里移动。\n"
      + "            const normalizedResolvedPath = path.resolve(resolvedPath);\n"
      + "            const isAtWorkspaceRoot = normalizedResolvedPath === path.resolve(resolvedWorkspaceRoot);\n"
      + "            const isAtDriveRoot = DRIVE_ROOT_PATTERN.test(normalizedResolvedPath);\n"
      + "            if (isAtWorkspaceRoot || isAtDriveRoot) {\n"
      + "                const driveEntries = await listAccessibleDriveRoots(fileSystem);\n"
      + "                const otherDrives = driveEntries.filter(\n"
      + "                    (drive) => path.resolve(drive.path) !== normalizedResolvedPath,\n"
      + "                );\n"
      + "                suggestions.unshift(...otherDrives);\n"
      + "            }\n"
      + "            return { path: resolvedPath, suggestions };",
  ],
];

// 相对安装根目录的路径与各自规则
const rule_targets = [
  { file: 'electron/main.js', rules: electron_rules },
  { file: 'electron/desktopWindow.js', rules: electron_rules },
  { file: 'electron/localServer.js', rules: electron_rules },
  { file: 'electron/cloud.js', rules: electron_rules },
  { file: 'electron/desktopNotifications.js', rules: electron_rules },
  { file: 'electron/serverInstaller.js', rules: electron_rules },
  { file: 'electron/viewHost.js', rules: electron_rules },
  { file: 'electron/launcher/launcher.js', rules: electron_rules },
  { file: 'electron/launcher/index.html', rules: launcher_title_rules },
  { file: 'dist-server/server/modules/system/crash_guard.js', rules: crash_guard_rules },
  { file: 'dist-server/server/shared/utils.js', rules: workspace_validation_rules },
  { file: 'dist-server/server/modules/file-tree/file-tree.service.js', rules: drive_listing_rules },
];

// ---------- 工具函数 ----------

/**
 * 在文本里做精确字符串替换，返回替换后的内容和命中次数。
 */
function replace_text(content, from, to) {
  const parts = content.split(from);
  const count = parts.length - 1;
  if (count === 0) return { content, count: 0 };
  return { content: parts.join(to), count };
}

/**
 * 只读统计一组规则能命中多少处，用来判断是否值得执行补丁。
 */
function count_matches(content, rules) {
  return rules.reduce((sum, [from]) => sum + (content.split(from).length - 1), 0);
}

/**
 * 读取文件，按规则表依次替换。
 * dry_run 为真时只统计不写入。
 */
function apply_rules(absolute_path, rules, summary) {
  let content = fs.readFileSync(absolute_path, 'utf8');
  const results = [];

  for (const [from, to, options] of rules) {
    // 纯插入型规则的锚点在插入后依然存在，重跑会重复插入。
    // 规则可以带 { skip_if_present: 标记 }，标记已在文件里出现就跳过。
    if (options && options.skip_if_present && content.includes(options.skip_if_present)) {
      results.push({ from, to, count: 0, skipped: true });
      continue;
    }

    const result = replace_text(content, from, to);
    content = result.content;
    results.push({ from, to, count: result.count });
  }

  const total = results.reduce((sum, item) => sum + item.count, 0);
  if (total > 0 && !is_dry_run) {
    fs.writeFileSync(absolute_path, content, 'utf8');
  }

  summary.push({ file: absolute_path, total, results });
  return total;
}

/**
 * 前端资源文件名带内容哈希，版本更新后会变，所以按内容特征查找，
 * 不能写死文件名。
 */
function find_frontend_bundle(app_root) {
  const assets_dir = path.join(app_root, 'dist', 'assets');
  if (!fs.existsSync(assets_dir)) return null;

  const files = fs.readdirSync(assets_dir).filter((name) => /^index-.*\.js$/.test(name));
  for (const name of files) {
    const full_path = path.join(assets_dir, name);
    const content = fs.readFileSync(full_path, 'utf8');
    if (content.includes('CloudCLI UI') || content.includes('premultipliedAlpha')) {
      return full_path;
    }
  }
  return null;
}

/**
 * 依次尝试：命令行参数 → 环境变量 → 扫描 %LOCALAPPDATA%\Programs。
 * 安装目录的特征是存在 resources\app\dist-server\server\index.js。
 */
function find_app_dir() {
  const candidates = [];

  if (app_dir_option) candidates.push(app_dir_option);
  if (process.env.VISUAL_CLAUDE_CODE_DIR) candidates.push(process.env.VISUAL_CLAUDE_CODE_DIR);

  const programs_dir = path.join(process.env.LOCALAPPDATA || '', 'Programs');
  if (fs.existsSync(programs_dir)) {
    for (const entry of fs.readdirSync(programs_dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (!/cloudcli|visual.?claude/i.test(entry.name)) continue;
      candidates.push(path.join(programs_dir, entry.name));
    }
  }

  const marker = path.join('resources', 'app', 'dist-server', 'server', 'index.js');
  const valid = candidates.filter((dir) => fs.existsSync(path.join(dir, marker)));

  if (valid.length === 0) {
    throw new Error('找不到安装目录，请用 --app-dir 指定 Visual Claude Code 的安装路径');
  }
  if (valid.length > 1) {
    console.log('发现多个候选安装目录，使用第一个：');
    valid.forEach((dir) => console.log('  ' + dir));
  }
  return valid[0];
}

// ---------- 备份与回滚 ----------

const backup_root = path.join(os.homedir(), '.visual-claude-code-patch');
const manifest_name = 'manifest.json';

/**
 * 备份目录按时间戳命名，manifest 记录每个原始文件的绝对路径，
 * 回滚时照着还原。
 */
function make_backup_dir() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(backup_root, 'backup-' + stamp);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function backup_file(backup_dir, absolute_path, manifest) {
  if (manifest.some((item) => item.original === absolute_path)) return;
  const relative = path.relative(path.parse(absolute_path).root, absolute_path).replace(/[:\\/]+/g, '_');
  const target = path.join(backup_dir, relative);
  fs.copyFileSync(absolute_path, target);
  manifest.push({ original: absolute_path, backup: target });
}

function write_manifest(backup_dir, manifest) {
  fs.writeFileSync(path.join(backup_dir, manifest_name), JSON.stringify(manifest, null, 2), 'utf8');
}

/**
 * 找到最新的备份目录并还原。还原后提示用户重启应用，
 * 因为前端资源有缓存，旧文件不会立即生效。
 */
function revert_latest() {
  if (!fs.existsSync(backup_root)) {
    console.log('没有找到任何备份，无需回滚');
    return;
  }
  const dirs = fs.readdirSync(backup_root)
    .filter((name) => name.startsWith('backup-'))
    .sort();
  if (dirs.length === 0) {
    console.log('没有找到任何备份，无需回滚');
    return;
  }
  const latest = path.join(backup_root, dirs[dirs.length - 1]);
  const manifest_path = path.join(latest, manifest_name);
  if (!fs.existsSync(manifest_path)) {
    console.log('备份目录缺少清单文件：' + latest);
    return;
  }
  const manifest = JSON.parse(fs.readFileSync(manifest_path, 'utf8'));
  console.log('从备份回滚：' + latest);
  for (const item of manifest) {
    if (!fs.existsSync(item.backup)) {
      console.log('  跳过（备份文件已丢失）：' + item.original);
      continue;
    }
    fs.copyFileSync(item.backup, item.original);
    console.log('  已还原：' + item.original);
  }
  console.log('回滚完成。请重启 Visual Claude Code，并在页面里强制刷新一次。');
}

// ---------- 主流程 ----------

function main() {
  if (is_revert) {
    revert_latest();
    return;
  }

  const install_dir = find_app_dir();
  const app_root = path.join(install_dir, 'resources', 'app');
  console.log('安装目录：' + install_dir);
  console.log(is_dry_run ? '模式：只检查，不写文件' : '模式：应用补丁');
  console.log('');

  // 第一步：收集目标。前端文件名带哈希，单独查找后追加。
  const targets = [];
  for (const item of rule_targets) {
    const full_path = path.join(app_root, item.file);
    if (fs.existsSync(full_path)) targets.push({ file: full_path, rules: item.rules });
  }

  const frontend_bundle = find_frontend_bundle(app_root);
  if (frontend_bundle) {
    targets.push({ file: frontend_bundle, rules: frontend_rules });
  } else {
    console.log('警告：没有找到前端资源文件，品牌改名和流体修复都未执行');
  }

  // 第二步：只读预检。没有可改内容就不建备份、不写文件，
  // 避免重复运行产生一堆无用备份。
  const plan = targets.map((item) => {
    const content = fs.readFileSync(item.file, 'utf8');
    return { ...item, count: count_matches(content, item.rules) };
  });

  const planned_total = plan.reduce((sum, item) => sum + item.count, 0);
  if (planned_total === 0) {
    console.log('没有需要修改的内容，可能已经打过补丁。');
    return;
  }

  // 第三步：备份。必须在修改之前完成，保证备份里是原始内容。
  let backup_dir = null;
  if (!is_dry_run) {
    backup_dir = make_backup_dir();
    const manifest = [];
    for (const item of targets) backup_file(backup_dir, item.file, manifest);
    write_manifest(backup_dir, manifest);
  }

  // 第四步：应用规则。
  const summary = [];
  for (const item of plan) apply_rules(item.file, item.rules, summary);

  // 第五步：输出统计。
  let changed_files = 0;
  for (const item of summary) {
    if (item.total === 0) continue;
    changed_files += 1;
    console.log(path.relative(app_root, item.file));
    for (const rule of item.results) {
      if (rule.count > 0) {
        const preview = rule.from.length > 48 ? rule.from.slice(0, 45) + '...' : rule.from;
        console.log(`  ${rule.count} 处  ${JSON.stringify(preview)}`);
      }
    }
  }

  if (changed_files === 0) {
    console.log('没有需要修改的内容，可能已经打过补丁。');
  } else if (!is_dry_run) {
    console.log('');
    console.log('补丁已应用，备份在：' + backup_dir);
    console.log('接下来完全退出 Visual Claude Code 再重新打开。');
    console.log('如果界面文案没变，在页面里强制刷新一次，清掉 Service Worker 缓存。');
  }
}

main();
