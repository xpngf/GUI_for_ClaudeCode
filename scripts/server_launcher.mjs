/**
 * 后台启动 Visual Claude Code 服务端。
 *
 * 用 Node 自己拉起 Node：子进程 detached、无窗口、输出直接写日志文件。
 * 这样既不依赖已经被禁用的 VBScript，也不受 PowerShell 执行策略限制。
 * 单独运行本文件等同于「启动一次」；watchdog.mjs 复用这里的 start_server。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script_directory = path.dirname(fileURLToPath(import.meta.url));
const application_directory = path.dirname(script_directory);
const log_directory = path.join(application_directory, 'logs');

const default_port = 3002;

/** 端口是否已被监听，用于避免重复启动。 */
export function is_port_listening(port = default_port, timeout_ms = 800) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const finish = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeout_ms);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

function build_log_path(prefix, stamp) {
  return path.join(log_directory, `${prefix}-${stamp}.log`);
}

/**
 * 启动服务端。
 * @returns {{started: boolean, reason?: string, pid?: number, log?: string}}
 */
export async function start_server() {
  if (await is_port_listening(default_port)) {
    return { started: false, reason: 'already_listening' };
  }

  fs.mkdirSync(log_directory, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const log_path = build_log_path('server', stamp);
  const log_fd = fs.openSync(log_path, 'a');

  const entry_path = path.join(application_directory, 'dist-server', 'server', 'index.js');
  if (!fs.existsSync(entry_path)) {
    fs.closeSync(log_fd);
    throw new Error(`Build output missing: ${entry_path}`);
  }

  const node_path = process.env.CLAUDE_GUI_NODE || process.execPath;
  const child = spawn(node_path, [entry_path], {
    cwd: application_directory,
    env: {
      ...process.env,
      SERVER_PORT: String(default_port),
      HOST: '127.0.0.1',
      ENABLED_PROVIDERS: 'claude',
    },
    // detached 让子进程脱离当前控制台；windowsHide 保证不闪窗口。
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log_fd, log_fd],
  });
  child.unref();
  fs.closeSync(log_fd);

  return { started: true, pid: child.pid, log: log_path };
}

// 直接运行本文件时执行一次启动。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await start_server();
    console.log(JSON.stringify(result));
    process.exit(0);
  } catch (error) {
    console.error(String(error?.message ?? error));
    process.exit(1);
  }
}
