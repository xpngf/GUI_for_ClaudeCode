/**
 * 桌面应用内更新（Windows x64 优先）。
 *
 * 流程：检查 GitHub 最新发布 → 选择当前平台/架构对应的安装包 → 下载到用户目录
 * （带进度与取消）→ 若发布元数据带 sha256 摘要则校验，校验失败或中断保留原版 →
 * 用户确认后退出应用并运行安装包。
 *
 * 页面只通过 preload 暴露的限定操作（查询状态、开始下载、取消、确认安装）控制更新，
 * 不接触任意下载地址或命令。开发包与非正式流程不触发安装。
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

const DEFAULT_REPOSITORY = 'xpngf/GUI_for_ClaudeCode';
const PROGRESS_EMIT_INTERVAL_MS = 200;

/** 比较两个语义化版本（忽略前缀 v）；a > b 返回 1，a < b 返回 -1，相等返回 0。 */
export function compareVersions(a, b) {
  const parse = (value) => {
    const cleaned = String(value || '').replace(/^v/i, '').trim();
    const [core, pre] = cleaned.split('-', 2);
    const parts = core.split('.').map((part) => Number.parseInt(part, 10) || 0);
    while (parts.length < 3) parts.push(0);
    return { parts, prerelease: pre || null };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if (left.parts[i] > right.parts[i]) return 1;
    if (left.parts[i] < right.parts[i]) return -1;
  }
  if (left.prerelease === right.prerelease) return 0;
  if (left.prerelease === null) return 1;
  if (right.prerelease === null) return -1;
  return left.prerelease.localeCompare(right.prerelease);
}

/** 根据平台/架构选择安装包；返回 null 表示该发布不含匹配产物。 */
export function selectReleaseAsset(assets, { platform, arch }) {
  if (!Array.isArray(assets)) return null;
  const platformWord = platform === 'win32' ? 'win' : platform === 'darwin' ? 'mac' : 'linux';
  const archWord = arch === 'arm64' ? 'arm64' : 'x64';
  const extensions = platform === 'win32'
    ? ['.exe']
    : platform === 'darwin'
      ? ['.dmg', '.zip']
      : ['.AppImage', '.deb'];
  for (const extension of extensions) {
    const match = assets.find((asset) => {
      const name = String(asset?.name || '').toLowerCase();
      return name.endsWith(extension.toLowerCase())
        && name.includes(platformWord)
        && name.includes(archWord);
    });
    if (match) return match;
  }
  return null;
}

export class DesktopUpdater {
  constructor({
    currentVersion,
    repository = DEFAULT_REPOSITORY,
    platform = process.platform,
    arch = process.arch,
    updatesDir,
    isPackaged = true,
    onChange = () => {},
    fetchImpl = globalThis.fetch,
    spawnImpl = spawn,
    now = () => Date.now(),
  }) {
    this.currentVersion = currentVersion;
    this.repository = repository;
    this.platform = platform;
    this.arch = arch;
    this.updatesDir = updatesDir;
    this.isPackaged = Boolean(isPackaged);
    this.onChange = onChange;
    this.fetchImpl = fetchImpl;
    this.spawnImpl = spawnImpl;
    this.now = now;
    this.abortController = null;
    this.state = {
      status: this.isPackaged ? 'idle' : 'disabled',
      currentVersion,
      latestVersion: null,
      releaseUrl: null,
      asset: null,
      progress: null,
      downloadedPath: null,
      error: null,
    };
  }

  getState() {
    return { ...this.state };
  }

  setState(patch) {
    this.state = { ...this.state, ...patch };
    try { this.onChange(this.getState()); } catch { /* 监听方异常不影响更新状态机 */ }
  }

  async check() {
    if (!this.isPackaged) {
      this.setState({ status: 'disabled', error: null });
      return this.getState();
    }
    this.setState({ status: 'checking', error: null });
    try {
      const response = await this.fetchImpl(
        `https://api.github.com/repos/${this.repository}/releases/latest`,
        { headers: { 'User-Agent': 'VisualClaudeCode-Desktop', Accept: 'application/vnd.github+json' } },
      );
      if (!response.ok) {
        throw new Error(`检测更新失败（HTTP ${response.status}）`);
      }
      const release = await response.json();
      const latestVersion = String(release.tag_name || release.name || '').replace(/^v/i, '');
      if (!latestVersion) throw new Error('发布信息缺少版本号');
      const comparison = compareVersions(latestVersion, this.currentVersion);
      if (comparison <= 0) {
        this.setState({
          status: 'up_to_date',
          latestVersion,
          releaseUrl: release.html_url ?? null,
          asset: null,
          progress: null,
          error: null,
        });
        return this.getState();
      }
      const asset = selectReleaseAsset(release.assets, { platform: this.platform, arch: this.arch });
      if (!asset) {
        this.setState({
          status: 'error',
          latestVersion,
          releaseUrl: release.html_url ?? null,
          error: `最新版本 v${latestVersion} 未提供当前平台（${this.platform} ${this.arch}）的安装包`,
        });
        return this.getState();
      }
      this.setState({
        status: 'available',
        latestVersion,
        releaseUrl: release.html_url ?? null,
        asset: {
          name: asset.name,
          url: asset.browser_download_url,
          size: asset.size ?? null,
          // GitHub 新版发布产物带 digest: "sha256:..."，用于下载后校验
          digest: typeof asset.digest === 'string' ? asset.digest : null,
        },
        progress: null,
        downloadedPath: null,
        error: null,
      });
    } catch (error) {
      this.setState({ status: 'error', error: error instanceof Error ? error.message : String(error) });
    }
    return this.getState();
  }

  async download() {
    if (!this.isPackaged) return this.getState();
    if (this.state.status === 'downloading') return this.getState();
    if (!this.state.asset) {
      this.setState({ status: 'error', error: '没有可下载的更新包，请先检查更新' });
      return this.getState();
    }
    const asset = this.state.asset;
    await fsp.mkdir(this.updatesDir, { recursive: true });
    const safeName = path.basename(asset.name).replace(/[^\w.\-]/g, '_');
    const finalPath = path.join(this.updatesDir, safeName);
    const partPath = `${finalPath}.part`;
    const controller = new AbortController();
    this.abortController = controller;
    this.setState({ status: 'downloading', error: null, progress: { received: 0, total: asset.size ?? null, percent: 0 } });

    let lastEmit = 0;
    try {
      const response = await this.fetchImpl(asset.url, {
        headers: { 'User-Agent': 'VisualClaudeCode-Desktop' },
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error(`下载更新失败（HTTP ${response.status}）`);
      }
      const total = Number(response.headers?.get?.('content-length')) || asset.size || null;
      const hash = createHash('sha256');
      const output = fs.createWriteStream(partPath);
      let received = 0;
      const nodeStream = Readable.fromWeb(response.body);
      await new Promise((resolve, reject) => {
        nodeStream.on('data', (chunk) => {
          received += chunk.length;
          hash.update(chunk);
          const timestamp = this.now();
          if (timestamp - lastEmit >= PROGRESS_EMIT_INTERVAL_MS) {
            lastEmit = timestamp;
            const percent = total ? Math.round((received / total) * 100) : 0;
            this.setState({ progress: { received, total, percent } });
          }
        });
        nodeStream.on('error', reject);
        output.on('error', reject);
        output.on('finish', resolve);
        nodeStream.pipe(output);
      });

      if (controller.signal.aborted) {
        throw new Error('cancelled');
      }

      const actualDigest = `sha256:${hash.digest('hex')}`;
      if (asset.digest && asset.digest.startsWith('sha256:') && asset.digest !== actualDigest) {
        throw new Error('更新包校验失败（SHA-256 不匹配），已保留当前版本');
      }

      await fsp.rm(finalPath, { force: true });
      await fsp.rename(partPath, finalPath);
      this.setState({
        status: 'downloaded',
        downloadedPath: finalPath,
        progress: { received, total: total ?? received, percent: 100 },
        error: null,
      });
    } catch (error) {
      await fsp.rm(partPath, { force: true }).catch(() => {});
      if (controller.signal.aborted || (error instanceof Error && error.message === 'cancelled')) {
        // 取消：保留可重试状态，继续使用原版
        this.setState({ status: 'available', progress: null, error: null });
      } else {
        this.setState({
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
          progress: null,
        });
      }
    } finally {
      this.abortController = null;
    }
    return this.getState();
  }

  cancelDownload() {
    if (!this.abortController) return false;
    this.abortController.abort();
    return true;
  }

  /** 用户确认后安装：只在已下载且校验通过状态下允许；启动安装包后退出应用。 */
  install() {
    if (!this.isPackaged) return { ok: false, error: '开发模式不会触发正式升级' };
    if (this.state.status !== 'downloaded' || !this.state.downloadedPath) {
      return { ok: false, error: '更新尚未下载完成或校验未通过' };
    }
    if (this.platform !== 'win32') {
      return { ok: false, error: '当前平台请手动打开下载的安装包完成更新' };
    }
    try {
      const child = this.spawnImpl(this.state.downloadedPath, ['/S'], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref?.();
      this.setState({ status: 'installing' });
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setState({ status: 'error', error: message });
      return { ok: false, error: message };
    }
  }
}

export function createDesktopUpdater(options) {
  return new DesktopUpdater(options);
}
