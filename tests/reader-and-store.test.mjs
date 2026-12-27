import test from 'node:test';
import assert from 'node:assert/strict';
import { READING_MODE, SCALE_MODE } from '../src/core/constants.js';
import { ReaderEngine } from '../src/core/reader-engine.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';

test('ReaderEngine: RTL vs LTR tap zones, double-page stepping, clamping, zoom, and preload', () => {
  const rtl = new ReaderEngine({ totalPages: 10, initialPage: 0, readingMode: READING_MODE.RTL, preloadCount: 3 });

  // RTL: tap left (<0.30) advances to next page!
  let res = rtl.handleTap(0.15);
  assert.equal(res.action, 'next');
  assert.equal(res.page, 1);

  // RTL: tap right (>0.70) goes back to prev page!
  res = rtl.handleTap(0.85);
  assert.equal(res.action, 'prev');
  assert.equal(res.page, 0);

  // Clamp at 0
  rtl.prevPage();
  assert.equal(rtl.currentPage, 0);

  // Center tap toggles HUD
  res = rtl.handleTap(0.5);
  assert.equal(res.action, 'toggle-hud');
  assert.equal(res.hudVisible, true);
  res = rtl.handleTap(0.5);
  assert.equal(res.hudVisible, false);

  // LTR flips left/right zones
  rtl.setReadingMode(READING_MODE.LTR);
  assert.equal(rtl.resolveTapZone(0.1), 'prev');
  assert.equal(rtl.resolveTapZone(0.9), 'next');

  // Double page mode steps by 2 and returns 2 visible pages
  rtl.setReadingMode(READING_MODE.DOUBLE);
  rtl.goToPage(0);
  assert.deepEqual(rtl.getVisiblePages(), [0, 1]);
  rtl.nextPage();
  assert.equal(rtl.currentPage, 2);
  rtl.goToPage(9); // last page (odd)
  assert.deepEqual(rtl.getVisiblePages(), [9]);

  // Zoom clamping and double-tap toggle
  assert.equal(rtl.setZoom(10), 4);
  assert.equal(rtl.setZoom(0.2), 1);
  assert.equal(rtl.toggleDoubleTapZoom(), 2.25);
  assert.equal(rtl.toggleDoubleTapZoom(), 1);

  // Scale mode
  assert.equal(rtl.setScaleMode(SCALE_MODE.FIT_WIDTH), SCALE_MODE.FIT_WIDTH);

  // Preload indices
  rtl.goToPage(5);
  assert.deepEqual(rtl.getPreloadIndices().sort((a, b) => a - b), [4, 6, 7, 8]);
});

test('AppStore: persists settings, favorites, history, quick searches, progress, downloads, and backup/restore', () => {
  const mem = createMemoryStorage();
  const store = new AppStore(mem);

  // Endpoint & remote fallback precedence
  assert.equal(store.getActiveEndpoint(), 'ex.4545810.xyz');
  store.setSetting('proxyEndpointRemote', 'mirror.4545810.xyz');
  store.setSetting('preferRemoteEndpoint', true);
  assert.equal(store.getActiveEndpoint(), 'mirror.4545810.xyz');
  store.setPrimaryEndpoint('https://custom.proxy.org/');
  assert.equal(store.getActiveEndpoint(), 'custom.proxy.org');

  // Favorites are local-only (Round 10): legacy slot numbers collapse to the single local slot -1
  store.upsertFavorite({ gid: 100, token: 'aaa', title: 'Fav 1' }, 2, 'Great art');
  assert.equal(store.isFavorited(100), true);
  assert.equal(store.getFavoriteSlot(100), -1);
  assert.equal(store.getLocalFavorites()[0].favoriteSlot, -1);
  assert.equal(store.getLocalFavorites()[0].favoriteNote, 'Great art');
  assert.equal(store.getFavSlotNames, undefined);
  store.removeFavorite(100);
  assert.equal(store.isFavorited(100), false);

  // History deduplication & ordering
  store.addHistory({ gid: 1, token: 't1', title: 'First' });
  store.addHistory({ gid: 2, token: 't2', title: 'Second' });
  store.addHistory({ gid: 1, token: 't1', title: 'First Updated' });
  const hist = store.getHistory();
  assert.equal(hist.length, 2);
  assert.equal(hist[0].gid, 1);
  assert.equal(hist[0].title, 'First Updated');

  // Reading progress
  store.saveReadingProgress(999, 7, 24);
  assert.equal(store.getReadingProgress(999).page, 7);
  assert.equal(store.getReadingProgress(999).total, 24);

  // Downloads
  store.upsertDownload({ gid: 500, token: 'tok', title: 'DL Book', pages: 10, downloadedPages: 4, status: '下载中' });
  store.upsertDownload({ gid: 500, downloadedPages: 10, status: '已完成' });
  assert.equal(store.getDownloads().length, 1);
  assert.equal(store.getDownloads()[0].status, '已完成');

  // Backup export & reload in fresh store
  const backup = store.exportBackup();
  const store2 = new AppStore(createMemoryStorage());
  store2.importBackup(backup);
  assert.equal(store2.getActiveEndpoint(), 'custom.proxy.org');
  assert.equal(store2.getReadingProgress(999).page, 7);
  assert.equal(store2.getDownloads()[0].downloadedPages, 10);

  assert.throws(() => store2.importBackup('{"invalid":true}'), /Invalid backup format/);
});
