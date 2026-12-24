import assert from 'node:assert/strict';
import test from 'node:test';

import { compareVersions, createDesktopUpdater, selectReleaseAsset } from '../updater.js';

test('10: version comparison follows semver order', () => {
  assert.equal(compareVersions('1.2.0', '1.1.2'), 1);
  assert.equal(compareVersions('v1.2.0', '1.2.0'), 0);
  assert.equal(compareVersions('1.2.0', '1.10.0'), -1);
  assert.equal(compareVersions('1.2.0-beta.1', '1.2.0'), -1);
  assert.equal(compareVersions('1.2.0', '1.2.0-beta.1'), 1);
});

test('10: release asset selection picks the matching platform and arch', () => {
  const assets = [
    { name: 'VisualClaudeCode-1.2.0-mac-arm64.dmg', browser_download_url: 'https://x/mac-arm64' },
    { name: 'VisualClaudeCode-1.2.0-win-x64.exe', browser_download_url: 'https://x/win-x64', size: 100 },
    { name: 'VisualClaudeCode-1.2.0-linux-x64.AppImage', browser_download_url: 'https://x/linux' },
  ];
  assert.equal(selectReleaseAsset(assets, { platform: 'win32', arch: 'x64' }).name, 'VisualClaudeCode-1.2.0-win-x64.exe');
  assert.equal(selectReleaseAsset(assets, { platform: 'darwin', arch: 'arm64' }).name, 'VisualClaudeCode-1.2.0-mac-arm64.dmg');
  assert.equal(selectReleaseAsset(assets, { platform: 'win32', arch: 'arm64' }), null);
});

test('10: dev builds are disabled and never check', async () => {
  let fetched = false;
  const updater = createDesktopUpdater({
    currentVersion: '1.2.0',
    updatesDir: '/tmp/never-used',
    isPackaged: false,
    fetchImpl: async () => { fetched = true; return { ok: true, json: async () => ({}) }; },
  });
  const state = await updater.check();
  assert.equal(state.status, 'disabled');
  assert.equal(fetched, false);
  assert.equal(updater.install().ok, false);
});

test('10: newer release with matching asset becomes available; same version is up to date', async () => {
  const release = {
    tag_name: 'v1.3.0',
    html_url: 'https://github.com/x/y/releases/tag/v1.3.0',
    assets: [
      { name: 'VisualClaudeCode-1.3.0-win-x64.exe', browser_download_url: 'https://x/a.exe', size: 1234, digest: 'sha256:abc' },
    ],
  };
  const updater = createDesktopUpdater({
    currentVersion: '1.2.0',
    updatesDir: '/tmp/never-used',
    platform: 'win32',
    arch: 'x64',
    isPackaged: true,
    fetchImpl: async () => ({ ok: true, json: async () => release }),
  });
  const state = await updater.check();
  assert.equal(state.status, 'available');
  assert.equal(state.latestVersion, '1.3.0');
  assert.equal(state.asset.name, 'VisualClaudeCode-1.3.0-win-x64.exe');
  assert.equal(state.asset.digest, 'sha256:abc');

  const latest = createDesktopUpdater({
    currentVersion: '1.3.0',
    updatesDir: '/tmp/never-used',
    platform: 'win32',
    arch: 'x64',
    isPackaged: true,
    fetchImpl: async () => ({ ok: true, json: async () => release }),
  });
  const upToDate = await latest.check();
  assert.equal(upToDate.status, 'up_to_date');
});

test('10: check failure reports error and keeps current version', async () => {
  const updater = createDesktopUpdater({
    currentVersion: '1.2.0',
    updatesDir: '/tmp/never-used',
    isPackaged: true,
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  const state = await updater.check();
  assert.equal(state.status, 'error');
  assert.ok(state.error.includes('503'));
  assert.equal(state.currentVersion, '1.2.0');
});
