#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const stageDir = path.join(rootDir, '.desktop-build', 'desktop-app');

const packageJson = JSON.parse(
  await fs.readFile(path.join(rootDir, 'package.json'), 'utf8'),
);

function getElectronVersion() {
  try {
    return JSON.parse(
      readFileSync(path.join(rootDir, 'node_modules', 'electron', 'package.json'), 'utf8'),
    ).version;
  } catch {
    try {
      return JSON.parse(
        readFileSync(path.join(rootDir, 'package-lock.json'), 'utf8'),
      ).packages['node_modules/electron'].version;
    } catch {
      throw new Error('Could not resolve an exact Electron version for desktop packaging.');
    }
  }
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function copyRequired(relativePath) {
  const from = path.join(rootDir, relativePath);
  const to = path.join(stageDir, relativePath);
  if (!(await pathExists(from))) {
    throw new Error(`Required desktop build input is missing: ${relativePath}`);
  }
  await fs.cp(from, to, { recursive: true });
}

async function copyIfExists(relativePath) {
  const from = path.join(rootDir, relativePath);
  if (!(await pathExists(from))) return false;
  await fs.cp(from, path.join(stageDir, relativePath), { recursive: true });
  return true;
}


/** 递归删除暂存目录里的测试、快照与中间产物，减小安装包体积并保留运行所需资源。 */
async function pruneDirectory(dirPath) {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'tests' || entry.name === '__tests__' || entry.name === '__snapshots__' || entry.name === '.cache') {
        await fs.rm(full, { recursive: true, force: true });
        continue;
      }
      await pruneDirectory(full);
    } else if (
      /\.test\.(js|mjs|cjs|ts)$/.test(entry.name)
      || entry.name.endsWith('.map')
      || entry.name.endsWith('.tsbuildinfo')
      || entry.name.endsWith('.d.ts')
    ) {
      await fs.rm(full, { force: true });
    }
  }
}

async function copyNodeModule(packageName) {
  const parts = packageName.split('/');
  const source = path.join(rootDir, 'node_modules', ...parts);
  if (!(await pathExists(source))) return false;

  const target = path.join(stageDir, 'node_modules', ...parts);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.cp(source, target, { recursive: true });
  return true;
}

function buildDesktopPackageJson(copiedOptionalDependencies) {
  return {
    name: `${packageJson.name}-desktop`,
    version: packageJson.version,
    productName: packageJson.productName,
    // Electron derives its Linux app_id from this, and electron-builder matches
    // StartupWMClass to it so desktop environments can associate running windows.
    desktopName: packageJson.desktopName,
    description: `${packageJson.productName} desktop shell`,
    author: packageJson.author,
    license: packageJson.license,
    // The deb target writes this into the Debian control file and fails the
    // build when it is missing; dmg and nsis do not need it.
    homepage: packageJson.homepage,
    type: 'module',
    main: 'electron/main.js',
    // 本改版把服务端一起装进应用，因此声明完整生产依赖，而不是只有 ws。
    dependencies: packageJson.dependencies,
    optionalDependencies: {
      ...packageJson.optionalDependencies,
      ...copiedOptionalDependencies,
    },
    build: {
      appId: packageJson.build.appId,
      productName: packageJson.build.productName,
      asar: packageJson.build.asar,
      artifactName: packageJson.build.artifactName,
      electronVersion: getElectronVersion(),
      directories: {
        output: '../../release/desktop',
      },
      extraMetadata: {
        main: 'electron/main.js',
      },
      files: [
        'electron/**',
        'public/**',
        'dist/**',
        'dist-server/**',
        'node_modules/**',
        '!dist-server/**/*.map',
        '!dist-server/**/*.test.js',
        '!dist-server/**/tests/**',
        '!dist-server/**/__snapshots__/**',
        '!dist-server/**/*.tsbuildinfo',
        '!node_modules/**/*.map',
        '!node_modules/**/*.test.js',
        '!node_modules/**/tests/**',
        'package.json',
      ],
      // 只保留中文与英文界面语言包，其余 locale 不进入安装包。
      electronLanguages: ['zh-CN', 'en-US'],
      compression: 'maximum',
      protocols: packageJson.build.protocols,
      mac: packageJson.build.mac,
      win: packageJson.build.win,
      nsis: packageJson.build.nsis,
      linux: packageJson.build.linux,
      deb: packageJson.build.deb,
    },
  };
}

await fs.rm(stageDir, { recursive: true, force: true });
await fs.mkdir(stageDir, { recursive: true });

await copyRequired('electron');
await copyRequired('dist');
await copyRequired('public');
// 服务端构建产物：桌面应用启动时直接运行它，而不是去下载上游的服务端包。
await copyRequired('dist-server');
// 排除测试、快照、sourcemap 与编译中间文件（保留迁移脚本、许可证与运行资源）
await pruneDirectory(path.join(stageDir, 'dist-server'));

/**
 * 复制生产依赖。electron-builder 只打包 stage 里已有的 node_modules，
 * 不会替我们执行 npm install；用 npm ls 的解析结果只拷生产包，避开 devDependencies。
 */
async function copyProductionDependencies() {
  const { execFileSync } = await import('node:child_process');
  const listing = execFileSync('npm', ['ls', '--omit=dev', '--parseable', '--all'], {
    cwd: rootDir,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    maxBuffer: 64 * 1024 * 1024,
  });

  /**
   * 前端专用的包只服务于 Vite 构建，产物已经打进 dist；服务端从不 require
   * 它们，复制进安装包只会白白撑大体积。列表由 server 源码的 import 扫描
   * 得出（见 tools/analyze_server_deps.js）。
   */
  const frontend_only_dependencies = new Set([
    // 只启用 Claude 的构建里用不到 Codex 的平台二进制（win32-x64 一个就 480 MB）。
    // codex-cli.ts 用 createRequire 动态解析，包不存在时返回 null，不会影响启动。
    '@openai/codex-win32-x64',
    '@openai/codex-win32-arm64',
    '@openai/codex-linux-x64',
    '@openai/codex-linux-arm64',
    '@openai/codex-darwin-x64',
    '@openai/codex-darwin-arm64',
    // 构建与检查工具，运行时不需要。
    'typescript',
    'tsx',
    'react-doctor',
    '@oxlint/binding-win32-x64-msvc',
    '@oxlint-tsgolint/win32-x64',
    'oxlint-tsgolint',
    'oxlint-plugin-react-doctor',
    'esbuild',
    '@esbuild/win32-x64',
    'lightningcss',
    'lightningcss-win32-x64-msvc',
    // mermaid 的传递依赖，随 mermaid 一起排除。
    '@mermaid-js/parser',
    'cytoscape',
    'cytoscape-fcose',
    '@codemirror/lang-css',
    '@codemirror/lang-html',
    '@codemirror/lang-javascript',
    '@codemirror/lang-json',
    '@codemirror/lang-markdown',
    '@codemirror/lang-python',
    '@codemirror/merge',
    '@codemirror/theme-one-dark',
    '@replit/codemirror-minimap',
    '@tailwindcss/typography',
    '@uiw/react-codemirror',
    '@xterm/addon-clipboard',
    '@xterm/addon-fit',
    '@xterm/addon-web-links',
    '@xterm/addon-webgl',
    '@xterm/xterm',
    'class-variance-authority',
    'clsx',
    'cmdk',
    'dompurify',
    'fuse.js',
    'i18next',
    'jszip',
    'katex',
    'lucide-react',
    'mermaid',
    'react',
    'react-dom',
    'react-dropzone',
    'react-error-boundary',
    'react-i18next',
    'react-markdown',
    'react-router-dom',
    'react-scan',
    'react-syntax-highlighter',
    'rehype-katex',
    'rehype-raw',
    'remark-breaks',
    'remark-gfm',
    'remark-math',
    'tailwind-merge',
  ]);

  function top_level_package(relative_path) {
    const parts = relative_path.split(path.sep);
    return parts[0].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  }

  const dependencyPaths = listing
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(1)
    .filter((entry) => entry.startsWith(path.join(rootDir, 'node_modules')))
    .filter((entry) => {
      const relative_path = path.relative(path.join(rootDir, 'node_modules'), entry);
      return !frontend_only_dependencies.has(top_level_package(relative_path));
    });

  // 先拷浅层目录，再拷嵌套目录，避免父目录覆盖子目录。
  dependencyPaths.sort((left, right) => left.length - right.length);

  for (const source of dependencyPaths) {
    const relativePath = path.relative(rootDir, source);
    const target = path.join(stageDir, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.cp(source, target, { recursive: true });
  }

  console.log(`Copied ${dependencyPaths.length} production dependency directories`);
}

await copyProductionDependencies();

/**
 * node-pty 的 binding.gyp 强制要求 MSVC 的 Spectre 缓解库（MSB8040），
 * 本机没有安装该组件。只在打包副本里去掉这个编译选项：终端功能照常，
 * 代价是少了编译期的一个加固开关。
 */
async function patchNodePtySpectreRequirement() {
  const gypPath = path.join(stageDir, 'node_modules', 'node-pty', 'binding.gyp');
  try {
    const content = await fs.readFile(gypPath, 'utf8');
    const patched = content.replace(
      /\s*'msvs_configuration_attributes':\s*\{\s*'SpectreMitigation':\s*'Spectre'\s*\},?/,
      '',
    );
    if (patched !== content) {
      await fs.writeFile(gypPath, patched, 'utf8');
      console.log('Patched node-pty binding.gyp: removed the Spectre-mitigated library requirement');
    }
  } catch {
    // node-pty 不在依赖里时跳过。
  }
}

await patchNodePtySpectreRequirement();

const copiedRuntimeDependencies = [];
if (await copyNodeModule('ws')) {
  copiedRuntimeDependencies.push('ws');
} else {
  throw new Error('Required desktop dependency is missing from node_modules: ws');
}

const copiedOptionalDependencies = {};
for (const [name, version] of Object.entries(packageJson.optionalDependencies || {})) {
  if (await copyNodeModule(name)) {
    copiedOptionalDependencies[name] = version;
  }
}

for (const name of [
  '@nut-tree-fork/default-clipboard-provider',
  '@nut-tree-fork/libnut',
  '@nut-tree-fork/provider-interfaces',
  '@nut-tree-fork/shared',
  'jimp',
  'node-abort-controller',
  'temp',
]) {
  await copyNodeModule(name);
}

await fs.writeFile(
  path.join(stageDir, 'package.json'),
  `${JSON.stringify(buildDesktopPackageJson(copiedOptionalDependencies), null, 2)}\n`,
  'utf8',
);

console.log(`Prepared thin desktop app at ${path.relative(rootDir, stageDir)}`);
console.log(`Runtime dependencies: ${copiedRuntimeDependencies.join(', ')}`);
if (Object.keys(copiedOptionalDependencies).length) {
  console.log(`Optional dependencies: ${Object.keys(copiedOptionalDependencies).join(', ')}`);
}
