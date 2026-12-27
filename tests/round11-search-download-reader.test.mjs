import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOWNLOAD_SORTS, LIST_MODE } from '../src/core/constants.js';
import { EhUrl, ListUrlBuilder } from '../src/core/url-builder.js';
import { AppStore } from '../src/core/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const createMemoryStorage = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
  };
};

test('Round 11: search mode pills (normal/subscription/uploader/tag) + help + hint in search panel', () => {
  const html = read('index.html');
  const sb = read('src/ui/search-bar.js');
  assert.ok(html.includes('id="search-mode-row"'));
  for (const mode of ['normal', 'subscription', 'uploader', 'tag']) {
    assert.ok(html.includes(`name="search-mode" value="${mode}"`), `missing mode ${mode}`);
  }
  assert.ok(html.includes('id="btn-search-mode-help"'));
  assert.ok(html.includes('id="search-mode-hint"'));
  assert.ok(sb.includes('SEARCH_MODE_PLACEHOLDER'));
  assert.ok(sb.includes('_setSearchMode(mode)'));
  assert.ok(sb.includes('syncFromBuilder(builder)'));
  assert.ok(sb.includes("showModal({"));
  assert.ok(sb.includes('指定上传者') && sb.includes('指定标签') && sb.includes('订阅搜索'));
  // uploader/tag only use keyword; other search options ignored
  assert.ok(sb.includes('return builder;'));
  // EhViewer search_sp_err0..3 page range validation messages
  for (const msg of ['页数范围最小值不能超过 1000', '页数范围最大值不能低于 10', '页数范围至少为 20 页', '页数范围比例不能超过 0.5']) {
    assert.ok(sb.includes(msg), `missing validation: ${msg}`);
  }
  // submit catches validation error instead of throwing
  assert.ok(sb.includes('catch (err)') && sb.includes("err.message || '搜索参数无效'"));
  // quick search syncs radio UI
  const app = read('src/app.js');
  assert.ok(app.includes('this.searchBar.syncFromBuilder(b)'));
  // css pills
  const css = read('css/app.css');
  assert.ok(css.includes('.eh-search-mode-row') && css.includes('.eh-mode-pill'));
});

test('Round 11: ListUrlBuilder maps search modes into EhViewer URL modes', () => {
  const up = new ListUrlBuilder({ mode: LIST_MODE.UPLOADER, keyword: 'Hana_Ame' }).build();
  assert.ok(up.includes('/uploader/Hana_Ame'));
  const tag = new ListUrlBuilder({ mode: LIST_MODE.TAG, keyword: 'language:chinese' }).build();
  assert.ok(tag.includes('/tag/language%3Achinese'));
  const sub = new ListUrlBuilder({ mode: LIST_MODE.SUBSCRIPTION, keyword: 'abc' }).build();
  assert.ok(sub.includes('/watched'));
});

test('Round 11: download sort extensions (author/category/random) + reset reading progress button', () => {
  const ids = DOWNLOAD_SORTS.map((s) => s.id);
  for (const id of ['author', 'author_desc', 'category', 'category_desc', 'random']) {
    assert.ok(ids.includes(id), `missing download sort ${id}`);
  }
  const ls = read('src/ui/list-scene.js');
  assert.ok(ls.includes("sortKey === 'author'") && ls.includes("sortKey === 'author_desc'"));
  assert.ok(ls.includes("sortKey === 'category'") && ls.includes("sortKey === 'category_desc'"));
  assert.ok(ls.includes("sortKey === 'random'") && ls.includes('Math.random()'));
  assert.ok(ls.includes('eh-dl-reset-progress'));
  assert.ok(ls.includes('this.store.clearReadingProgress(dl.gid)'));
  assert.ok(ls.includes('已重置阅读进度'));
});

test('Round 11: settings page volume page toggles (Round 12 hides broken site/toplist entries)', () => {
  const s = read('src/ui/settings-scene.js');
  assert.ok(s.includes('id="set-volume-page"') && s.includes('id="set-reverse-volume"'));
  assert.ok(s.includes("bindCheck('#set-volume-page', 'volumePage')"));
  assert.ok(s.includes("bindCheck('#set-reverse-volume', 'reverseVolumePage')"));
  // Round 12: broken entries are hidden from settings UI
  assert.ok(!s.includes('id="btn-open-mytags"') && !s.includes('id="btn-open-uconfig"'));
  assert.ok(!s.includes('ehUrlForSite.myTagsUrl') && !s.includes('ehUrlForSite.uConfigUrl'));
  assert.ok(!s.includes('id="set-default-toplist"') && !s.includes('defaultTopList'));
  assert.ok(!s.includes('TOPLIST_SCOPES'));
  assert.ok(!s.includes('云端收藏)'));
  const eh = new EhUrl(() => 'e-hentai.org', () => 0);
  assert.equal(eh.myTagsUrl, 'https://e-hentai.org/mytags');
  assert.equal(eh.uConfigUrl, 'https://e-hentai.org/uconfig.php');
});

test('Round 11: store volumePage/reverseVolumePage and Round 12 hidden defaultTopList', () => {
  const store = new AppStore(createMemoryStorage());
  assert.equal(store.getSetting('volumePage', false), false);
  assert.equal(store.getSetting('reverseVolumePage', false), false);
  assert.equal('defaultTopList' in store.state.settings, false);
  const app = read('src/app.js');
  assert.ok(!app.includes('defaultTopList'));
  const ls = read('src/ui/list-scene.js');
  assert.ok(!ls.includes('defaultTopList'));
});

test('Round 11: reader keyboard PageUp/PageDown/Home/End + volume keys + wheel page turn', () => {
  const r = read('src/ui/reader-scene.js');
  for (const key of ['PageDown', 'PageUp', 'Home', 'End']) {
    assert.ok(r.includes(`'${key}'`), `missing reader key ${key}`);
  }
  for (const key of ['AudioVolumeUp', 'AudioVolumeDown', 'VolumeUp', 'VolumeDown']) {
    assert.ok(r.includes(key), `missing reader volume key ${key}`);
  }
  assert.ok(r.includes("getSetting('volumePage', false)"));
  assert.ok(r.includes("getSetting('reverseVolumePage', false)"));
  assert.ok(r.includes("stage?.addEventListener('wheel'"));
  assert.ok(r.includes('{ passive: false }'));
  assert.ok(r.includes('wheelLockUntil = now + 320'));
  assert.ok(r.includes("tagName === 'INPUT'"));
  // SW cache bumped to v14 (Round 12)
  const sw = read('sw.js');
  assert.ok(sw.includes("'ehviewer-shell-v18'"));
});