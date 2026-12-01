/**
 * 提供商开关。
 *
 * 用环境变量 ENABLED_PROVIDERS 控制哪些 CLI 提供商参与列表、能力上报、
 * 会话扫描与文件监听。默认只开 claude：本机没有 Codex、Cursor、OpenCode
 * 的会话，开着它们只会多出无用的目录监听和 CLI 探测进程。
 *
 * 想恢复全部提供商，设置 ENABLED_PROVIDERS=claude,codex,cursor,opencode 即可，
 * 不需要改代码。
 */
import type { LLMProvider } from '@/shared/types.js';

const all_providers: LLMProvider[] = ['claude', 'codex', 'cursor', 'opencode'];

/** 读取环境变量，过滤非法值，去重；没有任何合法值时回退到 claude。 */
export function get_enabled_providers(): LLMProvider[] {
  const raw_value = process.env.ENABLED_PROVIDERS?.trim();
  if (!raw_value) {
    return ['claude'];
  }

  const requested = raw_value
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name): name is LLMProvider => (all_providers as string[]).includes(name));

  return requested.length > 0 ? Array.from(new Set(requested)) : ['claude'];
}

export function is_provider_enabled(provider: string): boolean {
  return get_enabled_providers().includes(provider as LLMProvider);
}
