/**
 * CC Switch 的用量统计。
 *
 * 首选 proxy_request_logs：它按请求记录 token 与成本，且由 CC Switch 从
 * Claude Code 的转录文件同步而来，粒度最细。某一天没有请求级日志时，回退到
 * usage_daily_rollups 当天的日汇总，按日期选取可信来源，绝不把两张表相加。
 *
 * 统计窗口统一按本地自然日：起点为今天向前 N−1 天的本地零点，终点为明天零点，
 * 左闭右开。请求日志的秒级时间戳与日汇总的日期字符串使用同一口径。
 *
 * 数据只在 CC Switch 运行并同步时才更新，所以响应里带 source_updated_at，
 * 前端据此提示「数据同步到某时刻」，避免把旧数字当实时用量。
 */
import { with_cc_switch_database } from './cc_switch_db.js';

/** 单日数据来源：请求级明细、日汇总，或没有可用样本。 */
export type CcSwitchUsageSource = 'request_logs' | 'daily_rollups' | 'none';

export type CcSwitchUsageDay = {
  date: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  cost_usd: number;
  /** 该日数据取自哪张表。 */
  source: CcSwitchUsageSource;
  /** 该日数据是否完整可信；false 表示属于缺口，数值仅供占位。 */
  complete: boolean;
};

/** 无法归集或缺失的日期及原因。 */
export type CcSwitchUsageGap = {
  date: string;
  reason: string;
};

export type CcSwitchUsageSummary = {
  available: boolean;
  /** 数据库读取状态：ok / empty / not_installed / unreadable / error。 */
  status?: string;
  days: number;
  since: string;
  /** 窗口结束日期（不含），即明天。 */
  until: string;
  source_updated_at: string | null;
  totals: Omit<CcSwitchUsageDay, 'date' | 'source' | 'complete'>;
  daily: CcSwitchUsageDay[];
  /** 未知或无法归集的数据缺口说明，前端应显式展示而不是显示为 0。 */
  gaps: CcSwitchUsageGap[];
  /** 关于数据口径的提示（例如日汇总源时区不可靠）。 */
  notes: string[];
};

const allowed_ranges = [1, 7, 30];

function to_number(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round_cost(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

const local_date = (date: Date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
].join('-');

/** 本地零点，向前回推 days-1 天。 */
function start_of_local_day(date: Date, day_offset = 0): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() + day_offset);
  return result;
}

/**
 * 统计窗口：左闭右开的本地自然日窗口。
 * 起点为今天向前 days−1 天的本地零点，终点为明天零点（不含）。
 */
export function build_usage_window(days: 1 | 7 | 30 | number, now: Date = new Date()): {
  start: Date;
  end: Date;
  since_epoch_s: number;
  end_epoch_s: number;
  since_date: string;
  end_date: string;
  dates: string[];
} {
  const start = start_of_local_day(now, -(days - 1));
  const end = start_of_local_day(now, 1);
  const dates: string[] = [];
  // 按本地日期逐天推进，避免用固定 24 小时毫秒数回推（夏令时会错位）
  const cursor = new Date(start);
  while (cursor.getTime() < end.getTime()) {
    dates.push(local_date(cursor));
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(0, 0, 0, 0);
  }
  return {
    start,
    end,
    since_epoch_s: Math.floor(start.getTime() / 1000),
    end_epoch_s: Math.floor(end.getTime() / 1000),
    since_date: local_date(start),
    end_date: local_date(end),
    dates,
  };
}

function build_totals(daily: CcSwitchUsageDay[]): Omit<CcSwitchUsageDay, 'date' | 'source' | 'complete'> {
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

const empty_totals = (): Omit<CcSwitchUsageDay, 'date' | 'source' | 'complete'> => ({
  requests: 0,
  input_tokens: 0,
  output_tokens: 0,
  cache_read_tokens: 0,
  cache_creation_tokens: 0,
  cost_usd: 0,
});

type UsageRow = Record<string, unknown>;

function to_day(row: UsageRow, source: CcSwitchUsageSource): CcSwitchUsageDay {
  return {
    date: String(row.day ?? row.date ?? ''),
    requests: to_number(row.requests),
    input_tokens: to_number(row.input_tokens),
    output_tokens: to_number(row.output_tokens),
    cache_read_tokens: to_number(row.cache_read_tokens),
    cache_creation_tokens: to_number(row.cache_creation_tokens),
    cost_usd: round_cost(to_number(row.cost_usd)),
    source,
    complete: true,
  };
}

/** 空的一天：数据源健康且确认没有请求时补零。 */
function to_empty_day(date: string): CcSwitchUsageDay {
  return { date, ...empty_totals(), source: 'request_logs', complete: true };
}

function table_exists(database: import('better-sqlite3').Database, name: string): boolean {
  const row = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name?: string } | undefined;
  return Boolean(row?.name);
}

/**
 * 读取窗口内的用量。
 * @param days 1 / 7 / 30（其他值按 7 处理）
 * @param now 注入的当前时间，便于固定时钟测试；默认取系统当前时间
 */
export function get_cc_switch_usage(days = 7, now: Date = new Date()): CcSwitchUsageSummary {
  const safe_days = allowed_ranges.includes(days) ? days : 7;
  const window = build_usage_window(safe_days, now);

  const base = (): CcSwitchUsageSummary => ({
    available: false,
    status: 'not_installed',
    days: safe_days,
    since: window.since_date,
    until: window.end_date,
    source_updated_at: null,
    totals: empty_totals(),
    daily: [],
    gaps: [],
    notes: [],
  });

  let table_flags = { logs: false, rollups: false };
  const result = with_cc_switch_database((database) => {
    table_flags = {
      logs: table_exists(database, 'proxy_request_logs'),
      rollups: table_exists(database, 'usage_daily_rollups'),
    };

    const log_rows: UsageRow[] = table_flags.logs
      ? database
        .prepare(
          `SELECT date(created_at, 'unixepoch', 'localtime') AS day,
                  COUNT(*) AS requests,
                  COALESCE(SUM(input_tokens), 0) AS input_tokens,
                  COALESCE(SUM(output_tokens), 0) AS output_tokens,
                  COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
                  COALESCE(SUM(cache_creation_tokens), 0) AS cache_creation_tokens,
                  COALESCE(SUM(CAST(total_cost_usd AS REAL)), 0) AS cost_usd
             FROM proxy_request_logs
            WHERE app_type = 'claude' AND created_at >= ? AND created_at < ?
            GROUP BY day
            ORDER BY day ASC`,
        )
        .all(window.since_epoch_s, window.end_epoch_s) as UsageRow[]
      : [];

    const rollup_rows: UsageRow[] = table_flags.rollups
      ? database
        .prepare(
          `SELECT date,
                  COALESCE(SUM(request_count), 0) AS requests,
                  COALESCE(SUM(input_tokens), 0) AS input_tokens,
                  COALESCE(SUM(output_tokens), 0) AS output_tokens,
                  COALESCE(SUM(cache_read_tokens), 0) AS cache_read_tokens,
                  COALESCE(SUM(cache_creation_tokens), 0) AS cache_creation_tokens,
                  COALESCE(SUM(CAST(total_cost_usd AS REAL)), 0) AS cost_usd
             FROM usage_daily_rollups
            WHERE app_type = 'claude' AND date >= ? AND date < ?
            GROUP BY date
            ORDER BY date ASC`,
        )
        .all(window.since_date, window.end_date) as UsageRow[]
      : [];

    const latest = table_flags.logs
      ? database
        .prepare("SELECT MAX(created_at) AS latest FROM proxy_request_logs WHERE app_type = 'claude'")
        .get() as { latest: number | null } | undefined
      : undefined;

    const totalLogs = table_flags.logs
      ? (database
        .prepare("SELECT COUNT(*) AS count FROM proxy_request_logs WHERE app_type = 'claude'")
        .get() as { count?: number } | undefined)?.count ?? 0
      : 0;

    return {
      log_rows,
      rollup_rows,
      latest_epoch_s: latest?.latest ?? null,
      total_logs: totalLogs,
    };
  });

  if (!result) return base();

  if (!table_flags.logs && !table_flags.rollups) {
    return { ...base(), status: 'empty' };
  }

  const log_by_date = new Map<string, CcSwitchUsageDay>();
  for (const row of result.log_rows) {
    log_by_date.set(String(row.day ?? ''), to_day(row, 'request_logs'));
  }
  const rollup_by_date = new Map<string, CcSwitchUsageDay>();
  const duplicate_rollup_dates: string[] = [];
  for (const row of result.rollup_rows) {
    const date = String(row.date ?? '');
    if (rollup_by_date.has(date)) {
      // 重复日期行已在上面的 GROUP BY 合并；这里只是防御性检查
      duplicate_rollup_dates.push(date);
      continue;
    }
    rollup_by_date.set(date, to_day(row, 'daily_rollups'));
  }

  // 请求日志为空时，仅当日汇总表存在才视为正常空库
  const has_logs_table = table_flags.logs;
  const has_rollups_table = table_flags.rollups;
  const daily: CcSwitchUsageDay[] = [];
  const gaps: CcSwitchUsageGap[] = [];

  for (const date of window.dates) {
    const log_day = log_by_date.get(date);
    if (log_day) {
      daily.push(log_day);
      continue;
    }
    const rollup_day = rollup_by_date.get(date);
    if (rollup_day) {
      daily.push(rollup_day);
      continue;
    }
    // 两张表都没有这一天：只有在确属「数据源正常且没有请求」时才补零
    const logs_covered = has_logs_table && result.total_logs > 0;
    const rollups_covered = has_rollups_table && rollup_by_date.size > 0;
    if (logs_covered || rollups_covered) {
      daily.push(to_empty_day(date));
    } else if (has_logs_table || has_rollups_table) {
      // 数据库完好但两张表都没有任何记录：视为零请求
      daily.push(to_empty_day(date));
    } else {
      daily.push({ ...to_empty_day(date), source: 'none', complete: false });
      gaps.push({ date, reason: '缺少可用的请求日志与日汇总数据源' });
    }
  }

  const sources = new Set(daily.map((day) => day.source));
  const notes: string[] = [];
  if (log_by_date.size > 0 && rollup_by_date.size > 0) {
    notes.push('窗口内不同日期分别取自请求日志与日汇总表，按日期选取单一可信来源，未做相加');
  }
  if (sources.has('daily_rollups')) {
    notes.push('部分日期来自 CC Switch 日汇总表，其日期口径由 CC Switch 写入时确定，可能与本地时区存在差异');
  }
  if (duplicate_rollup_dates.length > 0) {
    notes.push(`日汇总表存在重复日期行，已合并统计：${[...new Set(duplicate_rollup_dates)].join(', ')}`);
  }

  return {
    available: true,
    status: 'ok',
    days: safe_days,
    since: window.since_date,
    until: window.end_date,
    source_updated_at: result.latest_epoch_s
      ? new Date(result.latest_epoch_s * 1000).toISOString()
      : null,
    totals: build_totals(daily),
    daily,
    gaps,
    notes,
  };
}
