/* Cookie string helpers (SXJ 绿E "复制 cookie 导入"): parse a pasted/copied
 * `ipb_member_id=...; ipb_pass_hash=...; igneous=...` string into cookie fields. */

const KNOWN_FIELDS = ['ipb_member_id', 'ipb_pass_hash', 'igneous'];

/**
 * Parse a cookie header / browser-exported cookie text.
 * Accepts `;`/newline separated `k=v` pairs and an optional leading `Cookie:`.
 * @param {string} input
 * @returns {Record<string, string>}
 */
export function parseCookieString(input) {
  const out = {};
  const text = String(input || '').replace(/^\s*cookie\s*:\s*/i, '');
  for (const part of text.split(/[;\n\r]+/)) {
    const seg = part.trim();
    if (!seg) continue;
    const eq = seg.indexOf('=');
    if (eq <= 0) continue;
    const key = seg.slice(0, eq).trim();
    let value = seg.slice(eq + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

/**
 * Extract only the fields EhViewer uses (ipb_member_id / ipb_pass_hash / igneous).
 * @param {string} input
 */
export function extractEhCookies(input) {
  const all = parseCookieString(input);
  const out = {};
  for (const k of KNOWN_FIELDS) {
    if (all[k]) out[k] = all[k];
  }
  return out;
}