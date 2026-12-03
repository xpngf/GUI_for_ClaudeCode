/**
 * 进程级兜底与取证。
 *
 * 目的有三个：
 * 1. 让「跑一阵子自己消失」这一类问题留下死因，而不是悄无声息地没掉。
 * 2. 区分两类异常：未处理的 Promise 拒绝记录后继续跑；未捕获异常记录后退出，
 *    由外部看门狗重新拉起，避免进程带着损坏的状态继续服务。
 * 3. 每分钟写一次心跳，事后能判断最后活着的时刻。
 *
 * 日志全部落在应用根目录的 logs 下，可用 CLAUDE_GUI_LOG_DIR 覆盖。
 * 本模块只写文件，不打印任何环境变量，避免泄露凭据。
 */
import fs from 'node:fs';
import path from 'node:path';

import { findApplicationRoot, getModuleDirectory } from '@/shared/utils.js';

const module_directory = getModuleDirectory(import.meta.url);
const application_root = findApplicationRoot(module_directory);

/** 心跳间隔：一分钟一次，足够定位最后存活时间，又不至于把磁盘写满。 */
const heartbeat_interval_ms = 60_000;

/** 解析日志目录，环境变量优先，默认应用根目录下的 logs。 */
export function resolve_log_directory(): string {
  const configured = process.env.CLAUDE_GUI_LOG_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(application_root, 'logs');
}

const log_directory = resolve_log_directory();
const port_label = process.env.SERVER_PORT?.trim() || 'default';
const crash_log_file = path.join(log_directory, 'crash.log');
const lifecycle_log_file = path.join(log_directory, 'server-lifecycle.log');
// 按端口区分：同一台机器上跑多个实例时，心跳和 PID 不会互相覆盖。
const heartbeat_file = path.join(log_directory, `heartbeat-${port_label}.txt`);
const pid_file = path.join(log_directory, `server-${port_label}.pid`);

function ensure_log_directory(): void {
  try {
    fs.mkdirSync(log_directory, { recursive: true });
  } catch {
    // 日志目录不可写时只退化为控制台输出；不能因为写日志失败再抛一次异常。
  }
}

function append_log_line(file_path: string, line: string): void {
  try {
    ensure_log_directory();
    fs.appendFileSync(file_path, `${line}\n`, 'utf8');
  } catch {
    // 同上，日志失败不拖垮主流程。
  }
}

/** 把任意异常值转成可读文本，保留堆栈。 */
function describe_error(value: unknown): string {
  if (value instanceof Error) {
    return `${value.name}: ${value.message}\n${value.stack ?? ''}`;
  }
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function heartbeat_line(): string {
  const memory_usage = process.memoryUsage();
  return [
    new Date().toISOString(),
    `pid=${process.pid}`,
    `uptime_seconds=${Math.round(process.uptime())}`,
    `port=${process.env.SERVER_PORT ?? 'default'}`,
    `rss_mb=${Math.round(memory_usage.rss / 1_048_576)}`,
  ].join(' ');
}

function write_heartbeat(): void {
  try {
    ensure_log_directory();
    // 每次覆盖写：文件里永远只有最后一次心跳，便于直接判断最后存活时刻。
    fs.writeFileSync(heartbeat_file, `${heartbeat_line()}\n`, 'utf8');
  } catch {
    // 同 append_log_line。
  }
}

/**
 * 安装进程级兜底。应在服务启动的最早阶段调用一次。
 */
export function install_crash_guard(): void {
  ensure_log_directory();
  append_log_line(
    lifecycle_log_file,
    `[${new Date().toISOString()}] start pid=${process.pid} node=${process.version} `
      + `cwd=${process.cwd()} port=${process.env.SERVER_PORT ?? 'default'}`,
  );

  // 看门狗靠这个文件和心跳判断「进程还活着」，避免只凭 PID 判断被复用的进程号骗过。
  try {
    fs.writeFileSync(
      pid_file,
      `${JSON.stringify({
        pid: process.pid,
        started_at: new Date().toISOString(),
        port: process.env.SERVER_PORT ?? 'default',
      })}\n`,
      'utf8',
    );
  } catch {
    // 写不了 PID 文件不影响服务本身。
  }

  process.on('unhandledRejection', (reason) => {
    append_log_line(
      crash_log_file,
      `[${new Date().toISOString()}] unhandledRejection pid=${process.pid}\n${describe_error(reason)}`,
    );
    console.error('[crash_guard] 未处理的 Promise 拒绝，已记录并继续运行:', reason);
  });

  process.on('uncaughtException', (error) => {
    // stdout 管道断开时（例如桌面端父进程先退出），console 写入会抛 EPIPE。
    // 这只是日志通道断了，进程状态是好的，不能让它把整个服务带走。
    if (error && typeof error === 'object' && (error as { code?: string }).code === 'EPIPE') {
      return;
    }
    append_log_line(
      crash_log_file,
      `[${new Date().toISOString()}] uncaughtException pid=${process.pid}\n${describe_error(error)}`,
    );
    console.error('[crash_guard] 未捕获异常，记录后退出，交给看门狗重启:', error);
    // Node 官方建议：uncaughtException 之后进程状态不可信，尽快退出。
    // 这里不能用 unref：否则事件循环一空，进程会以 0 提前退出，退出码失去意义。
    setTimeout(() => process.exit(1), 500);
  });

  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGBREAK'] as const) {
    try {
      process.once(signal, () => {
        append_log_line(
          lifecycle_log_file,
          `[${new Date().toISOString()}] signal ${signal} pid=${process.pid} `
            + `uptime_seconds=${Math.round(process.uptime())}`,
        );
      });
    } catch {
      // 某些信号在部分平台不存在，忽略即可。
    }
  }

  process.on('exit', (code) => {
    append_log_line(
      lifecycle_log_file,
      `[${new Date().toISOString()}] exit code=${code} pid=${process.pid} `
        + `uptime_seconds=${Math.round(process.uptime())}`,
    );
    try {
      fs.unlinkSync(pid_file);
    } catch {
      // 被强杀时这个文件会留下，看门狗会用心跳时间判断它是否过期。
    }
  });

  write_heartbeat();
  const heartbeat_timer = setInterval(write_heartbeat, heartbeat_interval_ms);
  // 心跳定时器不阻止进程退出。
  heartbeat_timer.unref();
}
