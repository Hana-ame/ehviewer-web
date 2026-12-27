import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppStore, createMemoryStorage } from '../src/core/store.js';
import { fetchImageForOffline, isHijackedImageBody } from '../src/core/offline.js';
import { EhFilter } from '../src/core/filter.js';
import { SettingsSceneController } from '../src/ui/settings-scene.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('round9: SXJ download timeout default is 10 seconds', () => {
  const store = new AppStore(createMemoryStorage());
  assert.equal(store.getSetting('downloadTimeout'), 10);
  const app = read('src/app.js');
  assert.ok(app.includes("getSetting('downloadTimeout', 10)"));
  const settings = read('src/ui/settings-scene.js');
  assert.ok(settings.includes("s.downloadTimeout ?? 10"));
  assert.ok(settings.includes("bindNumber('#set-dl-timeout', 'downloadTimeout', { min: 5, max: 600, fallback: 10 })"));
});

test('round9: isHijackedImageBody detects HTML/JSON error pages but not real image bytes', () => {
  const enc = (s) => new TextEncoder().encode(s).buffer;
  assert.equal(isHijackedImageBody(enc('<!DOCTYPE html><html><body>blocked</body></html>'), 'image/jpeg'), true);
  assert.equal(isHijackedImageBody(enc('  <html><head><title>403</title></head></html>'), 'image/png'), true);
  assert.equal(isHijackedImageBody(enc('{"error":"bandwidth exceeded"}'), 'image/webp'), true);
  assert.equal(isHijackedImageBody(enc('<?xml version="1.0"?><Error/>'), 'image/jpeg'), true);
  // Real JPEG magic (FF D8 FF E0 ...) must not be flagged
  assert.equal(isHijackedImageBody(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]).buffer, 'image/jpeg'), false);
  assert.equal(isHijackedImageBody(enc('RIFF....WEBP'), 'image/webp'), false);
  assert.equal(isHijackedImageBody(null), false);
});

test('round9: fetchImageForOffline rejects a hijacked proxy response (image/* HTML page) and flags hijacked', async () => {
  const prevCaches = globalThis.caches;
  const stored = new Map();
  globalThis.caches = {
    async open() {
      return {
        async put(key, res) { stored.set(key, res); },
        async delete(key) { stored.delete(key); },
      };
    },
  };
  try {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url: String(url), mode: opts?.mode });
      if (opts?.mode === 'cors') {
        return new Response('<!DOCTYPE html><html><body>hijacked host</body></html>', {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }
      throw new TypeError('direct blocked');
    };
    const url = 'https://abc.hath.network/h/abc/hijack_p0000.jpg';
    const res = await fetchImageForOffline(url, { fetchImpl });
    assert.equal(res.ok, false);
    assert.equal(res.hijacked, true);
    assert.equal(stored.has(url), false, 'hijacked body must not be stored as an offline image');
    assert.equal(calls.length, 2, 'direct CORS attempt + no-cors fallback');
    assert.deepEqual(calls.map((c) => c.url), [url, url]);
    assert.deepEqual(calls.map((c) => c.mode), ['cors', 'no-cors']);
  } finally {
    if (prevCaches === undefined) delete globalThis.caches;
    else globalThis.caches = prevCaches;
  }
});

test('round9: hijacked direct CORS HTML falls back to direct opaque fetch when that succeeds', async () => {
  const prevCaches = globalThis.caches;
  const stored = new Map();
  globalThis.caches = {
    async open() {
      return {
        async put(key, res) { stored.set(key, res); },
        async delete(key) { stored.delete(key); },
      };
    },
  };
  try {
    const fetchImpl = async (url, opts) => {
      if (opts?.mode === 'cors') {
        return new Response('<html>blocked</html>', { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return { ok: false, type: 'opaque', status: 0 };
    };
    const url = 'https://abc.hath.network/h/abc/hijack2_p0000.png';
    const res = await fetchImageForOffline(url, { fetchImpl });
    assert.equal(res.ok, true);
    assert.equal(res.via, 'opaque');
    assert.equal(stored.get(url).type, 'opaque');
  } finally {
    if (prevCaches === undefined) delete globalThis.caches;
    else globalThis.caches = prevCaches;
  }
});

test('round9: local filter import supports our export format, EhViewer-style map, and skips duplicates', () => {
  const saved = [];
  const store = {
    getFilters: () => [],
    setFilters: (rules) => saved.push(rules.map((r) => ({ ...r }))),
  };
  const filter = new EhFilter([]);
  const ctrl = new SettingsSceneController({
    store,
    filter,
    endpointUpdater: {},
    onThemeChange: () => {},
    onEndpointChange: () => {},
  });
  const n1 = ctrl._importFilterRules(
    JSON.stringify({ version: 1, filters: [{ mode: 0, text: 'Recompiled', enable: true }, { mode: 2, text: 'lolicon', enable: false }] })
  );
  assert.equal(n1, 2);
  assert.equal(filter.rules.length, 2);
  assert.equal(filter.rules[1].enable, false);

  // EhViewer-style map format, one duplicate ("Recompiled") + two new entries
  const n2 = ctrl._importFilterRules(JSON.stringify({ title: ['Recompiled', 'Excluded'], uploader: ['spammer'], tag_namespace: ['male:'] }));
  assert.equal(n2, 3);
  assert.equal(filter.rules.length, 5);
  assert.ok(filter.rules.some((r) => r.mode === 1 && r.text === 'spammer'));
  assert.ok(filter.rules.some((r) => r.mode === 3 && r.text === 'male:'));

  // Raw array format
  const n3 = ctrl._importFilterRules(JSON.stringify([{ mode: 2, text: 'guro' }]));
  assert.equal(n3, 1);
  // Invalid format throws
  assert.throws(() => ctrl._importFilterRules('not json'), /JSON/);
  assert.throws(() => ctrl._importFilterRules('{"foo":1}'), /无法识别/);
});

test('round9: source wiring — download search, archive dialog, search suggestions, combined search page', () => {
  const list = read('src/ui/list-scene.js');
  assert.ok(list.includes('id="dl-search"'));
  assert.ok(list.includes('this._dlSearch'));
  assert.ok(list.includes('renderCombinedSearch(root, queries'));
  assert.ok(list.includes('Promise.allSettled'));
  assert.ok(list.includes('if (seen.has(gid)) continue'));
  assert.ok(list.includes('eh-combo-chip'));
  const app = read('src/app.js');
  assert.ok(app.includes('runCombinedSearch(queries = [])'));
  assert.ok(app.includes('onCombinedSearch: (queries) => this.runCombinedSearch(queries)'));
  assert.ok(app.includes('renderCombinedSearch(this.sceneRoot, this.combinedQueries)'));
  const sb = read('src/ui/search-bar.js');
  assert.ok(sb.includes('renderSuggestions()'));
  assert.ok(sb.includes("getElementById('search-suggest')"));
  assert.ok(sb.includes("data-search-tab=\"combo\"") === false); // tab markup lives in index.html
  assert.ok(read('index.html').includes('data-search-tab="combo"'));
  assert.ok(read('index.html').includes('id="input-combo-queries"'));
  assert.ok(read('index.html').includes('id="search-suggest"'));
  assert.ok(sb.includes('getComboQueries()'));
  const detail = read('src/ui/detail-scene.js');
  assert.ok(detail.includes('_openArchiveDialog(d)'));
  assert.ok(detail.includes("btn-detail-archive')?.addEventListener('click', () => this._openArchiveDialog(d))"));
  assert.ok(detail.includes('归档下载：${d.title}'));
  assert.ok(detail.includes('archive-gallery-title'));
  assert.ok(detail.includes('or=1'));
  assert.ok(detail.includes('or=0'));
  assert.ok(detail.includes('btn-archive-original'));
  assert.ok(detail.includes('btn-archive-resample'));
  const settings = read('src/ui/settings-scene.js');
  assert.ok(settings.includes('id="btn-export-filters"'));
  assert.ok(settings.includes('id="input-import-filters"'));
  assert.ok(settings.includes('_importFilterRules(text)'));
  assert.ok(read('sw.js').includes("'ehviewer-shell-v18'"));
});