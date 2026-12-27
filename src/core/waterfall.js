/* Waterfall (masonry) layout helpers for gallery lists.
 *
 * Pure functions so both the browser list scene and Node tests can use them:
 *  - cards flow left-to-right into the currently shortest column
 *  - column count derives from the container width and the configured cover size
 *  - unknown thumbnail dimensions fall back to a deterministic ratio per gid so
 *    covers still stagger like a real waterfall
 */

export const WATERFALL_MIN_COL_WIDTH = Object.freeze({
  small: 150,
  medium: 190,
  large: 240,
});

const FALLBACK_RATIOS = [1.25, 1.42, 1.3, 1.5, 1.36, 1.2, 1.46];

export function getThumbAspectRatio(gi) {
  const w = Number(gi?.thumbWidth);
  const h = Number(gi?.thumbHeight);
  if (w > 0 && h > 0) {
    const ratio = h / w;
    if (ratio >= 0.45 && ratio <= 1.6) return ratio;
  }
  const seed = Math.abs(Number(gi?.gid) || 0);
  return FALLBACK_RATIOS[seed % FALLBACK_RATIOS.length];
}

export function computeMasonryColumnCount(containerWidth, minColumnWidth = WATERFALL_MIN_COL_WIDTH.medium, gap = 10) {
  const width = Number(containerWidth) > 0 ? Number(containerWidth) : 1000;
  const minW = Math.max(80, Number(minColumnWidth) || WATERFALL_MIN_COL_WIDTH.medium);
  const g = Math.max(0, Number(gap) || 0);
  return Math.max(1, Math.min(8, Math.floor((width + g) / (minW + g))));
}

export function estimateCardHeight(gi, columnWidth = 190, { showTitle = true } = {}) {
  const ratio = getThumbAspectRatio(gi);
  const title = String(gi?.title || gi?.titleJpn || '');
  const titleLines = showTitle ? Math.max(1, Math.min(3, Math.ceil(title.length / 18))) : 0;
  return Math.round(ratio * Math.max(80, Number(columnWidth) || 190) + titleLines * 18 + 38);
}

/**
 * Greedy shortest-column assignment. Returns `columnCount` buckets of card indices.
 */
export function assignMasonryColumns(heights, columnCount) {
  const cols = Math.max(1, Math.floor(Number(columnCount) || 1));
  const buckets = Array.from({ length: cols }, () => []);
  const totals = new Array(cols).fill(0);
  (heights || []).forEach((h, idx) => {
    let best = 0;
    for (let c = 1; c < cols; c++) {
      if (totals[c] < totals[best]) best = c;
    }
    buckets[best].push(idx);
    totals[best] += Math.max(1, Number(h) || 1);
  });
  return buckets;
}