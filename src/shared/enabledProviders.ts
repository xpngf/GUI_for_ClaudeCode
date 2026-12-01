import type { LLMProvider } from '@/shared/types';

/**
 * 前端启用的提供商，必须与后端环境变量 ENABLED_PROVIDERS 保持一致。
 *
 * 本机只用 Claude：Codex、Cursor、OpenCode 都没有会话，留着只会多出
 * 模型请求、CLI 探测和空白入口。要恢复某一家，在这里加回，同时把
 * ENABLED_PROVIDERS 设为同样的值。
 */
export const ENABLED_PROVIDERS: LLMProvider[] = ['claude'];

export function is_provider_enabled(provider: LLMProvider): boolean {
  return ENABLED_PROVIDERS.includes(provider);
}
