import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { decode_cc_switch_model_selection } from '@/modules/cc_switch/index.js';
import { buildCCSwitchModelCatalog } from '../list/claude/cc-switch-models.js';

test('model catalog reads the configured CC Switch database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-test-'));
  const dbPath = join(dir, 'cc-switch.db');
  const original = process.env.CC_SWITCH_DB_PATH;
  try {
    const db = new Database(dbPath);
    db.exec('CREATE TABLE providers (id TEXT, name TEXT, settings_config TEXT, is_current INTEGER, sort_index INTEGER, app_type TEXT)');
    db.prepare('INSERT INTO providers VALUES (?, ?, ?, ?, ?, ?)').run(
      'provider-a',
      'Test',
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://a.example', ANTHROPIC_MODEL: 'custom-model' } }),
      1,
      0,
      'claude',
    );
    db.close();
    process.env.CC_SWITCH_DB_PATH = dbPath;
    const catalog = await buildCCSwitchModelCatalog();
    const option = catalog?.OPTIONS.find((item) => item.modelId === 'custom-model');
    assert.ok(option, 'catalog lists the provider model');
    assert.equal(option.providerId, 'provider-a');
    assert.equal(option.label, 'Test · custom-model');
    assert.deepEqual(decode_cc_switch_model_selection(option.value), {
      providerId: 'provider-a',
      modelId: 'custom-model',
    });
  } finally {
    if (original === undefined) delete process.env.CC_SWITCH_DB_PATH;
    else process.env.CC_SWITCH_DB_PATH = original;
    rmSync(dir, { recursive: true, force: true });
  }
});
