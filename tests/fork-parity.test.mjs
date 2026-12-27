import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCENT_COLORS, DEFAULT_ACCENT_COLOR, DOWNLOAD_SORTS } from '../src/core/constants.js';
import { extractEhCookies, parseCookieString } from '../src/core/cookies.js';
import { filterComments, parseBlacklist } from '../src/core/comment-filter.js';
import { fetchImageForOffline, isDownloadBanSignal } from '../src/core/offline.js';
import { ReaderEngine } from '../src/core/reader-engine.js';
import { AppStore, createMemoryStorage, STORAGE_KEY } from '../src/core/store.js';
import { ListSceneController } from '../src/ui/list-scene.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('cookies: parse cookie header with Cookie: prefix, quotes and newlines (SXJ clipboard import)', () => {
  const parsed = parseCookieString('Cookie: ipb_member_id=12345; ipb_pass_hash="abcDEF"; igneous=ign-1; other=x=y');
  assert.equal(parsed.ipb_member_id, '12345');
  assert.equal(parsed.ipb_pass_hash, 'abcDEF');
  assert.equal(parsed.igneous, 'ign-1');
  assert.equal(parsed.other, 'x=y');

  const extracted = extractEhCookies('igneous=zzz\nipb_member_id=999\nfoo=bar');
  assert.deepEqual(extracted, { ipb_member_id: '999', igneous: 'zzz' });
  assert.deepEqual(extractEhCookies('nothing useful'), {});
});

test('comment-filter: score threshold and username blacklist combine (SXJ 评论黑名单)', () => {
  assert.deepEqual(parseBlacklist('Spammer,  spammer ; troll\n\nAlice'), ['spammer', 'troll', 'alice']);
  const comments = [
    { user: 'Alice', score: 5, comment: 'good' },
    { user: 'spammer', score: 99, comment: 'buy' },
    { user: 'Bob', score: -5, comment: 'bad' },
    { user: 'Troll', score: 10, comment: 'x' },
  ];
  const res = filterComments(comments, { threshold: 0, blacklist: 'SPAMMER\ntroll' });
  assert.deepEqual(res.visible.map((c) => c.user), ['Alice']);
  assert.equal(res.hiddenByThreshold, 1);
  assert.equal(res.hiddenByBlacklist, 2);

  const all = filterComments(comments, { threshold: -101, blacklist: '' });
  assert.equal(all.visible.length, 4);
  assert.equal(all.hiddenByThreshold, 0);
  assert.equal(all.hiddenByBlacklist, 0);
});

test('offline: isDownloadBanSignal recognises 509 / IP ban and fetchImageForOffline flags ban on 509 (Epix)', async () => {
  assert.equal(isDownloadBanSignal(509), true);
  assert.equal(isDownloadBanSignal('HTTP 509'), true);
  assert.equal(isDownloadBanSignal('This page requires you to log on. Sad Panda'), true);
  assert.equal(isDownloadBanSignal('Your IP address has been temporarily banned for excessive pageloads'), true);
  assert.equal(isDownloadBanSignal('带宽 耗尽'), true);
  assert.equal(isDownloadBanSignal(404), false);
  assert.equal(isDownloadBanSignal('image failed'), false);

  const prevCaches = globalThis.caches;
  globalThis.caches = { open: async () => ({ put: async () => {} }) };
  const calls = [];
  try {
    const res = await fetchImageForOffline('https://hath.test/a.jpg', {
      fetchImpl: async (url) => {
        calls.push(url);
        return new Response('bandwidth exceeded', { status: 509 });
      },
    });
    assert.equal(res.ok, false);
    assert.equal(res.ban, true);
    assert.equal(res.status, 509);
    assert.equal(calls.length, 1, 'ban response should stop immediately without no-cors fallback');
  } finally {
    if (prevCaches === undefined) delete globalThis.caches;
    else globalThis.caches = prevCaches;
  }
});

test('store: v3 storage key (no legacy compat), new Round 6 defaults, historySize cap, clearReadingProgress, toggleLocalFavorite', () => {
  assert.equal(STORAGE_KEY, 'ehviewer_pwa_state_v3');
  const store = new AppStore(createMemoryStorage());
  assert.equal(store.getSetting('accentColor'), 'teal');
  assert.equal(store.getSetting('historySize'), 200);
  assert.equal(store.getSetting('thumbnailTags'), true);
  assert.equal(store.getSetting('quickDownloadButton'), true);
  assert.equal(store.getSetting('quickFavoriteButton'), true);
  assert.equal(store.getSetting('autoOpenNext'), false);
  assert.equal(store.getSetting('commentBlacklist'), '');
  assert.equal(store.getSetting('downloadSort'), 'added');

  store.setSetting('historySize', 25);
  for (let i = 0; i < 40; i++) store.addHistory({ gid: i, token: 't', title: `G${i}` });
  assert.equal(store.getHistory().length, 25);
  store.setSetting('historySize', 1);
  store.addHistory({ gid: 999, token: 't', title: 'x' });
  assert.equal(store.getHistory().length, 20, 'historySize clamped to min 20');

  store.saveReadingProgress(77, 4, 10);
  assert.equal(store.getReadingProgress(77).page, 4);
  assert.equal(store.clearReadingProgress(77), true);
  assert.equal(store.getReadingProgress(77), null);
  assert.equal(store.clearReadingProgress(77), false);

  const gi = { gid: 55, token: 'abc', title: 'Quick Heart' };
  assert.equal(store.toggleLocalFavorite(gi), true);
  assert.equal(store.isFavorited(55), true);
  assert.equal(store.getFavoriteSlot(55), -1);
  assert.equal(store.toggleLocalFavorite(gi), false);
  assert.equal(store.isFavorited(55), false);
});

test('constants + reader engine: accent palettes, download sorts, preload 0 supported', () => {
  assert.equal(ACCENT_COLORS.length, 8);
  assert.equal(DEFAULT_ACCENT_COLOR, 'teal');
  assert.ok(ACCENT_COLORS.some((a) => a.id === 'purple' && a.primary === '#6750a4'));
  assert.deepEqual(DOWNLOAD_SORTS.map((s) => s.id), ['added', 'added_asc', 'title', 'title_desc', 'pages', 'downloaded', 'progress', 'size', 'author', 'author_desc', 'category', 'category_desc', 'random', 'manual']);

  const r = new ReaderEngine({ totalPages: 10, initialPage: 0, preloadCount: 0 });
  assert.equal(r.preloadCount, 0);
  assert.deepEqual(r.getPreloadIndices(), []);
});

test('download sort: ListSceneController._sortDownloads supports all modes', () => {
  const ctrl = new ListSceneController({ store: new AppStore(createMemoryStorage()), engine: {} });
  const list = [
    { gid: 1, title: 'B', pages: 10, downloadedPages: 2, createdAt: 100 },
    { gid: 2, title: 'A', pages: 30, downloadedPages: 30, createdAt: 200 },
    { gid: 3, title: 'C', pages: 20, downloadedPages: 5, createdAt: 300 },
  ];
  assert.deepEqual(ctrl._sortDownloads(list, 'added').map((d) => d.gid), [3, 2, 1]);
  assert.deepEqual(ctrl._sortDownloads(list, 'added_asc').map((d) => d.gid), [1, 2, 3]);
  assert.deepEqual(ctrl._sortDownloads(list, 'title').map((d) => d.gid), [2, 1, 3]);
  assert.deepEqual(ctrl._sortDownloads(list, 'title_desc').map((d) => d.gid), [3, 1, 2]);
  assert.deepEqual(ctrl._sortDownloads(list, 'pages').map((d) => d.gid), [2, 3, 1]);
  assert.deepEqual(ctrl._sortDownloads(list, 'downloaded').map((d) => d.gid), [2, 3, 1]);
  assert.deepEqual(ctrl._sortDownloads(list, 'progress').map((d) => d.gid), [2, 3, 1]);
});

test('Round 6 wiring: cards, downloads, detail, reader, settings, app, SW', () => {
  const components = read('src/ui/components.js');
  for (const token of ['eh-card-quick-fav', 'eh-card-quick-dl', 'eh-card-lang-badge', 'eh-card-tags', 'eh-card-grid-tags', 'eh-card-progress-text', 'onQuickDownload', 'onQuickFavorite']) {
    assert.ok(components.includes(token), `components should include ${token}`);
  }

  const list = read('src/ui/list-scene.js');
  for (const token of ['_sortDownloads', 'eh-dl-toolbar', 'dl-sort', 'btn-dl-select', 'dl-batch-bar', 'btn-dl-batch-start', 'btn-dl-batch-pause', 'btn-dl-batch-delete', '_toggleQuickFavorite', '_quickCardFlags', '重置阅读进度']) {
    assert.ok(list.includes(token), `list-scene should include ${token}`);
  }

  const detail = read('src/ui/detail-scene.js');
  for (const token of ['detail-cover-wrap', 'detail-title', 'btn-detail-reset-progress', '_openCoverDialog', 'commentBlacklist', 'filterComments']) {
    assert.ok(detail.includes(token), `detail-scene should include ${token}`);
  }

  const reader = read('src/ui/reader-scene.js');
  for (const token of ['reader-page-input', 'btn-reader-settings', 'reader-settings-panel', 'data-rs-scale', 'data-rs-mode', 'data-rs-preload', 'data-rs-theme', '_maybeOpenNextGallery', '_nextPageFromUI', '_prevPageFromUI', 'onAutoNext']) {
    assert.ok(reader.includes(token), `reader-scene should include ${token}`);
  }

  const settings = read('src/ui/settings-scene.js');
  for (const token of ['set-accent-color', 'set-history-size', 'set-quick-download', 'set-quick-favorite', 'set-thumbnail-tags', 'set-auto-open-next', 'set-comment-blacklist', 'btn-import-cookie-clipboard', 'extractEhCookies']) {
    assert.ok(settings.includes(token), `settings-scene should include ${token}`);
  }

  const app = read('src/app.js');
  for (const token of ['applyAccent', 'openNextGallery', 'isDownloadBanSignal', 'triggerBan', 'fetchImageForOffline', 'onAutoNext']) {
    assert.ok(app.includes(token), `app should include ${token}`);
  }

  const sw = read('sw.js');
  assert.ok(sw.includes("'ehviewer-shell-v18'"));
  assert.ok(sw.includes('./src/core/cookies.js'));
  assert.ok(sw.includes('./src/core/comment-filter.js'));

  const css = read('css/app.css');
  for (const token of ['.eh-card-quick-fav', '.eh-card-quick-dl', '.eh-card-lang-badge', '.eh-card-tag', '.eh-dl-batch-bar', '.eh-reader-page-input', '.eh-reader-settings-panel', '.eh-rs-chip']) {
    assert.ok(css.includes(token), `css should include ${token}`);
  }
});