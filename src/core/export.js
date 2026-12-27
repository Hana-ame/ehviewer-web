/* Export an offline-downloaded gallery as a ZIP (pure client-side).
 *
 * Downloaded pages live in the `ehviewer-downloads-v1` CacheStorage bucket.
 * Images whose source allowed direct CORS are stored as readable responses, so
 * their bytes come straight from the cache (works fully offline). Images cached
 * via the no-cors fallback are opaque: JS cannot read their bytes and we do not
 * use any CORS proxy, so those pages are reported as missing at export time.
 */

import { DOWNLOAD_CACHE_NAME } from './offline.js';
import { buildZip } from './zip.js';

export function safeFileName(name, fallback = 'gallery') {
  const cleaned = String(name ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 80)
    .trim();
  return cleaned || fallback;
}

export function guessImageExtension(url, blobType = '') {
  const mime = String(blobType || '').toLowerCase();
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('png')) return 'png';
  if (mime.includes('gif')) return 'gif';
  if (mime.includes('avif')) return 'avif';
  if (mime.includes('bmp')) return 'bmp';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  const m = /\.(webp|jpe?g|png|gif|avif|bmp)(?:$|[?#])/i.exec(String(url || ''));
  if (m) {
    const ext = m[1].toLowerCase();
    return ext === 'jpeg' ? 'jpg' : ext;
  }
  return 'jpg';
}

/**
 * Read the cached bytes for every downloaded page of one gallery entry.
 * Returns `{ entries: [{ name, data }], missing: [pageNumber, ...] }`.
 */
export async function collectDownloadEntries(dl) {
  const urls = Array.isArray(dl?.imageUrls) ? dl.imageUrls : [];
  const entries = [];
  const missing = [];
  const width = Math.max(3, String(urls.length).length);

  let cache = null;
  if (typeof caches !== 'undefined') {
    try {
      cache = await caches.open(DOWNLOAD_CACHE_NAME);
    } catch (_) {
      cache = null;
    }
  }

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    if (!url) {
      missing.push(i + 1);
      continue;
    }
    let res = null;
    try {
      res = cache ? await cache.match(url) : null;
    } catch (_) {
      res = null;
    }
    if (!res) {
      missing.push(i + 1);
      continue;
    }
    let data = null;
    let type = '';
    try {
      const blob = await res.blob();
      type = blob.type || '';
      data = new Uint8Array(await blob.arrayBuffer());
    } catch (_) {
      data = null;
    }
    if (!data || !data.length) {
      // Opaque cached entry (stored via no-cors): bytes are unreadable in JS and
      // we do not use any CORS proxy, so this page cannot be exported.
      missing.push(i + 1);
      continue;
    }
    const ext = guessImageExtension(url, type);
    entries.push({ name: `${String(i + 1).padStart(width, '0')}.${ext}`, data });
  }
  return { entries, missing };
}

export async function buildGalleryZip(dl) {
  const { entries, missing } = await collectDownloadEntries(dl);
  if (!entries.length) {
    return { blob: null, filename: null, count: 0, missing };
  }
  const folder = safeFileName(dl?.title, `gallery-${dl?.gid ?? ''}`);
  const blob = buildZip(entries.map((e) => ({ name: `${folder}/${e.name}`, data: e.data })));
  const base = safeFileName(`${dl?.gid ?? ''} ${dl?.title ?? ''}`.trim(), `gallery-${dl?.gid ?? 'export'}`);
  return { blob, filename: `${base}.zip`, count: entries.length, missing };
}