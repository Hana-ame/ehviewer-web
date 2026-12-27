/* EhSyringe-style tag input suggestions.
 *
 * Port of EhTagTranslation/EhSyringe's suggest engine:
 * - namespace-aware prefix: "female:big" / "f:big"
 * - matches English tag keys and translated Chinese names
 * - Chinese input also tries kanji variant conversion (CN -> JP / JP -> CN)
 * - blends multiple trailing query terms (e.g. unquoted multi-word tags)
 * - does not depend on any network service: data/ehtags.json is bundled locally
 *   (source: EhTagTranslation/Database, CC BY-NC-SA 3.0).
 */
import { CN2JP } from './tag-cjk-dict.js';

export const TAG_DATA_URL = new URL('../../data/ehtags.json', import.meta.url).href;

const NS_ALIASES = Object.freeze({
  r: 'r',
  reclass: 'r',
  l: 'l',
  language: 'l',
  lang: 'l',
  loc: 'loc',
  location: 'loc',
  o: 'o',
  other: 'o',
  p: 'p',
  parody: 'p',
  series: 'p',
  c: 'c',
  char: 'c',
  character: 'c',
  cos: 'cos',
  coser: 'cos',
  cosplayer: 'cos',
  g: 'g',
  group: 'g',
  creator: 'g',
  circle: 'g',
  a: 'a',
  artist: 'a',
  m: 'm',
  male: 'm',
  f: 'f',
  female: 'f',
  x: 'x',
  mixed: 'x',
});

export const TAG_NS_ZH = Object.freeze({
  l: '语言',
  p: '原作',
  c: '角色',
  g: '社团',
  a: '画师',
  cos: 'Coser',
  m: '男性',
  f: '女性',
  x: '混合',
  o: '其他',
  loc: '地点',
  r: '重新分类',
});

/** EhSyringe's namespace relevance weights (higher = preferred when scores tie). */
const NS_SCORE = Object.freeze({
  o: 10,
  loc: 9,
  f: 9,
  m: 8.5,
  x: 8,
  l: 2,
  a: 2.5,
  cos: 2.4,
  g: 2.2,
  p: 3.3,
  c: 2.8,
  r: 1,
  '': 0,
});

const JP2CN = Object.freeze(
  Object.entries(CN2JP).reduce((acc, [cn, jps]) => {
    for (const jp of jps) acc[jp] = cn;
    return acc;
  }, {})
);

export function isAscii(text) {
  for (let i = 0, n = text.length; i < n; i += 1) {
    if (text.charCodeAt(i) >= 0x80) return false;
  }
  return true;
}

/** Convert Japanese kanji variants to Chinese characters (EhSyringe toCN). */
export function toCN(text) {
  let ret = '';
  for (const ch of text) ret += JP2CN[ch] || ch;
  return ret;
}

const MAX_COMBINE = 16;

/** Convert Chinese characters to possible Japanese kanji variants (EhSyringe toJP). */
export function toJP(text) {
  let res = [''];
  for (const ch of text) {
    const jp = CN2JP[ch];
    let rep;
    if (jp) {
      if (jp.length > 1 && res.length < MAX_COMBINE) {
        const tmp = [];
        for (const r of res) {
          for (const j of jp) tmp.push(r + j);
        }
        res = tmp;
        continue;
      }
      rep = jp[0];
    } else {
      rep = ch;
    }
    for (let i = 0; i < res.length; i += 1) res[i] += rep;
  }
  return res;
}

const NS_ZH_ALIASES = Object.freeze(
  Object.entries(TAG_NS_ZH).reduce((acc, [key, label]) => {
    acc[label.toLowerCase()] = key;
    return acc;
  }, {})
);

export function normalizeTagNamespace(raw) {
  const input = String(raw || '').trim().toLowerCase();
  if (!input) return '';
  if (NS_ALIASES[input] !== undefined) return NS_ALIASES[input];
  if (NS_ZH_ALIASES[input] !== undefined) return NS_ZH_ALIASES[input];
  // Keep EhSyringe's lenient first-character fallback ("fem" -> "f").
  const first = input[0];
  if (NS_ALIASES[first] !== undefined) return NS_ALIASES[first];
  return '';
}

export function parseTagDatabase(raw) {
  const nsList = Array.isArray(raw?.ns) ? raw.ns : [];
  const list = (Array.isArray(raw?.list) ? raw.list : [])
    .map((entry) => {
      if (!Array.isArray(entry)) return null;
      const [nsRef, rawKey, rawCn] = entry;
      const ns = typeof nsRef === 'number' ? nsList[nsRef] || '' : String(nsRef || '');
      const key = String(rawKey || '').toLowerCase().trim();
      if (!key) return null;
      const cn = String(rawCn || key).trim() || key;
      return { ns, key, cn, cnLower: cn.toLowerCase() };
    })
    .filter(Boolean);
  return { sha: String(raw?.sha || ''), tags: list };
}

/** Split a search query into tokens, preserving quotes and namespace prefixes. */
export function tokenizeTagQuery(value) {
  const input = String(value || '');
  const matches = input.match(/(?:[^\s,]+:"[^"]*(?:"|$)|"[^"]*(?:"|$)|[^\s,]+:[^\s,]+|[^\s,]+)/g);
  return matches || [];
}

/** Format a suggestion as an E-Hentai search term (quotes multi-word tag keys). */
export function formatTagSearchTerm(tag, { exclude = false } = {}) {
  if (!tag) return '';
  const nsPart = tag.ns ? `${tag.ns}:` : '';
  const keyPart = /\s/.test(tag.key) ? `"${tag.key}"` : tag.key;
  return `${exclude ? '-' : ''}${nsPart}${keyPart}`;
}

/**
 * Replace the active trailing query term with a selected suggestion and append a
 * space so the user can keep typing more tags/media filters.
 */
export function insertTagSuggestion(inputValue, suggestion, { exclude = false, delimiter = ' ' } = {}) {
  const value = String(inputValue || '');
  const term = String(suggestion?.term || '');
  const hadTrailingDelimiter = delimiter === ' ' ? /[\s]$/.test(value) : value.endsWith(delimiter);
  let base = value;
  if (term && base.endsWith(term)) {
    base = base.slice(0, base.length - term.length);
  } else {
    // Fallback: replace the last token.
    const tokens = tokenizeTagQuery(value);
    const last = tokens[tokens.length - 1] || '';
    if (last && base.endsWith(last)) base = base.slice(0, base.length - last.length);
  }
  // If the original input had a trailing delimiter, remove it so selecting the
  // suggestion replaces the finished token rather than leaving "tag  " double space.
  if (hadTrailingDelimiter) {
    if (delimiter === ' ') base = base.replace(/[\s]$/, '');
    else if (base.endsWith(delimiter)) base = base.slice(0, -1);
  }
  const formatted = formatTagSearchTerm(suggestion?.tag, { exclude });
  return `${base}${formatted}${delimiter}`;
}

export class TagSuggester {
  constructor({ fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null, dataUrl = TAG_DATA_URL } = {}) {
    this.fetchImpl = fetchImpl;
    this.dataUrl = dataUrl;
    this.tags = null;
    this.sha = '';
    this._byNs = null;
    this._loadPromise = null;
    this._cache = new Map();
  }

  get loaded() {
    return Array.isArray(this.tags);
  }

  /** Load data/ehtags.json once (lazy, cached in memory; SW also caches it). */
  async ensureLoaded() {
    if (this.tags) return true;
    if (!this._loadPromise) {
      this._loadPromise = this._load().catch(() => false);
    }
    return this._loadPromise;
  }

  async _load() {
    if (!this.fetchImpl) return false;
    const res = await this.fetchImpl(this.dataUrl);
    if (!res || !res.ok) return false;
    const raw = await res.json();
    this.loadFromRaw(raw);
    return this.loaded;
  }

  /** Synchronously load an already-parsed database (used by tests). */
  loadFromRaw(raw) {
    const parsed = parseTagDatabase(raw);
    if (!parsed.tags.length) return false;
    this.tags = parsed.tags;
    this.sha = parsed.sha;
    this._byNs = new Map();
    for (const tag of parsed.tags) {
      if (!this._byNs.has(tag.ns)) this._byNs.set(tag.ns, []);
      this._byNs.get(tag.ns).push(tag);
    }
    this._cache.clear();
    return true;
  }

  _suggestTerm(rawTerm, limit = 100) {
    const cacheKey = `${limit}\u0000${rawTerm}`;
    if (this._cache.has(cacheKey)) return this._cache.get(cacheKey);

    let sTerm = String(rawTerm || '').toLowerCase().normalize().replace(/：/g, ':');
    if (sTerm.startsWith('-')) sTerm = sTerm.slice(1);
    let candidates = this.tags || [];
    let nsFilter = '';
    const col = sTerm.indexOf(':');
    if (col >= 1) {
      const ns = normalizeTagNamespace(sTerm.slice(0, col));
      if (ns) {
        nsFilter = ns;
        sTerm = sTerm.slice(col + 1);
        candidates = this._byNs?.get(ns) || [];
      }
    }
    if (sTerm.startsWith('"')) sTerm = sTerm.slice(1);
    if (!sTerm) {
      this._cache.set(cacheKey, []);
      return [];
    }

    let terms = [sTerm];
    if (!isAscii(sTerm)) {
      terms.push(toCN(sTerm), ...toJP(sTerm));
      terms = [...new Set(terms)];
    }

    const suggestions = [];
    for (const tag of candidates) {
      for (const st of terms) {
        const nsWeight = NS_SCORE[tag.ns] ?? 0;
        if (nsWeight <= 0) break;
        let score = 0;
        const match = {};
        const keyIdx = tag.key.indexOf(st);
        if (keyIdx >= 0) {
          score += ((nsWeight * (st.length + 1)) / tag.key.length) * (keyIdx === 0 ? 2 : 1);
          match.key = { start: keyIdx, end: keyIdx + st.length };
        }
        const cnIdx = tag.cnLower.indexOf(st);
        if (cnIdx >= 0) {
          score += ((nsWeight * (st.length + 1)) / Math.max(1, tag.cn.length)) * (cnIdx === 0 ? 2 : 1);
          match.cn = { start: cnIdx, end: cnIdx + st.length };
        }
        if (score > 0) {
          suggestions.push({ tag, score, match });
          break;
        }
      }
    }
    suggestions.sort((a, b) => b.score - a.score);
    if (limit > 0 && suggestions.length > limit) suggestions.length = limit;
    this._cache.set(cacheKey, suggestions);
    if (this._cache.size > 80) {
      const first = this._cache.keys().next().value;
      this._cache.delete(first);
    }
    return suggestions;
  }

  /**
   * Async public API used by the search bar.
   * Returns suggestions across all trailing token suffixes like EhSyringe, so
   * typing an unquoted multi-word tag ("big breasts") still finds the tag.
   */
  async getSuggestions(inputValue, { limit = 100 } = {}) {
    const value = String(inputValue || '');
    if (!value.trim()) return [];
    // No popup for a completed token followed by a delimiter.
    if (/[\s,]$/.test(value)) return [];
    const ok = await this.ensureLoaded();
    if (!ok) return [];
    const tokens = tokenizeTagQuery(value.trim());
    if (!tokens.length) return [];

    const results = [];
    const used = new Set();
    for (let i = 0; i < tokens.length; i += 1) {
      const suffixTerm = tokens.slice(i).join(' ');
      const matches = this._suggestTerm(suffixTerm, limit);
      for (const m of matches) {
        const fullKey = `${m.tag.ns}:${m.tag.key}`;
        if (used.has(fullKey)) continue;
        used.add(fullKey);
        results.push({ ...m, term: suffixTerm });
      }
    }
    if (tokens.length > 1) {
      results.sort((a, b) => b.score - a.score);
      if (limit > 0 && results.length > limit) results.length = limit;
    }
    return results;
  }

  /** Build highlighted HTML for one suggestion (caller escapes around <mark>). */
  static buildDisplay(suggestion) {
    const { tag, match } = suggestion;
    const nsLabel = TAG_NS_ZH[tag.ns] || '';
    return {
      nsLabel,
      cn: { text: tag.cn, range: match?.cn || null },
      key: { text: tag.key, range: match?.key || null },
      fullTag: tag.ns ? `${tag.ns}:${tag.key}` : tag.key,
    };
  }

  clearCache() {
    this._cache.clear();
  }
}