/**
 * CC Switch 数据库的只读访问层。
 *
 * CC Switch 把供应商配置与用量都放在 ~/.cc-switch/cc-switch.db 这一个 SQLite 里。
 * 本模块只读打开、用完即关：CC Switch 可能在任意时刻改写这个文件，长期持有
 * 句柄会读到旧数据。
 *
 * 安全约定：这里读出来的 ANTHROPIC_AUTH_TOKEN 只在服务端内存中使用，
 * 不写日志、不回传前端。
 */
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';

const require = createRequire(import.meta.url);

/** 数据库路径，可用 CC_SWITCH_DB_PATH 覆盖（测试或非默认安装时用）。 */
export function get_cc_switch_db_path(): string {
  const configured = process.env.CC_SWITCH_DB_PATH?.trim();
  return configured ? configured : join(homedir(), '.cc-switch', 'cc-switch.db');
}

/**
 * 只读打开数据库执行回调，结束后关闭。
 * 文件不存在、被占用、缺依赖或回调抛错时返回 null。
 */
export function with_cc_switch_database<T>(callback: (database: Database) => T): T | null {
  let database: Database | null = null;
  try {
    const DatabaseConstructor = require('better-sqlite3') as typeof import('better-sqlite3');
    database = new DatabaseConstructor(get_cc_switch_db_path(), {
      readonly: true,
      fileMustExist: true,
      timeout: 2000,
    });
    return callback(database);
  } catch {
    return null;
  } finally {
    try {
      database?.close();
    } catch {
      // 关闭失败不影响已经拿到的结果。
    }
  }
}
