/**
 * 查询当前 Claude 供应商的账户余额。
 *
 * 只有公开了余额接口的供应商才能查。目前按 CC Switch 程序里内置的地址覆盖：
 *   - DeepSeek 官方  https://api.deepseek.com/user/balance
 *   - Novita        https://api.novita.ai/v3/user/balance
 *   - Ollama        https://ollama.com/api/balance
 * 其余供应商返回 supported: false，前端显示「—」。
 *
 * token 只在服务端使用，不写日志、不回传前端。
 */
import { get_cc_switch_summary, get_current_provider_env } from './cc_switch_providers.service.js';

export type CcSwitchBalance = {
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

type BalanceEndpoint = {
  url: string;
  /** 把响应体解析成统一字段；解析不了返回 null。 */
  parse: (payload: unknown) => Partial<CcSwitchBalance> | null;
};

function pick_string(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

/** 通用解析：在常见字段名里找第一个可用数值。 */
function parse_generic_balance(payload: unknown): Partial<CcSwitchBalance> | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  const nested = (record.data && typeof record.data === 'object')
    ? (record.data as Record<string, unknown>)
    : record;
  const total = pick_string(nested, [
    'total_balance', 'totalBalance', 'balance', 'available_balance', 'availableBalance',
    'remaining_balance', 'remainingBalance', 'amount', 'credit', 'credits',
  ]);
  if (!total) return null;
  return {
    currency: pick_string(nested, ['currency', 'unit']),
    total,
    granted: pick_string(nested, ['granted_balance', 'grantedBalance', 'granted']),
    topped_up: pick_string(nested, ['topped_up_balance', 'toppedUpBalance', 'topped_up']),
  };
}

function parse_deepseek_balance(payload: unknown): Partial<CcSwitchBalance> | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  const infos = Array.isArray(record.balance_infos) ? record.balance_infos : [];
  const first = infos[0] as Record<string, unknown> | undefined;
  if (!first) return null;
  return {
    currency: pick_string(first, ['currency']),
    total: pick_string(first, ['total_balance']),
    granted: pick_string(first, ['granted_balance']),
    topped_up: pick_string(first, ['topped_up_balance']),
  };
}

const balance_endpoints: Record<string, BalanceEndpoint> = {
  'api.deepseek.com': {
    url: 'https://api.deepseek.com/user/balance',
    parse: parse_deepseek_balance,
  },
  'api.novita.ai': {
    url: 'https://api.novita.ai/v3/user/balance',
    // 返回结构未在本机验证，先按通用字段解析；解析失败时前端显示查询失败。
    parse: parse_generic_balance,
  },
  'ollama.com': {
    url: 'https://ollama.com/api/balance',
    parse: parse_generic_balance,
  },
};

function base_balance(supported: boolean): CcSwitchBalance {
  return {
    supported,
    provider_name: null,
    base_host: null,
    currency: null,
    total: null,
    granted: null,
    topped_up: null,
    checked_at: null,
    reason: null,
  };
}

export async function get_cc_switch_balance(): Promise<CcSwitchBalance> {
  const env = get_current_provider_env();
  if (!env) {
    return { ...base_balance(false), reason: 'CC Switch 里没有可用的当前 Claude 供应商' };
  }

  const provider_name = get_cc_switch_summary().current?.name ?? null;
  const base_url = env.ANTHROPIC_BASE_URL ?? '';
  let base_host: string;
  try {
    base_host = new URL(base_url).host;
  } catch {
    return { ...base_balance(false), provider_name, reason: '当前供应商的 ANTHROPIC_BASE_URL 无法解析' };
  }

  const endpoint = balance_endpoints[base_host];
  if (!endpoint) {
    return {
      ...base_balance(false),
      provider_name,
      base_host,
      reason: `供应商 ${base_host} 没有公开的余额查询接口`,
    };
  }

  const token = env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY;
  if (!token) {
    return { ...base_balance(false), provider_name, base_host, reason: '当前供应商没有配置访问令牌' };
  }

  try {
    const response = await fetch(endpoint.url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return {
        ...base_balance(false),
        provider_name,
        base_host,
        reason: `余额接口返回 HTTP ${response.status}`,
      };
    }

    const payload = await response.json();
    const parsed = endpoint.parse(payload);
    if (!parsed) {
      return { ...base_balance(false), provider_name, base_host, reason: '余额接口返回了无法识别的结构' };
    }

    return {
      ...base_balance(true),
      provider_name,
      base_host,
      currency: parsed.currency ?? null,
      total: parsed.total ?? null,
      granted: parsed.granted ?? null,
      topped_up: parsed.topped_up ?? null,
      checked_at: new Date().toISOString(),
    };
  } catch (error) {
    const reason = error instanceof Error && error.name === 'TimeoutError'
      ? '余额接口超时'
      : '余额接口请求失败';
    return { ...base_balance(false), provider_name, base_host, reason };
  }
}
