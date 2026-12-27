/* PreviewCache: resolves per-page preview info (pageUrl / pToken) for galleries of any length.
 *
 * The gallery detail page only embeds the first PREVIEW_PER_PAGE (=20) previews.
 * Pages beyond that live on detail pages requested with `?p=<previewGroupIndex>`
 * (same idea as SpiderQueen.getPTokenFromInternet in Hana-ame/EhViewer).
 * PreviewCache lazily fetches those groups so the reader, downloader and detail
 * preview grid can resolve the pageUrl (which carries the per-page pToken) of
 * every single page in a >20-page gallery.
 */

export const PREVIEW_PER_PAGE = 20;

export class PreviewCache {
  constructor({ engine, detail, previewPerPage = PREVIEW_PER_PAGE }) {
    this.engine = engine;
    this.detail = detail || {};
    this.byIndex = new Map();
    this.loadedGroups = new Set([0]);
    this._loading = new Map();

    const initial = Array.isArray(this.detail.previews) ? this.detail.previews : [];
    this._merge(initial);
    this.perPage = initial.length > 0 ? initial.length : previewPerPage;
    this.totalPreviewPages = Math.max(1, Number(this.detail.previewPages) || 1);
  }

  _merge(previews) {
    for (const pv of previews || []) {
      const idx = Number(pv?.index);
      if (Number.isFinite(idx) && idx >= 0) this.byIndex.set(idx, pv);
    }
  }

  get size() {
    return this.byIndex.size;
  }

  /** Sorted previews loaded so far (used by the detail scene "load more" grid). */
  list() {
    return [...this.byIndex.values()].sort((a, b) => a.index - b.index);
  }

  getPreview(index) {
    return this.byIndex.get(Number(index)) || null;
  }

  get nextGroupToLoad() {
    for (let g = 0; g < this.totalPreviewPages; g++) {
      if (!this.loadedGroups.has(g)) return g;
    }
    return null;
  }

  groupFor(index) {
    const n = Math.max(0, Number(index) || 0);
    const raw = Math.floor(n / Math.max(1, this.perPage));
    return Math.max(0, Math.min(raw, this.totalPreviewPages - 1));
  }

  async ensurePreview(index) {
    const idx = Number(index);
    if (this.byIndex.has(idx)) return this.byIndex.get(idx);
    const group = this.groupFor(idx);
    if (!this.loadedGroups.has(group)) {
      await this.loadGroup(group);
    }
    return this.byIndex.get(idx) || null;
  }

  async loadGroup(group) {
    if (this.loadedGroups.has(group)) return;
    if (this._loading.has(group)) return this._loading.get(group);

    const task = (async () => {
      const detail = await this.engine.getGalleryDetail(this.detail.gid, this.detail.token, group);
      const previews = Array.isArray(detail?.previews) ? detail.previews : [];
      if (previews.length && group > 0) {
        const firstIdx = Number(previews[0].index);
        if (Number.isFinite(firstIdx) && firstIdx > 0) {
          const derived = Math.floor(firstIdx / group);
          if (derived > 0) this.perPage = derived;
        }
      }
      const previewPages = Number(detail?.previewPages);
      if (Number.isFinite(previewPages) && previewPages > 0) {
        this.totalPreviewPages = previewPages;
      }
      this._merge(previews);
      this.loadedGroups.add(group);
    })();

    this._loading.set(group, task);
    try {
      await task;
    } finally {
      this._loading.delete(group);
    }
  }

  /** Loads the next preview group (if any) and returns all previews known so far. */
  async loadNextGroup() {
    const group = this.nextGroupToLoad;
    if (group === null) return this.list();
    await this.loadGroup(group);
    return this.list();
  }

  async getPageUrl(index) {
    const pv = await this.ensurePreview(index);
    return pv?.pageUrl || null;
  }
}