/* EhViewer PWA Service Worker
 * Implements:
 * 1. App-shell precaching & stale-while-revalidate for offline startup
 * 2. Offline downloaded gallery image cache (ehviewer-downloads-v1) — images are
 *    fetched & stored by src/core/offline.js (direct CORS or no-cors opaque;
 *    no third-party proxy is used).
 * 3. ehgt.org thumbnail caching (direct only, no proxy fallback)
 * 4. Cache management & SKIP_WAITING message protocol
 */

const APP_CACHE = 'ehviewer-shell-v18';
const THUMB_CACHE = 'ehviewer-thumbs-v1';
const DOWNLOAD_CACHE = 'ehviewer-downloads-v1';
const VALID_CACHES = new Set([APP_CACHE, THUMB_CACHE, DOWNLOAD_CACHE]);

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/favicon.svg',
  './src/app.js',
  './src/core/constants.js',
  './src/core/url-builder.js',
  './src/core/parsers.js',
  './src/core/filter.js',
  './src/core/tag-translations.js',
  './src/core/tag-cjk-dict.js',
  './src/core/tag-suggest.js',
  './data/ehtags.json',
  './src/core/endpoint.js',
  './src/core/engine.js',
  './src/core/mock-data.js',
  './src/core/store.js',
  './src/core/reader-engine.js',
  './src/core/preview-cache.js',
  './src/core/offline.js',
  './src/core/waterfall.js',
  './src/core/pattern-lock.js',
  './src/core/cookies.js',
  './src/core/comment-filter.js',
  './src/core/tag-rules.js',
  './src/core/router.js',
  './src/ui/components.js',
  './src/ui/drawers.js',
  './src/ui/search-bar.js',
  './src/ui/list-scene.js',
  './src/ui/detail-scene.js',
  './src/ui/reader-scene.js',
  './src/ui/settings-scene.js',
  './src/ui/pattern-lock-view.js',
];

function isEhgtHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.+$/, '');
  return host === 'ehgt.org' || host.endsWith('.ehgt.org');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => !VALID_CACHES.has(k)).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

async function handleEhgtThumbnail(request) {
  const thumbCache = await caches.open(THUMB_CACHE);
  const cached = await thumbCache.match(request);
  if (cached) return cached;

  // 只直连：不回退任何第三方代理
  const res = await fetch(request);
  if (res && (res.ok || res.type === 'opaque')) {
    thumbCache.put(request, res.clone()).catch(() => {});
  }
  return res;
}

async function handleAppShell(request) {
  const shellCache = await caches.open(APP_CACHE);
  const cached = await shellCache.match(request);
  const networkPromise = fetch(request)
    .then((res) => {
      if (res && res.ok) {
        shellCache.put(request, res.clone()).catch(() => {});
      }
      return res;
    })
    .catch(() => null);

  if (cached) {
    return cached;
  }
  const net = await networkPromise;
  if (net) return net;
  if (request.mode === 'navigate') {
    const fallback = await shellCache.match('./index.html');
    if (fallback) return fallback;
  }
  return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (_) {
    return;
  }

  event.respondWith((async () => {
    const dlCache = await caches.open(DOWNLOAD_CACHE);
    const dlHit = await dlCache.match(request);
    if (dlHit) return dlHit;

    if (isEhgtHostname(url.hostname)) {
      return handleEhgtThumbnail(request);
    }

    if (self.location && url.origin === self.location.origin) {
      return handleAppShell(request);
    }

    return fetch(request);
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  const port = event.ports && event.ports[0];

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'DELETE_DOWNLOAD' && Array.isArray(data.urls)) {
    event.waitUntil((async () => {
      try {
        const cache = await caches.open(DOWNLOAD_CACHE);
        let removed = 0;
        for (const url of data.urls) {
          if (url && (await cache.delete(url))) removed++;
        }
        port && port.postMessage({ ok: true, removed });
      } catch (err) {
        port && port.postMessage({ ok: false, removed: 0, error: String((err && err.message) || err) });
      }
    })());
    return;
  }

  if (data.type === 'CLEAR_THUMB_CACHE') {
    event.waitUntil(
      caches.delete(THUMB_CACHE).then(() => {
        port && port.postMessage({ ok: true });
      })
    );
    return;
  }

  if (data.type === 'GET_CACHE_STATS') {
    event.waitUntil((async () => {
      const stats = {};
      for (const name of [APP_CACHE, THUMB_CACHE, DOWNLOAD_CACHE]) {
        const c = await caches.open(name);
        const keys = await c.keys();
        stats[name] = keys.length;
      }
      port && port.postMessage({ ok: true, stats });
    })());
  }
});
