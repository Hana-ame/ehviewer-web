import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const SW_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'sw.js');
const SW_CODE = fs.readFileSync(SW_PATH, 'utf8');

function createSwHarness({ fetchImpl } = {}) {
  const listeners = new Map();
  const cacheMap = new Map();
  let skipWaitingCalled = false;
  let claimCalled = false;

  const makeCache = (name) => {
    if (!cacheMap.has(name)) cacheMap.set(name, new Map());
    const store = cacheMap.get(name);
    return {
      async addAll(urls) {
        for (const u of urls) {
          store.set(u, new Response(`cached:${u}`, { status: 200 }));
        }
      },
      async match(req) {
        const key = typeof req === 'string' ? req : req.url;
        if (store.has(key)) return store.get(key).clone();
        try {
          const pathname = new URL(key).pathname;
          const rel = `.${pathname}`;
          if (store.has(rel)) return store.get(rel).clone();
        } catch (_) {}
        return undefined;
      },
      async put(req, res) {
        const key = typeof req === 'string' ? req : req.url;
        store.set(key, res.clone());
      },
      async keys() {
        return [...store.keys()];
      },
      async delete(req) {
        const key = typeof req === 'string' ? req : req.url;
        return store.delete(key);
      },
    };
  };

  const caches = {
    async open(name) {
      return makeCache(name);
    },
    async keys() {
      return [...cacheMap.keys()];
    },
    async delete(name) {
      return cacheMap.delete(name);
    },
  };

  const sandbox = {
    URL,
    Response,
    Request,
    caches,
    fetch: fetchImpl || (async (req) => new Response(`net:${typeof req === 'string' ? req : req.url}`, { status: 200 })),
    location: new URL('https://pwa.local/sw.js'),
    clients: {
      async claim() {
        claimCalled = true;
      },
    },
    skipWaiting() {
      skipWaitingCalled = true;
      return Promise.resolve();
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
  };
  sandbox.self = sandbox;

  vm.runInNewContext(SW_CODE, sandbox, { filename: 'sw.js' });

  return {
    listeners,
    cacheMap,
    caches,
    get skipWaitingCalled() {
      return skipWaitingCalled;
    },
    get claimCalled() {
      return claimCalled;
    },
    async dispatchLifecycle(type) {
      let pending = Promise.resolve();
      listeners.get(type)({
        waitUntil(p) {
          pending = p;
        },
      });
      await pending;
    },
    async dispatchFetch(url, { method = 'GET', mode = 'cors' } = {}) {
      let responsePromise = null;
      const event = {
        request: { url, method, mode },
        respondWith(p) {
          responsePromise = p;
        },
      };
      listeners.get('fetch')(event);
      return responsePromise ? await responsePromise : null;
    },
    async dispatchMessage(data) {
      let reply = null;
      let pending = Promise.resolve();
      listeners.get('message')({
        data,
        ports: [{ postMessage: (msg) => { reply = msg; } }],
        waitUntil(p) {
          pending = p;
        },
      });
      await pending;
      return reply;
    },
  };
}

test('Service Worker: install precaches app shell v18 (including router.js, preview-cache.js, offline.js, waterfall.js, tag-rules.js, tag-suggest.js) and calls skipWaiting', async () => {
  const sw = createSwHarness();
  await sw.dispatchLifecycle('install');
  assert.equal(sw.skipWaitingCalled, true);
  const shellCache = sw.cacheMap.get('ehviewer-shell-v18');
  assert.ok(shellCache && shellCache.size >= 17);
  assert.ok(shellCache.has('./index.html'));
  assert.ok(shellCache.has('./src/app.js'));
  assert.ok(shellCache.has('./src/core/router.js'));
  assert.ok(shellCache.has('./src/core/preview-cache.js'));
  assert.ok(shellCache.has('./src/core/offline.js'));
  assert.equal(shellCache.has('./src/core/zip.js'), false, 'unused ZIP modules must not be precached');
  assert.equal(shellCache.has('./src/core/export.js'), false, 'unused ZIP modules must not be precached');
  assert.ok(shellCache.has('./src/core/waterfall.js'));
  assert.ok(shellCache.has('./src/core/pattern-lock.js'));
  assert.ok(shellCache.has('./src/ui/pattern-lock-view.js'));
  assert.ok(shellCache.has('./src/core/cookies.js'));
  assert.ok(shellCache.has('./src/core/comment-filter.js'));
  assert.ok(shellCache.has('./src/core/tag-rules.js'));
  assert.ok(shellCache.has('./src/core/tag-suggest.js'));
  assert.ok(shellCache.has('./src/core/tag-cjk-dict.js'));
  assert.ok(shellCache.has('./data/ehtags.json'));
});

test('Service Worker: activate deletes stale caches (including v1/v2/v3/v4) and preserves valid caches', async () => {
  const sw = createSwHarness();
  await sw.caches.open('ehviewer-shell-v0-old');
  await sw.caches.open('ehviewer-shell-v1');
  await sw.caches.open('ehviewer-shell-v2');
  await sw.caches.open('ehviewer-shell-v3');
  await sw.caches.open('ehviewer-shell-v4');
  await sw.caches.open('ehviewer-shell-v5');
  await sw.caches.open('ehviewer-shell-v6');
  await sw.caches.open('ehviewer-shell-v7');
  await sw.caches.open('ehviewer-shell-v8');
  await sw.caches.open('ehviewer-shell-v9');
  await sw.caches.open('ehviewer-shell-v11');
  await sw.caches.open('ehviewer-shell-v12');
  await sw.caches.open('ehviewer-shell-v15');
  await sw.caches.open('ehviewer-shell-v16');
  await sw.caches.open('ehviewer-shell-v17');
  await sw.caches.open('ehviewer-shell-v18');
  await sw.caches.open('ehviewer-downloads-v1');
  await sw.dispatchLifecycle('activate');
  assert.equal(sw.claimCalled, true);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v0-old'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v1'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v2'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v3'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v4'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v5'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v6'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v7'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v8'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v9'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v11'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v12'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v15'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v16'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v17'), false);
  assert.equal(sw.cacheMap.has('ehviewer-shell-v18'), true);
  assert.equal(sw.cacheMap.has('ehviewer-downloads-v1'), true);
});

test('Service Worker: ehgt.org thumbnails are cached from direct fetch only (no proxy fallback)', async () => {
  const calls = [];
  const sw = createSwHarness({
    fetchImpl: async (req) => {
      const url = typeof req === 'string' ? req : req.url;
      calls.push(url);
      return new Response('thumb-bytes-direct', { status: 200 });
    },
  });

  const res = await sw.dispatchFetch('https://s.ehgt.org/t/ab/cd/12345_l.jpg');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'thumb-bytes-direct');
  assert.deepEqual(calls, ['https://s.ehgt.org/t/ab/cd/12345_l.jpg']);

  const res2 = await sw.dispatchFetch('https://s.ehgt.org/t/ab/cd/12345_l.jpg');
  assert.equal(await res2.text(), 'thumb-bytes-direct');
  assert.equal(calls.length, 1, 'second request served from thumbnail cache');
});

test('Service Worker: ehgt.org direct fetch failure does not fall back to any proxy', async () => {
  const calls = [];
  const sw = createSwHarness({
    fetchImpl: async (req) => {
      const url = typeof req === 'string' ? req : req.url;
      calls.push(url);
      throw new Error('Blocked by SNI');
    },
  });

  await assert.rejects(() => sw.dispatchFetch('https://s.ehgt.org/t/ab/cd/12345_l.jpg'));
  assert.deepEqual(calls, ['https://s.ehgt.org/t/ab/cd/12345_l.jpg']);
});

test('Service Worker: offline downloaded image takes top priority over network', async () => {
  const sw = createSwHarness({
    fetchImpl: async () => {
      throw new Error('Offline');
    },
  });
  const dlCache = await sw.caches.open('ehviewer-downloads-v1');
  await dlCache.put('https://hath.example/page1.jpg', new Response('offline-page-1', { status: 200 }));

  const res = await sw.dispatchFetch('https://hath.example/page1.jpg');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'offline-page-1');
});

test('Service Worker: offline navigation falls back to cached index.html', async () => {
  const sw = createSwHarness({
    fetchImpl: async () => {
      throw new Error('Network down');
    },
  });
  await sw.dispatchLifecycle('install');
  const res = await sw.dispatchFetch('https://pwa.local/some-route', { mode: 'navigate' });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'cached:./index.html');
});

test('Service Worker: ignores non-GET requests', async () => {
  const sw = createSwHarness();
  const res = await sw.dispatchFetch('https://ex.4545810.xyz/api.php', { method: 'POST' });
  assert.equal(res, null);
});

test('Service Worker: message protocol (GET_CACHE_STATS, CLEAR_THUMB_CACHE, SKIP_WAITING)', async () => {
  const sw = createSwHarness();
  const dlCache = await sw.caches.open('ehviewer-downloads-v1');
  await dlCache.put('https://img.test/1.jpg', new Response('bytes', { status: 200 }));

  const statsReply = await sw.dispatchMessage({ type: 'GET_CACHE_STATS' });
  assert.equal(statsReply.ok, true);
  assert.equal(statsReply.stats['ehviewer-downloads-v1'], 1);

  const clearReply = await sw.dispatchMessage({ type: 'CLEAR_THUMB_CACHE' });
  assert.equal(clearReply.ok, true);

  await sw.dispatchMessage({ type: 'SKIP_WAITING' });
  assert.equal(sw.skipWaitingCalled, true);
});

test('Service Worker: message protocol has no CACHE_IMAGE handler (images are cached by src/core/offline.js)', async () => {
  const sw = createSwHarness();
  const reply = await sw.dispatchMessage({ type: 'CACHE_IMAGE', url: 'https://img.test/1.jpg' });
  assert.equal(reply, null);
  const stats = await sw.dispatchMessage({ type: 'GET_CACHE_STATS' });
  assert.equal(stats.stats['ehviewer-downloads-v1'], 0);
});

test('Service Worker: DELETE_DOWNLOAD removes downloaded images from the download cache only', async () => {
  const sw = createSwHarness();
  const dlCache = await sw.caches.open('ehviewer-downloads-v1');
  await dlCache.put('https://img.test/1.jpg', new Response('one', { status: 200 }));
  await dlCache.put('https://img.test/2.jpg', new Response('two', { status: 200 }));
  await dlCache.put('https://img.test/keep.jpg', new Response('keep', { status: 200 }));
  const delReply = await sw.dispatchMessage({ type: 'DELETE_DOWNLOAD', urls: ['https://img.test/1.jpg', 'https://img.test/missing.jpg'] });
  assert.equal(delReply.ok, true);
  assert.equal(delReply.removed, 1);
  const stats = await sw.dispatchMessage({ type: 'GET_CACHE_STATS' });
  assert.equal(stats.stats['ehviewer-downloads-v1'], 2);
});
