import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { ServerInstaller } from './serverInstaller.js';

// 改版实例固定用 3002，和原版 cloudcli 的 3001 区分开。
const DEFAULT_PORT = 3002;
const HOST = '127.0.0.1';
const DISPLAY_HOST = 'localhost';
const HEALTH_TIMEOUT_MS = 1000;
const SERVER_START_TIMEOUT_MS = 30000;
const MAX_STARTUP_LOG_LINES = 300;
/** 连续失败的最大重试次数与重试间隔（首版参数）。 */
const MAX_SERVER_RESTARTS = 5;
const SERVER_RESTART_DELAY_MS = 3000;
/** 服务稳定运行 60 秒后重置重启计数。 */
const SERVER_STABLE_RESET_MS = 60000;
const SERVER_MARKER_PATH = path.join(os.homedir(), '.cloudcli', 'local-server.json');
const LOCAL_SERVER_URL_ENV_KEYS = [
  'CLOUDCLI_DESKTOP_LOCAL_SERVER_URL',
  'CLOUDCLI_LOCAL_SERVER_URL',
  'ELECTRON_LOCAL_SERVER_URL',
];
const LOCAL_SERVER_PORT_ENV_KEYS = [
  'CLOUDCLI_DESKTOP_LOCAL_SERVER_PORT',
  'CLOUDCLI_SERVER_PORT',
  'SERVER_PORT',
  'PORT',
];

/** 服务生命周期状态。只有 `running` 才对外报告运行中。 */
const SERVER_STATE = {
  IDLE: 'idle',
  STARTING: 'starting',
  RUNNING: 'running',
  RETRYING: 'retrying',
  FAILED: 'failed',
  STOPPED: 'stopped',
};

function requestJson(url, timeoutMs = HEALTH_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = '';

      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            json: JSON.parse(body),
          });
        } catch {
          resolve({ ok: false, json: null });
        }
      });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, json: null });
    });
    req.on('error', () => resolve({ ok: false, json: null }));
  });
}

async function isCloudCliServer(baseUrl) {
  const response = await requestJson(`${baseUrl}/health`);
  return response.ok
    && response.json?.status === 'ok'
    && typeof response.json?.installMode === 'string';
}

function isPortAvailable(port, host = HOST) {
  return new Promise((resolve) => {
    const server = net.createServer();

    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();

    server.once('error', reject);
    server.once('listening', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : DEFAULT_PORT;
      server.close(() => resolve(port));
    });
    server.listen(0, HOST);
  });
}

async function chooseServerPort(host, probePort = isPortAvailable, allocatePort = getFreePort) {
  if (await probePort(DEFAULT_PORT, host)) {
    return DEFAULT_PORT;
  }

  return allocatePort();
}

function getDesktopPath() {
  const currentPath = process.env.PATH || '';
  const commonPaths = process.platform === 'win32'
    ? []
    : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];

  return [...commonPaths, currentPath].filter(Boolean).join(path.delimiter);
}

/**
 * 应用内置的 Claude Code CLI：随 @anthropic-ai/claude-agent-sdk 的平台包一起
 * 安装在 node_modules 里。打包后指向 resources/app/node_modules 下的副本，
 * 这样没装过 Claude Code 的机器也能直接用终端和对话。
 */
function resolveBundledClaudeCli(appRoot) {
  const platform_package = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`;
  const package_root = path.join(appRoot, 'node_modules', ...platform_package.split('/'));
  const binary_name = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const candidate = path.join(package_root, binary_name);
  try {
    return existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function getNodeRuntime(usePackagedElectronRuntime) {
  if (process.env.ELECTRON_NODE_PATH) {
    return { command: process.env.ELECTRON_NODE_PATH, env: {}, label: 'ELECTRON_NODE_PATH' };
  }

  if (usePackagedElectronRuntime && process.versions.electron) {
    return {
      command: process.execPath,
      env: { ELECTRON_RUN_AS_NODE: '1' },
      label: `Electron ${process.versions.electron} Node ${process.versions.node}`,
    };
  }

  if (process.env.npm_node_execpath) {
    return { command: process.env.npm_node_execpath, env: {}, label: 'npm_node_execpath' };
  }

  return { command: 'node', env: {}, label: 'PATH node' };
}

function stripTrailingSlash(value) {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}

function addCandidateUrl(urls, rawUrl) {
  if (!rawUrl) return;
  try {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
    parsed.hash = '';
    parsed.search = '';
    const normalized = stripTrailingSlash(parsed.toString());
    if (!urls.includes(normalized)) urls.push(normalized);
  } catch {
    // Ignore invalid user-provided discovery values.
  }
}

function addCandidatePort(urls, rawPort) {
  const port = Number.parseInt(String(rawPort || ''), 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return;
  addCandidateUrl(urls, `http://${HOST}:${port}`);
}

function getPortFromUrl(baseUrl) {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.port) return Number.parseInt(parsed.port, 10);
    return parsed.protocol === 'https:' ? 443 : 80;
  } catch {
    return null;
  }
}

function getDisplayUrl(baseUrl) {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.hostname === HOST) {
      parsed.hostname = DISPLAY_HOST;
    }
    return stripTrailingSlash(parsed.toString());
  } catch {
    return baseUrl;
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

async function readServerBundleConfig(appRoot) {
  try {
    const raw = await fs.readFile(path.join(appRoot, 'electron', 'server-bundle-config.json'), 'utf8');
    const config = JSON.parse(raw);
    return {
      releaseTag: typeof config.releaseTag === 'string' && config.releaseTag.trim()
        ? config.releaseTag.trim()
        : '',
    };
  } catch {
    return { releaseTag: '' };
  }
}

function getServerCwd(appRoot, serverEntry) {
  const normalizedEntry = path.resolve(serverEntry);
  const bundledEntry = path.resolve(appRoot, 'dist-server', 'server', 'index.js');
  if (normalizedEntry === bundledEntry) {
    return appRoot;
  }

  // Installed server entries are laid out as <root>/dist-server/server/index.js.
  return path.resolve(path.dirname(normalizedEntry), '..', '..');
}

async function readServerMarkerUrl() {
  try {
    const raw = await fs.readFile(SERVER_MARKER_PATH, 'utf8');
    const marker = JSON.parse(raw);
    return marker.url || (marker.port ? `http://${marker.host || HOST}:${marker.port}` : null);
  } catch {
    return null;
  }
}

async function getExistingServerCandidateUrls(defaultUrl) {
  const urls = [];

  for (const key of LOCAL_SERVER_URL_ENV_KEYS) {
    addCandidateUrl(urls, process.env[key]);
  }

  addCandidateUrl(urls, await readServerMarkerUrl());

  for (const key of LOCAL_SERVER_PORT_ENV_KEYS) {
    addCandidatePort(urls, process.env[key]);
  }

  addCandidateUrl(urls, defaultUrl);
  return urls;
}

/**
 * 对诊断文本脱敏：隐藏常见凭据、用户目录与会话内容片段。
 * 导出前调用，日志中不应出现真实密钥或私人目录。
 */
export function redactDiagnosticText(text, { homeDir = os.homedir() } = {}) {
  let output = String(text ?? '');
  if (homeDir) {
    // 同时处理原始路径、JSON 转义后的双反斜杠形式以及正斜杠形式
    const variants = new Set([
      homeDir,
      homeDir.replace(/\\/g, '\\\\'),
      homeDir.replace(/\\/g, '/'),
    ]);
    for (const variant of variants) {
      const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      output = output.replace(new RegExp(escaped, 'gi'), '<USER_HOME>');
    }
  }
  // 常见密钥形态：sk-...、Bearer ...、key=value 里的 token/secret/password
  output = output
    .replace(/\b(sk-[A-Za-z0-9_-]{6,})\b/g, '<REDACTED_KEY>')
    .replace(/(bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1<REDACTED_TOKEN>')
    .replace(/((?:api[_-]?key|token|secret|password|authorization)\s*[=:]\s*)(["']?)[^\s"',;}]+\2/gi, '$1$2<REDACTED>$2')
    .replace(/(ANTHROPIC_AUTH_TOKEN[=:]\s*)\S+/gi, '$1<REDACTED>')
    .replace(/(ANTHROPIC_API_KEY[=:]\s*)\S+/gi, '$1<REDACTED>');
  return output;
}

export class LocalServerController {
  constructor({
    appRoot,
    settingsPath,
    isPackaged = false,
    appVersion,
    onChange,
    // 可注入依赖：便于在 electron/tests 中用假进程、假探活与假时钟驱动状态机
    spawnProcess = spawn,
    probeServer = isCloudCliServer,
    probePort = isPortAvailable,
    allocatePort = getFreePort,
    now = () => Date.now(),
    scheduleTimer = (callback, ms) => setTimeout(callback, ms),
    cancelTimer = (timer) => clearTimeout(timer),
    serverStartTimeoutMs = SERVER_START_TIMEOUT_MS,
  }) {
    this.appRoot = appRoot;
    this.settingsPath = settingsPath;
    this.isPackaged = isPackaged;
    this.appVersion = appVersion;
    this.onChange = onChange;
    this.spawnProcess = spawnProcess;
    this.probeServer = probeServer;
    this.probePort = probePort;
    this.allocatePort = allocatePort;
    this.now = now;
    this.scheduleTimer = scheduleTimer;
    this.cancelTimer = cancelTimer;
    this.serverStartTimeoutMs = serverStartTimeoutMs;

    this.localServerUrl = null;
    this.localServerStartPromise = null;
    this.localServerPort = null;
    this.ownedServerProcess = null;
    // 服务生命周期跟随桌面应用：应用启动时拉起，应用退出时结束；
    // 应用运行期间服务意外退出则自动重启，最多连续 5 次。
    this.serverEntry = null;
    this.serverRestartTimer = null;
    this.serverRestartAttempts = 0;
    this.isShuttingDown = false;
    // 状态机：只有探活通过才进入 RUNNING；失败时先清理旧地址再决定是否重试
    this.serverState = SERVER_STATE.IDLE;
    this.lastError = null;
    this.lastHealthCheckAt = null;
    // 每次启动拥有一个代号；过期的进程事件不能影响新的进程
    this.serverGeneration = 0;
    // 外部已有进程与应用自己启动的进程分开记录
    this.externalServerUrl = null;
    this.startupLogs = [];
    this.desktopSettings = {
      keepLocalServerRunning: false,
      exposeLocalServerOnNetwork: false,
      themeMode: 'system',
    };
  }

  getSettings() {
    return this.desktopSettings;
  }

  getLocalServerUrl() {
    // 只有运行中才对外提供地址，避免失败后仍返回旧地址被误认为在线
    return this.serverState === SERVER_STATE.RUNNING ? this.localServerUrl : null;
  }

  getHealthCheckUrl() {
    if (!this.localServerPort) return this.localServerUrl;
    return `http://${HOST}:${this.localServerPort}`;
  }

  getServerStatus() {
    return {
      state: this.serverState,
      port: this.localServerPort,
      url: this.localServerUrl,
      retryCount: this.serverRestartAttempts,
      maxRetries: MAX_SERVER_RESTARTS,
      lastError: this.lastError,
      lastHealthCheckAt: this.lastHealthCheckAt,
      owned: Boolean(this.ownedServerProcess),
      external: Boolean(this.externalServerUrl),
      version: this.appVersion ?? null,
    };
  }

  /** 面向诊断中心的状态汇总，不包含凭据；日志导出需再经 redactDiagnosticText 处理。 */
  getDiagnostics() {
    return {
      appVersion: this.appVersion ?? null,
      server: this.getServerStatus(),
      startupLogs: this.getStartupLogs(),
    };
  }

  getDiagnosticsText() {
    return redactDiagnosticText(JSON.stringify(this.getDiagnostics(), null, 2));
  }

  appendStartupLog(line) {
    const text = String(line || '').trimEnd();
    if (!text) return;
    const timestamp = new Date(this.now()).toLocaleTimeString();
    this.startupLogs.push(`[${timestamp}] ${text}`);
    if (this.startupLogs.length > MAX_STARTUP_LOG_LINES) {
      this.startupLogs.splice(0, this.startupLogs.length - MAX_STARTUP_LOG_LINES);
    }
    this.onChange?.();
  }

  getStartupLogs() {
    return [...this.startupLogs];
  }

  getPendingTarget() {
    return {
      kind: 'local',
      name: 'Local Server',
      url: this.localServerUrl || `http://${DISPLAY_HOST}:${this.localServerPort || DEFAULT_PORT}`,
    };
  }

  getLanAddress() {
    const interfaces = os.networkInterfaces();
    for (const entries of Object.values(interfaces)) {
      for (const entry of entries || []) {
        if (entry.family === 'IPv4' && !entry.internal) {
          return entry.address;
        }
      }
    }
    return null;
  }

  /** 正式包只监听回环地址，忽略旧的局域网暴露配置，避免升级后继续暴露。 */
  isNetworkExposureAllowed() {
    return !this.isPackaged && this.desktopSettings.exposeLocalServerOnNetwork;
  }

  getShareableWebUrl() {
    if (!this.getLocalServerUrl() || !this.localServerPort) return null;
    if (this.isNetworkExposureAllowed()) {
      const lanAddress = this.getLanAddress();
      if (lanAddress) {
        return `http://${lanAddress}:${this.localServerPort}`;
      }
    }
    return this.getLocalServerUrl();
  }

  getServerBindHost() {
    return this.isNetworkExposureAllowed() ? '0.0.0.0' : HOST;
  }

  async loadDesktopSettings() {
    try {
      const raw = await fs.readFile(this.settingsPath, 'utf8');
      const stored = JSON.parse(raw);
      this.desktopSettings = {
        keepLocalServerRunning: Boolean(stored.keepLocalServerRunning),
        // 正式包忽略旧配置里的局域网暴露开关
        exposeLocalServerOnNetwork: this.isPackaged ? false : Boolean(stored.exposeLocalServerOnNetwork),
        themeMode: stored.themeMode === 'light' || stored.themeMode === 'dark' ? stored.themeMode : 'system',
      };
    } catch {
      this.desktopSettings = {
        keepLocalServerRunning: false,
        exposeLocalServerOnNetwork: false,
        themeMode: 'system',
      };
    }
  }

  async saveDesktopSettings(nextSettings = this.desktopSettings) {
    this.desktopSettings = {
      keepLocalServerRunning: Boolean(nextSettings.keepLocalServerRunning),
      exposeLocalServerOnNetwork: this.isPackaged ? false : Boolean(nextSettings.exposeLocalServerOnNetwork),
      themeMode: nextSettings.themeMode === 'light' || nextSettings.themeMode === 'dark' ? nextSettings.themeMode : 'system',
    };
    await fs.mkdir(path.dirname(this.settingsPath), { recursive: true });
    await fs.writeFile(this.settingsPath, JSON.stringify(this.desktopSettings, null, 2), 'utf8');
    this.onChange?.();
  }

  async updateDesktopSetting(key, value) {
    if (!Object.prototype.hasOwnProperty.call(this.desktopSettings, key)) {
      throw new Error(`Unknown desktop setting: ${key}`);
    }

    const wasExposeSetting = key === 'exposeLocalServerOnNetwork';
    const wasLocalRunning = Boolean(this.getLocalServerUrl());
    const nextValue = key === 'themeMode' ? value : Boolean(value);
    await this.saveDesktopSettings({ ...this.desktopSettings, [key]: nextValue });

    return {
      desktopSettings: this.desktopSettings,
      requiresRestartNotice: wasExposeSetting && wasLocalRunning,
    };
  }

  /** Resolves the local server entry, installing the matching runtime if needed. */
  async resolveServerEntry() {
    if (process.env.ELECTRON_SERVER_ENTRY) {
      return process.env.ELECTRON_SERVER_ENTRY;
    }

    const bundledEntry = path.join(this.appRoot, 'dist-server', 'server', 'index.js');
    if (process.env.CLOUDCLI_USE_INSTALLED_SERVER !== '1' && await pathExists(bundledEntry)) {
      return bundledEntry;
    }

    if (!this.appVersion) {
      throw new Error('Cannot install local server: app version is unknown.');
    }
    const bundleConfig = await readServerBundleConfig(this.appRoot);
    const installer = new ServerInstaller({
      version: this.appVersion,
      bundleReleaseTag: bundleConfig.releaseTag,
      onLog: (line) => this.appendStartupLog(line),
    });
    return installer.ensureInstalled();
  }

  startBundledServer(port, serverEntry, { isRestart = false } = {}) {
    const bindHost = this.getServerBindHost();
    const runtime = getNodeRuntime(this.isPackaged);
    const serverCwd = getServerCwd(this.appRoot, serverEntry);

    // 记住启动参数，服务意外退出时用同样的端口与入口重新拉起。
    this.serverEntry = serverEntry;
    if (!isRestart) {
      this.serverRestartAttempts = 0;
    }

    // 新的代号：上一代进程迟到的事件不能影响这一代的状态
    const generation = ++this.serverGeneration;
    this.serverState = SERVER_STATE.STARTING;
    this.lastError = null;
    this.localServerUrl = null;

    const command = `${runtime.command} ${serverEntry}`;
    this.appendStartupLog(`$ ${command}`);
    this.appendStartupLog(`runtime: ${runtime.label}`);
    this.appendStartupLog(`cwd: ${serverCwd}`);
    this.appendStartupLog(`HOST=${bindHost} SERVER_PORT=${port}`);

    const bundled_claude = resolveBundledClaudeCli(this.appRoot);

    const child = this.spawnProcess(runtime.command, [serverEntry], {
      cwd: serverCwd,
      detached: true,
      env: {
        ...process.env,
        ...runtime.env,
        HOST: bindHost,
        SERVER_PORT: String(port),
        PATH: getDesktopPath(),
        // 服务端用它构造终端里的 claude 命令，优先于系统 PATH 上的安装。
        ...(bundled_claude ? { CLAUDE_GUI_CLAUDE_PATH: bundled_claude } : {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.ownedServerProcess = child;

    // 同一代进程的 error 与 exit 只处理一次
    let finalized = false;
    const finalize = (reason, { logLine } = {}) => {
      if (finalized) return;
      if (generation !== this.serverGeneration) return;
      if (this.ownedServerProcess !== child) return;
      finalized = true;
      if (logLine) this.appendStartupLog(logLine);
      this.ownedServerProcess = null;
      this.localServerUrl = null;
      this.lastHealthCheckAt = new Date(this.now()).toISOString();
      this.lastError = reason;
      if (this.isShuttingDown) {
        this.serverState = SERVER_STATE.STOPPED;
        return;
      }
      this.serverState = SERVER_STATE.RETRYING;
      this.scheduleServerRestart(generation);
    };

    child.once('error', (error) => {
      finalize(error?.message || String(error), {
        logLine: `failed to start process: ${error?.message || error}`,
      });
    });

    child.stdout?.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        this.appendStartupLog(line);
      }
    });

    child.stderr?.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        this.appendStartupLog(`stderr: ${line}`);
      }
    });

    child.once('exit', (code, signal) => {
      const reason = `process exited with code ${code ?? 'null'} and signal ${signal ?? 'null'}`;
      finalize(reason, {
        logLine: `process exited with code ${code ?? 'null'} and signal ${signal ?? 'null'}`,
      });
    });

    // 服务连续稳定运行一分钟，重置重启次数，避免偶发崩溃耗尽重启额度。
    const resetTimer = this.scheduleTimer(() => {
      if (generation === this.serverGeneration && this.ownedServerProcess === child && !this.isShuttingDown) {
        this.serverRestartAttempts = 0;
      }
    }, SERVER_STABLE_RESET_MS);
    resetTimer?.unref?.();
  }

  /**
   * 应用仍在运行时，服务意外退出就重新拉起。
   * 连续失败超过 5 次就停手并把原因写进启动日志，避免无限重启。
   */
  scheduleServerRestart(generation = this.serverGeneration) {
    if (this.isShuttingDown) return;
    if (!this.localServerPort || !this.serverEntry) return;
    if (this.serverRestartAttempts >= MAX_SERVER_RESTARTS) {
      this.serverState = SERVER_STATE.FAILED;
      this.localServerUrl = null;
      this.lastError = this.lastError || 'server exited repeatedly; giving up after 5 restart attempts';
      this.appendStartupLog('server exited again; giving up after 5 restart attempts');
      return;
    }

    this.serverRestartAttempts += 1;
    const attempt = this.serverRestartAttempts;
    this.serverState = SERVER_STATE.RETRYING;
    this.appendStartupLog(`restarting server in ${SERVER_RESTART_DELAY_MS / 1000}s (attempt ${attempt}/${MAX_SERVER_RESTARTS})`);

    if (this.serverRestartTimer) {
      this.cancelTimer(this.serverRestartTimer);
    }
    this.serverRestartTimer = this.scheduleTimer(() => {
      this.serverRestartTimer = null;
      if (this.isShuttingDown) return;
      if (generation !== this.serverGeneration) return;
      const port = this.localServerPort;
      const entry = this.serverEntry;
      const expectedGeneration = this.serverGeneration + 1;
      this.startBundledServer(port, entry, { isRestart: true });
      // 重启后重新探活，健康确认通过才算运行中
      const displayUrl = `http://${DISPLAY_HOST}:${port}`;
      const serverUrl = `http://${HOST}:${port}`;
      void this.waitForServer(serverUrl, this.serverStartTimeoutMs).then((ready) => {
        if (expectedGeneration !== this.serverGeneration) return; // 已被更新的重启取代
        if (ready && !this.isShuttingDown) {
          this.localServerUrl = displayUrl;
          this.serverState = SERVER_STATE.RUNNING;
          this.lastError = null;
          this.lastHealthCheckAt = new Date(this.now()).toISOString();
          this.appendStartupLog(`Local Server restarted at ${displayUrl}`);
          this.onChange?.();
        }
      });
    }, SERVER_RESTART_DELAY_MS);
    this.serverRestartTimer?.unref?.();
  }

  async waitForServer(baseUrl, timeoutMs) {
    const startedAt = this.now();

    while (this.now() - startedAt < timeoutMs) {
      if (await this.probeServer(baseUrl)) {
        return true;
      }
      await new Promise((resolve) => this.scheduleTimer(resolve, 300));
    }

    return false;
  }

  /** 主动探活一次；离线时清理旧地址并返回 false。 */
  async refreshHealth() {
    const baseUrl = this.getHealthCheckUrl() || this.getLocalServerUrl();
    this.lastHealthCheckAt = new Date(this.now()).toISOString();
    if (!baseUrl) {
      if (this.serverState === SERVER_STATE.RUNNING) {
        this.serverState = SERVER_STATE.FAILED;
        this.localServerUrl = null;
      }
      return false;
    }
    const healthy = await this.probeServer(baseUrl);
    if (!healthy) {
      this.serverState = this.ownedServerProcess ? SERVER_STATE.RETRYING : SERVER_STATE.FAILED;
      this.localServerUrl = null;
      this.lastError = this.lastError || 'health check failed';
      this.onChange?.();
      return false;
    }
    if (this.serverState !== SERVER_STATE.RUNNING) {
      this.serverState = SERVER_STATE.RUNNING;
      this.localServerUrl = this.localServerUrl || getDisplayUrl(baseUrl);
      this.lastError = null;
      this.onChange?.();
    }
    return true;
  }

  async resolveLocalServerUrl() {
    const defaultUrl = `http://${HOST}:${DEFAULT_PORT}`;
    const defaultDisplayUrl = `http://${DISPLAY_HOST}:${DEFAULT_PORT}`;
    const devUrl = process.env.ELECTRON_DEV_URL;
    const forceOwnServer = process.env.ELECTRON_FORCE_OWN_SERVER === '1';

    if (devUrl) {
      const ready = await this.waitForServer(defaultUrl, this.serverStartTimeoutMs);
      if (!ready) {
        throw new Error(`Development backend did not become ready at ${defaultDisplayUrl}`);
      }
      this.localServerPort = DEFAULT_PORT;
      this.externalServerUrl = defaultUrl;
      this.localServerUrl = devUrl;
      this.serverState = SERVER_STATE.RUNNING;
      return devUrl;
    }

    if (!forceOwnServer) {
      const candidateUrls = await getExistingServerCandidateUrls(defaultUrl);
      for (const candidateUrl of candidateUrls) {
        if (await this.probeServer(candidateUrl)) {
          const displayUrl = getDisplayUrl(candidateUrl);
          this.localServerPort = getPortFromUrl(candidateUrl);
          this.externalServerUrl = candidateUrl;
          this.localServerUrl = displayUrl;
          this.serverState = SERVER_STATE.RUNNING;
          this.lastError = null;
          this.lastHealthCheckAt = new Date(this.now()).toISOString();
          this.appendStartupLog(`Using existing Local Server at ${displayUrl}`);
          return displayUrl;
        }
      }
    }

    const serverEntry = await this.resolveServerEntry();

    const port = await chooseServerPort(this.getServerBindHost(), this.probePort, this.allocatePort);
    const serverUrl = `http://${HOST}:${port}`;
    const displayUrl = `http://${DISPLAY_HOST}:${port}`;
    this.localServerPort = port;
    this.startBundledServer(port, serverEntry);

    const ready = await this.waitForServer(serverUrl, this.serverStartTimeoutMs);
    if (!ready) {
      const recentLogs = this.getStartupLogs().slice(-20).join('\n');
      await this.terminateOwnedServer();
      this.localServerUrl = null;
      this.localServerPort = null;
      this.serverState = SERVER_STATE.FAILED;
      this.lastError = `Bundled backend did not become ready at ${displayUrl}`;
      this.lastHealthCheckAt = new Date(this.now()).toISOString();
      throw new Error([
        `Bundled backend did not become ready at ${displayUrl}.`,
        recentLogs ? `Recent startup output:\n${recentLogs}` : 'No startup output was captured.',
      ].join('\n\n'));
    }

    this.appendStartupLog(`Local Server ready at ${displayUrl}`);
    this.localServerUrl = displayUrl;
    this.serverState = SERVER_STATE.RUNNING;
    this.lastError = null;
    this.lastHealthCheckAt = new Date(this.now()).toISOString();
    return displayUrl;
  }

  async ensureLocalServer() {
    if (this.serverState === SERVER_STATE.RUNNING && this.localServerUrl) return this.localServerUrl;
    // Concurrent callers must share the same startup attempt and backend process.
    if (!this.localServerStartPromise) {
      this.localServerStartPromise = this.resolveLocalServerUrl()
        .then((url) => {
          this.localServerUrl = url;
          this.serverState = SERVER_STATE.RUNNING;
          return url;
        })
        .catch((error) => {
          this.localServerUrl = null;
          this.serverState = SERVER_STATE.FAILED;
          this.lastError = error?.message || String(error);
          this.lastHealthCheckAt = new Date(this.now()).toISOString();
          this.onChange?.();
          throw error;
        })
        .finally(() => { this.localServerStartPromise = null; });
    }
    return this.localServerStartPromise;
  }

  /** 手动重试：取消旧的待执行定时器、重置计数并重新启动。 */
  async retryLocalServer() {
    this.cancelPendingRestart();
    this.isShuttingDown = false;
    this.serverRestartAttempts = 0;
    this.lastError = null;
    this.localServerUrl = null;
    this.serverState = SERVER_STATE.IDLE;
    await this.terminateOwnedServer();
    this.localServerPort = null;
    this.localServerStartPromise = null;
    return this.ensureLocalServer();
  }

  cancelPendingRestart() {
    if (this.serverRestartTimer) {
      this.cancelTimer(this.serverRestartTimer);
      this.serverRestartTimer = null;
    }
  }

  async getResolvedTarget() {
    await this.ensureLocalServer();
    return {
      kind: 'local',
      name: 'Local Server',
      url: this.localServerUrl,
    };
  }

  async loadLocalTarget() {
    return {
      pendingTarget: this.getPendingTarget(),
      target: await this.getResolvedTarget(),
    };
  }

  hasOwnedServer() {
    return Boolean(this.ownedServerProcess);
  }

  detachOwnedServer() {
    this.isShuttingDown = true;
    this.cancelPendingRestart();
    if (!this.ownedServerProcess) return;
    this.ownedServerProcess.unref();
    this.ownedServerProcess = null;
  }

  /** 终止自己启动的子进程，不改变「主动退出」标记，供启动失败清理使用。 */
  async terminateOwnedServer() {
    this.cancelPendingRestart();
    if (!this.ownedServerProcess) return;

    const child = this.ownedServerProcess;
    this.ownedServerProcess = null;
    // 标记这一代结束，旧进程的 exit 不再触发重试
    this.serverGeneration += 1;
    child.kill('SIGTERM');

    await new Promise((resolve) => {
      const timeout = this.scheduleTimer(resolve, 3000);
      child.once('exit', () => {
        this.cancelTimer(timeout);
        resolve();
      });
    });
  }

  async shutdownOwnedServer() {
    this.isShuttingDown = true;
    this.cancelPendingRestart();
    this.serverState = SERVER_STATE.STOPPED;
    this.localServerUrl = null;
    await this.terminateOwnedServer();
  }
}

export { DEFAULT_PORT, HOST, MAX_SERVER_RESTARTS, SERVER_RESTART_DELAY_MS, SERVER_STATE };
