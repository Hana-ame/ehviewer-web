import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { buildZip, crc32 } from '../src/core/zip.js';
import {
  buildGalleryZip,
  collectDownloadEntries,
  guessImageExtension,
  safeFileName,
} from '../src/core/export.js';
import {
  clearOfflineCache,
  DOWNLOAD_CACHE_NAME,
  formatBytes,
  getOfflineCacheSummary,
} from '../src/core/offline.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Minimal ZIP reader for assertions (store method only). */
function parseZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  assert.ok(eocd >= 0, 'EOCD signature present');
  const total = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const entries = [];
  let pos = cdOffset;
  for (let n = 0; n < total; n++) {
    assert.equal(view.getUint32(pos, true), 0x02014b50, 'central directory signature');
    const flags = view.getUint16(pos + 8, true);
    const crc = view.getUint32(pos + 16, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    assert.equal(view.getUint32(localOffset, true), 0x04034b50, 'local header signature');
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const data = bytes.subarray(dataStart, dataStart + compSize);
    entries.push({ name, flags, crc, data });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function blobBytes(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

test('zip: crc32 matches known vector and Node zlib.crc32', () => {
  const bytes = encoder.encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
  if (typeof zlib.crc32 === 'function') {
    const sample = encoder.encode('ehviewer-web gallery page bytes');
    assert.equal(crc32(sample), zlib.crc32(sample) >>> 0);
  }
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('zip: buildZip creates a valid store archive with UTF-8 names', async () => {
  const files = [
    { name: '作品标题/0001.webp', data: encoder.encode('webp-bytes-1') },
    { name: '作品标题/0002.jpg', data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) },
    { name: 'empty.png', data: new Uint8Array(0) },
  ];
  const blob = buildZip(files, { date: new Date(2026, 11, 27, 10, 30, 0) });
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'application/zip');
  const bytes = await blobBytes(blob);
  const entries = parseZip(bytes);
  assert.equal(entries.length, 3);
  assert.deepEqual(entries.map((e) => e.name), files.map((f) => f.name));
  for (let i = 0; i < files.length; i++) {
    assert.equal(entries[i].flags & 0x0800, 0x0800, 'UTF-8 flag set');
    assert.equal(entries[i].crc, crc32(entries[i].data));
    assert.deepEqual([...entries[i].data], [...files[i].data]);
  }
});

test('zip: buildZip accepts ArrayBuffer and typed array views with offsets', async () => {
  const raw = encoder.encode('xxHELLOyy');
  const view = new Uint8Array(raw.buffer, 2, 5); // "HELLO"
  const ab = encoder.encode('WORLD').buffer;
  const blob = buildZip([
    { name: 'view.bin', data: view },
    { name: 'ab.bin', data: ab },
  ]);
  const entries = parseZip(await blobBytes(blob));
  assert.equal(decoder.decode(entries[0].data), 'HELLO');
  assert.equal(decoder.decode(entries[1].data), 'WORLD');
});

test('zip: buildZip rejects archives over the entry limit', () => {
  const many = Array.from({ length: 65536 }, (_, i) => ({ name: `f${i}.bin`, data: new Uint8Array(1) }));
  assert.throws(() => buildZip(many), /上限/);
});

test('export: safeFileName strips path/illegal chars and falls back when empty', () => {
  assert.equal(safeFileName('  a/b\\c:d*e?f"g<h>i|j  '), 'a b c d e f g h i j');
  assert.equal(safeFileName(''), 'gallery');
  assert.equal(safeFileName('...', 'fb'), 'fb');
  assert.equal(safeFileName('x'.repeat(120)).length, 80);
  assert.equal(safeFileName('普通 标题 123'), '普通 标题 123');
});

test('export: guessImageExtension prefers blob mime then URL extension', () => {
  assert.equal(guessImageExtension('https://hath/p1', 'image/webp'), 'webp');
  assert.equal(guessImageExtension('https://hath/p1', 'image/jpeg'), 'jpg');
  assert.equal(guessImageExtension('https://hath/a/2.PNG'), 'png');
  assert.equal(guessImageExtension('https://hath/a/3.jpeg?x=1'), 'jpg');
  assert.equal(guessImageExtension('https://hath/a/4.gif#frag'), 'gif');
  assert.equal(guessImageExtension('https://hath/a/unknown', 'application/octet-stream'), 'jpg');
});

function withFakeCaches(initial, fn) {
  const prevCaches = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  const store = new Map(initial); // url -> { bytes: Uint8Array, type?: string }
  const fake = {
    deleted: [],
    async open(name) {
      assert.equal(name, DOWNLOAD_CACHE_NAME);
      return {
        async keys() {
          return [...store.keys()].map((url) => ({ url }));
        },
        async match(req) {
          const url = typeof req === 'string' ? req : req.url;
          const entry = store.get(url);
          if (!entry) return undefined;
          return {
            async blob() {
              return new Blob([entry.bytes], { type: entry.type || '' });
            },
          };
        },
        async delete(req) {
          return store.delete(typeof req === 'string' ? req : req.url);
        },
      };
    },
    async delete(name) {
      this.deleted.push(name);
      store.clear();
      return true;
    },
  };
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: fake });
  return Promise.resolve(fn({ store, fake })).finally(() => {
    if (prevCaches) Object.defineProperty(globalThis, 'caches', prevCaches);
    else delete globalThis.caches;
  });
}

test('export: collectDownloadEntries numbers pages, skips missing and detects extension', async () => {
  const dl = {
    gid: 777,
    title: '导出 测试:Title?',
    pages: 5,
    imageUrls: [
      'https://hath.test/p1.webp',
      'https://hath.test/p2.JPG',
      null,
      'https://hath.test/p4.webp',
      'https://hath.test/not-cached.png',
    ],
  };
  await withFakeCaches(
    new Map([
      ['https://hath.test/p1.webp', { bytes: encoder.encode('one') }],
      ['https://hath.test/p2.JPG', { bytes: encoder.encode('two') }],
      ['https://hath.test/p4.webp', { bytes: encoder.encode('four') }],
    ]),
    async () => {
      const { entries, missing } = await collectDownloadEntries(dl);
      assert.deepEqual(entries.map((e) => e.name), ['001.webp', '002.jpg', '004.webp']);
      assert.deepEqual(entries.map((e) => decoder.decode(e.data)), ['one', 'two', 'four']);
      assert.deepEqual(missing, [3, 5]);

      const result = await buildGalleryZip(dl);
      assert.equal(result.count, 3);
      assert.equal(result.filename, '777 导出 测试 Title.zip');
      const parsed = parseZip(await blobBytes(result.blob));
      assert.deepEqual(parsed.map((e) => e.name), [
        '导出 测试 Title/001.webp',
        '导出 测试 Title/002.jpg',
        '导出 测试 Title/004.webp',
      ]);
      assert.equal(decoder.decode(parsed[2].data), 'four');
    },
  );
});

test('export: opaque cached entries (no-cors fallback) cannot be read or refetched, so they are reported missing', async () => {
  const prevFetch = globalThis.fetch;
  const fetchCalls = [];
  globalThis.fetch = async (url, opts) => {
    fetchCalls.push({ url: String(url), opts });
    throw new Error('no network fetch should happen during export: ' + url);
  };
  try {
    await withFakeCaches(
      new Map([
        ['https://hath.test/opaque1.webp', { bytes: new Uint8Array(0) }], // simulates an opaque response (blob size 0)
        ['https://hath.test/readable2.webp', { bytes: encoder.encode('LIVE') }],
      ]),
      async () => {
        const dl = { gid: 888, title: 'OpaqueMix', pages: 2, imageUrls: ['https://hath.test/opaque1.webp', 'https://hath.test/readable2.webp'] };
        const result = await buildGalleryZip(dl);
        assert.equal(result.count, 1);
        assert.deepEqual(result.missing, [1]);
        assert.equal(fetchCalls.length, 0);
        const parsed = parseZip(await blobBytes(result.blob));
        assert.equal(decoder.decode(parsed[0].data), 'LIVE');
      },
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('export: buildGalleryZip returns empty result when nothing is cached', async () => {
  await withFakeCaches(new Map(), async () => {
    const result = await buildGalleryZip({ gid: 1, title: 'Nothing', pages: 2, imageUrls: ['https://x/a.jpg', 'https://x/b.jpg'] });
    assert.equal(result.blob, null);
    assert.equal(result.count, 0);
    assert.deepEqual(result.missing, [1, 2]);
  });
});

test('offline: getOfflineCacheSummary counts entries and total bytes; formatBytes formats sizes', async () => {
  await withFakeCaches(
    new Map([
      ['https://hath.test/a.webp', { bytes: new Uint8Array(100) }],
      ['https://hath.test/b.webp', { bytes: new Uint8Array(300) }],
    ]),
    async () => {
      const summary = await getOfflineCacheSummary();
      assert.deepEqual(summary, { count: 2, bytes: 400 });
    },
  );
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
  assert.equal(formatBytes(2.5 * 1024 ** 3), '2.50 GB');
});

test('offline: clearOfflineCache deletes the download cache bucket', async () => {
  await withFakeCaches(new Map([['https://hath.test/a.webp', { bytes: new Uint8Array(10) }]]), async ({ fake, store }) => {
    assert.equal(await clearOfflineCache(), true);
    assert.deepEqual(fake.deleted, [DOWNLOAD_CACHE_NAME]);
    assert.equal(store.size, 0);
    const summary = await getOfflineCacheSummary();
    assert.deepEqual(summary, { count: 0, bytes: 0 });
  });
});

test('Wiring: app/list-scene expose download pause/resume/clear management (ZIP export button removed)', () => {
  const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const app = read('src/app.js');
  assert.ok(app.includes('this.activeDownloads = new Map()'));
  assert.ok(app.includes('pauseOfflineDownload(gid)'));
  assert.ok(app.includes('isDownloadActive(gid)'));
  assert.ok(app.includes('async deleteDownload(gid)'));
  assert.ok(app.includes('async clearAllDownloads()'));
  assert.equal(app.includes('buildDownloadZip'), false, 'ZIP export wiring must be removed from app.js');
  assert.equal(app.includes('exportDownloadZip'), false);
  assert.equal(app.includes('saveBlob'), false);
  assert.equal(app.includes("from './core/export.js'"), false);
  assert.ok(app.includes('job.cancelled'));
  assert.ok(app.includes('已暂停'));

  const list = read('src/ui/list-scene.js');
  for (const cls of ['eh-dl-pause', 'eh-dl-resume', 'eh-dl-clear', 'eh-dl-summary', 'eh-dl-persist', 'btn-dl-clear']) {
    assert.ok(list.includes(cls), `list-scene must render ${cls}`);
  }
  assert.ok(list.includes('继续下载'));
  assert.ok(list.includes('清空全部'));
  assert.equal(list.includes('导出 ZIP'), false, 'ZIP export button must be gone to avoid misleading users');
  assert.equal(list.includes('eh-dl-export'), false);
  assert.equal(list.includes('onExportDownload'), false);
  assert.ok(list.includes('onClearDownloads'));

  const css = read('css/app.css');
  assert.ok(css.includes('.eh-dl-summary'));
  assert.ok(css.includes('.eh-dl-actions button:disabled'));
});