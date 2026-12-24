import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import {
  LocalServerController,
  SERVER_STATE,
  redactDiagnosticText,
} from '../localServer.js';

/** 假子进程：可手动触发 error / exit，与真实 ChildProcess 的事件面一致。 */
class FakeChild extends EventEmitter {
  constructor(command, args, options) {
    super();
    this.command = command;
    this.args = args;
    this.options = options;
    this.stdout = new EventEmitter();
    this.stderr = new EventEmitter();
    this.killed = false;
  }

  kill() {
    this.killed = true;
    queueMicrotask(() => this.emit('exit', null, 'SIGTERM'));
    return true;
  }

  unref() {}
}

/**
 * 构造带注入依赖的控制器：探活立即可控，重启定时器手动触发，避免测试真的等待 3 秒。
 */
function createController({ probeSequence = [true], portAvailable = true, freePort = 4321 } = {}) {
  const spawns = [];
  const pendingRestartTimers = [];
  let probeIndex = 0;

  const controller = new LocalServerController({
    appRoot: process.cwd(),
    settingsPath: `${process.cwd()}/.tmp-desktop-settings.json`,
    appVersion: '1.2.0',
    serverStartTimeoutMs: 15,
    spawnProcess: (command, args, options) => {
      const child = new FakeChild(command, args, options);
      spawns.push(child);
      return child;
    },
    probeServer: async () => {
      const value = probeSequence[Math.min(probeIndex, probeSequence.length - 1)];
      probeIndex += 1;
      return typeof value === 'function' ? value() : value;
    },
    probePort: async () => portAvailable,
    allocatePort: async () => freePort,
    scheduleTimer: (callback, ms) => {
      // 重启等待与稳定运行计时用假定时器；探活轮询用短延迟真实定时器
      if (ms <= 300) return setTimeout(callback, 0);
      const timer = { callback, ms, cleared: false };
      pendingRestartTimers.push(timer);
      return timer;
    },
    cancelTimer: (timer) => {
      if (timer && typeof timer === 'object' && 'cleared' in timer) {
        timer.cleared = true;
      } else {
        clearTimeout(timer);
      }
    },
  });

  const fireRestartTimers = () => {
    for (const timer of pendingRestartTimers.splice(0)) {
      if (!timer.cleared && timer.ms >= 3000) timer.callback();
    }
  };

  return { controller, spawns, fireRestartTimers, pendingRestartTimers };
}

const withServerEntry = async (fn) => {
  const original = process.env.ELECTRON_SERVER_ENTRY;
  const originalForce = process.env.ELECTRON_FORCE_OWN_SERVER;
  const originalDev = process.env.ELECTRON_DEV_URL;
  process.env.ELECTRON_SERVER_ENTRY = '/fake/dist-server/server/index.js';
  process.env.ELECTRON_FORCE_OWN_SERVER = '1';
  delete process.env.ELECTRON_DEV_URL;
  try {
    return await fn();
  } finally {
    if (original === undefined) delete process.env.ELECTRON_SERVER_ENTRY;
    else process.env.ELECTRON_SERVER_ENTRY = original;
    if (originalForce === undefined) delete process.env.ELECTRON_FORCE_OWN_SERVER;
    else process.env.ELECTRON_FORCE_OWN_SERVER = originalForce;
    if (originalDev === undefined) delete process.env.ELECTRON_DEV_URL;
    else process.env.ELECTRON_DEV_URL = originalDev;
  }
};

test('27/04: concurrent ensureLocalServer creates exactly one process', async () => {
  await withServerEntry(async () => {
    const { controller, spawns } = createController();
    const [a, b, c] = await Promise.all([
      controller.ensureLocalServer(),
      controller.ensureLocalServer(),
      controller.ensureLocalServer(),
    ]);
    assert.equal(a, b);
    assert.equal(b, c);
    assert.equal(spawns.length, 1);
    assert.equal(controller.getServerStatus().state, SERVER_STATE.RUNNING);
    assert.equal(controller.getLocalServerUrl(), 'http://localhost:3002');
    await controller.shutdownOwnedServer();
  });
});

test('27/04: error and exit for the same process are handled once', async () => {
  await withServerEntry(async () => {
    const { controller, spawns } = createController();
    await controller.ensureLocalServer();
    const child = spawns[0];
    child.emit('error', new Error('spawn failed'));
    child.emit('exit', 1, null);

    const status = controller.getServerStatus();
    assert.equal(status.retryCount, 1, 'only one retry scheduled');
    assert.equal(status.url, null, 'stale url cleared on failure');
    assert.equal(status.state, SERVER_STATE.RETRYING);
    const restartLogs = controller.getStartupLogs().filter((line) => line.includes('restarting server'));
    assert.equal(restartLogs.length, 1);
    await controller.shutdownOwnedServer();
  });
});

test('27/04: five failed restarts end in failed state, manual retry recovers', async () => {
  await withServerEntry(async () => {
    let healthy = true;
    const { controller, spawns, fireRestartTimers } = createController({
      probeSequence: [() => healthy],
    });
    await controller.ensureLocalServer();
    assert.equal(spawns.length, 1);
    healthy = false;

    // 初始失败 + 5 次重试，每次都以 error 结束
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      spawns[spawns.length - 1].emit('error', new Error(`crash ${attempt}`));
      fireRestartTimers();
    }
    // 第 5 次重启生成的进程再失败 -> 达到上限
    spawns[spawns.length - 1].emit('error', new Error('crash final'));

    const failed = controller.getServerStatus();
    assert.equal(failed.state, SERVER_STATE.FAILED);
    assert.equal(failed.url, null);
    assert.equal(failed.retryCount, 5);
    assert.ok(failed.lastError);

    // 手动重试：重置计数并重新探活
    healthy = true;
    const url = await controller.retryLocalServer();
    assert.equal(url, 'http://localhost:3002');
    const recovered = controller.getServerStatus();
    assert.equal(recovered.state, SERVER_STATE.RUNNING);
    assert.equal(recovered.retryCount, 0);
    assert.equal(recovered.url, 'http://localhost:3002');
    await controller.shutdownOwnedServer();
  });
});

test('27/04: occupied default port falls back to a free port', async () => {
  await withServerEntry(async () => {
    const { controller, spawns } = createController({ portAvailable: false, freePort: 4399 });
    const url = await controller.ensureLocalServer();
    assert.equal(url, 'http://localhost:4399');
    assert.equal(spawns[0].options.env.SERVER_PORT, '4399');
    await controller.shutdownOwnedServer();
  });
});

test('27/04: shutdown cancels a pending restart timer', async () => {
  await withServerEntry(async () => {
    const { controller, spawns, fireRestartTimers } = createController();
    await controller.ensureLocalServer();
    spawns[0].emit('exit', 1, null);
    assert.equal(controller.getServerStatus().retryCount, 1);

    await controller.shutdownOwnedServer();
    fireRestartTimers();
    assert.equal(spawns.length, 1, 'no restart after shutdown');
    assert.equal(controller.getServerStatus().state, SERVER_STATE.STOPPED);
  });
});

test('26: diagnostic export redacts credentials and home paths', () => {
  const home = 'C:\\Users\\私人用户';
  const raw = JSON.stringify({
    home,
    key: 'sk-abcdef1234567890',
    env: 'ANTHROPIC_AUTH_TOKEN=super-secret-value',
    header: 'Authorization: Bearer abc.def.ghi',
  });
  const redacted = redactDiagnosticText(raw, { homeDir: home });
  assert.ok(!redacted.includes('私人用户'));
  assert.ok(!redacted.includes('sk-abcdef1234567890'));
  assert.ok(!redacted.includes('super-secret-value'));
  assert.ok(!redacted.includes('abc.def.ghi'));
  assert.ok(redacted.includes('<USER_HOME>'));
});
