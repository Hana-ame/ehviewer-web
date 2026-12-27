import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PreviewCache, PREVIEW_PER_PAGE } from '../src/core/preview-cache.js';
import { EhEngine } from '../src/core/engine.js';
import { EhFilter } from '../src/core/filter.js';
import { GalleryDetailParser, stripTags, unescapeHtml } from '../src/core/parsers.js';
import {
  cacheImageForOffline,
  DOWNLOAD_CACHE_NAME,
  fetchImageForOffline,
  purgeOfflineImages,
} from '../src/core/offline.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';
import { ReaderSceneController, extractPTokenFromPageUrl } from '../src/ui/reader-scene.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeDetail(previewCount = PREVIEW_PER_PAGE, extra = {}) {
  const previews = [];
  for (let i = 0; i < previewCount; i++) {
    previews.push({ index: i, pageUrl: `https://ex.test/s/pt0/900-${i + 1}` });
  }
  return { gid: 900, token: 'tok1234567', title: 'Long Gallery', pages: 31, previewPages: 2, previews, ...extra };
}

function makePreviewEngine({ firstIndex = 20, total = 31 } = {}) {
  const calls = [];
  return {
    calls,
    async getGalleryDetail(gid, token, pageIndex = 0) {
      calls.push({ gid, token, pageIndex });
      const previews = [];
      const start = pageIndex * PREVIEW_PER_PAGE;
      const end = pageIndex === 1 ? Math.max(start, total) : Math.min(total, start + PREVIEW_PER_PAGE);
      for (let i = start; i < end; i++) {
        previews.push({ index: i, pageUrl: `https://ex.test/s/pt${pageIndex}/${gid}-${i + 1}` });
      }
      if (pageIndex === 1 && firstIndex !== 20) {
        previews.forEach((pv) => (pv.index = pv.index - (20 - firstIndex)));
      }
      return { gid, token, pages: total, previewPages: 2, previews };
    },
  };
}

test('PreviewCache: pages 1-20 come from the detail page, page 21+ lazily fetch ?p=1 preview group', async () => {
  const engine = makePreviewEngine();
  const cache = new PreviewCache({ engine, detail: makeDetail() });

  assert.equal(cache.size, 20);
  assert.equal(cache.perPage, 20);
  assert.equal(cache.totalPreviewPages, 2);
  assert.equal(cache.nextGroupToLoad, 1);
  assert.equal(cache.getPreview(5).pageUrl, 'https://ex.test/s/pt0/900-6');

  // In-memory hit must not hit the network
  const p5 = await cache.ensurePreview(5);
  assert.equal(p5.index, 5);
  assert.equal(engine.calls.length, 0);

  // Page 21 (index 20) is on preview page 2 -> getGalleryDetail(gid, token, 1)
  const p20 = await cache.ensurePreview(20);
  assert.equal(engine.calls.length, 1);
  assert.deepEqual(engine.calls[0], { gid: 900, token: 'tok1234567', pageIndex: 1 });
  assert.equal(p20.pageUrl, 'https://ex.test/s/pt1/900-21');

  // Remaining pages of the loaded group are now in memory
  const p25 = await cache.ensurePreview(25);
  assert.equal(p25.pageUrl, 'https://ex.test/s/pt1/900-26');
  assert.equal(engine.calls.length, 1);
  assert.equal(cache.list().length, 31);
  assert.equal(cache.nextGroupToLoad, null);

  // Unknown out-of-range index resolves to null instead of throwing
  const beyond = await cache.ensurePreview(35);
  assert.equal(beyond, null);
});

test('PreviewCache: concurrent requests for the same group share one fetch', async () => {
  const engine = makePreviewEngine();
  const cache = new PreviewCache({ engine, detail: makeDetail() });
  const [a, b, c] = await Promise.all([cache.ensurePreview(21), cache.ensurePreview(22), cache.ensurePreview(23)]);
  assert.equal(engine.calls.length, 1);
  assert.equal(a.pageUrl, 'https://ex.test/s/pt1/900-22');
  assert.equal(b.pageUrl, 'https://ex.test/s/pt1/900-23');
  assert.equal(c.pageUrl, 'https://ex.test/s/pt1/900-24');
});

test('PreviewCache: loadNextGroup returns all previews sorted and adapts perPage when pages have 10 previews', async () => {
  const engine = makePreviewEngine();
  const cache = new PreviewCache({ engine, detail: makeDetail() });
  const all = await cache.loadNextGroup();
  assert.equal(all.length, 31);
  assert.equal(all[0].index, 0);
  assert.equal(all[30].index, 30);

  // 10 previews per page layout: group 2 must start at index 20 even though initial perPage was 10
  const tenPerPage = makeDetail(10, { pages: 40, previewPages: 4 });
  const calls = [];
  const tenEngine = {
    async getGalleryDetail(gid, token, pageIndex = 0) {
      calls.push(pageIndex);
      const previews = [];
      const start = pageIndex * 10;
      for (let i = start; i < start + 10; i++) previews.push({ index: i, pageUrl: `https://ex.test/s/g${pageIndex}/900-${i + 1}` });
      return { gid, token, previewPages: 4, previews };
    },
  };
  const tenCache = new PreviewCache({ engine: tenEngine, detail: tenPerPage });
  const p15 = await tenCache.ensurePreview(15);
  assert.deepEqual(calls, [1]);
  assert.equal(p15.pageUrl, 'https://ex.test/s/g1/900-16');
  await tenCache.ensurePreview(25);
  assert.deepEqual(calls, [1, 2]);
  assert.equal(tenCache.perPage, 10);
});

test('extractPTokenFromPageUrl parses /s/<pToken>/<gid>-<n> URLs', () => {
  assert.equal(extractPTokenFromPageUrl('https://ex.4545810.xyz/s/3508d1ca61/4433793-1'), '3508d1ca61');
  assert.equal(extractPTokenFromPageUrl('https://ex.test/s/pt1/900-21'), 'pt1');
  assert.equal(extractPTokenFromPageUrl('https://ex.test/g/900/tok/'), null);
});

test('Parsers: &nbsp; is decoded and the uploader no longer includes a stray ">"', () => {
  assert.equal(unescapeHtml('Japanese &nbsp;'), 'Japanese  ');
  assert.equal(stripTags('Japanese &nbsp;'), 'Japanese');
  // Single pass: an escaped entity is not decoded twice
  assert.equal(unescapeHtml('&amp;lt;'), '&lt;');
  assert.equal(unescapeHtml('&#x1F600;'), '😀');

  const html = `
    <script>var gid = 4433793; var token = "7ca3f67450"; var apiuid = 77; var apikey = "1122334455";</script>
    <h1 id="gn">Hima Gallery</h1>
    <div id="gdc"><div class="cs">Doujinshi</div></div>
    <div id="gdn"><a href="/uploader/HimaIzumi">HimaIzumi</a></div>
    <div id="gdd"><table>
      <tr><td>Language:</td><td>Japanese &nbsp;</td></tr>
      <tr><td>Length:</td><td>31 pages</td></tr>
    </table></div>
    <td><a>2</a></td><td>&gt;</td>
  `;
  const d = GalleryDetailParser.parse(html);
  assert.equal(d.uploader, 'HimaIzumi');
  assert.equal(d.language, 'Japanese');
  assert.equal(d.pages, 31);
  assert.equal(d.previewPages, 2);
});

function makeReaderEngine() {
  const requests = [];
  return {
    requests,
    async getGalleryDetail(gid, token, pageIndex = 0) {
      requests.push({ type: 'detail', pageIndex });
      const previews = [];
      const start = pageIndex * PREVIEW_PER_PAGE;
      const end = Math.min(31, start + PREVIEW_PER_PAGE);
      for (let i = start; i < end; i++) {
        previews.push({ index: i, pageUrl: `https://ex.test/s/pt${pageIndex}/${gid}-${i + 1}` });
      }
      return { gid, token, title: 'Long Gallery', pages: 31, previewPages: 2, previews };
    },
    async getGalleryPage(pageUrl, skipHathKey) {
      requests.push({ type: 'page', pageUrl, skipHathKey });
      const m = /-(\d+)$/.exec(pageUrl);
      return { imageUrl: `https://img.test/${m[1]}.jpg`, showKey: 'showkey1', skipHathKey: 'skip-html', originImageUrl: null };
    },
    async getGalleryPageApi(gid, page, pToken, showKey, skipHathKey) {
      requests.push({ type: 'api', page, pToken, showKey, skipHathKey });
      return { imageUrl: `https://img.test/api-${page + 1}.jpg`, showKey, skipHathKey: 'skip-api', skipHathKeyUsed: skipHathKey };
    },
  };
}

test('Reader: a 31-page gallery resolves page 21 via ?p=1 previews, then uses showpage API for later pages', async () => {
  const store = new AppStore(createMemoryStorage());
  const engine = makeReaderEngine();
  const reader = new ReaderSceneController({ store, engine });
  const detail = await engine.getGalleryDetail(900, 'tok1234567', 0);
  engine.requests.length = 0;

  await reader.open(detail, 20);
  assert.equal(reader.reader.totalPages, 31);
  assert.equal(reader.reader.currentPage, 20);

  // Page 21 is beyond the 20 previews embedded in the detail page -> needs ?p=1 preview group
  const p20 = await reader._resolvePage(20);
  assert.equal(p20.imageUrl, 'https://img.test/21.jpg');
  assert.deepEqual(engine.requests.map((r) => r.type), ['detail', 'page']);
  assert.equal(engine.requests[0].pageIndex, 1);
  assert.equal(engine.requests[1].pageUrl, 'https://ex.test/s/pt1/900-21');
  assert.equal(reader.showKey, 'showkey1');

  // Page 22 uses the lightweight showpage API because showKey is now known
  const p21 = await reader._resolvePage(21);
  assert.equal(p21.imageUrl, 'https://img.test/api-22.jpg');
  assert.deepEqual(engine.requests.at(-1), { type: 'api', page: 21, pToken: 'pt1', showKey: 'showkey1', skipHathKey: null });

  // Cached page does not issue another request
  const before = engine.requests.length;
  const p21again = await reader._resolvePage(21);
  assert.equal(p21again.imageUrl, 'https://img.test/api-22.jpg');
  assert.equal(engine.requests.length, before);

  // Forced reload (nl) bypasses the cache and passes the stored skipHathKey in the URL request
  const reloaded = await reader._resolvePage(21, { forceNl: true });
  assert.equal(reloaded.imageUrl, 'https://img.test/22.jpg');
  const last = engine.requests.at(-1);
  assert.equal(last.type, 'page');
  assert.equal(last.skipHathKey, 'skip-api');

  reader.close({ silent: true });
});

test('Reader: showpage API failure falls back to the HTML page and pages 1-20 need no extra detail fetch', async () => {
  const store = new AppStore(createMemoryStorage());
  const engine = makeReaderEngine();
  engine.getGalleryPageApi = async (...args) => {
    engine.requests.push({ type: 'api-fail', args });
    throw new Error('showpage failed');
  };
  const reader = new ReaderSceneController({ store, engine });
  const detail = await engine.getGalleryDetail(900, 'tok1234567', 0);
  engine.requests.length = 0;

  await reader.open(detail, 0);
  const first = await reader._resolvePage(0);
  assert.equal(first.imageUrl, 'https://img.test/1.jpg');
  assert.deepEqual(engine.requests.map((r) => r.type), ['page']);

  const p15 = await reader._resolvePage(15);
  assert.equal(p15.imageUrl, 'https://img.test/16.jpg');
  // API attempt + HTML fallback for page 16, never a preview-group detail fetch
  assert.equal(engine.requests.some((r) => r.type === 'detail'), false);
  assert.equal(engine.requests.filter((r) => r.type === 'api-fail').length, 1);
  assert.equal(engine.requests.at(-1).pageUrl, 'https://ex.test/s/pt0/900-16');
  reader.close({ silent: true });
});

test('Reader: download manifest from the store enables offline reading without network', async () => {
  const storage = createMemoryStorage();
  const store = new AppStore(storage);
  store.upsertDownload({
    gid: 777,
    token: 'offline123',
    title: 'Offline Gallery',
    pages: 3,
    downloadedPages: 3,
    status: '已完成',
    imageUrls: ['https://img.test/o1.jpg', 'https://img.test/o2.jpg', 'https://img.test/o3.jpg'],
  });

  // Manifest survives a store reload
  const reloadedStore = new AppStore(storage);
  assert.deepEqual(reloadedStore.getDownloads()[0].imageUrls, [
    'https://img.test/o1.jpg',
    'https://img.test/o2.jpg',
    'https://img.test/o3.jpg',
  ]);

  const engine = {
    async getGalleryDetail() {
      throw new Error('offline: detail must not be fetched');
    },
    async getGalleryPage() {
      throw new Error('offline: page must not be fetched');
    },
    async getGalleryPageApi() {
      throw new Error('offline: API must not be called');
    },
  };

  const reader = new ReaderSceneController({ store: reloadedStore, engine });
  // Entry point like #reader/777/offline123/2 (history / download route: no previews, no title)
  await reader.open({ gid: 777, token: 'offline123' }, 1);
  assert.equal(reader.gallery.title, 'Offline Gallery');
  assert.equal(reader.reader.totalPages, 3);
  assert.equal(reader.reader.currentPage, 1);

  const page = await reader._resolvePage(2);
  assert.equal(page.fromOfflineCache, true);
  assert.equal(page.imageUrl, 'https://img.test/o3.jpg');

  // Ignoring the offline manifest (used when the SW cache entry is missing) goes back to the network path
  await assert.rejects(() => reader._resolvePage(2, { ignoreOffline: true }), /PTOKEN_FAILED|页面地址/);
  reader.close({ silent: true });
});

test('Offline helpers: DELETE_DOWNLOAD goes through the SW MessageChannel and reports receipts', async () => {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const messages = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      serviceWorker: {
        controller: {
          postMessage(msg, transfer) {
            messages.push(msg);
            const port = transfer && transfer[0];
            setTimeout(() => {
              if (port) port.postMessage({ ok: true, removed: msg.urls.length });
            }, 0);
          },
        },
      },
    },
  });
  try {
    assert.equal(DOWNLOAD_CACHE_NAME, 'ehviewer-downloads-v1');
    assert.equal(await purgeOfflineImages(['https://img.test/good-1.jpg', 'https://img.test/x.jpg']), 2);
    assert.equal(messages[0].type, 'DELETE_DOWNLOAD');
    assert.deepEqual(messages[0].urls, ['https://img.test/good-1.jpg', 'https://img.test/x.jpg']);
    assert.equal(await purgeOfflineImages([]), 0);
  } finally {
    if (prevDescriptor) Object.defineProperty(globalThis, 'navigator', prevDescriptor);
    else delete globalThis.navigator;
  }
});

function withStubEnv({ fetchImpl }, fn) {
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevCaches = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  const prevFetch = globalThis.fetch;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { controller: null } } });
  const stored = new Map();
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: {
      async open() {
        return {
          async put(k, v) {
            stored.set(k, v);
          },
          async match(k) {
            return stored.get(k);
          },
        };
      },
    },
  });
  globalThis.fetch = fetchImpl;
  return Promise.resolve(fn({ stored })).finally(() => {
    globalThis.fetch = prevFetch;
    if (prevCaches) Object.defineProperty(globalThis, 'caches', prevCaches);
    else delete globalThis.caches;
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
    else delete globalThis.navigator;
  });
}

test('cacheImageForOffline: direct CORS response is stored as readable bytes (no proxy)', async () => {
  const calls = [];
  await withStubEnv({
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      return new Response(new Uint8Array([1, 2, 3, 4, 5]), {
        status: 200,
        headers: { 'content-type': 'image/webp' },
      });
    },
  }, async ({ stored }) => {
    const url = 'https://abc.hath.network:2845/h/xyz/134785535_p0000.webp';
    const result = await fetchImageForOffline(url);
    assert.deepEqual(result, { ok: true, bytes: 5, via: 'cors' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, url);
    assert.equal(calls[0].opts.mode, 'cors');
    assert.equal(calls[0].opts.credentials, 'omit');
    assert.equal(calls[0].opts.referrerPolicy, 'no-referrer');
    const saved = stored.get(url);
    assert.ok(saved instanceof Response);
    assert.equal(saved.headers.get('content-type'), 'image/webp');
    assert.equal(saved.headers.get('content-length'), '5');
    assert.deepEqual([...new Uint8Array(await saved.arrayBuffer())], [1, 2, 3, 4, 5]);
  });
});

test('cacheImageForOffline: falls back to direct no-cors (opaque) fetch when direct CORS fails', async () => {
  const calls = [];
  await withStubEnv({
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      if (opts?.mode === 'cors') throw new TypeError('Failed to fetch');
      return { ok: false, type: 'opaque', status: 0 };
    },
  }, async ({ stored }) => {
    assert.equal(await cacheImageForOffline('https://hath.test/p1.jpg'), true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://hath.test/p1.jpg');
    assert.equal(calls[0].opts.mode, 'cors');
    assert.equal(calls[0].opts.credentials, 'omit');
    assert.equal(calls[0].opts.referrerPolicy, 'no-referrer');
    assert.equal(calls[1].url, 'https://hath.test/p1.jpg');
    assert.equal(calls[1].opts.mode, 'no-cors');
    assert.equal(calls[1].opts.credentials, 'omit');
    assert.equal(calls[1].opts.referrerPolicy, 'no-referrer');
    assert.equal(stored.get('https://hath.test/p1.jpg').type, 'opaque');
  });
});

test('cacheImageForOffline: rejects non-image direct CORS replies and returns false when every path fails', async () => {
  const calls = [];
  await withStubEnv({
    fetchImpl: async (url, opts) => {
      calls.push({ url, mode: opts?.mode });
      if (opts?.mode === 'cors') {
        return new Response('<html>oops</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      }
      throw new Error('offline');
    },
  }, async ({ stored }) => {
    assert.equal(await cacheImageForOffline('https://hath.test/bad.jpg'), false);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].mode, 'cors');
    assert.equal(calls[1].mode, 'no-cors');
    assert.equal(stored.size, 0);
  });
});

test('Wiring: app/reader/list/detail/search use the new preview paging, offline manifest and UI paths', () => {
  const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

  const app = read('src/app.js');
  assert.ok(app.includes("from './core/offline.js'"));
  assert.ok(app.includes('fetchImageForOffline,'));
  assert.equal(app.includes("from './core/export.js'"), false, 'ZIP export wiring removed from app.js');
  assert.ok(app.includes("import { PreviewCache } from './core/preview-cache.js'"));
  assert.ok(app.includes('fetchImageForOffline(page.imageUrl, { timeoutMs })'));
  assert.ok(app.includes('imageUrls: [...imageUrls]'));
  assert.equal(app.includes("'0000000000'"), false, 'placeholder pToken fallback must be gone');

  const reader = read('src/ui/reader-scene.js');
  assert.ok(reader.includes('new PreviewCache({ engine: this.engine, detail })'));
  assert.ok(reader.includes('getGalleryPageApi(this.gallery.gid, index, pToken, this.showKey'));
  assert.ok(reader.includes('fromOfflineCache: true'));
  assert.ok(reader.includes('_renderWebtoon(stage)'));
  assert.ok(reader.includes('IntersectionObserver'));

  const list = read('src/ui/list-scene.js');
  assert.ok(list.includes('purgeOfflineImages(dl.imageUrls || [])'));
  assert.ok(list.includes('this._renderActiveTagFilterBar'));
  assert.equal(list.includes('FavListUrlBuilder'), false);
  assert.equal(list.includes('getFavSlotNames'), false);
  assert.ok(list.includes('从浏览历史移除'));
  assert.ok(list.includes('isTagFilteredOut(g, tagRules)'));

  const detail = read('src/ui/detail-scene.js');
  assert.ok(detail.includes('_renderPreviewLoadMore(root, d)'));
  assert.ok(detail.includes('cache.loadNextGroup()'));

  const search = read('src/ui/search-bar.js');
  const chipsFn = /_renderCategoryChips\(\) \{[\s\S]*?\n  \}/.exec(search);
  assert.ok(chipsFn && chipsFn[0].includes('this._syncCategoryChips();'), 'category chips must be synced on first render');
  assert.ok(search.includes("'input-image-hash'"));

  const css = read('css/app.css');
  assert.ok(css.includes('.eh-webtoon-page'));
});

test('E2E (real EhEngine + HTTP mock): 25-page gallery resolves page 21+ via ?p=1 detail and then showpage API', async () => {
  const apiCalls = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/g/900200/abc1234567/') {
      const p = Number(u.searchParams.get('p') || 0);
      const start = p * 20;
      const end = p === 0 ? 20 : 25;
      let gdt = '';
      for (let i = start; i < end; i++) {
        gdt += `<a href="http://127.0.0.1:${server.address().port}/s/pt${p}/900200-${i + 1}"><div title="Page ${i + 1}: ${i + 1}.jpg" style="width:100px; height:140px; background:url(https://s.ehgt.org/m/${i}.jpg) -${(i % 5) * 100}px 0 no-repeat"></div></a>`;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`
        <script>var gid = 900200; var token = "abc1234567"; var apiuid = 77; var apikey = "1122334455";</script>
        <h1 id="gn">Paged Gallery</h1>
        <div id="gdc"><div class="cs">Doujinshi</div></div>
        <div id="gdn"><a href="/uploader/E2E">E2E</a></div>
        <div id="gdd"><table><tr><td>Length:</td><td>25 pages</td></tr></table></div>
        <div id="gdt">${gdt}</div>
        <td><a>2</a></td><td>&gt;</td>
      `);
      return;
    }
    const pageMatch = /^\/s\/(pt[01])\/900200-(\d+)$/.exec(u.pathname);
    if (pageMatch) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        `<script>var showkey="e2ekey01";</script><img id="img" src="https://hath.test/p${pageMatch[2]}.jpg" style="width:1000px" /><a onclick="return nl('77-88')">Reload</a>`
      );
      return;
    }
    if (u.pathname === '/api.php') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const payload = JSON.parse(body || '{}');
        apiCalls.push(payload);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ i3: `<img id="img" src="https://hath.test/api${payload.page}.jpg" style="width:1000px" />`, i6: '' }));
      });
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const store = new AppStore(createMemoryStorage());
    store.setSetting('mockMode', false);
    const engine = new EhEngine({
      store,
      filter: new EhFilter(),
      fetchImpl: (url, opts) => fetch(String(url).replace('https://ex.4545810.xyz', `http://127.0.0.1:${port}`), opts),
    });

    const detail = await engine.getGalleryDetail(900200, 'abc1234567');
    assert.equal(detail.pages, 25);
    assert.equal(detail.previews.length, 20);
    assert.equal(detail.previewPages, 2);
    assert.equal(detail.uploader, 'E2E');

    const reader = new ReaderSceneController({ store, engine });
    await reader.open(detail, 21);

    // Index 20 = page 21 -> beyond the 20 embedded previews -> ?p=1 detail -> /s/pt1/900200-21
    const p20 = await reader._resolvePage(20);
    assert.equal(p20.imageUrl, 'https://hath.test/p21.jpg');
    assert.equal(reader.showKey, 'e2ekey01');

    // Index 21 = page 22 -> showpage API with the page's pToken + showKey
    const p21 = await reader._resolvePage(21);
    assert.equal(p21.imageUrl, 'https://hath.test/api22.jpg');
    assert.equal(apiCalls.length, 1);
    assert.equal(apiCalls[0].method, 'showpage');
    assert.equal(apiCalls[0].page, 22);
    assert.equal(apiCalls[0].imgkey, 'pt1');
    assert.equal(apiCalls[0].showkey, 'e2ekey01');

    // Last page of the gallery also resolves
    const p24 = await reader._resolvePage(24);
    assert.equal(p24.imageUrl, 'https://hath.test/api25.jpg');
    reader.close({ silent: true });
  } finally {
    server.close();
  }
});