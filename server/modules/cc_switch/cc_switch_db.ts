/**
 * CC Switch 数据库的只读访问层。
 *
 * CC Switch 把供应商配置与用量都放在 ~/.cc-switch/cc-switch.db 这一个 SQLite 里。
 * 本模块只读打开、用完即关：CC Switch 可能在任意时刻改写这个文件，长期持有
 * 句柄会读到旧数据。
 *
 * 安全约定：这里读出来的 ANTHROPIC_AUTH_TOKEN 只在服务端内存中使用，
 * 不写日志、不回传前端。
 *
 * 所有读取入口（模型目录、用量、余额、运行时环境）都必须经过本模块，保证
 * CC_SWITCH_DB_PATH 覆盖在每一处生效，并且「未安装 / 不可读 / 配置错误 / 无记录」
 * 能被区分开，而不是统一当成空数据。
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';

const require = createRequire(import.meta.url);

/** 数据库当前状态。`ok` 之外的取值都表示没有可用数据，调用方需按原因展示。 */
export type CcSwitchDbStatus = 'ok' | 'not_installed' | 'unreadable' | 'error';

export type CcSwitchDbResult<T> =
  | { status: 'ok'; value: T }
  | { status: Exclude<CcSwitchDbStatus, 'ok'> };

/** 数据库路径，可用 CC_SWITCH_DB_PATH 覆盖（测试或非默认安装时用）。 */
export function get_cc_switch_db_path(): string {
  const configured = process.env.CC_SWITCH_DB_PATH?.trim();
  return configured ? configured : join(homedir(), '.cc-switch', 'cc-switch.db');
}

/** 带状态信息的只读数据库访问。 */
export function read_cc_switch_database<T>(callback: (database: Database) => T): CcSwitchDbResult<T> {
  const db_path = get_cc_switch_db_path();
  if (!existsSync(db_path)) {
    return { status: 'not_installed' };
  }

  let database: Database | null = null;
  try {
    const DatabaseConstructor = require('better-sqlite3') as typeof import('better-sqlite3');
    database = new DatabaseConstructor(db_path, {
      readonly: true,
      fileMustExist: true,
      timeout: 2000,
    });
  } catch {
    // 文件存在但打不开：权限不足、文件损坏、依赖缺失或正在被独占锁定。
    return { status: 'unreadable' };
  }

  try {
    return { status: 'ok', value: callback(database) };
  } catch {
    // 缺表、查询失败、回调抛错都属于读取错误，交给调用方决定回退方式。
    return { status: 'error' };
  } finally {
    try {
      database.close();
    } catch {
      // 关闭失败不影响已经拿到的结果。
    }
  }
}

/**
 * 只读打开数据库执行回调，结束后关闭。
 * 保留旧签名用于不关心失败原因的调用方；需要区分状态时使用 read_cc_switch_database。
 */
export function with_cc_switch_database<T>(callback: (database: Database) => T): T | null {
  const result = read_cc_switch_database(callback);
  return result.status === 'ok' ? result.value : null;
}
