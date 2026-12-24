import {
  encode_cc_switch_model_selection,
  read_cc_switch_model_catalog,
} from '@/modules/cc_switch/index.js';

import type { ProviderModelOption, ProviderModelsDefinition } from '@/shared/types.js';

/**
 * 模型目录：把 CC Switch 里的「供应商 + 模型」映射成下拉选项。
 *
 * 每个选项的 value 是稳定令牌 `ccswitch:<providerId>:<modelId>`，同名模型属于不同
 * 供应商时各自保留，不再按模型名全局去重。供应商被删除、模型失效或缺少接口地址时
 * 仍然列出来（前端禁用并展示原因），而不是悄悄换成另一个供应商。
 *
 * 数据库不可用或没有记录时返回 null，调用方回退到内置的 Claude 模型目录。
 */

/** 跟随 Claude 当前配置的选项值，不固定供应商、不注入任何供应商环境变量。 */
export const FOLLOW_CLAUDE_MODEL_VALUE = 'default';

/**
 * 组装模型目录。当前供应商排最前，同一供应商内同一个模型只出现一次。
 * 返回 null 表示 CC Switch 不可用或没有记录，调用方应使用内置列表。
 */
export async function buildCCSwitchModelCatalog(): Promise<ProviderModelsDefinition | null> {
  const catalog = read_cc_switch_model_catalog();
  if (catalog.status !== 'ok' || catalog.entries.length === 0) {
    return null;
  }

  const options: ProviderModelOption[] = catalog.entries.map((entry) => {
    const providerSuffix = entry.isCurrent ? '（当前）' : '';
    const baseDescription = `${entry.providerName}${providerSuffix} · 仅本次会话使用该供应商`;
    return {
      value: encode_cc_switch_model_selection(entry.providerId, entry.modelId),
      label: `${entry.providerName} · ${entry.modelId}`,
      description: entry.configError ? `${baseDescription} · 配置异常：${entry.configError}` : baseDescription,
      providerId: entry.providerId,
      modelId: entry.modelId,
      providerName: entry.providerName,
      ...(entry.configError ? { disabled: true, disabledReason: entry.configError } : {}),
    };
  });

  const currentProvider = catalog.entries.find((entry) => entry.isCurrent);
  const head: ProviderModelOption = {
    value: FOLLOW_CLAUDE_MODEL_VALUE,
    label: '跟随 Claude 配置',
    description: currentProvider
      ? `使用 Claude CLI 当前生效的配置（CC Switch 当前供应商：${currentProvider.providerName}）`
      : '使用 Claude CLI 当前生效的配置，不固定供应商',
  };

  return {
    OPTIONS: [head, ...options],
    DEFAULT: FOLLOW_CLAUDE_MODEL_VALUE,
  };
}
