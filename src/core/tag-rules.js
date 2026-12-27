/* Tag filtering + tag highlighting rules (筛选 tag / 高亮 tag) */

export function normalizeTag(value) {
  return String(value ?? '').trim().toLowerCase();
}

function validHex(color) {
  const c = String(color || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c;
  if (/^#[0-9a-fA-F]{3}$/.test(c)) {
    return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  }
  return '#ffb300';
}

/** Convert a hex Color into an inline style for highlighted tag chips. */
export function tagHighlightStyle(color) {
  const hex = validHex(color);
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `border-color:${hex};color:${hex};background:rgba(${r},${g},${b},0.18);`;
}

/** All tag tokens of a gallery: full "namespace:tag" plus bare "tag" names (lowercase). */
export function galleryTagTokens(gi) {
  const tokens = new Set();
  const addFull = (full) => {
    const n = normalizeTag(full);
    if (!n) return;
    tokens.add(n);
    const idx = n.indexOf(':');
    if (idx > 0 && idx < n.length - 1) tokens.add(n.slice(idx + 1));
  };
  for (const t of gi?.simpleTags || []) addFull(t);
  for (const grp of gi?.tags || []) {
    const ns = normalizeTag(grp?.groupName || grp?.namespace || '');
    for (const t of grp?.tags || []) {
      const tt = normalizeTag(t);
      if (!tt) continue;
      if (ns) addFull(`${ns}:${tt}`);
      else addFull(tt);
    }
  }
  return tokens;
}

/**
 * Does a single tag pattern match a gallery?
 *  - "language:chinese" → exact full tag match (also matches bare tag names when pattern has no namespace)
 *  - "chinese" → matches any tag whose bare name is chinese (e.g. language:chinese)
 *  - "female:" → namespace prefix (any tag under female)
 */
export function matchesTagPattern(gi, pattern) {
  const p = normalizeTag(pattern);
  if (!p) return false;
  const tokens = galleryTagTokens(gi);
  if (p.endsWith(':')) {
    for (const t of tokens) if (t.startsWith(p)) return true;
    return false;
  }
  if (p.includes(':')) return tokens.has(p);
  return tokens.has(p);
}

/** Does a pattern match one full tag token ("namespace:tag")? Used for highlighting detail chips. */
export function tagMatchesPattern(fullTag, pattern) {
  const full = normalizeTag(fullTag);
  const p = normalizeTag(pattern);
  if (!full || !p) return false;
  if (p.endsWith(':')) return full.startsWith(p);
  if (p.includes(':')) return full === p;
  return full === p || full.endsWith(`:${p}`);
}

/** Return the first enabled highlight rule matching a tag. */
export function findTagHighlight(fullTag, highlights = []) {
  for (const rule of highlights || []) {
    if (!rule || rule.enabled === false) continue;
    if (tagMatchesPattern(fullTag, rule.pattern)) return rule;
  }
  return null;
}

/** SXJ/global tag filter: exclude rules hide matches; include rules require at least one match. */
export function isTagFilteredOut(gi, rules = []) {
  const active = (rules || []).filter((r) => r && r.enabled !== false && normalizeTag(r.pattern));
  if (!active.length) return false;
  const includes = active.filter((r) => r.mode === 'include');
  const excludes = active.filter((r) => r.mode !== 'include');
  if (excludes.some((r) => matchesTagPattern(gi, r.pattern))) return true;
  if (includes.length && !includes.some((r) => matchesTagPattern(gi, r.pattern))) return true;
  return false;
}

export function applyTagFilters(list, rules = []) {
  if (!Array.isArray(list)) return [];
  if (!Array.isArray(rules) || !rules.some((r) => r && r.enabled !== false && normalizeTag(r.pattern))) return list;
  return list.filter((gi) => !isTagFilteredOut(gi, rules));
}

export function activeTagFilterRules(rules = []) {
  return (rules || []).filter((r) => r && r.enabled !== false && normalizeTag(r.pattern));
}