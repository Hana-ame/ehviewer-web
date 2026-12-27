import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppStore, createMemoryStorage } from '../src/core/store.js';
import { ListSceneController } from '../src/ui/list-scene.js';
import { FavListUrlBuilder, ListUrlBuilder, sanitizeSearchKeyword } from '../src/core/url-builder.js';
import { fetchImageForOffline } from '../src/core/offline.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('round8: download sort supports size (desc) and manual (stored order)', () => {
  const ctrl = new ListSceneController({ store: new AppStore(createMemoryStorage()), engine: {} });
  const list = [
    { gid: 1, title: 'B', pages: 10, downloadedPages: 2, createdAt: 100, bytes: 500 },
    { gid: 2, title: 'A', pages: 30, downloadedPages: 30, createdAt: 200, bytes: 9000 },
    { gid: 3, title: 'C', pages: 20, downloadedPages: 5, createdAt: 300, bytes: 2000 },
  ];
  assert.deepEqual(ctrl._sortDownloads(list, 'size').map((d) => d.gid), [2, 3, 1]);
  // manual keeps state order exactly as given (not re-sorted by createdAt)
  assert.deepEqual(ctrl._sortDownloads(list, 'manual').map((d) => d.gid), [1, 2, 3]);
});

test('round8: AppStore.reorderDownloads persists manual gid order and appends unknown gids', () => {
  const storage = createMemoryStorage();
  const store = new AppStore(storage);
  store.upsertDownload({ gid: 11, title: 'A', pages: 1 });
  store.upsertDownload({ gid: 22, title: 'B', pages: 1 });
  store.upsertDownload({ gid: 33, title: 'C', pages: 1 });
  assert.deepEqual(store.getDownloads().map((d) => d.gid), [33, 22, 11]);
  store.reorderDownloads([11, 33]);
  assert.deepEqual(store.getDownloads().map((d) => d.gid), [11, 33, 22]);
  // persisted to storage
  const reloaded = new AppStore(storage);
  assert.deepEqual(reloaded.getDownloads().map((d) => d.gid), [11, 33, 22]);
});

test('round8: SXJ settings defaults (downloadDragSort on, syncDownloadOnRead off)', () => {
  const store = new AppStore(createMemoryStorage());
  assert.equal(store.getSetting('downloadDragSort', false), true);
  assert.equal(store.getSetting('syncDownloadOnRead', true), false);
});

test('round8: search keyword strips newlines before building f_search (SXJ)', () => {
  assert.equal(sanitizeSearchKeyword('foo\nbar\r\nbaz'), 'foobarbaz');
  const b = new ListUrlBuilder();
  b.setKeyword?.('alpha\nbeta');
  b.keyword = 'alpha\nbeta';
  const url = new URL(b.build());
  assert.equal(url.searchParams.get('f_search'), 'alphabeta');
  const fav = new URL(new FavListUrlBuilder({ keyword: 'x\ny' }).build());
  assert.equal(fav.searchParams.get('f_search'), 'xy');
});

test('round8: fetchImageForOffline only requests the original URL (direct CORS → no-cors fallback, no proxy)', async () => {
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
  const calls = [];
  try {
    const fetchImpl = async (url, opts) => {
      calls.push({ url: String(url), mode: opts?.mode });
      if (opts?.mode === 'cors') throw new TypeError('Failed to fetch');
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    };
    const res = await fetchImageForOffline('https://abc.hath.network/h/abc/1_p0000.jpg', { fetchImpl });
    assert.equal(res.ok, true);
    assert.equal(res.via, 'opaque');
    assert.deepEqual(calls.map((c) => c.url), [
      'https://abc.hath.network/h/abc/1_p0000.jpg',
      'https://abc.hath.network/h/abc/1_p0000.jpg',
    ]);
    assert.deepEqual(calls.map((c) => c.mode), ['cors', 'no-cors']);
  } finally {
    if (prevCaches === undefined) delete globalThis.caches;
    else globalThis.caches = prevCaches;
  }
});

test('round8: source wiring for SXJ/Epix download actions, sync-on-read and category filter', () => {
  const app = read('src/app.js');
  assert.ok(app.includes("getSetting('syncDownloadOnRead', false)"));
  assert.ok(app.includes("showSnackbar('阅读时同步下载：已加入离线下载队列')"));
  assert.ok(app.includes('category: Number(detail.category)'));
  assert.ok(app.includes('bytes += Number(res.bytes) || 0'));
  const list = read('src/ui/list-scene.js');
  assert.ok(list.includes('id="dl-category"'));
  assert.ok(list.includes("this._dlCategory = 'all'"));
  assert.ok(list.includes('id="btn-dl-select-below"'));
  assert.ok(list.includes('btn-dl-select-below'));
  assert.ok(list.includes('Number(progress.page) >= 1'));
  assert.ok(list.includes("this.store.setSetting('downloadSort', 'manual')"));
  assert.ok(list.includes('eh-dl-dragover'));
  assert.ok(list.includes("getSetting('downloadDragSort', true)"));
  const settings = read('src/ui/settings-scene.js');
  assert.ok(settings.includes('id="set-download-drag-sort"'));
  assert.ok(settings.includes('id="set-sync-download-on-read"'));
  assert.ok(settings.includes("'downloadDragSort'"));
  assert.ok(settings.includes("'syncDownloadOnRead'"));
  const offline = read('src/core/offline.js');
  assert.ok(offline.includes("via: 'cors'"));
  assert.ok(offline.includes("via: 'opaque'"));
  assert.equal(offline.includes('buildImageProxyUrl'), false);
});