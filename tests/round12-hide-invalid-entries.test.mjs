import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAUNCH_PAGE_OPTIONS, LIST_MODE, TOPLIST_SCOPES } from '../src/core/constants.js';
import { TOP_ROUTES, normalizeSourceRoute, parseHashRoute } from '../src/core/router.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Round 12: toplist series fully hidden from nav, list pills, launch page, and settings UI', () => {
  const html = read('index.html');
  assert.ok(!html.includes('data-route="toplist"'));
  assert.ok(!html.includes('排行榜'));

  const options = LAUNCH_PAGE_OPTIONS.map((o) => o.id);
  assert.deepEqual(options, ['home', 'subscription', 'popular']);

  const list = read('src/ui/list-scene.js');
  assert.ok(!list.includes('TOPLIST_SCOPES'));
  assert.ok(!list.includes('activeToplist'));
  assert.ok(!list.includes('defaultTopList'));
  assert.ok(!list.includes('日排行'));
  assert.ok(!list.includes('实时热门 (Popular)'));

  const settings = read('src/ui/settings-scene.js');
  assert.ok(!settings.includes('TOPLIST_SCOPES'));
  assert.ok(!settings.includes('set-default-toplist'));
  assert.ok(!settings.includes('defaultTopList'));
  assert.ok(!settings.includes('排行榜'));

  const app = read('src/app.js');
  assert.ok(!app.includes("safeRoute === 'toplist'"));
  assert.ok(!app.includes('defaultTopList'));
  assert.ok(!app.includes('mode: LIST_MODE.TOPLIST'));
});

test('Round 12: toplist route and stored launchPage fall back to home; protocol constants kept', () => {
  assert.ok(!TOP_ROUTES.includes('toplist'));
  assert.equal(normalizeSourceRoute('toplist'), 'home');
  assert.deepEqual(parseHashRoute('#toplist'), { type: 'top', route: 'home' });
  assert.deepEqual(parseHashRoute('#home'), { type: 'top', route: 'home' });
  assert.equal(parseHashRoute('#gallery/123/abcdef?from=toplist').from, 'home');
  // Protocol-level constants retained for archive/url unit tests only.
  assert.equal(LIST_MODE.TOPLIST, 0x6);
  assert.equal(TOPLIST_SCOPES.length, 4);
});

test('Round 12: My Tags / UConfig broken site entries hidden from settings UI', () => {
  const settings = read('src/ui/settings-scene.js');
  assert.ok(!settings.includes('btn-open-mytags'));
  assert.ok(!settings.includes('btn-open-uconfig'));
  assert.ok(!settings.includes('myTagsUrl'));
  assert.ok(!settings.includes('uConfigUrl'));
  assert.ok(!settings.includes('My Tags'));
  assert.ok(!settings.includes('UConfig'));
  assert.ok(!settings.includes("import { EhUrl }"));
  // Valid settings remain.
  assert.ok(settings.includes('set-launch-page'));
  assert.ok(settings.includes('btn-import-cookie-clipboard'));
  assert.ok(settings.includes('LAUNCH_PAGE_OPTIONS.some((o) => o.id === s.launchPage)'));
});