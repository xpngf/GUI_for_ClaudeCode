/**
 * 读取 CC Switch 的 Claude 供应商列表、当前供应商，以及「供应商 + 模型」选择解析。
 *
 * 选择解析用于会话级临时切换：用户在 GUI 的模型下拉框里选了某个供应商的模型时，
 * runtime 用该供应商的 ANTHROPIC_* 环境变量跑这一条会话，不写任何全局文件。
 *
 * 稳定标识：供应商用数据库里的 `id`，模型用规范化后的模型 ID。前端只保存
 * `ccswitch:<providerId>:<modelId>` 这一串非敏感标识，不携带任何密钥。
 * 同名模型属于不同供应商时各自保留，不再按模型名全局去重。
 *
 * 返回给前端的摘要里不含任何 token 或密钥。
 */
import { read_cc_switch_database, type CcSwitchDbStatus } from './cc_switch_db.js';

const alias_env_keys = ['OPUS', 'SONNET', 'HAIKU', 'FABLE'].flatMap((alias) => [
  `ANTHROPIC_DEFAULT_${alias}_MODEL_NAME`,
  `ANTHROPIC_DEFAULT_${alias}_MODEL`,
]);

/** 模型选择令牌前缀。格式：ccswitch:<encodeURIComponent(providerId)>:<encodeURIComponent(modelId)>。 */
export const CC_SWITCH_SELECTION_PREFIX = 'ccswitch:';

type ProviderRow = {
  id: string | null;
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
  status: CcSwitchDbStatus | 'empty';
  current: (CcSwitchProviderInfo & { models: string[] }) | null;
  providers: CcSwitchProviderInfo[];
};

/** 目录里的一个可选项：供应商 + 模型。 */
export type CcSwitchModelEntry = {
  providerId: string;
  providerName: string;
  /** 规范化后的模型 ID（去掉了 [1M] 这类上下文标记），用于匹配与展示。 */
  modelId: string;
  /** 供应商配置里真实书写的模型值，启动会话时使用。 */
  requestModel: string;
  isCurrent: boolean;
  baseHost: string | null;
  /** 配置异常原因；非 null 表示该可选项目前不可用，前端应禁用并展示原因。 */
  configError: string | null;
};

export type CcSwitchModelCatalogResult = {
  status: CcSwitchDbStatus | 'empty';
  entries: CcSwitchModelEntry[];
};

/** 选择解析结果。invalid 表示本次发送必须被拦截，不能静默改投其他供应商。 */
export type CcSwitchSelectionResolution =
  | { status: 'ok'; env: Record<string, string> | null }
  | {
      status: 'invalid';
      code:
        | 'PROVIDER_MISSING'
        | 'MODEL_MISSING'
        | 'PROVIDER_INVALID'
        | 'AMBIGUOUS_MODEL'
        | 'DATABASE_UNAVAILABLE';
      reason: string;
    };

/** `deepseek-v4-pro[1M]` -> `deepseek-v4-pro`：方括号是上下文窗口标记。 */
function strip_context_suffix(value: string): string {
  return value.replace(/\[[^\]]*\]\s*$/, '').trim();
}

/** 组装稳定选择令牌。 */
export function encode_cc_switch_model_selection(providerId: string, modelId: string): string {
  return `${CC_SWITCH_SELECTION_PREFIX}${encodeURIComponent(providerId)}:${encodeURIComponent(modelId)}`;
}

/** 解析稳定选择令牌；不是该格式时返回 null。 */
export function decode_cc_switch_model_selection(
  value: string,
): { providerId: string; modelId: string } | null {
  if (!value.startsWith(CC_SWITCH_SELECTION_PREFIX)) return null;
  const rest = value.slice(CC_SWITCH_SELECTION_PREFIX.length);
  const separator = rest.indexOf(':');
  if (separator <= 0 || separator === rest.length - 1) return null;
  try {
    const providerId = decodeURIComponent(rest.slice(0, separator));
    const modelId = decodeURIComponent(rest.slice(separator + 1));
    if (!providerId || !modelId) return null;
    return { providerId, modelId };
  } catch {
    // 非法转义：当作普通模型名处理，交给调用方按旧逻辑查找
    return null;
  }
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

/** 读取一家供应商里的模型条目（保留真实请求值与别名角色）。 */
function read_provider_models(
  env: Record<string, string>,
): Array<{ modelId: string; requestModel: string; role: string }> {
  const readings: Array<{ raw: string | undefined; role: string }> = [
    { raw: env.ANTHROPIC_MODEL, role: 'default' },
    ...alias_env_keys.map((key) => ({ raw: env[key], role: key })),
  ];
  const seen = new Set<string>();
  const models: Array<{ modelId: string; requestModel: string; role: string }> = [];
  for (const { raw, role } of readings) {
    if (!raw) continue;
    const modelId = strip_context_suffix(raw);
    // 向量模型不能对话，CC Switch 里偶尔会把 haiku 指到 embedding 上，直接跳过
    if (!modelId || /embed/i.test(modelId)) continue;
    if (seen.has(modelId)) continue;
    seen.add(modelId);
    models.push({ modelId, requestModel: raw.trim(), role });
  }
  return models;
}

/** 一个供应商对外展示的模型名（去重、去掉上下文后缀、跳过向量模型）。 */
function read_provider_model_names(env: Record<string, string>): string[] {
  return read_provider_models(env).map((entry) => entry.modelId);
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

/** 供应商配置是否可用于发起请求：需要接口地址；其余变量按供应商自身配置原样带上。 */
function read_provider_config_error(env: Record<string, string>): string | null {
  const base_url = env.ANTHROPIC_BASE_URL;
  if (!base_url) {
    return '该供应商缺少接口地址（ANTHROPIC_BASE_URL），无法发送请求';
  }
  try {
    const parsed = new URL(base_url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return `接口地址协议不受支持：${base_url}`;
    }
  } catch {
    return `接口地址格式无效：${base_url}`;
  }
  return null;
}

function read_provider_rows(): ProviderRow[] | null {
  const result = read_cc_switch_database((database) => database
    .prepare(
      `SELECT id, name, settings_config, is_current, sort_index
         FROM providers
        WHERE app_type = 'claude'
        ORDER BY is_current DESC, sort_index ASC, name ASC`,
    )
    .all() as ProviderRow[]);
  return result.status === 'ok' ? result.value : null;
}

/** 读取模型目录（带数据库状态），供模型列表与运行时选择解析共用。 */
export function read_cc_switch_model_catalog(): CcSwitchModelCatalogResult {
  const database_result = read_cc_switch_database((database) => database
    .prepare(
      `SELECT id, name, settings_config, is_current, sort_index
         FROM providers
        WHERE app_type = 'claude'
        ORDER BY is_current DESC, sort_index ASC, name ASC`,
    )
    .all() as ProviderRow[]);

  if (database_result.status !== 'ok') {
    return { status: database_result.status, entries: [] };
  }

  const rows = database_result.value;
  if (!rows.length) {
    return { status: 'empty', entries: [] };
  }

  const entries: CcSwitchModelEntry[] = [];
  for (const row of rows) {
    // 没有稳定 id 的历史记录无法按 ID 绑定，退化为仅供展示的合成 ID
    const providerId = (row.id && String(row.id).trim()) || `legacy-${rows.indexOf(row)}`;
    const providerName = (row.name || '未命名供应商').trim();
    const env = read_provider_env(row.settings_config);
    const configError = read_provider_config_error(env);
    const baseHost = read_base_host(env);
    for (const model of read_provider_models(env)) {
      entries.push({
        providerId,
        providerName,
        modelId: model.modelId,
        requestModel: model.requestModel,
        isCurrent: Boolean(row.is_current),
        baseHost,
        configError,
      });
    }
  }

  return { status: 'ok', entries };
}

/** 把条目转换成该供应商的环境变量（只保留 ANTHROPIC_*），返回的变量只在服务端使用。 */
function build_cc_switch_provider_env(settings_config: string | null, model_id: string | null): Record<string, string> {
  const env = read_provider_env(settings_config);
  const anthropic_env: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith('ANTHROPIC_')) {
      anthropic_env[key] = value;
    }
  }
  if (model_id) {
    anthropic_env.ANTHROPIC_MODEL = model_id;
  }
  return anthropic_env;
}

/**
 * 解析一次模型选择，返回启动本次子进程所需的环境变量。
 *
 * - 空 / `default`：跟随 Claude 当前配置，不注入任何供应商变量；
 * - 稳定令牌：按供应商 ID + 模型 ID 重新校验，供应商被删、模型失效或缺少接口地址时
 *   返回 invalid，调用方必须停止发送；
 * - 旧记录里的纯模型名：只有一个可用供应商匹配时才允许解析，多个同名供应商时
 *   要求用户重新选择，不猜测归属；没有匹配时按内置 Claude 模型名处理（不注入）。
 */
export function resolve_cc_switch_env_for_selection(value: string): CcSwitchSelectionResolution {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || raw === 'default') {
    return { status: 'ok', env: null };
  }

  const decoded = decode_cc_switch_model_selection(raw);
  if (decoded) {
    return resolve_decoded_selection(decoded.providerId, decoded.modelId);
  }

  const normalized = strip_context_suffix(raw);
  if (!normalized) {
    return { status: 'ok', env: null };
  }

  const catalog = read_cc_switch_model_catalog();
  if (catalog.status !== 'ok') {
    // 数据库不可用时，纯模型名无法确认归属，但不阻塞内置模型的跟随发送
    return { status: 'ok', env: null };
  }

  const matches = catalog.entries.filter((entry) => entry.modelId === normalized);
  // 只要多个供应商声明了同名模型，旧记录就无法确认归属，一律要求重新选择
  if (matches.length > 1) {
    return {
      status: 'invalid',
      code: 'AMBIGUOUS_MODEL',
      reason: `模型 ${normalized} 同时属于多个供应商，请重新选择要使用的供应商`,
    };
  }
  const usable = matches.filter((entry) => !entry.configError);
  if (usable.length === 1) {
    const match = usable[0];
    const rows = read_provider_rows() ?? [];
    const row = rows.find((item) => (item.id && String(item.id).trim()) === match.providerId);
    return {
      status: 'ok',
      env: build_cc_switch_provider_env(row?.settings_config ?? null, match.modelId),
    };
  }
  if (matches.length > 0) {
    const reason = matches[0].configError ?? '供应商配置异常';
    return { status: 'invalid', code: 'PROVIDER_INVALID', reason };
  }

  // 不属于 CC Switch 的模型名（内置 Claude 别名等）：不注入任何供应商变量
  return { status: 'ok', env: null };
}

function resolve_decoded_selection(provider_id: string, model_id: string): CcSwitchSelectionResolution {
  const database_result = read_cc_switch_database((database) => database
    .prepare(
      `SELECT id, name, settings_config, is_current, sort_index
         FROM providers
        WHERE app_type = 'claude' AND id = ?
        LIMIT 1`,
    )
    .get(provider_id) as ProviderRow | undefined);

  if (database_result.status !== 'ok') {
    return {
      status: 'invalid',
      code: 'DATABASE_UNAVAILABLE',
      reason: 'CC Switch 数据库当前不可用，无法校验所选供应商配置',
    };
  }

  const row = database_result.value;
  if (!row) {
    return {
      status: 'invalid',
      code: 'PROVIDER_MISSING',
      reason: `所选供应商已不存在（${provider_id}），请重新选择模型`,
    };
  }

  const env = read_provider_env(row.settings_config);
  const configError = read_provider_config_error(env);
  if (configError) {
    return { status: 'invalid', code: 'PROVIDER_INVALID', reason: configError };
  }

  const models = read_provider_models(env);
  const selected = models.find((model) => model.modelId === model_id);
  if (!selected) {
    return {
      status: 'invalid',
      code: 'MODEL_MISSING',
      reason: `模型 ${model_id} 已不在供应商 ${(row.name || '未命名供应商').trim()} 的配置中，请重新选择`,
    };
  }

  return {
    status: 'ok',
    env: build_cc_switch_provider_env(row.settings_config, selected.modelId),
  };
}

/**
 * 旧的按模型名解析入口：先支持稳定令牌，再退回唯一同名匹配。
 * 未知模型、同名冲突或 CC Switch 不可用时返回 null。
 */
export function resolve_cc_switch_env_for_model(model: string): Record<string, string> | null {
  const resolution = resolve_cc_switch_env_for_selection(model);
  return resolution.status === 'ok' ? resolution.env : null;
}

/** 当前供应商的完整环境变量（含 token），只给后端内部使用。 */
export function get_current_provider_env(): Record<string, string> | null {
  const rows = read_provider_rows();
  const current = rows?.find((row) => Boolean(row.is_current)) ?? null;
  if (!current) return null;
  const env = read_provider_env(current.settings_config);
  return env.ANTHROPIC_BASE_URL ? env : null;
}

/** 供应商摘要，供设置页展示；不包含任何机密字段。 */
export function get_cc_switch_summary(): CcSwitchSummary {
  const database_result = read_cc_switch_database((database) => database
    .prepare(
      `SELECT id, name, settings_config, is_current, sort_index
         FROM providers
        WHERE app_type = 'claude'
        ORDER BY is_current DESC, sort_index ASC, name ASC`,
    )
    .all() as ProviderRow[]);

  if (database_result.status !== 'ok') {
    return { available: false, status: database_result.status, current: null, providers: [] };
  }

  const rows = database_result.value;
  if (!rows.length) {
    return { available: false, status: 'empty', current: null, providers: [] };
  }

  const providers: CcSwitchProviderInfo[] = rows.map((row, index) => {
    const env = read_provider_env(row.settings_config);
    const models = read_provider_model_names(env);
    return {
      id: (row.id && String(row.id).trim()) || `legacy-${index}`,
      name: (row.name || '未命名供应商').trim(),
      is_current: Boolean(row.is_current),
      base_host: read_base_host(env),
      model_count: models.length,
    };
  });

  const current_row = rows.find((row) => Boolean(row.is_current)) ?? null;
  const current_entry = current_row
    ? providers.find((provider) => provider.id === current_row.id)
    : undefined;
  const current = current_row && current_entry
    ? {
        ...current_entry,
        models: read_provider_model_names(read_provider_env(current_row.settings_config)),
      }
    : null;

  return { available: true, status: 'ok', current, providers };
}
