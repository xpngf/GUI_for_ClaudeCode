/**
 * 读取 CC Switch 的 Claude 供应商列表、当前供应商，以及「模型 -> 供应商环境变量」映射。
 *
 * 映射用于会话级临时切换：用户在 GUI 的模型下拉框里选了另一个供应商的模型时，
 * runtime 用该供应商的 ANTHROPIC_* 环境变量跑这一条会话，不写任何全局文件。
 *
 * 返回给前端的摘要里不含任何 token 或密钥。
 */
import { with_cc_switch_database } from './cc_switch_db.js';

const alias_env_keys = ['OPUS', 'SONNET', 'HAIKU', 'FABLE'].flatMap((alias) => [
  `ANTHROPIC_DEFAULT_${alias}_MODEL_NAME`,
  `ANTHROPIC_DEFAULT_${alias}_MODEL`,
]);

type ProviderRow = {
  id: string;
  name: string | null;
  settings_config: string | null;
  is_current: number | null;
  sort_index: number | null;
};

export type CcSwitchProviderInfo = {
  id: string;
  name: string;
  is_current: boolean;
  base_host: string | null;
  model_count: number;
};

export type CcSwitchSummary = {
  available: boolean;
  current: (CcSwitchProviderInfo & { models: string[] }) | null;
  providers: CcSwitchProviderInfo[];
};

/** `deepseek-v4-pro[1M]` -> `deepseek-v4-pro`：方括号是上下文窗口标记。 */
function strip_context_suffix(value: string): string {
  return value.replace(/\[[^\]]*\]\s*$/, '').trim();
}

function read_provider_rows(): ProviderRow[] {
  const rows = with_cc_switch_database((database) => database
    .prepare(
      `SELECT id, name, settings_config, is_current, sort_index
         FROM providers
        WHERE app_type = 'claude'
        ORDER BY is_current DESC, sort_index ASC, name ASC`,
    )
    .all() as ProviderRow[]);
  return rows ?? [];
}

/** 从 settings_config 里取出非空的字符串环境变量。 */
export function read_provider_env(settings_config: string | null): Record<string, string> {
  if (!settings_config) return {};
  try {
    const parsed = JSON.parse(settings_config) as { env?: Record<string, unknown> };
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed.env ?? {})) {
      if (typeof value === 'string' && value.trim()) {
        env[key] = value.trim();
      }
    }
    return env;
  } catch {
    return {};
  }
}

/** 一个供应商对外展示的模型名（去重、去掉上下文后缀、跳过向量模型）。 */
function read_provider_model_names(env: Record<string, string>): string[] {
  const names: string[] = [];
  const candidates = [env.ANTHROPIC_MODEL, ...alias_env_keys.map((key) => env[key])];
  for (const raw of candidates) {
    if (!raw) continue;
    const model = strip_context_suffix(raw);
    if (!model || /embed/i.test(model)) continue;
    if (!names.includes(model)) names.push(model);
  }
  return names;
}

/** 主机名，用于判断余额接口属于哪一家；解析失败返回 null。 */
function read_base_host(env: Record<string, string>): string | null {
  const base_url = env.ANTHROPIC_BASE_URL;
  if (!base_url) return null;
  try {
    return new URL(base_url).host;
  } catch {
    return null;
  }
}

/**
 * 组装「模型名 -> 该供应商的环境变量」。顺序与模型目录一致：当前供应商优先，
 * 同名模型保留第一条，避免临时切换把当前供应商的配置顶掉。
 */
function build_model_env_map(): Map<string, Record<string, string>> {
  const env_by_model = new Map<string, Record<string, string>>();

  for (const row of read_provider_rows()) {
    const env = read_provider_env(row.settings_config);
    const anthropic_env: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
      if (key.startsWith('ANTHROPIC_')) {
        anthropic_env[key] = value;
      }
    }
    if (!anthropic_env.ANTHROPIC_BASE_URL) continue;

    for (const model of read_provider_model_names(env)) {
      if (env_by_model.has(model)) continue;
      env_by_model.set(model, { ...anthropic_env, ANTHROPIC_MODEL: model });
    }
  }

  return env_by_model;
}

/**
 * 给定模型名，返回启动该模型所需的环境变量；未知模型或 CC Switch 不可用时返回 null。
 * 只返回 ANTHROPIC_* 变量，且只在服务端使用。
 */
export function resolve_cc_switch_env_for_model(model: string): Record<string, string> | null {
  if (!model || model === 'default') return null;
  const normalized = strip_context_suffix(model);
  if (!normalized) return null;
  return build_model_env_map().get(normalized) ?? null;
}

/** 当前供应商的完整环境变量（含 token），只给后端内部使用。 */
export function get_current_provider_env(): Record<string, string> | null {
  const rows = read_provider_rows();
  const current = rows.find((row) => Boolean(row.is_current)) ?? null;
  if (!current) return null;
  const env = read_provider_env(current.settings_config);
  return env.ANTHROPIC_BASE_URL ? env : null;
}

/** 供应商摘要，供设置页展示；不包含任何机密字段。 */
export function get_cc_switch_summary(): CcSwitchSummary {
  const rows = read_provider_rows();
  if (!rows.length) {
    return { available: false, current: null, providers: [] };
  }

  const providers: CcSwitchProviderInfo[] = rows.map((row) => {
    const env = read_provider_env(row.settings_config);
    const models = read_provider_model_names(env);
    return {
      id: row.id,
      name: (row.name || '未命名供应商').trim(),
      is_current: Boolean(row.is_current),
      base_host: read_base_host(env),
      model_count: models.length,
    };
  });

  const current_row = rows.find((row) => Boolean(row.is_current)) ?? null;
  const current = current_row
    ? {
        ...providers.find((provider) => provider.id === current_row.id)!,
        models: read_provider_model_names(read_provider_env(current_row.settings_config)),
      }
    : null;

  return { available: true, current, providers };
}
