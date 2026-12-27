/**
 * EhViewer-style "security" pattern lock helpers (pure, DOM-free).
 *
 * The 3x3 pattern is stored as a SHA-256 hex digest of the visited dot
 * indexes joined by '-', e.g. [0, 4, 8] -> "0-4-8". Only the hash is
 * persisted (settings.securityPattern), never the raw gesture.
 */

export const PATTERN_DOTS = 9;
export const PATTERN_MIN_DOTS = 4;

/** @param {unknown} pattern */
export function isValidPattern(pattern) {
  if (!Array.isArray(pattern) || pattern.length < PATTERN_MIN_DOTS) return false;
  const seen = new Set();
  for (const n of pattern) {
    if (!Number.isInteger(n) || n < 0 || n >= PATTERN_DOTS || seen.has(n)) return false;
    seen.add(n);
  }
  return true;
}

/** @param {number[]} pattern */
export function encodePattern(pattern) {
  return pattern.join('-');
}

function fnv1aHex(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 'fnv1a-' + h.toString(16).padStart(8, '0');
}

/**
 * Hash a pattern for storage. Uses WebCrypto SHA-256 when available and
 * falls back to a non-cryptographic FNV-1a digest in insecure contexts.
 * @param {number[]} pattern
 * @returns {Promise<string>}
 */
export async function hashPattern(pattern) {
  const text = encodePattern(pattern);
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch (_) {
      // fall through to FNV
    }
  }
  return fnv1aHex(text);
}

/**
 * @param {number[]} pattern
 * @param {string} storedHash
 */
export async function verifyPattern(pattern, storedHash) {
  if (!storedHash || !isValidPattern(pattern)) return false;
  const h = await hashPattern(pattern);
  return h === storedHash;
}

/**
 * SVG polyline points for a pattern given the board geometry.
 * @param {number[]} pattern
 * @param {number} size board width/height in px
 * @param {number} padding padding in px
 * @returns {string}
 */
export function patternPointsString(pattern, size, padding) {
  const step = (size - padding * 2) / 2;
  return pattern
    .map((n) => {
      const x = padding + (n % 3) * step;
      const y = padding + Math.floor(n / 3) * step;
      return `${x},${y}`;
    })
    .join(' ');
}

/**
 * Given a pointer position on the board, returns the nearest dot index when
 * the pointer is within `radius` of a dot center, otherwise -1.
 * @param {number} x
 * @param {number} y
 * @param {number} size
 * @param {number} padding
 * @param {number} radius
 */
export function hitTestDot(x, y, size, padding, radius) {
  const step = (size - padding * 2) / 2;
  let best = -1;
  let bestDist = Infinity;
  for (let n = 0; n < PATTERN_DOTS; n++) {
    const cx = padding + (n % 3) * step;
    const cy = padding + Math.floor(n / 3) * step;
    const d = Math.hypot(x - cx, y - cy);
    if (d <= radius && d < bestDist) {
      best = n;
      bestDist = d;
    }
  }
  return best;
}