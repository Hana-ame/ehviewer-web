import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  activeTagFilterRules,
  applyTagFilters,
  findTagHighlight,
  galleryTagTokens,
  isTagFilteredOut,
  matchesTagPattern,
  normalizeTag,
  tagHighlightStyle,
  tagMatchesPattern,
} from '../src/core/tag-rules.js';
import { EhEngine } from '../src/core/engine.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';
import { ListUrlBuilder } from '../src/core/url-builder.js';
import { ListSceneController } from '../src/ui/list-scene.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Round 10 tag-rules: normalize, tokenize, pattern matching (exact / namespace / bare)', () => {
  assert.equal(normalizeTag('  Language:Chinese '), 'language:chinese');
  assert.equal(normalizeTag(null), '');

  const gi = {
    simpleTags: ['language:chinese', 'female:kimono'],
    tags: [
      { groupName: 'artist', tags: ['hana', 'Hana'] },
      { groupName: 'other', tags: ['full color'] },
    ],
  };
  const tokens = galleryTagTokens(gi);
  assert.ok(tokens.has('language:chinese'));
  assert.ok(tokens.has('chinese'));
  assert.ok(tokens.has('artist:hana'));
  assert.ok(tokens.has('hana'));
  assert.ok(tokens.has('other:full color'));

  assert.equal(matchesTagPattern(gi, 'language:chinese'), true);
  assert.equal(matchesTagPattern(gi, 'LANGUAGE:CHINESE'), true);
  assert.equal(matchesTagPattern(gi, 'chinese'), true, 'bare tag matches any namespace');
  assert.equal(matchesTagPattern(gi, 'artist:'), true, 'namespace prefix');
  assert.equal(matchesTagPattern(gi, 'female:'), true);
  assert.equal(matchesTagPattern(gi, 'group:'), false);
  assert.equal(matchesTagPattern(gi, 'language:japanese'), false);
  assert.equal(matchesTagPattern(gi, ''), false);

  assert.equal(tagMatchesPattern('language:chinese', 'language:chinese'), true);
  assert.equal(tagMatchesPattern('language:chinese', 'chinese'), true);
  assert.equal(tagMatchesPattern('language:chinese', 'language:'), true);
  assert.equal(tagMatchesPattern('language:chinese', 'language:japanese'), false);
});

test('Round 10 tag-rules: highlight lookup ignores disabled rules and style uses rgba tint', () => {
  const rules = [
    { id: 'a', pattern: 'language:chinese', color: '#ff5722', enabled: false },
    { id: 'b', pattern: 'female:', color: '#009688', enabled: true },
  ];
  assert.equal(findTagHighlight('language:chinese', rules), null, 'disabled rule skipped');
  assert.equal(findTagHighlight('female:kimono', rules).id, 'b');
  assert.equal(findTagHighlight('other:full color', rules), null);

  assert.equal(tagHighlightStyle('#ff5722'), 'border-color:#ff5722;color:#ff5722;background:rgba(255,87,34,0.18);');
  assert.equal(tagHighlightStyle('#abc'), 'border-color:#aabbcc;color:#aabbcc;background:rgba(170,187,204,0.18);');
  assert.equal(tagHighlightStyle('not-a-color'), 'border-color:#ffb300;color:#ffb300;background:rgba(255,179,0,0.18);');
});

test('Round 10 tag-rules: include OR semantics, exclude precedence, disabled rules ignored', () => {
  const gi = { simpleTags: ['language:chinese', 'other:full color'] };
  const other = { simpleTags: ['language:japanese', 'other:artbook'] };

  assert.equal(isTagFilteredOut(gi, []), false);
  assert.equal(isTagFilteredOut(gi, [{ mode: 'include', pattern: 'language:chinese' }]), false);
  assert.equal(isTagFilteredOut(other, [{ mode: 'include', pattern: 'language:chinese' }]), true);
  // multiple includes are OR
  const twoIncludes = [
    { mode: 'include', pattern: 'language:chinese' },
    { mode: 'include', pattern: 'language:japanese' },
  ];
  assert.equal(isTagFilteredOut(gi, twoIncludes), false);
  assert.equal(isTagFilteredOut(other, twoIncludes), false);
  // exclude wins even when include matches
  const ex = { mode: 'exclude', pattern: 'other:full color' };
  assert.equal(isTagFilteredOut(gi, [{ mode: 'include', pattern: 'language:chinese' }, ex]), true);
  // disabled rule has no effect
  assert.equal(isTagFilteredOut(gi, [{ mode: 'exclude', pattern: 'language:chinese', enabled: false }]), false);
  // namespace prefix
  assert.equal(isTagFilteredOut(gi, [{ mode: 'exclude', pattern: 'other:' }]), true);

  const list = [gi, other];
  assert.deepEqual(applyTagFilters(list, [{ mode: 'exclude', pattern: 'other:full color' }]), [other]);
  assert.equal(applyTagFilters(list, []), list, 'no rules returns original array unchanged');
  assert.equal(activeTagFilterRules([{ pattern: '' }, { pattern: 'x', enabled: false }, { pattern: 'y' }]).length, 1);
});

test('Round 10 store: favorites are local-only, new tag settings default to empty arrays', () => {
  const store = new AppStore(createMemoryStorage());
  assert.deepEqual(store.getSetting('tagHighlights'), []);
  assert.deepEqual(store.getSetting('tagFilterRules'), []);
  assert.equal(store.getFavSlotNames, undefined, 'cloud favorite slot API removed');
  assert.equal(store.getFavoriteSlot(123), -2);
  store.upsertFavorite({ gid: 123, title: 'Local only' }, 5, 'note');
  assert.equal(store.isFavorited(123), true);
  assert.equal(store.getFavoriteSlot(123), -1, 'legacy cloud slot collapses to local slot -1');
  assert.equal(store.getLocalFavorites()[0].favoriteSlot, -1);
  assert.equal(store.getLocalFavorites()[0].favoriteNote, 'note');
  assert.equal(store.toggleLocalFavorite({ gid: 123, title: 'Local only' }), false);
  assert.equal(store.isFavorited(123), false);
  assert.equal(store.toggleLocalFavorite({ gid: 124, title: 'Second' }), true);
  assert.equal(store.getFavoriteSlot(124), -1);
});

test('Round 10 engine: tag filter rules apply to mock gallery lists and popular lists', async () => {
  const store = new AppStore(createMemoryStorage());
  store.setSetting('mockMode', true);
  const engine = new EhEngine({ store, filter: null });
  const url = new ListUrlBuilder().build(engine.ehUrl);

  const all = await engine.getGalleryList(url);
  assert.equal(all.galleryInfoList.length, 6);

  store.setSetting('tagFilterRules', [{ id: '1', mode: 'include', pattern: 'female:kimono', enabled: true }]);
  const kimono = await engine.getGalleryList(url);
  assert.deepEqual(kimono.galleryInfoList.map((g) => g.gid), [3010003]);

  store.setSetting('tagFilterRules', [{ id: '2', mode: 'exclude', pattern: 'other:full color', enabled: true }]);
  const noFullColor = await engine.getGalleryList(url);
  assert.deepEqual(noFullColor.galleryInfoList.map((g) => g.gid), [3010004]);

  store.setSetting('tagFilterRules', [
    { id: '3', mode: 'include', pattern: 'language:chinese', enabled: true },
    { id: '4', mode: 'exclude', pattern: 'other:full color', enabled: true },
  ]);
  const popular = await engine.getPopularList();
  assert.deepEqual(popular.galleryInfoList.map((g) => g.gid), [3010004]);
});

test('Round 10 list-scene: local-only favorites + tag filter bar wiring', async () => {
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
  store.upsertFavorite({ gid: 1, title: 'Alpha', favoritedAt: 10, simpleTags: ['language:chinese'] });
  store.upsertFavorite({ gid: 2, title: 'Beta', favoritedAt: 20, simpleTags: ['language:japanese'] });
  ctrl._favSort = 'time';
  ctrl._favQuery = '';
  assert.deepEqual(ctrl._filterAndSortLocalFavorites(store.getLocalFavorites()).map((g) => g.gid), [2, 1]);
  store.setSetting('tagFilterRules', [{ id: 'r', mode: 'exclude', pattern: 'language:japanese', enabled: true }]);
  assert.deepEqual(ctrl._filterAndSortLocalFavorites(store.getLocalFavorites()).map((g) => g.gid), [1]);

  const list = read('src/ui/list-scene.js');
  assert.ok(list.includes('_renderActiveTagFilterBar'));
  assert.ok(list.includes('isTagFilteredOut(g, tagRules)'));
  assert.ok(list.includes("getSetting('tagHighlights', [])"));
  assert.equal(list.includes('FavListUrlBuilder'), false, 'cloud favorites removed from list scene');
  assert.equal(list.includes('getFavSlotNames'), false);
  assert.equal(list.includes('activeFavCat'), false);
  assert.equal(list.includes('gi.favoriteSlot >= 0'), false);
  const detail = read('src/ui/detail-scene.js');
  assert.equal(detail.includes('_openFavoriteDialog'), false);
  assert.equal(detail.includes('addFavorites('), false);
  assert.equal(detail.includes('getFavSlotNames'), false);
  assert.equal(detail.includes('FAVORITE_SLOT_COLORS'), false);
  assert.ok(detail.includes('toggleLocalFavorite(d, -1)'));
  assert.ok(detail.includes("_addTagFilterRule('include'"));
  assert.ok(detail.includes("_addTagFilterRule('exclude'"));
  assert.ok(detail.includes('_toggleTagHighlight(fullTag, root, d)'));
  assert.ok(detail.includes('eh-tag-highlighted'));
});

test('Round 10 settings/components/sw wiring: tag filter + highlight settings UI, card chips and SW precache', () => {
  const settings = read('src/ui/settings-scene.js');
  for (const id of [
    'tag-filter-mode',
    'tag-filter-text',
    'btn-add-tag-filter',
    'tag-filter-list',
    'tag-highlight-text',
    'tag-highlight-color',
    'btn-add-tag-highlight',
    'tag-highlight-list',
  ]) {
    assert.ok(settings.includes(id), `settings-scene should contain #${id}`);
  }
  assert.ok(settings.includes("getSetting('tagFilterRules'"));
  assert.ok(settings.includes("getSetting('tagHighlights'"));

  const components = read('src/ui/components.js');
  assert.ok(components.includes('findTagHighlight(t, tagHighlights)'));
  assert.ok(components.includes('tagHighlightStyle(hl.color)'));
  assert.ok(components.includes('eh-tag-highlighted'));
  assert.ok(components.includes('data-tag='));

  const css = read('css/app.css');
  assert.ok(css.includes('.eh-tag-filter-bar'));
  assert.ok(css.includes('.eh-tag-highlighted'));

  const sw = read('sw.js');
  assert.ok(sw.includes("'./src/core/tag-rules.js'"));
  assert.ok(sw.includes("'ehviewer-shell-v18'"));
});