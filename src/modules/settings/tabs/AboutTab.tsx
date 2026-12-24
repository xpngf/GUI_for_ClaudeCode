import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, MessageSquare, RefreshCw, Star, Stethoscope } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { api } from '@/shared/api';
import { CLOUDCLI_WORDMARK_FONT_FAMILY } from '@/shared/constants';
import { PROJECT_README_URL, PROJECT_REPO_NAME, PROJECT_REPO_OWNER, PROJECT_REPO_URL } from '@/shared/projectLinks';
import { useVersionCheck } from '@/shared/hooks/useVersionCheck';

const GITHUB_REPO_URL = PROJECT_REPO_URL;
const DOCS_URL = PROJECT_README_URL;

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

type EnvTool = {
  id: string;
  label: string;
  available: boolean;
  status: string;
  command: string | null;
  path: string | null;
  version: string | null;
  source: string | null;
  detail?: string;
};

type DesktopBridge = {
  getLocalStatus?: () => Promise<Record<string, unknown>>;
  refreshLocalHealth?: () => Promise<unknown>;
  retryLocalServer?: () => Promise<unknown>;
  copyDiagnostics?: () => Promise<unknown>;
  getDiagnostics?: () => Promise<string>;
  updaterGetState?: () => Promise<UpdaterState | null>;
  updaterCheck?: () => Promise<UpdaterState | null>;
  updaterDownload?: () => Promise<UpdaterState | null>;
  updaterCancel?: () => Promise<{ cancelled: boolean }>;
  updaterInstall?: () => Promise<{ ok: boolean; error?: string }>;
};

type UpdaterState = {
  status: string;
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  asset: { name: string; size: number | null } | null;
  progress: { received: number; total: number | null; percent: number } | null;
  downloadedPath: string | null;
  error: string | null;
};

const getDesktopBridge = (): DesktopBridge | null => {
  const bridge = (window as unknown as { claudeGuiDesktop?: DesktopBridge }).claudeGuiDesktop;
  return bridge && typeof bridge === 'object' ? bridge : null;
};

const status_text = (status: string, available: boolean): string => {
  if (available) return '可用';
  switch (status) {
    case 'not_found': return '未在当前环境找到';
    case 'not_executable': return '不可执行';
    case 'timeout': return '探测超时';
    default: return '探测失败';
  }
};

/** 开发环境检测面板：Git、Node.js、Python、Conda 与 Claude CLI。 */
function EnvironmentSection() {
  const [tools, setTools] = useState<EnvTool[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, set_error] = useState<string | null>(null);
  const [detected_at, set_detected_at] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    set_error(null);
    try {
      const response = await api.system.environment(refresh);
      const body = (await response.json()) as {
        success?: boolean;
        data?: { tools?: EnvTool[]; detectedAt?: string };
      };
      if (!response.ok || !body.success || !body.data) {
        throw new Error(`HTTP ${response.status}`);
      }
      setTools(body.data.tools ?? []);
      set_detected_at(body.data.detectedAt ?? null);
    } catch (load_error) {
      set_error(load_error instanceof Error ? load_error.message : '检测失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Stethoscope className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold text-foreground">开发环境检测</h3>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          重新检测
        </button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        缺失的可选工具不影响进入会话；不修改任何系统环境变量。
      </p>
      {error && <p className="mt-2 text-xs text-destructive">检测失败：{error}</p>}
      <ul className="mt-3 divide-y divide-border/60 text-sm">
        {tools.map((tool) => (
          <li key={tool.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className={tool.available ? 'font-medium text-foreground' : 'font-medium text-muted-foreground'}>
                {tool.label}
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] ${
                tool.available ? 'bg-green-500/10 text-green-600 dark:text-green-400' : 'bg-muted text-muted-foreground'
              }`}>
                {status_text(tool.status, tool.available)}
              </span>
              {tool.source === 'bundled' && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">应用内置</span>
              )}
            </div>
            <div className="min-w-0 text-right text-xs text-muted-foreground">
              <div>{tool.version ?? tool.detail ?? '—'}</div>
              {tool.path && <div className="truncate font-mono text-[10px]" title={tool.path}>{tool.path}</div>}
            </div>
          </li>
        ))}
      </ul>
      {detected_at && (
        <p className="mt-2 text-[11px] text-muted-foreground">
          检测时间：{new Date(detected_at).toLocaleString()}
        </p>
      )}
    </section>
  );
}

/** 桌面服务诊断中心：服务状态、端口、重试计数、最后错误、脱敏导出与手动重试。 */
function DiagnosticsSection() {
  const [status, set_status] = useState<Record<string, unknown> | null>(null);
  const [diagnostics, set_diagnostics] = useState<string | null>(null);
  const [busy, set_busy] = useState(false);
  const bridge = getDesktopBridge();

  const refresh = useCallback(async () => {
    if (!bridge?.getLocalStatus) return;
    set_busy(true);
    try {
      const [next_status, text] = await Promise.all([
        bridge.getLocalStatus(),
        bridge.getDiagnostics ? bridge.getDiagnostics() : Promise.resolve(null),
      ]);
      set_status(next_status as Record<string, unknown>);
      if (typeof text === 'string') set_diagnostics(text);
    } finally {
      set_busy(false);
    }
  }, [bridge]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!bridge) {
    return (
      <section className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
        服务诊断中心仅在桌面应用中可用；浏览器预览模式下请查看终端启动日志。
      </section>
    );
  }

  const state = String(status?.state ?? 'unknown');
  const retry_count = Number(status?.retryCount ?? 0);
  const max_retries = Number(status?.maxRetries ?? 5);

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">服务诊断中心</h3>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={busy}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            刷新状态
          </button>
          <button
            type="button"
            onClick={() => void bridge.retryLocalServer?.().then(() => refresh())}
            className="rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            重试启动
          </button>
          <button
            type="button"
            onClick={() => void bridge.copyDiagnostics?.()}
            className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            复制诊断（已脱敏）
          </button>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
        <div className="rounded-lg bg-muted/50 p-2.5">
          <div className="text-muted-foreground">服务状态</div>
          <div className="mt-0.5 font-semibold text-foreground">{state}</div>
        </div>
        <div className="rounded-lg bg-muted/50 p-2.5">
          <div className="text-muted-foreground">端口</div>
          <div className="mt-0.5 font-semibold text-foreground">{String(status?.port ?? '—')}</div>
        </div>
        <div className="rounded-lg bg-muted/50 p-2.5">
          <div className="text-muted-foreground">重试计数</div>
          <div className="mt-0.5 font-semibold text-foreground">{retry_count}/{max_retries}</div>
        </div>
        <div className="rounded-lg bg-muted/50 p-2.5">
          <div className="text-muted-foreground">最近健康检查</div>
          <div className="mt-0.5 truncate font-semibold text-foreground">
            {status?.lastHealthCheckAt ? new Date(String(status?.lastHealthCheckAt)).toLocaleString() : '—'}
          </div>
        </div>
      </div>
      {Boolean(status?.lastError) && (
        <p className="mt-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          最后错误：{String(status?.lastError)}
        </p>
      )}
      {diagnostics && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-muted-foreground">查看脱敏诊断摘要</summary>
          <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-muted/50 p-3 text-[11px] text-muted-foreground">
            {diagnostics}
          </pre>
        </details>
      )}
    </section>
  );
}


/** 应用内更新：只通过桌面桥的限定操作检查、下载、取消与确认安装。 */
function UpdateSection() {
  const [state, set_state] = useState<UpdaterState | null>(null);
  const [busy, set_busy] = useState(false);
  const bridge = getDesktopBridge();

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!bridge?.updaterGetState) return;
      const next = await bridge.updaterGetState();
      if (!cancelled) set_state(next);
    };
    void load().catch(() => undefined);
    return () => { cancelled = true; };
  }, [bridge]);

  if (!bridge?.updaterCheck) {
    return (
      <section className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
        应用内更新仅在桌面版可用；当前版本可在上方版本徽标处查看发布页。
      </section>
    );
  }

  const run = async (action: () => Promise<UpdaterState | null | undefined>) => {
    set_busy(true);
    try {
      const next = await action();
      if (next) set_state(next);
      else if (bridge.updaterGetState) {
        const refreshed = await bridge.updaterGetState();
        if (refreshed) set_state(refreshed);
      }
    } finally {
      set_busy(false);
    }
  };

  const status = state?.status ?? 'idle';
  const status_labels: Record<string, string> = {
    idle: '尚未检查',
    checking: '正在检查…',
    up_to_date: '已是最新版本',
    available: '发现新版本',
    downloading: '下载中',
    downloaded: '已下载，等待安装',
    error: '更新失败',
    disabled: '开发模式不触发正式升级',
    installing: '正在启动安装程序',
  };

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">应用内更新</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            当前 v{state?.currentVersion ?? '—'}
            {state?.latestVersion ? ` · 最新 v${state.latestVersion}` : ''}
            {' · '}{status_labels[status] ?? status}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy || status === 'downloading'}
            onClick={() => void run(() => bridge.updaterCheck!())}
            className="rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            检查更新
          </button>
          {status === 'available' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => bridge.updaterDownload!())}
              className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              下载更新
            </button>
          )}
          {status === 'downloading' && (
            <button
              type="button"
              onClick={() => void bridge.updaterCancel?.()}
              className="rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              取消下载
            </button>
          )}
          {status === 'downloaded' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm('将退出应用并运行安装程序完成更新，继续吗？')) {
                  void bridge.updaterInstall?.();
                }
              }}
              className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              立即安装并重启
            </button>
          )}
        </div>
      </div>
      {state?.progress && status === 'downloading' && (
        <div className="mt-3">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${Math.max(2, state.progress.percent)}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {state.progress.percent}% · {(state.progress.received / (1024 * 1024)).toFixed(1)} MB
            {state.progress.total ? ` / ${(state.progress.total / (1024 * 1024)).toFixed(1)} MB` : ''}
          </p>
        </div>
      )}
      {state?.error && (
        <p className="mt-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {state.error}（可重试；失败或取消时继续使用当前版本）
        </p>
      )}
    </section>
  );
}

/** Rendered by Settings for the "about" tab, showing version, links, environment detection and diagnostics. */
export default function AboutTab() {
  const { t } = useTranslation('settings');
  const { updateAvailable, latestVersion, currentVersion, releaseInfo } = useVersionCheck(PROJECT_REPO_OWNER, PROJECT_REPO_NAME);
  const releasesUrl = releaseInfo?.htmlUrl || `${GITHUB_REPO_URL}/releases`;

  return (
    <div className="space-y-6">
      {/* Logo + name + version */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-primary/90 shadow-sm">
          <MessageSquare className="h-5 w-5 text-primary-foreground" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span
              className="text-base font-semibold text-foreground"
              style={{ fontFamily: CLOUDCLI_WORDMARK_FONT_FAMILY }}
            >
              Visual Claude Code
            </span>
            <a
              href={releasesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              v{currentVersion}
            </a>
            {updateAvailable && latestVersion && (
              <a
                href={releasesUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 text-[10px] font-medium text-green-600 transition-colors hover:bg-green-500/20 dark:text-green-400"
              >
                {t('apiKeys.version.updateAvailable', { version: latestVersion })}
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t('about.tagline')}
          </p>
        </div>
      </div>

      {/* Star on GitHub button */}
      <a
        href={GITHUB_REPO_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded-lg border border-border/60 bg-background px-3.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
      >
        <GitHubIcon className="h-4 w-4" />
        <Star className="h-3.5 w-3.5" />
        <span>{t('about.starOnGitHub')}</span>
      </a>

      {/* 应用内更新 */}
      <UpdateSection />

      {/* 服务诊断中心 */}
      <DiagnosticsSection />

      {/* 开发环境检测 */}
      <EnvironmentSection />

      {/* Links */}
      <div className="flex flex-wrap gap-4 text-sm">
        <a
          href={GITHUB_REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          <GitHubIcon className="h-4 w-4" />
          GitHub
        </a>
        <a
          href={DOCS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          使用说明
        </a>
      </div>

      {/* License */}
      <div className="border-t border-border/50 pt-4">
        <p className="text-xs text-muted-foreground/60">
          {t('about.licensed')}
        </p>
      </div>
    </div>
  );
}
