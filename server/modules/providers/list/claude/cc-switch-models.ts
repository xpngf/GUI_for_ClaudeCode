import { homedir } from 'node:os';
import { join } from 'node:path';

import type { ProviderModelOption, ProviderModelsDefinition } from '@/shared/types.js';

/**
 * CC Switch 是一个切换 Claude Code / Codex / Gemini 供应商配置的桌面工具，配置存在
 * ~/.cc-switch/cc-switch.db。每个供应商会把 Claude 的四个模型别名（opus / sonnet /
 * haiku / fable）映射到真实的后端模型名。
 *
 * 这里只做只读读取，用来把 GUI 的模型下拉框替换成真实在用的模型。任何失败都返回 null，
 * 调用方回退到内置的 Claude 模型目录，不影响其他功能。
 */

const ALIASES: { envKey: string; label: string }[] = [
  { envKey: 'OPUS', label: 'Opus' },
  { envKey: 'SONNET', label: 'Sonnet' },
  { envKey: 'HAIKU', label: 'Haiku' },
  { envKey: 'FABLE', label: 'Fable' },
];

type ProviderRow = {
  name: string;
  settings_config: string | null;
  is_current: number | null;
  sort_index: number | null;
};

/** `deepseek-v4-pro[1M]` -> `deepseek-v4-pro`：方括号是上下文窗口标记，不是模型名的一部分。 */
const stripContextSuffix = (value: string): string => value.replace(/\[[^\]]*\]\s*$/, '').trim();

const readEnv = (settingsConfig: string | null): Record<string, string> => {
  if (!settingsConfig) return {};
  try {
    const parsed = JSON.parse(settingsConfig) as { env?: Record<string, unknown> };
    const env = parsed.env ?? {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
      if (typeof value === 'string' && value.trim()) out[key] = value.trim();
    }
    return out;
  } catch {
    // 供应商配置不是合法 JSON 时当作没有环境变量，交给调用方回退
    return {};
  }
};

/**
 * 组装模型目录。当前供应商排最前，同一供应商内同一个模型只出现一次。
 * 返回 null 表示 CC Switch 不可用，调用方应使用内置列表。
 */
export async function buildCCSwitchModelCatalog(): Promise<ProviderModelsDefinition | null> {
  try {
    const dbPath = join(homedir(), '.cc-switch', 'cc-switch.db');
    const { default: Database } = await import('better-sqlite3');
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });

    let rows: ProviderRow[] = [];
    try {
      rows = db
        .prepare(
          `SELECT name, settings_config, is_current, sort_index
             FROM providers
            WHERE app_type = 'claude'
            ORDER BY is_current DESC, sort_index ASC, name ASC`
        )
        .all() as ProviderRow[];
    } finally {
      db.close();
    }

    const options: ProviderModelOption[] = [];
    const seen = new Set<string>();

    for (const row of rows) {
      const env = readEnv(row.settings_config);
      const isCurrent = Boolean(row.is_current);
      const providerName = (row.name || '未命名供应商').trim();

      // 供应商自己的默认模型（ANTHROPIC_MODEL）不属于四个别名，单独补一条
      const envDefault = env.ANTHROPIC_MODEL ? stripContextSuffix(env.ANTHROPIC_MODEL) : '';
      if (envDefault && !/embed/i.test(envDefault) && !seen.has(envDefault)) {
        seen.add(envDefault);
        options.push({
          value: envDefault,
          label: `默认 · ${envDefault}`,
          description: isCurrent
            ? `${providerName}（当前） 的默认模型 · 来自 CC Switch`
            : `${providerName} 的默认模型 · 仅本次会话临时使用该供应商`,
        });
      }

      for (const alias of ALIASES) {
        const raw = env[`ANTHROPIC_DEFAULT_${alias.envKey}_MODEL_NAME`]
          ?? env[`ANTHROPIC_DEFAULT_${alias.envKey}_MODEL`];
        if (!raw) continue;

        const model = stripContextSuffix(raw);
        if (!model) continue;

        // 向量模型不能对话，CC Switch 里偶尔会把 haiku 指到 embedding 上，直接跳过
        if (/embed/i.test(model)) continue;

        // 同一个模型可能在多个供应商、多个别名下重复出现。
        // 全局去重，保留第一次出现的那条（当前供应商排在最前，所以优先保留它）
        if (seen.has(model)) continue;
        seen.add(model);

        options.push({
          value: model,
          label: `${alias.label} · ${model}`,
          description: isCurrent
            ? `${providerName}（当前） · 来自 CC Switch`
            : `${providerName} · 仅本次会话临时使用该供应商`,
        });
      }
    }

    if (!options.length) return null;

    // 默认项：跟随当前供应商的 ANTHROPIC_MODEL，不需要在 GUI 里钉死模型
    const current_name = rows.find((row) => Boolean(row.is_current))?.name?.trim();
    const head: ProviderModelOption = {
      value: 'default',
      label: '默认 · 跟随当前供应商',
      description: current_name
        ? `使用 ${current_name} 的 ANTHROPIC_MODEL，不固定具体模型`
        : '使用当前供应商配置里的 ANTHROPIC_MODEL，不固定具体模型',
    };

    return {
      OPTIONS: [head, ...options],
      DEFAULT: 'default',
    };
  } catch {
    // 数据库不存在、被占用、缺表、缺依赖…一律回退
    return null;
  }
}
