/**
 * CC Switch 的用量统计。
 *
 * 首选 proxy_request_logs：它按请求记录 token 与成本，且由 CC Switch 从
 * Claude Code 的转录文件同步而来，粒度最细。日志为空时回退到
 * usage_daily_rollups 的日汇总。
 *
 * 数据只在 CC Switch 运行并同步时才更新，所以响应里带 source_updated_at，
 * 前端据此提示「数据同步到某时刻」，避免把旧数字当实时用量。
 */
import { with_cc_switch_database } from './cc_switch_db.js';

export type CcSwitchUsageDay = {
  date: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  cost_usd: number;
};

export type CcSwitchUsageSummary = {
  available: boolean;
  days: number;
  since: string;
  source_updated_at: string | null;
  totals: Omit<CcSwitchUsageDay, 'date'>;
  daily: CcSwitchUsageDay[];
};

const allowed_ranges = [1, 7, 30];

function to_number(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round_cost(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function build_totals(daily: CcSwitchUsageDay[]): Omit<CcSwitchUsageDay, 'date'> {
  const totals = {
    requests: 0,
    input_tokens: 0,
    output_tokens: 0,
    cache_read_tokens: 0,
    cache_creation_tokens: 0,
    cost_usd: 0,
  };
  for (const day of daily) {
    totals.requests += day.requests;
    totals.input_tokens += day.input_tokens;
    totals.output_tokens += day.output_tokens;
    totals.cache_read_tokens += day.cache_read_tokens;
    totals.cache_creation_tokens += day.cache_creation_tokens;
    totals.cost_usd += day.cost_usd;
  }
  totals.cost_usd = round_cost(totals.cost_usd);
  return totals;
}

export function get_cc_switch_usage(days = 7): CcSwitchUsageSummary {
  const safe_days = allowed_ranges.includes(days) ? days : 7;
  const since_epoch_ms = Date.now() - safe_days * 86_400_000;
  const since_epoch_s = Math.floor(since_epoch_ms / 1000);
  const since_date = new Date(since_epoch_ms).toISOString().slice(0, 10);

  const empty: CcSwitchUsageSummary = {
    available: false,
    days: safe_days,
    since: since_date,
    source_updated_at: null,
    totals: {
      requests: 0,
      input_tokens: 0,
      output_tokens: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      cost_usd: 0,
    },
    daily: [],
  };

  const result = with_cc_switch_database((database) => {
    const rows = database
      .prepare(
        `SELECT date(created_at, 'unixepoch', 'localtime') AS day,
                COUNT(*) AS requests,
                COALESCE(SUM(input_tokens), 0) AS input_tokens,
                COALESCE(SUM(output_tokens), 0) AS output_tokens,
                COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
                COALESCE(SUM(cache_creation_tokens), 0) AS cache_creation_tokens,
                COALESCE(SUM(CAST(total_cost_usd AS REAL)), 0) AS cost_usd
           FROM proxy_request_logs
          WHERE app_type = 'claude' AND created_at >= ?
          GROUP BY day
          ORDER BY day ASC`,
      )
      .all(since_epoch_s) as Array<Record<string, unknown>>;

    const latest = database
      .prepare("SELECT MAX(created_at) AS latest FROM proxy_request_logs WHERE app_type = 'claude'")
      .get() as { latest: number | null } | undefined;

    return { rows, latest_epoch_s: latest?.latest ?? null };
  });

  if (!result) {
    return empty;
  }

  let daily: CcSwitchUsageDay[] = result.rows.map((row) => ({
    date: String(row.day ?? ''),
    requests: to_number(row.requests),
    input_tokens: to_number(row.input_tokens),
    output_tokens: to_number(row.output_tokens),
    cache_read_tokens: to_number(row.cache_read_tokens),
    cache_creation_tokens: to_number(row.cache_creation_tokens),
    cost_usd: round_cost(to_number(row.cost_usd)),
  }));

  // 没有请求级日志时回退到日汇总表（它只保留近若干月的数据）。
  if (daily.length === 0) {
    daily = read_rollup_daily(safe_days, since_date);
  }

  return {
    available: true,
    days: safe_days,
    since: since_date,
    source_updated_at: result.latest_epoch_s
      ? new Date(result.latest_epoch_s * 1000).toISOString()
      : null,
    totals: build_totals(daily),
    daily,
  };
}

function read_rollup_daily(days: number, since_date: string): CcSwitchUsageDay[] {
  const rows = with_cc_switch_database((database) => database
    .prepare(
      `SELECT date,
              COALESCE(SUM(request_count), 0) AS requests,
              COALESCE(SUM(input_tokens), 0) AS input_tokens,
              COALESCE(SUM(output_tokens), 0) AS output_tokens,
              COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
              COALESCE(SUM(cache_creation_tokens), 0) AS cache_creation_tokens,
              COALESCE(SUM(CAST(total_cost_usd AS REAL)), 0) AS cost_usd
         FROM usage_daily_rollups
        WHERE app_type = 'claude' AND date >= ?
        GROUP BY date
        ORDER BY date ASC`,
    )
    .all(since_date) as Array<Record<string, unknown>>);

  if (!rows) return [];

  return rows.map((row) => ({
    date: String(row.date ?? ''),
    requests: to_number(row.requests),
    input_tokens: to_number(row.input_tokens),
    output_tokens: to_number(row.output_tokens),
    cache_read_tokens: to_number(row.cache_read_tokens),
    cache_creation_tokens: to_number(row.cache_creation_tokens),
    cost_usd: round_cost(to_number(row.cost_usd)),
  }));
}
