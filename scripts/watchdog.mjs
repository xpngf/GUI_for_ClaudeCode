/**
 * Visual Claude Code 看门狗。
 *
 * 判断顺序：
 * 1. /health 正常 -> 什么都不做。
 * 2. 心跳文件还新鲜（默认 3 分钟内）-> 进程大概率活着，只记录不重启。
 * 3. 端口被别的程序占着 -> 不重启，避免把别人的服务挤掉。
 * 4. 其余情况 -> 调 server_launcher 拉起，最多等 30 秒确认恢复。
 *
 * 由计划任务每 5 分钟运行一次；也可以手动运行。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { is_port_listening, start_server } from './server_launcher.mjs';

const script_directory = path.dirname(fileURLToPath(import.meta.url));
const application_directory = path.dirname(script_directory);
const log_directory = path.join(application_directory, 'logs');
const watchdog_log_path = path.join(log_directory, 'watchdog.log');
const heartbeat_path = path.join(log_directory, 'heartbeat-3002.txt');
const pid_path = path.join(log_directory, 'server-3002.pid');

const health_url = 'http://127.0.0.1:3002/health';
const heartbeat_stale_ms = 3 * 60 * 1000;

fs.mkdirSync(log_directory, { recursive: true });

function write_log(message) {
  try {
    fs.appendFileSync(watchdog_log_path, `[${new Date().toISOString()}] ${message}\n`, 'utf8');
  } catch {
    // 写日志失败不能拖垮看门狗。
  }
}

async function health_ok() {
  try {
    const response = await fetch(health_url, { signal: AbortSignal.timeout(5000) });
    return response.ok;
  } catch {
    return false;
  }
}

/** 心跳文件足够新，说明服务进程最近还活着。 */
function heartbeat_fresh() {
  try {
    const stats = fs.statSync(heartbeat_path);
    return Date.now() - stats.mtimeMs < heartbeat_stale_ms;
  } catch {
    return false;
  }
}

/** 读取服务自己写下的 PID；文件不存在或损坏时返回 null。 */
function read_server_pid() {
  try {
    const parsed = JSON.parse(fs.readFileSync(pid_path, 'utf8'));
    return Number.isInteger(parsed.pid) ? parsed.pid : null;
  } catch {
    return null;
  }
}

function process_alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (await health_ok()) {
    return 0;
  }

  // 进程还在、心跳也新鲜，才算活着：崩溃后 PID 已消失，要立刻拉起，
  // 不能因为几十秒前的心跳还没过期就干等下一轮。
  const server_pid = read_server_pid();
  if (server_pid && process_alive(server_pid) && heartbeat_fresh()) {
    write_log(`health check failed but pid ${server_pid} is alive with a fresh heartbeat; waiting instead of restarting`);
    return 0;
  }

  if (await is_port_listening(3002)) {
    write_log('port 3002 is listening but /health failed and heartbeat is stale; not restarting');
    return 0;
  }

  write_log('server is down; starting it');
  let launch_result;
  try {
    launch_result = await start_server();
  } catch (error) {
    write_log(`failed to launch: ${error?.message ?? error}`);
    return 1;
  }
  write_log(`launch result ${JSON.stringify(launch_result)}`);

  for (let attempt = 1; attempt <= 30; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    if (await health_ok()) {
      write_log(`server recovered after ${attempt}s`);
      return 0;
    }
  }

  write_log('server did not recover within 30s');
  return 1;
}

process.exit(await main());
