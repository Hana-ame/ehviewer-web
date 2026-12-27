/* ReaderEngine: Pure state machine replicating EhViewer's reading habits & tap zones */

import { READING_MODE, SCALE_MODE } from './constants.js';

export class ReaderEngine {
  constructor({
    totalPages = 1,
    initialPage = 0,
    readingMode = READING_MODE.RTL,
    scaleMode = SCALE_MODE.FIT_SCREEN,
    preloadCount = 3,
  } = {}) {
    this.totalPages = Math.max(1, Number(totalPages) || 1);
    this.currentPage = this.clampPage(initialPage);
    this.readingMode = readingMode;
    this.scaleMode = scaleMode;
    this.preloadCount = Number.isFinite(Number(preloadCount)) ? Math.max(0, Math.min(10, Math.floor(Number(preloadCount)))) : 3;
    this.zoom = 1;
    this.minZoom = 1;
    this.maxZoom = 4;
    this.panX = 0;
    this.panY = 0;
    this.hudVisible = false;
  }

  resetPan() {
    this.panX = 0;
    this.panY = 0;
  }

  canPan() {
    return this.zoom > 1.05;
  }

  /** transform-origin fractional coordinates for EhViewer start_position values. */
  originFraction(startPosition = 'center') {
    const map = {
      center: [0.5, 0.5],
      'top-left': [0, 0],
      'top-right': [1, 0],
      'bottom-left': [0, 1],
      'bottom-right': [1, 1],
    };
    return map[startPosition] || map.center;
  }

  /**
   * Clamp pan offsets so a zoomed page stays covered by the viewport (can't be dragged out of view).
   * Bounds depend on transform-origin: scaled content spans [ox*W*(1-z), ox*W*(1-z)+z*W].
   */
  clampPan(x, y, viewportWidth, viewportHeight, startPosition = 'center') {
    const w = Math.max(0, Number(viewportWidth) || 0);
    const h = Math.max(0, Number(viewportHeight) || 0);
    const z = Math.max(1, Number(this.zoom) || 1);
    const [ox, oy] = this.originFraction(startPosition);
    const limitX = w * Math.max(0, z - 1);
    const limitY = h * Math.max(0, z - 1);
    const minX = -limitX * (1 - ox);
    const maxX = limitX * ox;
    const minY = -limitY * (1 - oy);
    const maxY = limitY * oy;
    const px = Number.isFinite(Number(x)) ? Number(x) : 0;
    const py = Number.isFinite(Number(y)) ? Number(y) : 0;
    this.panX = Math.min(maxX, Math.max(minX, px)) || 0;
    this.panY = Math.min(maxY, Math.max(minY, py)) || 0;
    return { x: this.panX, y: this.panY };
  }

  panTo(x, y, viewportWidth, viewportHeight, startPosition = 'center') {
    return this.clampPan(x, y, viewportWidth, viewportHeight, startPosition);
  }

  clampPage(index) {
    const n = Number(index);
    if (Number.isNaN(n)) return 0;
    return Math.max(0, Math.min(this.totalPages - 1, Math.floor(n)));
  }

  get stepSize() {
    return this.readingMode === READING_MODE.DOUBLE ? 2 : 1;
  }

  goToPage(index) {
    this.currentPage = this.clampPage(index);
    this.zoom = 1;
    this.resetPan();
    return this.currentPage;
  }

  nextPage() {
    return this.goToPage(this.currentPage + this.stepSize);
  }

  prevPage() {
    return this.goToPage(this.currentPage - this.stepSize);
  }

  /**
   * EhViewer classic 3-column tap zone mapping:
   * - ratioX < 0.30 -> left zone (RTL = nextPage, LTR/Double/Webtoon = prevPage)
   * - ratioX > 0.70 -> right zone (RTL = prevPage, LTR/Double/Webtoon = nextPage)
   * - center 0.30..0.70 -> toggle HUD menu
   */
  resolveTapZone(ratioX) {
    if (ratioX < 0.3) {
      return this.readingMode === READING_MODE.RTL ? 'next' : 'prev';
    }
    if (ratioX > 0.7) {
      return this.readingMode === READING_MODE.RTL ? 'prev' : 'next';
    }
    return 'toggle-hud';
  }

  handleTap(ratioX) {
    const action = this.resolveTapZone(ratioX);
    if (action === 'next') this.nextPage();
    else if (action === 'prev') this.prevPage();
    else this.hudVisible = !this.hudVisible;
    return { action, page: this.currentPage, hudVisible: this.hudVisible };
  }

  setReadingMode(mode) {
    if (Object.values(READING_MODE).includes(mode)) {
      this.readingMode = mode;
      this.zoom = 1;
      this.resetPan();
    }
    return this.readingMode;
  }

  setScaleMode(mode) {
    if (Object.values(SCALE_MODE).includes(mode)) {
      this.scaleMode = mode;
      this.zoom = 1;
      this.resetPan();
    }
    return this.scaleMode;
  }

  setZoom(scale) {
    const s = Number(scale);
    if (Number.isNaN(s)) return this.zoom;
    const prev = this.zoom;
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, Number(s.toFixed(2))));
    if (this.zoom !== prev) this.resetPan();
    return this.zoom;
  }

  toggleDoubleTapZoom() {
    return this.setZoom(this.zoom > 1.1 ? 1 : 2.25);
  }

  getVisiblePages() {
    if (this.readingMode === READING_MODE.DOUBLE) {
      const next = this.currentPage + 1;
      return next < this.totalPages ? [this.currentPage, next] : [this.currentPage];
    }
    return [this.currentPage];
  }

  getPreloadIndices() {
    const set = new Set();
    for (let i = 1; i <= this.preloadCount; i++) {
      const f = this.currentPage + i;
      if (f < this.totalPages) set.add(f);
    }
    if (this.currentPage - 1 >= 0) set.add(this.currentPage - 1);
    return [...set];
  }
}
