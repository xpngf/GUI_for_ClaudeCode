import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Wallet } from 'lucide-react';

import { api } from '@/shared/api';

/**
 * 「用量与余额」设置页。
 *
 * 数据全部来自 CC Switch 的只读接口：
 * - 当前供应商与供应商列表
 * - 近 1/7/30 天的 token 与成本
 * - 当前供应商的账户余额（仅公开了余额接口的供应商）
 *
 * 这里的文案直接用中文：这是个人分支，界面默认就是 zh-CN。
 */

type ProviderInfo = {
  id: string;
  name: string;
  is_current: boolean;
  base_host: string | null;
  model_count: number;
};

type CcSwitchSummary = {
  available: boolean;
  current: (ProviderInfo & { models: string[] }) | null;
  providers: ProviderInfo[];
};

type UsageDay = {
  date: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  cost_usd: number;
  source?: 'request_logs' | 'daily_rollups' | 'none';
  complete?: boolean;
};

type CcSwitchUsage = {
  available: boolean;
  days: number;
  since: string;
  until?: string;
  source_updated_at: string | null;
  totals: Omit<UsageDay, 'date' | 'source' | 'complete'>;
  daily: UsageDay[];
  gaps?: Array<{ date: string; reason: string }>;
  notes?: string[];
};

type CcSwitchBalance = {
  supported: boolean;
  provider_name: string | null;
  base_host: string | null;
  currency: string | null;
  total: string | null;
  granted: string | null;
  topped_up: string | null;
  checked_at: string | null;
  reason: string | null;
};

const range_options = [
  { days: 1, label: '今天' },
  { days: 7, label: '7 天' },
  { days: 30, label: '30 天' },
];

function format_tokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

function format_cost(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0';
  return `$${value.toFixed(4)}`;
}

function format_balance(value: string | null, currency: string | null): string {
  if (value === null) return '—';
  const symbol = currency === 'CNY' ? '¥' : currency === 'USD' ? '$' : '';
  return `${symbol}${value}`;
}

async function read_api_data<T>(response: Response): Promise<T | null> {
  if (!response.ok) return null;
  const body = await response.json() as { success?: boolean; data?: T };
  return body?.success && body.data ? body.data : null;
}

/** 悬停详情：输入、输出、缓存、请求数与费用。 */
function format_day_tooltip(day: UsageDay): string {
  const cache = day.cache_read_tokens + day.cache_creation_tokens;
  const lines = [
    `${day.date}（${day.source === 'daily_rollups' ? '日汇总' : '请求日志'}）`,
    `请求数：${day.requests.toLocaleString()}`,
    `输入：${format_tokens(day.input_tokens)} · 输出：${format_tokens(day.output_tokens)}`,
    `缓存：${format_tokens(cache)}`,
    `费用：${format_cost(day.cost_usd)}`,
  ];
  if (day.complete === false) lines.push('该日数据可能缺失');
  return lines.join('\n');
}

/**
 * 每日 Token 趋势图：仅使用有数据支撑的 daily 行。
 * 柱高按窗口内最大 token 数归一化，悬停/聚焦显示该日完整指标。
 */
function UsageTrendChart({ daily }: { daily: UsageDay[] }) {
  const [hovered_date, set_hovered_date] = useState<string | null>(null);
  const max_tokens = Math.max(
    1,
    ...daily.map((day) => day.input_tokens + day.output_tokens),
  );
  const hovered = daily.find((day) => day.date === hovered_date) ?? null;

  return (
    <div className="mt-3 rounded-lg border border-border/60 bg-muted/30 p-3">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>每日 Token 趋势（输入 + 输出）</span>
        {hovered && (
          <span className="text-foreground">
            {hovered.date} · {hovered.requests.toLocaleString()} 次 · {format_tokens(hovered.input_tokens + hovered.output_tokens)} · {format_cost(hovered.cost_usd)}
          </span>
        )}
      </div>
      <div className="mt-2 flex h-28 items-end gap-px" role="img" aria-label="每日 Token 趋势图">
        {daily.map((day) => {
          const total = day.input_tokens + day.output_tokens;
          const height_percent = Math.max(total > 0 ? 2 : 0, Math.round((total / max_tokens) * 100));
          const is_hovered = hovered_date === day.date;
          return (
            <div
              key={day.date}
              className="relative flex h-full min-w-0 flex-1 cursor-default flex-col justify-end"
              onMouseEnter={() => set_hovered_date(day.date)}
              onMouseLeave={() => set_hovered_date(null)}
              onFocus={() => set_hovered_date(day.date)}
              onBlur={() => set_hovered_date(null)}
              tabIndex={0}
              title={format_day_tooltip(day)}
              aria-label={format_day_tooltip(day)}
            >
              <div
                className={`w-full rounded-t-sm transition-colors ${
                  day.complete === false
                    ? 'bg-amber-400/70'
                    : is_hovered
                      ? 'bg-primary'
                      : 'bg-primary/60'
                }`}
                style={{ height: `${height_percent}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
        <span>{daily[0]?.date ?? ''}</span>
        <span>{daily[daily.length - 1]?.date ?? ''}</span>
      </div>
    </div>
  );
}

export default function CcSwitchUsageTab() {
  const [summary, set_summary] = useState<CcSwitchSummary | null>(null);
  const [usage, set_usage] = useState<CcSwitchUsage | null>(null);
  const [balance, set_balance] = useState<CcSwitchBalance | null>(null);
  const [days, set_days] = useState(7);
  const [loading_usage, set_loading_usage] = useState(false);
  const [loading_balance, set_loading_balance] = useState(false);
  const [error_text, set_error_text] = useState<string | null>(null);

  const load_summary = useCallback(async () => {
    try {
      set_summary(await read_api_data<CcSwitchSummary>(await api.cc_switch.summary()));
    } catch (error) {
      console.error('加载 CC Switch 摘要失败:', error);
      set_error_text('读取 CC Switch 配置失败');
    }
  }, []);

  const load_usage = useCallback(async (target_days: number) => {
    set_loading_usage(true);
    try {
      const data = await read_api_data<CcSwitchUsage>(await api.cc_switch.usage(target_days));
      set_usage(data);
    } catch (error) {
      console.error('加载用量失败:', error);
      set_usage(null);
    } finally {
      set_loading_usage(false);
    }
  }, []);

  const load_balance = useCallback(async () => {
    set_loading_balance(true);
    try {
      set_balance(await read_api_data<CcSwitchBalance>(await api.cc_switch.balance()));
    } catch (error) {
      console.error('加载余额失败:', error);
      set_balance(null);
    } finally {
      set_loading_balance(false);
    }
  }, []);

  useEffect(() => {
    void load_summary();
    void load_balance();
  }, [load_balance, load_summary]);

  useEffect(() => {
    void load_usage(days);
  }, [days, load_usage]);

  const current = summary?.current ?? null;
  const totals = usage?.totals;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-primary/90 shadow-sm">
          <Wallet className="h-5 w-5 text-primary-foreground" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-foreground">用量与余额</h2>
          <p className="text-xs text-muted-foreground">数据来自 CC Switch，只读，不修改任何供应商配置</p>
        </div>
      </div>

      {error_text && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error_text}
        </div>
      )}

      {/* 当前供应商 */}
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">当前供应商</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-lg font-semibold text-foreground">
                {summary?.available ? (current?.name ?? '未找到') : 'CC Switch 不可用'}
              </span>
              {current?.base_host && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  {current.base_host}
                </span>
              )}
            </div>
            {current && current.models.length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                模型：{current.models.join('、')}
              </p>
            )}
          </div>
          <p className="max-w-xs text-right text-xs leading-relaxed text-muted-foreground">
            切换供应商仍请在 CC Switch 里操作；GUI 的模型下拉框可选其他供应商的模型，仅对当前会话临时生效。
          </p>
        </div>
      </section>

      {/* 余额 */}
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="flex items-center justify-between">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">账户余额</div>
          <button
            type="button"
            onClick={() => void load_balance()}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading_balance ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>

        {loading_balance && !balance ? (
          <div className="mt-2 text-sm text-muted-foreground">查询中…</div>
        ) : balance?.supported ? (
          <div className="mt-2 flex flex-wrap items-end gap-6">
            <div>
              <div className="text-3xl font-semibold tabular-nums text-foreground">
                {format_balance(balance.total, balance.currency)}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">{balance.provider_name ?? ''}</div>
            </div>
            <div className="space-y-1 text-xs text-muted-foreground">
              <div>赠送额度：{format_balance(balance.granted, balance.currency)}</div>
              <div>充值余额：{format_balance(balance.topped_up, balance.currency)}</div>
            </div>
          </div>
        ) : (
          <div className="mt-2 text-sm text-muted-foreground">
            {balance?.reason ?? '暂不支持查询该供应商的余额'}
          </div>
        )}
        {balance?.checked_at && (
          <div className="mt-2 text-[11px] text-muted-foreground">
            查询时间：{new Date(balance.checked_at).toLocaleString()}
          </div>
        )}
      </section>

      {/* 用量 */}
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">Token 用量</div>
          <div className="flex gap-1 rounded-lg bg-muted p-1">
            {range_options.map((option) => (
              <button
                key={option.days}
                type="button"
                onClick={() => set_days(option.days)}
                className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                  days === option.days
                    ? 'bg-background font-medium text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {totals && (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg bg-muted/50 p-3">
              <div className="text-[11px] text-muted-foreground">请求数</div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums">{totals.requests.toLocaleString()}</div>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <div className="text-[11px] text-muted-foreground">输入 token</div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums">{format_tokens(totals.input_tokens)}</div>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <div className="text-[11px] text-muted-foreground">输出 token</div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums">{format_tokens(totals.output_tokens)}</div>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <div className="text-[11px] text-muted-foreground">费用（USD）</div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums">{format_cost(totals.cost_usd)}</div>
            </div>
          </div>
        )}

        {loading_usage && (
          <div className="mt-3 text-sm text-muted-foreground">加载中…</div>
        )}

        {!loading_usage && usage && usage.daily.length === 0 && (
          <div className="mt-3 text-sm text-muted-foreground">这个时间范围内没有记录</div>
        )}

        {!loading_usage && usage && usage.daily.length > 0 && (
          <UsageTrendChart daily={usage.daily} />
        )}

        {usage && usage.gaps && usage.gaps.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            <div className="font-medium">数据缺口</div>
            <ul className="mt-1 list-disc pl-4">
              {usage.gaps.map((gap) => (
                <li key={gap.date}>{gap.date}：{gap.reason}</li>
              ))}
            </ul>
          </div>
        )}

        {usage && usage.notes && usage.notes.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-[11px] text-muted-foreground">
            {usage.notes.map((note) => (
              <li key={note}>· {note}</li>
            ))}
          </ul>
        )}

        {!loading_usage && usage && usage.daily.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-1.5 pr-3 font-normal">日期</th>
                  <th className="py-1.5 pr-3 text-right font-normal">请求</th>
                  <th className="py-1.5 pr-3 text-right font-normal">输入</th>
                  <th className="py-1.5 pr-3 text-right font-normal">输出</th>
                  <th className="py-1.5 pr-3 text-right font-normal">缓存</th>
                  <th className="py-1.5 text-right font-normal">费用</th>
                </tr>
              </thead>
              <tbody>
                {[...usage.daily].reverse().map((day) => (
                  <tr key={day.date} className="border-b border-border/50 last:border-0">
                    <td className="py-1.5 pr-3 tabular-nums">
                      {day.date}
                      {day.source === 'daily_rollups' && (
                        <span className="ml-1.5 rounded bg-muted px-1 text-[10px] text-muted-foreground">汇总</span>
                      )}
                      {day.complete === false && (
                        <span className="ml-1.5 rounded bg-amber-400/20 px-1 text-[10px] text-amber-700 dark:text-amber-300">缺口</span>
                      )}
                    </td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{day.requests.toLocaleString()}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{format_tokens(day.input_tokens)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{format_tokens(day.output_tokens)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">
                      {format_tokens(day.cache_read_tokens + day.cache_creation_tokens)}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{format_cost(day.cost_usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          数据只在 CC Switch 运行并同步转录文件时更新
          {usage?.source_updated_at
            ? `，最近同步：${new Date(usage.source_updated_at).toLocaleString()}`
            : '，目前还没有同步记录'}
          。费用按 CC Switch 的模型价格表估算，与供应商后台可能略有出入。
        </p>
      </section>

      {/* 供应商列表 */}
      {summary?.available && summary.providers.length > 0 && (
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">CC Switch 里的 Claude 供应商</div>
          <ul className="mt-2 divide-y divide-border/60">
            {summary.providers.map((provider) => (
              <li key={provider.id} className="flex items-center justify-between py-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className={provider.is_current ? 'font-medium text-foreground' : 'text-muted-foreground'}>
                    {provider.name}
                  </span>
                  {provider.is_current && (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">当前</span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{provider.base_host ?? '无接口地址'}</span>
                  <span>{provider.model_count} 个模型</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
