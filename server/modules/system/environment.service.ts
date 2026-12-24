/**
 * 开发环境检测：Git、Node.js、Python、Conda 与 Claude CLI。
 *
 * 只按固定程序白名单与固定版本参数探测，不执行任何用户输入；区分
 * 「未在当前环境找到」「不可执行」「超时」与「应用内置」。结果带缓存，
 * 支持手动刷新，且不进入主窗口阻塞路径。
 */
import { execFile } from 'node:child_process';

const PROBE_TIMEOUT_MS = 3000;
const PROBE_MAX_BUFFER = 64 * 1024;
const CACHE_TTL_MS = 60_000;

export type EnvironmentToolId = 'git' | 'node' | 'python' | 'conda' | 'claude';
export type EnvironmentToolStatus = 'ok' | 'not_found' | 'not_executable' | 'timeout' | 'error';

export type EnvironmentToolResult = {
  id: EnvironmentToolId;
  label: string;
  available: boolean;
  status: EnvironmentToolStatus;
  command: string | null;
  path: string | null;
  version: string | null;
  source: 'bundled' | 'system' | null;
  detail?: string;
};

export type EnvironmentDetectionResult = {
  detectedAt: string;
  platform: NodeJS.Platform;
  tools: EnvironmentToolResult[];
};

type CommandResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
  code: string | null;
  timedOut: boolean;
};

type ProbeSpec = {
  id: EnvironmentToolId;
  label: string;
  candidates: Array<{ command: string; args: string[] }>;
  bundledPath?: string | null;
};

export type EnvironmentServiceDependencies = {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  runCommand?: (command: string, args: string[], timeoutMs: number) => Promise<CommandResult>;
  resolveExecutablePath?: (command: string) => Promise<string | null>;
};

/** 默认执行器：shell=false，固定超时与输出上限。 */
function defaultRunCommand(command: string, args: string[], timeoutMs: number): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(command, args, {
      timeout: timeoutMs,
      maxBuffer: PROBE_MAX_BUFFER,
      windowsHide: true,
      shell: false,
    }, (error, stdout, stderr) => {
      if (!error) {
        resolve({ ok: true, stdout: String(stdout).trim(), stderr: String(stderr).trim(), code: null, timedOut: false });
        return;
      }
      const code = typeof (error as NodeJS.ErrnoException).code === 'string'
        ? String((error as NodeJS.ErrnoException).code)
        : null;
      resolve({
        ok: false,
        stdout: String(stdout ?? '').trim(),
        stderr: String(stderr ?? '').trim(),
        code,
        timedOut: Boolean((error as { killed?: boolean }).killed),
      });
    });
  });
}

async function defaultResolveExecutablePath(command: string, platform: NodeJS.Platform): Promise<string | null> {
  const locator = platform === 'win32' ? 'where' : 'which';
  const result = await defaultRunCommand(locator, [command], PROBE_TIMEOUT_MS);
  if (!result.ok) return null;
  const first = result.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
  return first || null;
}

/** 清理版本输出：去首尾空白，只保留第一行，限制长度。 */
export function normalizeVersionOutput(output: string): string | null {
  const first = output.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
  if (!first) return null;
  return first.slice(0, 200);
}

export function createEnvironmentService(dependencies: EnvironmentServiceDependencies = {}) {
  const platform = dependencies.platform ?? process.platform;
  const env = dependencies.env ?? process.env;
  const now = dependencies.now ?? (() => Date.now());
  const runCommand = dependencies.runCommand ?? defaultRunCommand;
  const resolvePath = dependencies.resolveExecutablePath
    ?? ((command: string) => defaultResolveExecutablePath(command, platform));

  let cache: { at: number; result: EnvironmentDetectionResult } | null = null;

  const buildSpecs = (): ProbeSpec[] => {
    const bundledClaude = env.CLAUDE_GUI_CLAUDE_PATH?.trim() || null;
    const configuredClaude = env.CLAUDE_CLI_PATH?.trim() || null;
    const pythonCandidates = platform === 'win32'
      ? [
        { command: 'py', args: ['-3', '--version'] },
        { command: 'python', args: ['--version'] },
        { command: 'python3', args: ['--version'] },
      ]
      : [
        { command: 'python3', args: ['--version'] },
        { command: 'python', args: ['--version'] },
      ];
    const claudeCandidates = [
      ...(bundledClaude ? [{ command: bundledClaude, args: ['--version'] }] : []),
      ...(configuredClaude ? [{ command: configuredClaude, args: ['--version'] }] : []),
      { command: 'claude', args: ['--version'] },
    ];
    return [
      { id: 'git', label: 'Git', candidates: [{ command: 'git', args: ['--version'] }] },
      { id: 'node', label: 'Node.js', candidates: [{ command: 'node', args: ['--version'] }] },
      { id: 'python', label: 'Python', candidates: pythonCandidates },
      { id: 'conda', label: 'Conda', candidates: [{ command: 'conda', args: ['--version'] }] },
      { id: 'claude', label: 'Claude CLI', candidates: claudeCandidates, bundledPath: bundledClaude },
    ];
  };

  const probeTool = async (spec: ProbeSpec): Promise<EnvironmentToolResult> => {
    let lastStatus: EnvironmentToolStatus = 'not_found';
    let lastDetail: string | undefined;
    for (const candidate of spec.candidates) {
      const result = await runCommand(candidate.command, candidate.args, PROBE_TIMEOUT_MS);
      const output = result.stdout || result.stderr;
      if (result.ok && output) {
        const resolvedPath = candidate.command === spec.bundledPath || candidate.command.includes('\\') || candidate.command.includes('/')
          ? candidate.command
          : await resolvePath(candidate.command);
        return {
          id: spec.id,
          label: spec.label,
          available: true,
          status: 'ok',
          command: candidate.command,
          path: resolvedPath,
          version: normalizeVersionOutput(output),
          source: spec.id === 'claude' && spec.bundledPath && candidate.command === spec.bundledPath ? 'bundled' : 'system',
        };
      }
      if (result.timedOut) {
        lastStatus = 'timeout';
        lastDetail = `探测超时（${PROBE_TIMEOUT_MS}ms）`;
      } else if (result.code === 'EACCES' || result.code === 'EPERM') {
        lastStatus = 'not_executable';
        lastDetail = '找到程序但不可执行';
      } else if (result.code && result.code !== 'ENOENT') {
        lastStatus = 'error';
        lastDetail = result.code;
      } else if (result.ok === false && !result.code) {
        lastStatus = 'error';
      }
    }
    return {
      id: spec.id,
      label: spec.label,
      available: false,
      status: lastStatus,
      command: null,
      path: null,
      version: null,
      source: null,
      ...(lastDetail ? { detail: lastDetail } : {}),
    };
  };

  const detect = async ({ force = false }: { force?: boolean } = {}): Promise<EnvironmentDetectionResult> => {
    if (!force && cache && now() - cache.at < CACHE_TTL_MS) {
      return cache.result;
    }
    const specs = buildSpecs();
    // 逐个探测，避免并发拉起多个子进程影响启动期资源
    const tools: EnvironmentToolResult[] = [];
    for (const spec of specs) {
      tools.push(await probeTool(spec));
    }
    const result: EnvironmentDetectionResult = {
      detectedAt: new Date(now()).toISOString(),
      platform,
      tools,
    };
    cache = { at: now(), result };
    return result;
  };

  return { detect };
}

export const environmentService = createEnvironmentService();
