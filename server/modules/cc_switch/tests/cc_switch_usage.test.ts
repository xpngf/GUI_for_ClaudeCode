import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { build_usage_window, get_cc_switch_usage } from '../cc_switch_usage.service.js';

const createDb = (setup: (db: Database.Database) => void) => {
  const dir = mkdtempSync(join(tmpdir(), 'cc-usage-'));
  const dbPath = join(dir, 'cc-switch.db');
  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE proxy_request_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      app_type TEXT,
      created_at INTEGER,
      input_tokens INTEGER,
      output_tokens INTEGER,
      cache_read_tokens INTEGER,
      cache_creation_tokens INTEGER,
      total_cost_usd REAL
    );
    CREATE TABLE usage_daily_rollups (
      app_type TEXT,
      date TEXT,
      request_count INTEGER,
      input_tokens INTEGER,
      output_tokens INTEGER,
      cache_read_tokens INTEGER,
      cache_creation_tokens INTEGER,
      total_cost_usd REAL
    );
  `);
  setup(db);
  db.close();
  const original = process.env.CC_SWITCH_DB_PATH;
  process.env.CC_SWITCH_DB_PATH = dbPath;
  return {
    cleanup: () => {
      if (original === undefined) delete process.env.CC_SWITCH_DB_PATH;
      else process.env.CC_SWITCH_DB_PATH = original;
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

const localDate = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  new Date(year, month - 1, day, hour, minute, 0, 0);

const epochSeconds = (date: Date) => Math.floor(date.getTime() / 1000);

test('03: today counts only from local midnight', () => {
  const fixture = createDb((db) => {
    const insert = db.prepare(
      'INSERT INTO proxy_request_logs (app_type, created_at, input_tokens, output_tokens, total_cost_usd) VALUES (?, ?, 10, 5, 0.01)',
    );
    insert.run('claude', epochSeconds(localDate(2025, 12, 22, 23, 50)));
    insert.run('claude', epochSeconds(localDate(2025, 12, 23, 0, 10)));
  });
  try {
    const summary = get_cc_switch_usage(1, localDate(2025, 12, 23, 10));
    assert.equal(summary.daily.length, 1);
    assert.equal(summary.daily[0].date, '2025-12-23');
    assert.equal(summary.totals.requests, 1);
    assert.equal(summary.since, '2025-12-23');
    assert.equal(summary.until, '2025-12-24');
  } finally {
    fixture.cleanup();
  }
});

test('03: 7-day window includes 17th–23rd only (rollups)', () => {
  const fixture = createDb((db) => {
    const insert = db.prepare(
      'INSERT INTO usage_daily_rollups (app_type, date, request_count, input_tokens, output_tokens, total_cost_usd) VALUES (?, ?, ?, 10, 5, 0.01)',
    );
    for (let day = 16; day <= 23; day += 1) {
      insert.run('claude', `2025-12-${day}`, 10);
    }
  });
  try {
    const summary = get_cc_switch_usage(7, localDate(2025, 12, 23, 10));
    assert.equal(summary.since, '2025-12-17');
    assert.equal(summary.until, '2025-12-24');
    assert.equal(summary.daily.length, 7);
    assert.equal(summary.daily[0].date, '2025-12-17');
    assert.equal(summary.daily[6].date, '2025-12-23');
    assert.equal(summary.totals.requests, 70);
  } finally {
    fixture.cleanup();
  }
});

test('03: history from rollups + today from request logs are merged per date, never summed', () => {
  const now = localDate(2025, 12, 23, 10);
  const fixture = createDb((db) => {
    db.prepare(
      'INSERT INTO usage_daily_rollups (app_type, date, request_count, input_tokens, output_tokens, total_cost_usd) VALUES (?, ?, ?, 100, 50, 0.5)',
    ).run('claude', '2025-12-21', 4);
    // 同一天既有汇总又有明细：只能取明细一次
    db.prepare(
      'INSERT INTO usage_daily_rollups (app_type, date, request_count, input_tokens, output_tokens, total_cost_usd) VALUES (?, ?, ?, 100, 50, 0.5)',
    ).run('claude', '2025-12-23', 99);
    db.prepare(
      'INSERT INTO proxy_request_logs (app_type, created_at, input_tokens, output_tokens, total_cost_usd) VALUES (?, ?, 10, 5, 0.01)',
    ).run('claude', epochSeconds(localDate(2025, 12, 23, 0, 10)));
    db.prepare(
      'INSERT INTO proxy_request_logs (app_type, created_at, input_tokens, output_tokens, total_cost_usd) VALUES (?, ?, 10, 5, 0.01)',
    ).run('claude', epochSeconds(localDate(2025, 12, 23, 0, 20)));
  });
  try {
    const summary = get_cc_switch_usage(7, now);
    const byDate = Object.fromEntries(summary.daily.map((day) => [day.date, day]));
    assert.equal(byDate['2025-12-21'].source, 'daily_rollups');
    assert.equal(byDate['2025-12-21'].requests, 4);
    assert.equal(byDate['2025-12-23'].source, 'request_logs');
    assert.equal(byDate['2025-12-23'].requests, 2, 'rollup for the same day must not be added');
    // 其余日期补零
    assert.equal(byDate['2025-12-22'].requests, 0);
    assert.equal(summary.totals.requests, 6);
    assert.ok(summary.notes.length > 0);
  } finally {
    fixture.cleanup();
  }
});

test('03: month and year crossings produce the right window dates', () => {
  const yearWindow = build_usage_window(7, localDate(2026, 1, 2, 9));
  assert.deepEqual(yearWindow.dates, [
    '2025-12-27', '2025-12-28', '2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02',
  ]);
  const monthWindow = build_usage_window(1, localDate(2025, 12, 31, 23, 59));
  assert.deepEqual(monthWindow.dates, ['2025-12-31']);
  assert.equal(monthWindow.end_date, '2026-01-01');
  const thirty = build_usage_window(30, localDate(2025, 12, 23, 10));
  assert.equal(thirty.dates.length, 30);
  assert.equal(thirty.dates[0], '2025-11-24');
});

test('03: empty database reports zero days instead of failing', () => {
  const fixture = createDb(() => {});
  try {
    const summary = get_cc_switch_usage(7, localDate(2025, 12, 23, 10));
    assert.equal(summary.available, true);
    assert.equal(summary.daily.length, 7);
    assert.equal(summary.totals.requests, 0);
  } finally {
    fixture.cleanup();
  }
});
