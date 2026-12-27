import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY, LIST_MODE, READING_MODE } from '../src/core/constants.js';
import { EhEngine } from '../src/core/engine.js';
import { EhFilter, FILTER_MODE } from '../src/core/filter.js';
import { ReaderEngine } from '../src/core/reader-engine.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';
import { EhUrl, ListUrlBuilder } from '../src/core/url-builder.js';
import { escapeHtml, renderStars } from '../src/ui/components.js';

test('Stress: ListUrlBuilder f_cats bitmask roundtrip holds for all 1,024 category combinations', () => {
  const eh = new EhUrl(() => 'ex.4545810.xyz');
  for (let mask = 0; mask <= CATEGORY.ALL_CATEGORY; mask++) {
    const built = new ListUrlBuilder({ mode: LIST_MODE.NORMAL, category: mask }).build(eh);
    const u = new URL(built);
    const parsed = new ListUrlBuilder().setQuery(u.search);
    assert.equal(parsed.category, mask, `Bitmask mismatch for mask=${mask}`);
  }
});

test('Stress: AppStore enforces 200-item history cap and 20-item search history cap without duplicates', () => {
  const store = new AppStore(createMemoryStorage());
  for (let i = 1; i <= 250; i++) {
    store.addHistory({ gid: i, token: `tok${i}`, title: `Gallery ${i}` });
  }
  const hist = store.getHistory();
  assert.equal(hist.length, 200);
  assert.equal(hist[0].gid, 250);
  assert.equal(hist[199].gid, 51);

  for (let i = 1; i <= 30; i++) {
    store.addSearchHistory(`query_${i}`);
  }
  const sh = store.getSearchHistory();
  assert.equal(sh.length, 20);
  assert.equal(sh[0], 'query_30');
});

test('Stress: ReaderEngine maintains strict bounds across 500 pages in all 4 reading modes', () => {
  for (const mode of Object.values(READING_MODE)) {
    const r = new ReaderEngine({ totalPages: 500, initialPage: 0, readingMode: mode, preloadCount: 4 });
    for (let step = 0; step < 600; step++) {
      r.nextPage();
      assert.ok(r.currentPage >= 0 && r.currentPage < 500);
      for (const p of r.getPreloadIndices()) {
        assert.ok(p >= 0 && p < 500);
      }
    }
    assert.equal(r.currentPage, 499);
    for (let step = 0; step < 600; step++) {
      r.prevPage();
      assert.ok(r.currentPage >= 0 && r.currentPage < 500);
    }
    assert.equal(r.currentPage, 0);
  }
});

test('Integration: Mock Backend full user journey (list, category filter, search, EhFilter, detail, reader page, comment, favorites)', async () => {
  const store = new AppStore(createMemoryStorage());
  store.setSetting('mockMode', true);
  const filter = new EhFilter();
  const engine = new EhEngine({ store, filter });

  // Full list
  const all = await engine.getGalleryList(new ListUrlBuilder().build(engine.ehUrl));
  assert.ok(all.galleryInfoList.length >= 6);

  // Category filter (only Doujinshi)
  const doujin = await engine.getGalleryList(
    new ListUrlBuilder({ category: CATEGORY.DOUJINSHI }).build(engine.ehUrl)
  );
  assert.ok(doujin.galleryInfoList.length >= 1);
  assert.ok(doujin.galleryInfoList.every((g) => g.category === CATEGORY.DOUJINSHI));

  // Uploader filter
  const byUploader = await engine.getGalleryList(
    new ListUrlBuilder({ mode: LIST_MODE.UPLOADER, keyword: 'Hana_Ame' }).build(engine.ehUrl)
  );
  assert.equal(byUploader.galleryInfoList.length, 1);

  // EhFilter removes matched uploader
  filter.addRule(FILTER_MODE.UPLOADER, 'Hana_Ame', true);
  const filtered = await engine.getGalleryList(new ListUrlBuilder().build(engine.ehUrl));
  assert.equal(filtered.galleryInfoList.some((g) => g.uploader === 'Hana_Ame'), false);

  // Detail + Page + PageAPI + Comment + Favorites
  const first = all.galleryInfoList[0];
  const detail = await engine.getGalleryDetail(first.gid, first.token);
  assert.equal(detail.previews.length, detail.pages);

  const p0 = await engine.getGalleryPage(detail.previews[0].pageUrl);
  assert.ok(p0.imageUrl.startsWith('data:image/svg+xml'));
  const pApi = await engine.getGalleryPageApi(first.gid, 1, 'mockptoken1', p0.showKey);
  assert.ok(pApi.imageUrl.startsWith('data:image/svg+xml'));

  const newComments = await engine.commentGallery(first.gid, first.token, 'Nice PWA!');
  assert.equal(newComments[0].comment, 'Nice PWA!');

  store.upsertFavorite(first, 1, 'Saved');
  const favs = await engine.getFavorites(engine.ehUrl.favoritesUrl);
  assert.equal(favs.galleryInfoList.length, 1);
  assert.equal(favs.galleryInfoList[0].favoriteSlot, -1);
  assert.deepEqual(favs.countArray, [], 'local-only favorites expose no cloud slot counts');
});

test('UI helpers: escapeHtml prevents XSS injection and renderStars renders precise fractional stars', () => {
  assert.equal(escapeHtml('<script>alert("x&y")</script>'), '&lt;script&gt;alert(&quot;x&amp;y&quot;)&lt;/script&gt;');
  const s5 = renderStars(5);
  const s0 = renderStars(0);
  const s35 = renderStars(3.5);
  for (const out of [s5, s0, s35]) {
    assert.ok(out.includes('eh-star-rating'));
    assert.ok(out.includes('eh-star-bg') && out.includes('eh-star-fill'));
    assert.equal(out.includes('⯪'), false, 'half-star must not rely on the missing ⯪ glyph');
  }
  assert.ok(s5.includes('width:100%'));
  assert.ok(s0.includes('width:0%'));
  assert.ok(s35.includes('style="width:70%"'));
  assert.ok(s35.includes('aria-label="3.5 / 5"'));
  assert.ok(renderStars(4.35).includes('style="width:87%"'));
});
