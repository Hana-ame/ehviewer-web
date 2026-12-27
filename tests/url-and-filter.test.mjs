import test from 'node:test';
import assert from 'node:assert/strict';
import { ADVANCE_SEARCH, CATEGORY, EhUtils, LIST_MODE } from '../src/core/constants.js';
import { EhFilter, FILTER_MODE } from '../src/core/filter.js';
import { translateFullTag, translateNamespace, translateTag } from '../src/core/tag-translations.js';
import { EhUrl, FavListUrlBuilder, ListUrlBuilder } from '../src/core/url-builder.js';

test('EhUrl constructs all Hana-ame/EhViewer backend endpoints accurately', () => {
  const eh = new EhUrl(() => 'ex.4545810.xyz', () => 0);
  assert.equal(eh.host, 'https://ex.4545810.xyz/');
  assert.equal(eh.apiUrl, 'https://ex.4545810.xyz/api.php');
  assert.equal(eh.favoritesUrl, 'https://ex.4545810.xyz/favorites.php');
  assert.equal(eh.popularUrl, 'https://ex.4545810.xyz/popular');
  assert.equal(eh.watchedUrl, 'https://ex.4545810.xyz/watched');
  assert.equal(eh.getGalleryDetailUrl(123, 'abcdef0123'), 'https://ex.4545810.xyz/g/123/abcdef0123/');
  assert.equal(
    eh.getGalleryDetailUrl(123, 'abcdef0123', 2, true, true),
    'https://ex.4545810.xyz/g/123/abcdef0123/?p=2&hc=1&datatags=1'
  );
  assert.equal(
    eh.getGalleryMultiPageViewerUrl(123, 'abcdef0123', true),
    'https://ex.4545810.xyz/mpv/123/abcdef0123/?datatags=1'
  );
  assert.equal(eh.getPageUrl(123, 0, 'ptok99'), 'https://ex.4545810.xyz/s/ptok99/123-1');
  assert.equal(eh.getAddFavoritesUrl(123, 'tok'), 'https://ex.4545810.xyz/gallerypopups.php?gid=123&t=tok&act=addfav');
  assert.equal(EhUrl.getTagDefinitionUrl('female:sole female'), 'https://ehwiki.org/wiki/female%3Asole_female');
});

test('ListUrlBuilder builds URLs for all 7 modes and roundtrips setQuery', () => {
  const eh = new EhUrl(() => 'ex.4545810.xyz');

  // Normal + category inversion + advance search + pagination
  const b = new ListUrlBuilder({
    mode: LIST_MODE.NORMAL,
    category: CATEGORY.DOUJINSHI | CATEGORY.MANGA,
    keyword: 'language:chinese',
    advanceSearch: ADVANCE_SEARCH.SH | ADVANCE_SEARCH.STO | ADVANCE_SEARCH.SFL,
    minRating: 4,
    pageFrom: 10,
    pageTo: 100,
  }).setIndex('3000123', true);

  const built = b.build(eh);
  const u = new URL(built);
  assert.equal(u.searchParams.get('f_cats'), String((~(CATEGORY.DOUJINSHI | CATEGORY.MANGA)) & CATEGORY.ALL_CATEGORY));
  assert.equal(u.searchParams.get('f_search'), 'language:chinese');
  assert.equal(u.searchParams.get('next'), '3000123');
  assert.equal(u.searchParams.get('advsearch'), '1');
  assert.equal(u.searchParams.get('f_sh'), 'on');
  assert.equal(u.searchParams.get('f_sto'), 'on');
  assert.equal(u.searchParams.get('f_sfl'), 'on');
  assert.equal(u.searchParams.get('f_srdd'), '4');
  assert.equal(u.searchParams.get('f_spf'), '10');
  assert.equal(u.searchParams.get('f_spt'), '100');

  // Roundtrip setQuery
  const parsed = new ListUrlBuilder().setQuery(u.search);
  assert.equal(parsed.category, CATEGORY.DOUJINSHI | CATEGORY.MANGA);
  assert.equal(parsed.keyword, 'language:chinese');
  assert.equal(parsed.minRating, 4);
  assert.equal(parsed.pageFrom, 10);
  assert.equal(parsed.pageTo, 100);
  assert.equal(parsed.advanceSearch, ADVANCE_SEARCH.SH | ADVANCE_SEARCH.STO | ADVANCE_SEARCH.SFL);

  // Other modes
  assert.equal(new ListUrlBuilder({ mode: LIST_MODE.UPLOADER, keyword: 'Hana' }).build(eh), 'https://ex.4545810.xyz/uploader/Hana');
  assert.equal(new ListUrlBuilder({ mode: LIST_MODE.TAG, keyword: 'parody:original' }).build(eh), 'https://ex.4545810.xyz/tag/parody%3Aoriginal');
  assert.equal(new ListUrlBuilder({ mode: LIST_MODE.WHATS_HOT }).build(eh), 'https://ex.4545810.xyz/popular');
  assert.equal(new ListUrlBuilder({ mode: LIST_MODE.SUBSCRIPTION }).build(eh), 'https://ex.4545810.xyz/watched');
  assert.equal(new ListUrlBuilder({ mode: LIST_MODE.IMAGE_SEARCH, hash: 'deadbeef' }).build(eh), 'https://ex.4545810.xyz/?f_shash=deadbeef');
  assert.equal(new ListUrlBuilder({ mode: LIST_MODE.TOPLIST, keyword: '15', jumpTo: '2' }).build(eh), 'https://ex.4545810.xyz/toplist.php?tl=15&p=2');

  // QuickSearch roundtrip
  const qs = b.toQuickSearch('My Search');
  const b2 = new ListUrlBuilder().applyQuickSearch(qs);
  assert.equal(b2.keyword, 'language:chinese');
  assert.equal(b2.category, b.category);
});

test('FavListUrlBuilder builds favorites URLs with slot, search, and cursors', () => {
  const eh = new EhUrl(() => 'ex.4545810.xyz');
  const u = new FavListUrlBuilder({ favCat: 3, keyword: 'artbook', next: '500' }).build(eh);
  assert.equal(u, 'https://ex.4545810.xyz/favorites.php?favcat=3&f_search=artbook&next=500');
});

test('EhUtils category mapping, extractTitle, and getSuitableTitle', () => {
  assert.equal(EhUtils.getCategory('Artist CG Sets'), CATEGORY.ARTIST_CG);
  assert.equal(EhUtils.getCategory(CATEGORY.DOUJINSHI), 'doujinshi');
  assert.equal(EhUtils.getCategoryColor(CATEGORY.DOUJINSHI), '#F44336');
  assert.equal(
    EhUtils.extractTitle('(C107) [Circle] Midnight Tokyo | English Title Ch. 1-4 [Chinese]'),
    'Midnight Tokyo'
  );
  assert.equal(EhUtils.getSuitableTitle({ title: 'EN', titleJpn: 'JP' }, true), 'JP');
  assert.equal(EhUtils.getSuitableTitle({ title: 'EN', titleJpn: 'JP' }, false), 'EN');
});

test('EhFilter filters by title, uploader, tag, tag namespace, and supports toggling rules', () => {
  const flt = new EhFilter();
  const rTitle = flt.addRule(FILTER_MODE.TITLE, 'spam', true);
  const rUploader = flt.addRule(FILTER_MODE.UPLOADER, 'BadBot', true);
  const rTag = flt.addRule(FILTER_MODE.TAG, 'guro', true);
  const rNs = flt.addRule(FILTER_MODE.TAG_NAMESPACE, 'temp', true);

  assert.equal(flt.needTags(), true);
  assert.equal(flt.matches({ title: 'Clean Book', uploader: 'Good', simpleTags: ['language:chinese'] }), true);
  assert.equal(flt.matches({ title: 'This is SPAM', uploader: 'Good', simpleTags: [] }), false);
  assert.equal(flt.matches({ title: 'Ok', uploader: 'badbot', simpleTags: [] }), false);
  assert.equal(flt.matches({ title: 'Ok', uploader: 'Good', simpleTags: ['other:guro'] }), false);
  assert.equal(flt.matches({ title: 'Ok', uploader: 'Good', simpleTags: ['temp:unverified'] }), false);

  // Disable title rule
  flt.toggleRule(rTitle.id);
  assert.equal(flt.matches({ title: 'This is SPAM', uploader: 'Good', simpleTags: [] }), true);

  // Remove tag rules
  flt.removeRule(rTag.id);
  flt.removeRule(rNs.id);
  flt.removeRule(rUploader.id);
  assert.equal(flt.needTags(), false);
});

test('Tag translation dictionary translates namespaces and common tags cleanly', () => {
  assert.equal(translateNamespace('language', true), '语言');
  assert.equal(translateNamespace('language', false), 'language');
  assert.equal(translateTag('language', 'chinese', true), '中文');
  assert.equal(translateFullTag('other:full color', true), '其他:全彩');
  assert.equal(translateFullTag('artist:unknown_name', true), 'artist:unknown_name');
});
