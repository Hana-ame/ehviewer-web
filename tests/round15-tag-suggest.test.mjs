import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TagSuggester,
  TAG_NS_ZH,
  formatTagSearchTerm,
  insertTagSuggestion,
  isAscii,
  normalizeTagNamespace,
  parseTagDatabase,
  toCN,
  toJP,
  tokenizeTagQuery,
} from '../src/core/tag-suggest.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const rawData = JSON.parse(read('data/ehtags.json'));

function loadedSuggester() {
  const s = new TagSuggester({ fetchImpl: null });
  assert.equal(s.loadFromRaw(rawData), true);
  return s;
}

test('round15: bundled EhTagTranslation dataset is compact, complete and attributed', () => {
  assert.equal(rawData.source, 'EhTagTranslation/Database');
  assert.equal(rawData.license, 'CC BY-NC-SA 3.0');
  assert.equal(rawData.sha.length, 40);
  assert.ok(rawData.list.length > 45000, `expected >45k tags, got ${rawData.list.length}`);
  assert.deepEqual(rawData.ns, ['l', 'p', 'c', 'g', 'a', 'cos', 'm', 'f', 'x', 'o', 'loc', 'r']);
  const parsed = parseTagDatabase(rawData);
  const find = (ns, key) => parsed.tags.find((t) => t.ns === ns && t.key === key);
  assert.equal(find('l', 'chinese')?.cn, '汉语');
  assert.equal(find('f', 'big breasts')?.cn, '巨乳');
  assert.equal(find('o', 'full color')?.cn, '全彩');
  assert.equal(parseTagDatabase({ ns: ['l'], list: [[0, 'Chinese', '汉语'], [0, '', 'bad'], null] }).tags.length, 1);
  assert.ok(read('src/core/tag-cjk-dict.js').includes('CN2JP'));
});

test('round15: namespace aliases, query tokenization, CJK variant conversion and search term formatting', () => {
  assert.equal(normalizeTagNamespace('language'), 'l');
  assert.equal(normalizeTagNamespace('LANG'), 'l');
  assert.equal(normalizeTagNamespace('female'), 'f');
  assert.equal(normalizeTagNamespace('f'), 'f');
  assert.equal(normalizeTagNamespace('cosplayer'), 'cos');
  assert.equal(normalizeTagNamespace('series'), 'p');
  assert.equal(normalizeTagNamespace('语言'), 'l');
  assert.equal(normalizeTagNamespace('女性'), 'f');
  assert.equal(normalizeTagNamespace('Coser'), 'cos');
  assert.equal(normalizeTagNamespace('原作'), 'p');
  assert.equal(normalizeTagNamespace('zzz'), '');

  assert.deepEqual(tokenizeTagQuery('language:chinese female:"big breasts" -male:glasses'), [
    'language:chinese',
    'female:"big breasts"',
    '-male:glasses',
  ]);
  assert.deepEqual(tokenizeTagQuery('  '), []);

  assert.equal(isAscii('chinese'), true);
  assert.equal(isAscii('巨乳'), false);
  assert.equal(toCN('痴漢'), '痴汉');
  assert.ok(toJP('爱').includes('愛'));
  assert.ok(toJP('并').includes('並') && toJP('并').includes('併'));

  assert.equal(formatTagSearchTerm({ ns: 'l', key: 'chinese' }), 'l:chinese');
  assert.equal(formatTagSearchTerm({ ns: 'f', key: 'big breasts' }), 'f:"big breasts"');
  assert.equal(formatTagSearchTerm({ ns: 'f', key: 'big breasts' }, { exclude: true }), '-f:"big breasts"');
  assert.equal(formatTagSearchTerm({ ns: '', key: 'original' }), 'original');
  assert.equal(TAG_NS_ZH.l, '语言');
  assert.equal(TAG_NS_ZH.f, '女性');
});

test('round15: tag suggestion engine matches English keys, Chinese names, namespace prefixes and kanji variants', async () => {
  const s = loadedSuggester();
  assert.ok(s.tags.length > 45000);

  const lang = await s.getSuggestions('language:chi', { limit: 5 });
  assert.equal(lang[0].tag.ns, 'l');
  assert.equal(lang[0].tag.key, 'chinese');
  assert.equal(lang[0].tag.cn, '汉语');
  assert.equal(lang[0].match.key.start, 0);
  assert.equal(lang[0].match.key.end, 3);

  const shortNs = await s.getSuggestions('l:chi', { limit: 5 });
  assert.equal(shortNs[0].tag.key, 'chinese');

  const zhNs = await s.getSuggestions('语言:chi', { limit: 5 });
  assert.equal(zhNs[0].tag.ns, 'l');
  assert.equal(zhNs[0].tag.key, 'chinese');
  const zhNsFullWidth = await s.getSuggestions('女性：巨乳', { limit: 5 });
  assert.equal(zhNsFullWidth[0].tag.ns, 'f');
  assert.equal(zhNsFullWidth[0].tag.key, 'big breasts');

  const cn = await s.getSuggestions('巨乳', { limit: 5 });
  assert.equal(cn[0].tag.ns, 'f');
  assert.equal(cn[0].tag.key, 'big breasts');
  assert.deepEqual(cn[0].match.cn, { start: 0, end: 2 });

  const jp = await s.getSuggestions('痴漢', { limit: 5 });
  assert.ok(jp.some((x) => x.tag.key === 'chikan' && x.tag.cn === '痴汉'), 'JP kanji input maps to CN name');

  const multi = await s.getSuggestions('big breasts', { limit: 5 });
  assert.equal(multi[0].tag.ns, 'f');
  assert.equal(multi[0].tag.key, 'big breasts');
  assert.equal(multi[0].term, 'big breasts');

  const nsFiltered = await s.getSuggestions('female:big', { limit: 200 });
  assert.ok(nsFiltered.length > 0);
  assert.ok(nsFiltered.every((x) => x.tag.ns === 'f'), 'namespace prefix restricts candidates');
  assert.ok(nsFiltered.some((x) => x.tag.key === 'big breasts'));

  assert.deepEqual(await s.getSuggestions('big '), []);
  assert.deepEqual(await s.getSuggestions('   '), []);
  assert.deepEqual(s.loadFromRaw({ ns: [], list: [] }), false);
});

test('round15: selecting a suggestion replaces the active trailing term and supports Ctrl exclusion', async () => {
  const s = loadedSuggester();
  const langS = (await s.getSuggestions('language:chi', { limit: 1 }))[0];
  assert.equal(
    insertTagSuggestion('language:chi', langS),
    'l:chinese '
  );
  assert.equal(insertTagSuggestion('语言:chi', langS), 'l:chinese ');

  const multiS = (await s.getSuggestions('big breasts', { limit: 1 }))[0];
  assert.equal(insertTagSuggestion('big', multiS), 'f:"big breasts" ');
  assert.equal(
    insertTagSuggestion('language:chinese big', multiS),
    'language:chinese f:"big breasts" '
  );
  assert.equal(insertTagSuggestion('big', multiS, { exclude: true }), '-f:"big breasts" ');
  assert.equal(insertTagSuggestion('', multiS, { delimiter: ',' }), 'f:"big breasts",');

  const display = TagSuggester.buildDisplay(langS);
  assert.equal(display.nsLabel, '语言');
  assert.equal(display.fullTag, 'l:chinese');
  assert.deepEqual(display.cn, { text: '汉语', range: null });
  assert.ok(display.key.range);
});

test('round15: lazy fetch loader handles success, failure and caching', async () => {
  let calls = 0;
  const s = new TagSuggester({
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, json: async () => rawData };
    },
  });
  assert.equal(await s.ensureLoaded(), true);
  assert.equal(await s.ensureLoaded(), true);
  assert.equal(calls, 1);
  const res = await s.getSuggestions('language:chi', { limit: 1 });
  assert.equal(res[0].tag.key, 'chinese');

  const bad = new TagSuggester({ fetchImpl: async () => ({ ok: false }) });
  assert.equal(await bad.ensureLoaded(), false);
  assert.deepEqual(await bad.getSuggestions('language:chi'), []);
});

test('round15: search-bar / CSS / SW / build wiring', () => {
  const sb = read('src/ui/search-bar.js');
  assert.ok(sb.includes('TagSuggester'));
  assert.ok(sb.includes('insertTagSuggestion'));
  assert.ok(sb.includes('async renderSuggestions()'));
  assert.ok(sb.includes('_tagSuggestionsEnabled()'));
  assert.ok(sb.includes('_moveActiveSuggestion'));
  assert.ok(sb.includes('_selectSuggestion'));
  assert.ok(sb.includes("eh-suggest-tag"));
  assert.ok(sb.includes('<mark>'));
  assert.ok(sb.includes('aria-selected'));
  assert.ok(sb.includes('eh-suggest-exclude'));
  assert.ok(sb.includes('ArrowDown') && sb.includes('ArrowUp'));
  assert.ok(sb.includes('e.ctrlKey || e.metaKey') || sb.includes('event?.ctrlKey || event?.metaKey'));

  const css = read('css/app.css');
  assert.ok(css.includes('.eh-suggest-tag'));
  assert.ok(css.includes('.eh-suggest-cn'));
  assert.ok(css.includes('.eh-suggest-key'));
  assert.ok(css.includes('.eh-suggest-exclude'));
  assert.ok(css.includes('.eh-suggest-tag mark'));

  const sw = read('sw.js');
  assert.ok(sw.includes("'ehviewer-shell-v18'"));
  assert.ok(sw.includes("'./src/core/tag-suggest.js'"));
  assert.ok(sw.includes("'./src/core/tag-cjk-dict.js'"));
  assert.ok(sw.includes("'./data/ehtags.json'"));

  const build = read('scripts/build.mjs');
  assert.ok(build.includes("'data'"));
  assert.ok(fs.existsSync(path.join(ROOT, 'data/ehtags.json')));
});