import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assignMasonryColumns,
  computeMasonryColumnCount,
  estimateCardHeight,
  getThumbAspectRatio,
  WATERFALL_MIN_COL_WIDTH,
} from '../src/core/waterfall.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';
import { cleanRedundantOfflineImages, fetchImageForOffline } from '../src/core/offline.js';
import { ListSceneController } from '../src/ui/list-scene.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('waterfall: aspect ratio uses thumbWidth/thumbHeight and falls back deterministically per gid', () => {
  assert.equal(getThumbAspectRatio({ thumbWidth: 250, thumbHeight: 350 }), 1.4);
  assert.ok(Math.abs(getThumbAspectRatio({ thumbWidth: 200, thumbHeight: 300 }) - 1.5) < 1e-9);
  // invalid / missing dimensions -> deterministic fallback in [1.2, 1.5]
  const a = getThumbAspectRatio({ gid: 3010001 });
  assert.equal(a, getThumbAspectRatio({ gid: 3010001 }));
  assert.ok(a >= 1.2 && a <= 1.5);
  assert.notEqual(getThumbAspectRatio({ gid: 1 }), getThumbAspectRatio({ gid: 2 }));
  // extreme ratio rejected
  const weird = getThumbAspectRatio({ thumbWidth: 100, thumbHeight: 500, gid: 5 });
  assert.ok(weird >= 1.2 && weird <= 1.5);
});

test('waterfall: column count adapts to container width and cover size, clamped to 1..8', () => {
  assert.equal(computeMasonryColumnCount(1000, WATERFALL_MIN_COL_WIDTH.medium, 10), 5);
  assert.equal(computeMasonryColumnCount(390, WATERFALL_MIN_COL_WIDTH.medium, 10), 2);
  assert.equal(computeMasonryColumnCount(390, WATERFALL_MIN_COL_WIDTH.small, 10), 2);
  assert.equal(computeMasonryColumnCount(1800, WATERFALL_MIN_COL_WIDTH.small, 10), 8);
  assert.equal(computeMasonryColumnCount(100, WATERFALL_MIN_COL_WIDTH.large, 10), 1);
  assert.equal(computeMasonryColumnCount(0, 190, 10), 5); // fallback width 1000
});

test('waterfall: greedy shortest-column assignment balances columns and keeps order', () => {
  const buckets = assignMasonryColumns([100, 300, 50, 200, 120], 2);
  assert.deepEqual(buckets, [[0, 2, 3], [1, 4]]);
  const one = assignMasonryColumns([10, 20, 30], 1);
  assert.deepEqual(one, [[0, 1, 2]]);
  const three = assignMasonryColumns([10, 10, 10, 10, 10, 10], 3);
  assert.deepEqual(three, [[0, 3], [1, 4], [2, 5]]);
});

test('waterfall: estimated card height grows with taller covers and longer titles', () => {
  const short = estimateCardHeight({ gid: 1, thumbWidth: 250, thumbHeight: 350, title: 'short' }, 190);
  const long = estimateCardHeight(
    { gid: 1, thumbWidth: 250, thumbHeight: 350, title: 'a very very very long gallery title that wraps lines' },
    190
  );
  assert.ok(long > short);
  const square = estimateCardHeight({ gid: 1, thumbWidth: 250, thumbHeight: 250, title: 'short' }, 190);
  assert.ok(short > square);
  const noTitle = estimateCardHeight({ gid: 1, thumbWidth: 250, thumbHeight: 350, title: 'short' }, 190, { showTitle: false });
  assert.ok(noTitle < short);
});

test('store defaults: EhViewer gap settings exist with sane defaults; search history can be cleared', () => {
  const store = new AppStore(createMemoryStorage());
  assert.equal(store.getSetting('viewMode'), 'waterfall');
  assert.equal(store.getSetting('launchPage'), 'home');
  assert.equal(store.getSetting('listThumbSize'), 'medium');
  assert.equal(store.getSetting('gridThumbSize'), 'medium');
  assert.equal(store.getSetting('thumbShowTitle'), true);
  assert.equal(store.getSetting('showGalleryPages'), true);
  assert.equal(store.getSetting('showGalleryComments'), true);
  assert.equal(store.getSetting('commentThreshold'), -101);
  assert.equal(store.getSetting('startPosition'), 'center');
  assert.equal(store.getSetting('readTheme'), 'black');
  assert.equal(store.getSetting('galleryShowClock'), true);
  assert.equal(store.getSetting('galleryShowProgress'), true);
  assert.equal(store.getSetting('galleryShowBattery'), true);
  assert.equal(store.getSetting('galleryShowPageInterval'), false);
  assert.equal(store.getSetting('autoTurnInterval'), 0);
  assert.equal(store.getSetting('customScreenLightness'), false);
  assert.equal(store.getSetting('screenLightness'), 50);
  assert.equal(store.getSetting('downloadThread'), 3);
  assert.equal(store.getSetting('downloadDelay'), 1000);
  assert.equal(store.getSetting('downloadTimeout'), 10);

  store.addSearchHistory('foo');
  store.addSearchHistory('bar');
  assert.deepEqual(store.getSearchHistory(), ['bar', 'foo']);
  store.clearSearchHistory();
  assert.deepEqual(store.getSearchHistory(), []);
});

test('Wiring (Round 1): waterfall cards, masonry columns, infinite scroll and view cycle', () => {
  const list = read('src/ui/list-scene.js');
  assert.ok(list.includes('eh-gallery-waterfall'));
  assert.ok(list.includes('eh-masonry-col'));
  assert.ok(list.includes('computeMasonryColumnCount'));
  assert.ok(list.includes('estimateCardHeight'));
  assert.ok(list.includes('IntersectionObserver'));
  assert.ok(list.includes('_loadNextPage'));
  assert.ok(list.includes('eh-load-more-wrap'));
  assert.ok(list.includes('nextBuilder.setIndex(state.res.next, true)'));
  assert.ok(list.includes('this._renderSeq'));
  assert.ok(list.includes('showGalleryPages'));
  assert.ok(list.includes('thumbShowTitle'));

  const comp = read('src/ui/components.js');
  assert.ok(comp.includes("viewMode === 'waterfall'"));
  assert.ok(comp.includes('eh-card-wf'));
  assert.ok(comp.includes('getThumbAspectRatio'));

  const bar = read('src/ui/search-bar.js');
  assert.ok(bar.includes('VIEW_MODE_CYCLE'));
  assert.ok(bar.includes('syncViewModeButton'));

  const css = read('css/app.css');
  assert.ok(css.includes('.eh-gallery-waterfall'));
  assert.ok(css.includes('.eh-masonry-col'));
  assert.ok(css.includes('.eh-card-wf-thumb'));
  assert.ok(css.includes('.eh-load-more-wrap'));

  const sw = read('sw.js');
  assert.ok(sw.includes("'./src/core/waterfall.js'"));
});

test('Wiring (Round 2): launch page, reader HUD/brightness/auto-turn, download concurrency, detail links, privacy & about', () => {
  const app = read('src/app.js');
  assert.ok(app.includes("meta.source === 'init'"));
  assert.ok(app.includes("getSetting('launchPage', 'home')"));
  assert.ok(app.includes('ls._renderCards(ls._cardsHost, ls._cardItems)'));
  assert.ok(app.includes('downloadThread'));
  assert.ok(app.includes('downloadDelay'));
  assert.ok(app.includes('downloadTimeout'));
  assert.ok(app.includes('cleanDownloadRedundancy'));
  assert.ok(app.includes('cleanRedundantOfflineImages'));

  const reader = read('src/ui/reader-scene.js');
  for (const token of [
    'reader-dim',
    'btn-reader-auto',
    'btn-reader-bg',
    'reader-lightness',
    'galleryShowClock',
    'galleryShowProgress',
    'galleryShowBattery',
    'galleryShowPageInterval',
    'eh-start-',
    'readingFullscreen',
    '_startAutoTurn',
    '_statusText',
  ]) {
    assert.ok(reader.includes(token), `reader-scene.js should include ${token}`);
  }

  const detail = read('src/ui/detail-scene.js');
  for (const token of ['btn-detail-torrent', 'btn-detail-archive', 'btn-detail-share', 'btn-detail-open', 'commentThreshold', 'showGalleryComments']) {
    assert.ok(detail.includes(token), `detail-scene.js should include ${token}`);
  }

  const settings = read('src/ui/settings-scene.js');
  for (const token of [
    'set-launch-page',
    'set-view-mode',
    'set-scale-mode',
    'set-start-position',
    'set-read-theme',
    'set-auto-turn',
    'set-lightness',
    'set-hud-clock',
    'set-hud-battery',
    'set-dl-thread',
    'set-dl-delay',
    'set-dl-timeout',
    'btn-clean-redundancy',
    'btn-clear-search-history',
    '隐私 (privacy_settings)',
    '关于 (about)',
  ]) {
    assert.ok(settings.includes(token), `settings-scene.js should include ${token}`);
  }

  const offline = read('src/core/offline.js');
  assert.ok(offline.includes('AbortController'));
  assert.ok(offline.includes('export async function cleanRedundantOfflineImages'));
});

test('Round 3: local favorites search (title/uploader/tags/note) + slot filter + sorting', () => {
  const store = new AppStore(createMemoryStorage());
  const noop = () => {};
  const ctrl = new ListSceneController({
    store,
    engine: null,
    onOpenDetail: noop,
    onOpenReader: noop,
    onSearchByTag: noop,
    onSearchByUploader: noop,
    onStartDownload: noop,
    onOpenSettings: noop,
  });
  const items = [
    { gid: 1, title: 'Alpha', uploader: 'up1', favoriteSlot: -1, rating: 4.0, pages: 20, favoritedAt: 100, simpleTags: ['language:chinese'] },
    { gid: 2, title: 'Beta', titleJpn: 'ベータ', uploader: 'up2', favoriteSlot: 0, rating: 4.8, pages: 50, favoritedAt: 300, simpleTags: [], favoriteNote: 'my memo' },
    { gid: 3, title: 'Gamma', uploader: 'up3', favoriteSlot: -1, rating: 4.5, pages: 10, favoritedAt: 200, simpleTags: [] },
  ];
  const ids = () => ctrl._filterAndSortLocalFavorites(items).map((g) => g.gid);

  // Round 10: favorites are local-only; legacy slot fields no longer split the list.
  ctrl._favSort = 'time';
  ctrl._favQuery = '';
  assert.deepEqual(ids(), [2, 3, 1]);

  ctrl._favQuery = 'beta';
  assert.deepEqual(ids(), [2], 'matches title');
  ctrl._favQuery = 'ベータ';
  assert.deepEqual(ids(), [2], 'matches jpn title');
  ctrl._favQuery = 'memo';
  assert.deepEqual(ids(), [2], 'matches favorite note');
  ctrl._favQuery = 'chinese';
  assert.deepEqual(ids(), [1], 'matches simple tags');
  ctrl._favQuery = 'up3';
  assert.deepEqual(ids(), [3], 'matches uploader');
  ctrl._favQuery = 'nothing-here';
  assert.deepEqual(ids(), []);

  ctrl._favQuery = '';
  ctrl._favSort = 'rating';
  assert.deepEqual(ids(), [2, 3, 1]);
  ctrl._favSort = 'pages';
  assert.deepEqual(ids(), [2, 1, 3]);
  ctrl._favSort = 'title';
  assert.deepEqual(ids(), [1, 2, 3]);

  // Round 10: global tag filter rules also apply to local favorites
  store.setSetting('tagFilterRules', [{ id: 'r1', mode: 'include', pattern: 'language:chinese', enabled: true }]);
  ctrl._favSort = 'time';
  assert.deepEqual(ids(), [1], 'include tag filter applies before search/sort');
  store.setSetting('tagFilterRules', [{ id: 'r2', mode: 'exclude', pattern: 'language:chinese', enabled: true }]);
  assert.deepEqual(ids(), [2, 3], 'exclude tag filter hides matching galleries');
  store.setSetting('tagFilterRules', []);
  assert.deepEqual(ids(), [2, 3, 1]);

  const src = read('src/ui/list-scene.js');
  assert.ok(src.includes('fav-search-input'));
  assert.ok(src.includes('fav-sort'));
  assert.ok(src.includes('history-search-input'));
  assert.ok(src.includes('eh-dl-filter'));
});

test('offline: cleanRedundantOfflineImages deletes only unreferenced cache entries', async () => {
  const store = new Map([
    ['https://img.test/keep.jpg', {}],
    ['https://img.test/orphan1.jpg', {}],
    ['https://img.test/orphan2.jpg', {}],
  ]);
  const fakeCache = {
    async keys() {
      return [...store.keys()].map((url) => ({ url }));
    },
    async delete(req) {
      return store.delete(req.url);
    },
  };
  const prevCaches = globalThis.caches;
  globalThis.caches = { async open() { return fakeCache; } };
  try {
    const res = await cleanRedundantOfflineImages(['https://img.test/keep.jpg']);
    assert.equal(res.removed, 2);
    assert.equal(res.checked, 3);
    assert.deepEqual([...store.keys()], ['https://img.test/keep.jpg']);

    const again = await cleanRedundantOfflineImages(['https://img.test/keep.jpg']);
    assert.equal(again.removed, 0);
  } finally {
    if (prevCaches === undefined) delete globalThis.caches;
    else globalThis.caches = prevCaches;
  }
});

test('offline: fetchImageForOffline respects timeoutMs via AbortController', async () => {
  const prevCaches = globalThis.caches;
  const fakeCache = { async put() {}, async delete() {} };
  globalThis.caches = { async open() { return fakeCache; } };
  let abortCount = 0;
  try {
    const fetchImpl = (url, opts) =>
      new Promise((_, reject) => {
        opts.signal?.addEventListener('abort', () => {
          abortCount++;
          reject(new Error('aborted'));
        });
      });
    const res = await fetchImageForOffline('https://img.test/slow.jpg', { fetchImpl, timeoutMs: 15 });
    assert.equal(res.ok, false);
    assert.equal(res.via, null);
    assert.equal(abortCount, 2, 'both proxy attempt and no-cors fallback should be aborted by timeout');
  } finally {
    if (prevCaches === undefined) delete globalThis.caches;
    else globalThis.caches = prevCaches;
  }
});

test('pattern-lock: validation, deterministic hashing and verification', async () => {
  const { isValidPattern, encodePattern, hashPattern, verifyPattern, hitTestDot, patternPointsString } = await import(
    '../src/core/pattern-lock.js'
  );
  assert.equal(isValidPattern([0, 1, 2]), false, 'needs at least 4 dots');
  assert.equal(isValidPattern([0, 1, 1, 2]), false, 'duplicate dots rejected');
  assert.equal(isValidPattern([0, 4, 8, 9]), false, 'out of range rejected');
  assert.equal(isValidPattern([0, 4, 8, 6]), true);
  assert.equal(encodePattern([0, 4, 8, 6]), '0-4-8-6');

  const h1 = await hashPattern([0, 4, 8, 6]);
  const h2 = await hashPattern([0, 4, 8, 6]);
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.notEqual(h1, await hashPattern([0, 4, 8, 7]));
  assert.equal(await verifyPattern([0, 4, 8, 6], h1), true);
  assert.equal(await verifyPattern([0, 4, 8, 7], h1), false);
  assert.equal(await verifyPattern([0, 4, 8, 6], ''), false);

  // geometry: dot centers at padding + n*step; hit-test resolves them
  assert.equal(hitTestDot(32, 32, 280, 32, 48), 0);
  assert.equal(hitTestDot(248, 248, 280, 32, 48), 8);
  assert.equal(hitTestDot(86, 86, 280, 32, 10), -1);
  assert.equal(patternPointsString([0, 8], 280, 32), '32,32 248,248');
});

test('store: securityPattern defaults empty, resetAll clears everything back to defaults', () => {
  const store = new AppStore(createMemoryStorage());
  assert.equal(store.getSetting('securityPattern'), '');
  store.setSetting('securityPattern', 'abcdef');
  store.setSetting('viewMode', 'list');
  store.addHistory({ gid: 1, token: 't', title: 'x' });
  store.resetAll();
  assert.equal(store.getSetting('securityPattern'), '');
  assert.equal(store.getSetting('viewMode'), 'waterfall');
  assert.equal(store.getHistory().length, 0);
});

test('Round 4: EhViewer preview settings, rotation, reader save and viewings wiring', async () => {
  const { SCREEN_ROTATION_OPTIONS, previewCellWidth } = await import('../src/core/constants.js');
  assert.deepEqual(
    SCREEN_ROTATION_OPTIONS.map((o) => o.id),
    ['default', 'portrait', 'landscape', 'sensor']
  );
  assert.equal(previewCellWidth(3), 120);
  assert.equal(previewCellWidth(0), 40, 'clamped to min 1');
  assert.equal(previewCellWidth(99), 400, 'clamped to max 10');

  const detail = read('src/ui/detail-scene.js');
  for (const token of [
    '_openPreviewScene',
    'preview-scene-overlay',
    '_renderPreviewSceneGrid',
    '_previewSceneLoadMore',
    '_openPreviewGotoDialog',
    'preview-goto-range',
    '_previewSceneGoTo',
    '_previewNum()',
    '_previewSize()',
    '--eh-preview-min',
  ]) {
    assert.ok(detail.includes(token), `detail-scene should include ${token}`);
  }

  const reader = read('src/ui/reader-scene.js');
  for (const token of [
    '_saveCurrentPage',
    '_toggleFullscreen',
    '_applyScreenRotation',
    '_releaseScreenRotation',
    'btn-reader-save',
    "e.key === 'f' || e.key === 'F'",
    "e.key === 's' || e.key === 'S'",
    "mode === 'portrait' || mode === 'landscape'",
  ]) {
    assert.ok(reader.includes(token), `reader-scene should include ${token}`);
  }

  const settings = read('src/ui/settings-scene.js');
  for (const token of [
    'set-preview-num',
    'set-preview-size',
    'set-screen-rotation',
    "bindNumber('#set-preview-num', 'previewNum'",
    "bindNumber('#set-preview-size', 'previewSize'",
    "bindSelect('#set-screen-rotation', 'screenRotation'",
    'btn-pattern-setup',
    'btn-pattern-disable',
  ]) {
    assert.ok(settings.includes(token), `settings-scene should include ${token}`);
  }

  const list = read('src/ui/list-scene.js');
  assert.ok(list.includes('_readingProgressOf'));
  const components = read('src/ui/components.js');
  assert.ok(components.includes('eh-card-progress'));
  const css = read('css/app.css');
  assert.ok(css.includes('.eh-preview-overlay'));
  assert.ok(css.includes('var(--eh-preview-min'));
  assert.ok(css.includes('.eh-card-progress'));
  assert.ok(css.includes('.eh-pattern-lock-overlay'));
});

test('Round 5: pattern lock view wired into settings and app startup', () => {
  const view = read('src/ui/pattern-lock-view.js');
  for (const token of ['createPatternPad', 'showPatternLockScreen', 'openPatternSetup', 'openPatternDisable', 'verifyPattern', 'hitTestDot']) {
    assert.ok(view.includes(token), `pattern-lock-view should include ${token}`);
  }
  const app = read('src/app.js');
  assert.ok(app.includes('_maybeLockWithPattern'));
  assert.ok(app.includes('showPatternLockScreen'));
  assert.ok(app.includes('resetAll()'));
  const sw = read('sw.js');
  assert.ok(sw.includes("'ehviewer-shell-v18'"));
  assert.ok(sw.includes('./src/core/pattern-lock.js'));
  assert.ok(sw.includes('./src/ui/pattern-lock-view.js'));
});