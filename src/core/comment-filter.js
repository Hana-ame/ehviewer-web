/* Comment filters: EhViewer comment_threshold + SXJ 绿E "评论黑名单" (屏蔽指定用户名的评论). */

/**
 * Parse the comment blacklist setting (comma / newline / semicolon separated usernames).
 * @param {string} text
 * @returns {string[]} normalized lowercase names
 */
export function parseBlacklist(text) {
  const seen = new Set();
  const out = [];
  for (const raw of String(text || '').split(/[,，;；\n\r]+/)) {
    const name = raw.trim().toLowerCase();
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

/**
 * Apply the score threshold and the username blacklist to a comment list.
 * @param {Array<{user?: string, score?: number, comment?: string}>} comments
 * @param {{ threshold?: number, blacklist?: string }} opts
 * @returns {{ visible: any[], hiddenByThreshold: number, hiddenByBlacklist: number }}
 */
export function filterComments(comments, { threshold = -101, blacklist = '' } = {}) {
  const list = Array.isArray(comments) ? comments : [];
  const names = parseBlacklist(blacklist);
  const nameSet = new Set(names);
  const useThreshold = Number.isFinite(threshold) && threshold > -101;

  let hiddenByThreshold = 0;
  let hiddenByBlacklist = 0;
  const visible = [];
  for (const c of list) {
    const user = String(c?.user || '').trim().toLowerCase();
    if (user && nameSet.has(user)) {
      hiddenByBlacklist++;
      continue;
    }
    if (useThreshold && (Number(c?.score) || 0) <= threshold) {
      hiddenByThreshold++;
      continue;
    }
    visible.push(c);
  }
  return { visible, hiddenByThreshold, hiddenByBlacklist };
}