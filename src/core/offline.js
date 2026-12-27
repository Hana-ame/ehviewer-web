/* Offline download helpers.
 *
 * Downloaded gallery images are stored in the Service Worker download cache
 * (`ehviewer-downloads-v1`) so the reader can serve them without network.
 * Caching itself happens here in the page (CacheStorage is reachable from any
 * same-origin script).
 *
 * 不使用任何第三方 / 自建 CORS 图片代理（用户明确要求禁用第三方图片代理）：
 *  1. 先直连 `fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })`：
 *     只有图片源自己回 `Access-Control-Allow-Origin` 时才能读到可读字节
 *     （占用统计与 ZIP 导出依赖可读字节）。
 *  2. 否则回退直连 `no-cors` fetch（与 <img> 同路径）：得到 opaque response，
 *     可被 Cache API 存储并离线上图，但 JS 读不到字节（bytes 记 0，占用统计为 0、也不能导出成文件）。
 */

export const DOWNLOAD_CACHE_NAME = 'ehviewer-downloads-v1';

/**
 * Epix 绿E MOD: "遇到 509 / IP ban 停止所有下载".
 * Recognise a 509 bandwidth-exceeded status or a banned-body error message.
 * @param {unknown} value HTTP status code or error/message text
 */
export function isDownloadBanSignal(value) {
  if (typeof value === 'number') return value === 509;
  if (value && typeof value === 'object' && 'status' in value) {
    return isDownloadBanSignal(Number(value.status));
  }
  const text = String(value || '');
  if (!text) return false;
  if (/(?:^|\D)509(?:\D|$)/.test(text)) return true;
  return /temporarily banned|ip address (?:has been )?(?:temporarily )?banned|your ip(?: address)? .*banned|带宽.{0,6}(耗尽|用完|超限)|sad panda/i.test(
    text
  );
}

/**
 * Fetch one gallery image into the offline cache.
 * Returns `{ ok, bytes, via }` where `via` is 'cors' (source allowed CORS →
 * readable bytes stored), 'opaque' (no-cors fallback; image renders offline but
 * bytes are unreadable) or null on failure.
 */
/**
 * SXJ 绿E 2026/12: identify hijacked image links — a response that claims to be an image but
 * carries an HTML/XML error page or a JSON error payload instead of image bytes.
 */
export function isHijackedImageBody(buf, contentType = '') {
  if (!buf) return false;
  let view;
  try {
    if (buf instanceof Uint8Array) view = buf.subarray(0, Math.min(256, buf.byteLength));
    else if (buf instanceof ArrayBuffer) view = new Uint8Array(buf, 0, Math.min(256, buf.byteLength));
    else view = new Uint8Array(buf).subarray(0, 256);
  } catch (_) {
    return false;
  }
  if (!view.length) return false;
  let text = '';
  for (let i = 0; i < view.length; i++) text += String.fromCharCode(view[i]);
  const head = text.replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (!head) return false;
  if (/^<(?:!doctype|html|head|body|script|title|\?xml)/.test(head)) return true;
  if (head.startsWith('{') && /"(?:error|err|message|msg|success|detail)"\s*:/.test(head)) return true;
  return false;
}

export async function fetchImageForOffline(url, { fetchImpl = null, timeoutMs = 0 } = {}) {
  if (!url || typeof caches === 'undefined') return { ok: false, bytes: 0, via: null };
  const doFetch = fetchImpl || (typeof fetch === 'function' ? (u, o) => fetch(u, o) : null);
  if (!doFetch) return { ok: false, bytes: 0, via: null };
  let cache = null;
  try {
    cache = await caches.open(DOWNLOAD_CACHE_NAME);
  } catch (_) {
    return { ok: false, bytes: 0, via: null };
  }

  // Per-request timeout (EhViewer download_timeout setting) via AbortController
  const doFetchTimed = async (u, opts) => {
    const limit = Number(timeoutMs) || 0;
    if (limit <= 0 || typeof AbortController === 'undefined') return doFetch(u, opts);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), limit);
    try {
      return await doFetch(u, { ...opts, signal: ctrl.signal });
    } catch (err) {
      if (ctrl.signal.aborted) {
        const abortErr = err instanceof Error ? err : new Error('aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  // 1) 直连 CORS 尝试：源站自己回 ACAO 时可直接读到可读字节，无需任何代理。
  let hijacked = false;
  try {
    const res = await doFetchTimed(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    const header = (name) => (res && res.headers && typeof res.headers.get === 'function' ? res.headers.get(name) : null);
    const ct = header('content-type') || '';
    if (Number(res?.status) === 509) {
      return { ok: false, bytes: 0, via: null, status: 509, ban: true };
    }
    const looksImage = !ct || ct.startsWith('image/') || ct.startsWith('application/octet-stream');
    if (res && res.ok && looksImage) {
      const buf = await res.arrayBuffer();
      if (buf && buf.byteLength > 0) {
        if (isHijackedImageBody(buf, ct)) {
          hijacked = true; // 看起来是图片实为 HTML/错误页 → 不缓存，回退 no-cors
        } else {
          const headers = {
            'content-type': ct || 'application/octet-stream',
            'content-length': String(buf.byteLength),
          };
          await cache.put(url, new Response(buf, { status: 200, headers }));
          return { ok: true, bytes: buf.byteLength, via: 'cors' };
        }
      }
    }
  } catch (err) {
    if (isDownloadBanSignal(err?.message)) {
      return { ok: false, bytes: 0, via: null, status: 509, ban: true };
    }
    // 无 ACAO / 网络 / 超时 → 直接走 no-cors 回退
  }

  // 2) Fallback: direct no-cors fetch (opaque response, like <img>)
  try {
    const res = await doFetchTimed(url, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (Number(res?.status) === 509) {
      return { ok: false, bytes: 0, via: null, status: 509, ban: true };
    }
    if (res && (res.ok || res.type === 'opaque')) {
      await cache.put(url, res);
      return { ok: true, bytes: 0, via: 'opaque' };
    }
  } catch (_) {
    // ignore
  }
  return { ok: false, bytes: 0, via: null, ...(hijacked ? { hijacked: true } : {}) };
}

export async function cacheImageForOffline(url, opts) {
  const result = await fetchImageForOffline(url, opts);
  return result.ok;
}

/** Count cached offline images and their total byte size. */
export async function getOfflineCacheSummary() {
  if (typeof caches === 'undefined') return { count: 0, bytes: 0 };
  try {
    const cache = await caches.open(DOWNLOAD_CACHE_NAME);
    const keys = await cache.keys();
    let bytes = 0;
    for (const req of keys) {
      try {
        const res = await cache.match(req);
        if (!res) continue;
        if (typeof res.blob === 'function') {
          bytes += (await res.blob()).size || 0;
        } else if (typeof res.arrayBuffer === 'function') {
          bytes += (await res.arrayBuffer()).byteLength || 0;
        }
      } catch (_) {
        // unreadable entry — still counted in `count`
      }
    }
    return { count: keys.length, bytes };
  } catch (_) {
    return { count: 0, bytes: 0 };
  }
}

/** Drop the whole offline download cache (used by "清空全部"). */
export async function clearOfflineCache() {
  if (typeof caches === 'undefined') return false;
  try {
    if (typeof caches.delete === 'function') {
      await caches.delete(DOWNLOAD_CACHE_NAME);
      return true;
    }
    const cache = await caches.open(DOWNLOAD_CACHE_NAME);
    const keys = await cache.keys();
    for (const req of keys) await cache.delete(req);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * EhViewer "clean_redundancy": delete cached download images that are not referenced
 * by any download manifest anymore (e.g. leftovers from an interrupted clear/import).
 * Returns `{ removed, checked }`.
 */
export async function cleanRedundantOfflineImages(keepUrls = []) {
  if (typeof caches === 'undefined') return { removed: 0, checked: 0 };
  const keep = new Set((Array.isArray(keepUrls) ? keepUrls : []).filter(Boolean));
  try {
    const cache = await caches.open(DOWNLOAD_CACHE_NAME);
    const keys = await cache.keys();
    let removed = 0;
    for (const req of keys) {
      if (!keep.has(req.url)) {
        if (await cache.delete(req)) removed++;
      }
    }
    return { removed, checked: keys.length };
  } catch (_) {
    return { removed: 0, checked: 0 };
  }
}

export async function getStoragePersistState() {
  const st = typeof navigator !== 'undefined' ? navigator.storage : null;
  if (!st || typeof st.persisted !== 'function') return { supported: false, persisted: false };
  try {
    return { supported: true, persisted: Boolean(await st.persisted()) };
  } catch (_) {
    return { supported: false, persisted: false };
  }
}

export async function requestStoragePersist() {
  const st = typeof navigator !== 'undefined' ? navigator.storage : null;
  if (!st || typeof st.persist !== 'function') return false;
  try {
    return Boolean(await st.persist());
  } catch (_) {
    return false;
  }
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function getSwController() {
  if (typeof navigator === 'undefined') return null;
  return navigator.serviceWorker?.controller || null;
}

export async function purgeOfflineImages(urls) {
  const list = (Array.isArray(urls) ? urls : []).filter(Boolean);
  if (!list.length) return 0;

  const controller = getSwController();
  if (controller && typeof MessageChannel !== 'undefined') {
    const removed = await new Promise((resolve) => {
      let settled = false;
      const channel = new MessageChannel();
      const done = (n) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          channel.port1.close();
          channel.port2.close();
        } catch (_) {
          // ignore
        }
        resolve(n);
      };
      channel.port1.onmessage = (ev) => done(Number(ev.data && ev.data.removed) || 0);
      const timer = setTimeout(() => done(0), 5000);
      try {
        controller.postMessage({ type: 'DELETE_DOWNLOAD', urls: list }, [channel.port2]);
      } catch (_) {
        done(0);
      }
    });
    if (removed > 0) return removed;
  }

  if (typeof caches === 'undefined') return 0;
  try {
    const cache = await caches.open(DOWNLOAD_CACHE_NAME);
    let removed = 0;
    for (const u of list) {
      if (await cache.delete(u)) removed++;
    }
    return removed;
  } catch (_) {
    return 0;
  }
}