import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import {
  encode_cc_switch_model_selection,
  resolve_cc_switch_env_for_selection,
} from '@/modules/cc_switch/index.js';
import { buildCCSwitchModelCatalog } from '../list/claude/cc-switch-models.js';
import { createProviderModelsService } from '../services/provider-models.service.js';

type Fixture = {
  path: string;
  cleanup: () => void;
};

const withFixtureDb = (
  providers: Array<{
    id: string;
    name: string;
    env: Record<string, string>;
    isCurrent?: boolean;
  }>,
): Fixture => {
  const dir = mkdtempSync(join(tmpdir(), 'cc-switch-binding-'));
  const dbPath = join(dir, 'cc-switch.db');
  const db = new Database(dbPath);
  db.exec('CREATE TABLE providers (id TEXT, name TEXT, settings_config TEXT, is_current INTEGER, sort_index INTEGER, app_type TEXT)');
  const insert = db.prepare('INSERT INTO providers VALUES (?, ?, ?, ?, ?, ?)');
  providers.forEach((provider, index) => {
    insert.run(
      provider.id,
      provider.name,
      JSON.stringify({ env: provider.env }),
      provider.isCurrent ? 1 : 0,
      index,
      'claude',
    );
  });
  db.close();
  const original = process.env.CC_SWITCH_DB_PATH;
  process.env.CC_SWITCH_DB_PATH = dbPath;
  return {
    path: dbPath,
    cleanup: () => {
      if (original === undefined) delete process.env.CC_SWITCH_DB_PATH;
      else process.env.CC_SWITCH_DB_PATH = original;
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

test('1/2/20: same-name models from two providers stay separate and fixed selection hits the chosen provider', async () => {
  const fixture = withFixtureDb([
    {
      id: 'provider-a',
      name: '供应商A',
      isCurrent: true,
      env: { ANTHROPIC_BASE_URL: 'https://a.example', ANTHROPIC_AUTH_TOKEN: 'token-a', ANTHROPIC_MODEL: 'shared-model' },
    },
    {
      id: 'provider-b',
      name: '供应商B',
      env: { ANTHROPIC_BASE_URL: 'https://b.example', ANTHROPIC_AUTH_TOKEN: 'token-b', ANTHROPIC_MODEL: 'shared-model' },
    },
  ]);
  try {
    const catalog = await buildCCSwitchModelCatalog();
    assert.ok(catalog);
    const shared = catalog.OPTIONS.filter((option) => option.modelId === 'shared-model');
    assert.equal(shared.length, 2, 'A and B both list the shared model');
    assert.deepEqual(shared.map((option) => option.providerName).sort(), ['供应商A', '供应商B']);

    const fixedA = encode_cc_switch_model_selection('provider-a', 'shared-model');
    const resolvedA = resolve_cc_switch_env_for_selection(fixedA);
    assert.equal(resolvedA.status, 'ok');
    assert.equal(resolvedA.status === 'ok' && resolvedA.env?.ANTHROPIC_BASE_URL, 'https://a.example');
    assert.equal(resolvedA.status === 'ok' && resolvedA.env?.ANTHROPIC_MODEL, 'shared-model');

    // 即使把全局当前供应商改成 B（重建数据库），固定选择仍指向 A
    fixture.cleanup();
    const switched = withFixtureDb([
      {
        id: 'provider-a',
        name: '供应商A',
        env: { ANTHROPIC_BASE_URL: 'https://a.example', ANTHROPIC_AUTH_TOKEN: 'token-a', ANTHROPIC_MODEL: 'shared-model' },
      },
      {
        id: 'provider-b',
        name: '供应商B',
        isCurrent: true,
        env: { ANTHROPIC_BASE_URL: 'https://b.example', ANTHROPIC_AUTH_TOKEN: 'token-b', ANTHROPIC_MODEL: 'shared-model' },
      },
    ]);
    try {
      const stillA = resolve_cc_switch_env_for_selection(fixedA);
      assert.equal(stillA.status, 'ok');
      assert.equal(stillA.status === 'ok' && stillA.env?.ANTHROPIC_BASE_URL, 'https://a.example');

      const follow = resolve_cc_switch_env_for_selection('default');
      assert.deepEqual(follow, { status: 'ok', env: null }, 'follow mode does not inject any provider');
    } finally {
      switched.cleanup();
    }
    return;
  } finally {
    fixture.cleanup();
  }
});

test('1: deleted provider, removed model and missing base url block the send', () => {
  const fixture = withFixtureDb([
    {
      id: 'provider-a',
      name: '供应商A',
      isCurrent: true,
      env: { ANTHROPIC_BASE_URL: 'https://a.example', ANTHROPIC_MODEL: 'shared-model' },
    },
    {
      id: 'provider-broken',
      name: '配置异常',
      env: { ANTHROPIC_MODEL: 'shared-model' },
    },
  ]);
  try {
    const deleted = resolve_cc_switch_env_for_selection(
      encode_cc_switch_model_selection('provider-gone', 'shared-model'),
    );
    assert.equal(deleted.status, 'invalid');
    assert.equal(deleted.status === 'invalid' && deleted.code, 'PROVIDER_MISSING');

    const missingModel = resolve_cc_switch_env_for_selection(
      encode_cc_switch_model_selection('provider-a', 'other-model'),
    );
    assert.equal(missingModel.status, 'invalid');
    assert.equal(missingModel.status === 'invalid' && missingModel.code, 'MODEL_MISSING');

    const broken = resolve_cc_switch_env_for_selection(
      encode_cc_switch_model_selection('provider-broken', 'shared-model'),
    );
    assert.equal(broken.status, 'invalid');
    assert.equal(broken.status === 'invalid' && broken.code, 'PROVIDER_INVALID');

    const ambiguousLegacy = resolve_cc_switch_env_for_selection('shared-model');
    assert.equal(ambiguousLegacy.status, 'invalid');
    assert.equal(ambiguousLegacy.status === 'invalid' && ambiguousLegacy.code, 'AMBIGUOUS_MODEL');
  } finally {
    fixture.cleanup();
  }
});

test('1: configured database path is used by catalog and selection resolution alike', () => {
  const fixture = withFixtureDb([
    {
      id: 'custom-provider',
      name: '自定义库供应商',
      isCurrent: true,
      env: { ANTHROPIC_BASE_URL: 'https://custom.example', ANTHROPIC_MODEL: 'custom-only-model' },
    },
  ]);
  try {
    const resolved = resolve_cc_switch_env_for_selection(
      encode_cc_switch_model_selection('custom-provider', 'custom-only-model'),
    );
    assert.equal(resolved.status, 'ok');
    assert.equal(resolved.status === 'ok' && resolved.env?.ANTHROPIC_BASE_URL, 'https://custom.example');
  } finally {
    fixture.cleanup();
  }
});

test('20: project explicit preference wins over latest session and "follow" is a valid preference', () => {
  const settings = new Map<string, string>();
  const fakeSessions = {
    getSessionById: () => null,
    setSessionModel: () => {},
    setSessionEffort: () => {},
    setSessionPermissionMode: () => {},
    getLatestProjectSelection: () => ({ model: 'session-model', effort: 'high', permission_mode: 'default' }),
  };
  const service = createProviderModelsService({
    catalog: {} as never,
    sessions: fakeSessions as never,
    settings: {
      get: (key: string) => settings.get(key) ?? null,
      set: (key: string, value: string) => { settings.set(key, value); },
    },
    resolveProvider: () => ({ models: {} as never }),
  });

  const before = service.resolveProjectSelection('claude', '/tmp/project-x');
  assert.equal(before.model, 'session-model');
  assert.equal(before.modelSource, 'session');

  const fixed = encode_cc_switch_model_selection('provider-a', 'shared-model');
  service.setProjectSelection('claude', '/tmp/project-x', fixed);
  const after = service.resolveProjectSelection('claude', '/tmp/project-x');
  assert.equal(after.model, fixed);
  assert.equal(after.modelSource, 'project');

  // 显式选择「跟随 Claude」同样覆盖旧的会话模型
  service.setProjectSelection('claude', '/tmp/project-x', 'default');
  const follow = service.resolveProjectSelection('claude', '/tmp/project-x');
  assert.equal(follow.model, 'default');
  assert.equal(follow.modelSource, 'project');

  // 另一个项目互不影响
  const other = service.resolveProjectSelection('claude', '/tmp/project-y');
  assert.equal(other.model, 'session-model');
});
