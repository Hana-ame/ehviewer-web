/* Fullscreen Reader Scene replicating EhViewer's reading UX, tap zones, RTL/LTR/Webtoon/Double & keyboard */

import { EhUtils, READING_MODE, SCALE_MODE } from '../core/constants.js';
import { EhException } from '../core/parsers.js';
import { PreviewCache } from '../core/preview-cache.js';
import { ReaderEngine } from '../core/reader-engine.js';
import { escapeHtml, showSnackbar } from './components.js';

const PATTERN_PTOKEN = /\/s\/([0-9a-z]+)\//i;

const READER_MODE_LABELS = {
  [READING_MODE.RTL]: '右→左 (日漫)',
  [READING_MODE.LTR]: '左→右',
  [READING_MODE.WEBTOON]: '上下条漫',
  [READING_MODE.DOUBLE]: '双页跨页',
};
const READER_SCALE_LABELS = {
  [SCALE_MODE.FIT_SCREEN]: '适应屏幕',
  [SCALE_MODE.FIT_WIDTH]: '适应宽度',
  [SCALE_MODE.FIT_HEIGHT]: '适应高度',
  [SCALE_MODE.ORIGINAL]: '原始尺寸',
};
const READER_BG_LABELS = { black: '黑色', white: '白色', gray: '灰色' };

export function extractPTokenFromPageUrl(pageUrl) {
  const m = PATTERN_PTOKEN.exec(String(pageUrl || ''));
  return m ? m[1] : null;
}

export class ReaderSceneController {
  constructor({ store, engine, onPageChange = null, onClose = null, overlay = null, onAutoNext = null }) {
    this.store = store;
    this.engine = engine;
    this.onPageChange = onPageChange;
    this.onClose = onClose;
    this.onAutoNext = onAutoNext;
    this.overlay = overlay || (typeof document !== 'undefined' ? document.getElementById('reader-overlay') : null);
    this.reader = null;
    this.gallery = null;
    this.previewCache = null;
    this.offlineImages = null;
    this.pageCache = new Map(); // pageIndex -> { imageUrl, skipHathKey, originImageUrl }
    this.showKey = null;
    this.wakeLock = null;
    this._keyHandler = null;
    this._isOpen = false;
    this._webtoonStage = null;
    this._webtoonHolders = null;
    this._webtoonLazy = null;
    this._webtoonScrollHandler = null;
    this._webtoonRaf = 0;
    this._webtoonShownPage = -1;
    this._webtoonIgnoreScrollUntil = 0;

    // EhViewer read_settings: status bar, dim overlay, auto page turn
    this._battery = null;
    this._batteryLevel = null;
    this._batteryBound = false;
    this._autoTurnTimer = null;
    this._statusTimer = null;
    this._pageEnteredAt = Date.now();
    this._lastIndicatorPage = -1;
    this._preloadedPages = new Set();
    this._suppressClickUntil = 0;
    this._panDrag = null;
  }

  get isOpen() {
    return this._isOpen;
  }

  _now() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
  }

  _resolveOfflineImages(detail) {
    if (Array.isArray(detail?.imageUrls) && detail.imageUrls.some(Boolean)) {
      return detail.imageUrls;
    }
    try {
      const downloads = this.store.getDownloads ? this.store.getDownloads() : [];
      const entry = downloads.find((d) => Number(d.gid) === Number(detail?.gid));
      if (entry && Array.isArray(entry.imageUrls) && entry.imageUrls.some(Boolean)) {
        return entry.imageUrls;
      }
    } catch (_) {
      // ignore
    }
    return null;
  }

  async open(galleryDetailOrInfo, initialPage = 0, { notifyPageChange = true } = {}) {
    let detail = galleryDetailOrInfo;
    const preResolvedOffline = this._resolveOfflineImages(detail);
    const hasOffline = Boolean(preResolvedOffline && preResolvedOffline.length);
    if ((!detail.previews || !detail.previews.length) && !hasOffline) {
      detail = await this.engine.getGalleryDetail(detail.gid, detail.token);
    }
    // Offline / history entries carry no title or page count — fill them in from the download record
    if (!detail.title || !detail.pages) {
      try {
        const dl = this.store.getDownloads ? this.store.getDownloads().find((d) => Number(d.gid) === Number(detail.gid)) : null;
        if (dl) {
          detail = {
            ...detail,
            title: detail.title || dl.title,
            pages: detail.pages || dl.pages,
            thumb: detail.thumb || dl.thumb,
            imageUrls: detail.imageUrls || dl.imageUrls,
          };
        }
      } catch (_) {
        // ignore
      }
    }
    this.gallery = detail;
    this.offlineImages = this._resolveOfflineImages(detail) || preResolvedOffline;
    this.pageCache.clear();
    this._preloadedPages.clear();
    this.showKey = null;
    this.previewCache = new PreviewCache({ engine: this.engine, detail });

    const totalPages =
      detail.pages || detail.previews?.length || this.offlineImages?.length || 1;

    this.reader = new ReaderEngine({
      totalPages,
      initialPage,
      readingMode: this.store.getSetting('readingMode', READING_MODE.RTL),
      scaleMode: this.store.getSetting('scaleMode', SCALE_MODE.FIT_SCREEN),
      preloadCount: this.store.getSetting('preloadPages', 3),
    });

    this._isOpen = true;
    this.overlay?.classList.remove('eh-hidden');
    this._pageEnteredAt = Date.now();
    this._lastIndicatorPage = -1;
    this._applyReaderPreferences();
    this._applyScreenRotation();
    this._initBattery();
    this._requestWakeLock();
    if (this.store.getSetting('readingFullscreen', false)) {
      try {
        const p = this.overlay?.requestFullscreen?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {
        // Fullscreen requires a user gesture / may be denied
      }
    }
    this._bindKeyboard();
    this._renderShell();
    await this._renderCurrentView({ notifyPageChange });
    return detail;
  }

  /** Epix 绿E MOD: after the last page, optionally move on to the next gallery. */
  _maybeOpenNextGallery() {
    if (!this.store.getSetting('autoOpenNext', false)) return false;
    if (typeof this.onAutoNext !== 'function' || !this.gallery) return false;
    let opened = false;
    try {
      opened = Boolean(this.onAutoNext(this.gallery));
    } catch (_) {
      opened = false;
    }
    if (opened) showSnackbar('已自动打开下一本画廊');
    return opened;
  }

  async _nextPageFromUI() {
    if (!this.reader) return;
    const before = this.reader.currentPage;
    this.reader.nextPage();
    if (this.reader.currentPage === before && before >= this.reader.totalPages - 1) {
      if (this._maybeOpenNextGallery()) return;
    }
    await this._renderCurrentView();
  }

  async _prevPageFromUI() {
    if (!this.reader) return;
    this.reader.prevPage();
    await this._renderCurrentView();
  }

  _applyReaderPreferences() {
    if (!this.overlay) return;
    const theme = this.store.getSetting('readTheme', 'black');
    this.overlay.classList.toggle('eh-reader-theme-white', theme === 'white');
    this.overlay.classList.toggle('eh-reader-theme-gray', theme === 'gray');
    this._applyScreenLightness();
  }

  _applyScreenLightness() {
    if (!this.overlay) return;
    const dim = this.overlay.querySelector('#reader-dim');
    const custom = Boolean(this.store.getSetting('customScreenLightness', false));
    const lightness = Math.max(0, Math.min(100, Number(this.store.getSetting('screenLightness', 50)) || 0));
    const opacity = custom ? Math.max(0, Math.min(0.75, (100 - lightness) / 140)) : 0;
    if (dim) dim.style.opacity = String(opacity);
    const slider = this.overlay.querySelector('#reader-lightness');
    if (slider) slider.value = String(lightness);
    const label = this.overlay.querySelector('#reader-lightness-val');
    if (label) label.textContent = `${lightness}%`;
  }

  _initBattery() {
    if (this._batteryBound) return;
    if (typeof navigator === 'undefined' || typeof navigator.getBattery !== 'function') return;
    this._batteryBound = true;
    try {
      navigator
        .getBattery()
        .then((batt) => {
          this._battery = batt;
          const sync = () => {
            this._batteryLevel = batt.level;
            this._refreshStatusBar();
          };
          batt.addEventListener?.('levelchange', sync);
          sync();
        })
        .catch(() => {});
    } catch (_) {
      // Battery Status API unavailable
    }
  }

  async goToPage(pageIndex, { notifyPageChange = false } = {}) {
    if (!this.reader) return;
    this.reader.goToPage(pageIndex);
    await this._renderCurrentView({ notifyPageChange });
  }

  close({ silent = false } = {}) {
    const closedGallery = this.gallery;
    const closedPage = this.reader ? this.reader.currentPage : 0;
    const wasOpen = this._isOpen;

    if (this.gallery && this.reader) {
      this.store.saveReadingProgress(this.gallery.gid, this.reader.currentPage, this.reader.totalPages);
    }
    this._isOpen = false;
    this._teardownWebtoon();
    this._stopAutoTurn();
    this._releaseScreenRotation();
    if (this._statusTimer) {
      clearInterval(this._statusTimer);
      this._statusTimer = null;
    }
    this.reader = null;
    this.overlay?.classList.add('eh-hidden');
    if (this.overlay) this.overlay.innerHTML = '';
    if (this._keyHandler && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._keyHandler);
      this._keyHandler = null;
    }
    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }

    if (!silent && wasOpen && closedGallery && typeof this.onClose === 'function') {
      this.onClose(closedGallery, closedPage);
    }
  }

  async _requestWakeLock() {
    if (!this.store.getSetting('keepScreenOn', true)) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch (_) {
      // Unsupported or denied
    }
  }

  _bindKeyboard() {
    if (typeof window === 'undefined') return;
    if (this._keyHandler) window.removeEventListener('keydown', this._keyHandler);
    this._keyHandler = (e) => {
      if (!this.reader) return;
      const tagName = e.target?.tagName;
      if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') return;
      const volumePage = Boolean(this.store.getSetting('volumePage', false));
      const volumeKeys = { AudioVolumeUp: true, VolumeUp: true, AudioVolumeDown: true, VolumeDown: true };
      if (e.key === 'Escape') {
        this.close();
      } else if (e.key === 'PageDown' || e.key === 'PageUp') {
        if (!volumePage) return;
        e.preventDefault();
        if (e.key === 'PageDown') this._nextPageFromUI();
        else this._prevPageFromUI();
      } else if (e.key === 'Home') {
        if (!volumePage) return;
        e.preventDefault();
        this.goToPage(0);
      } else if (e.key === 'End') {
        if (!volumePage) return;
        e.preventDefault();
        this.goToPage(Math.max(0, this.reader.totalPages - 1));
      } else if (volumeKeys[e.key]) {
        if (!volumePage) return;
        e.preventDefault();
        const up = e.key.includes('Up');
        const reverse = Boolean(this.store.getSetting('reverseVolumePage', false));
        const goNext = reverse ? up : !up;
        if (goNext) this._nextPageFromUI();
        else this._prevPageFromUI();
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        if (this.reader.readingMode === READING_MODE.RTL) this._nextPageFromUI();
        else this._prevPageFromUI();
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D' || e.key === ' ') {
        e.preventDefault();
        if (this.reader.readingMode === READING_MODE.RTL) this._prevPageFromUI();
        else this._nextPageFromUI();
      } else if (e.key === 'r' || e.key === 'R') {
        this._reloadCurrentPage();
      } else if (e.key === '+' || e.key === '=') {
        this.reader.setZoom(this.reader.zoom + 0.25);
        this._applyZoom();
      } else if (e.key === '-') {
        this.reader.setZoom(this.reader.zoom - 0.25);
        this._applyZoom();
      } else if (e.key === '0') {
        this.reader.setZoom(1);
        this._applyZoom();
      } else if (e.key === 'f' || e.key === 'F') {
        this._toggleFullscreen();
      } else if (e.key === 's' || e.key === 'S') {
        this._saveCurrentPage();
      }
    };
    window.addEventListener('keydown', this._keyHandler);
  }

  _toggleFullscreen() {
    if (typeof document === 'undefined' || !this.overlay) return;
    try {
      if (!document.fullscreenElement) {
        const p = this.overlay.requestFullscreen?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } else {
        const p = document.exitFullscreen?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (_) {
      // Fullscreen API unavailable
    }
  }

  _applyScreenRotation() {
    if (typeof screen === 'undefined' || !screen.orientation) return;
    const mode = this.store.getSetting('screenRotation', 'default');
    try {
      if (mode === 'portrait' || mode === 'landscape') {
        const p = screen.orientation.lock?.(mode);
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } else {
        screen.orientation.unlock?.();
      }
    } catch (_) {
      // Screen Orientation API only works in installed/fullscreen contexts
    }
  }

  _releaseScreenRotation() {
    try {
      if (typeof screen !== 'undefined') screen.orientation?.unlock?.();
    } catch (_) {
      // ignore
    }
  }

  /** EhViewer "save image": download the current page; fall back to opening it in a new tab when CORS blocks fetch. */
  async _saveCurrentPage() {
    if (!this.reader || !this.gallery) return;
    const idx = this.reader.currentPage;
    try {
      const d = await this._resolvePage(idx);
      const url = d?.imageUrl || d?.originImageUrl;
      if (!url) throw new Error('当前页没有图片地址');
      let blob = null;
      let ext = 'jpg';
      try {
        const res = await fetch(url);
        if (res && res.ok) {
          blob = await res.blob();
          const mime = (blob.type || '').split('/')[1] || '';
          if (mime) ext = mime === 'jpeg' ? 'jpg' : mime.replace(/[^a-z0-9]/gi, '') || 'jpg';
        }
      } catch (_) {
        blob = null;
      }
      if (!blob) {
        if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
        showSnackbar('图片跨域无法直接保存，已在新标签页打开原图');
        return;
      }
      const rawTitle = EhUtils.getSuitableTitle(this.gallery, this.store.getSetting('showJpnTitle', true)) || 'page';
      const safeTitle =
        String(rawTitle)
          .replace(/[\\/:*?"<>|]+/g, '_')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 60) || 'page';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${safeTitle}_${String(idx + 1).padStart(3, '0')}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      showSnackbar(`已保存第 ${idx + 1} 页图片`);
    } catch (err) {
      showSnackbar(`保存失败：${err.message}`);
    }
  }

  _renderShell() {
    if (!this.overlay || !this.gallery || !this.reader) return;
    this._teardownWebtoon();
    const modeLabels = READER_MODE_LABELS;
    const scaleLabels = READER_SCALE_LABELS;
    const bgLabels = READER_BG_LABELS;
    const readTheme = this.store.getSetting('readTheme', 'black');
    this._stopAutoTurn();

    this.overlay.innerHTML = `
      <div id="reader-dim" class="eh-reader-dim" aria-hidden="true"></div>
      <div class="eh-reader-hud-top eh-reader-hud-hidden" id="reader-hud-top">
        <button id="btn-reader-close" class="eh-icon-btn eh-reader-hud-icon">←</button>
        <div style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14px">${escapeHtml(this.gallery.title)}</div>
        <button id="btn-reader-reload" class="eh-icon-btn eh-reader-hud-icon" title="换节点重载当前页 (nl)">↻</button>
      </div>

      <div class="eh-reader-stage" id="reader-stage"></div>

      <div class="eh-reader-status-bar" id="reader-status-bar">1 / ${this.reader.totalPages}</div>

      <div class="eh-reader-hud-bottom eh-reader-hud-hidden" id="reader-hud-bottom">
        <div class="eh-reader-slider-row">
          <span class="eh-reader-page-jump">
            <input id="reader-page-input" class="eh-reader-page-input" type="number" min="1" max="${this.reader.totalPages}" value="${this.reader.currentPage + 1}" aria-label="跳转到页" />
            <span id="reader-page-total">/ ${this.reader.totalPages}</span>
          </span>
          <input id="reader-slider" class="eh-reader-slider ${this.reader.readingMode === READING_MODE.RTL ? 'rtl' : ''}" type="range" min="0" max="${this.reader.totalPages - 1}" value="${this.reader.currentPage}" />
        </div>
        <div class="eh-reader-brightness-row">
          <span style="font-size:12px">☀ 亮度</span>
          <input id="reader-lightness" class="eh-reader-slider" type="range" min="0" max="100" value="${Math.max(0, Math.min(100, Number(this.store.getSetting('screenLightness', 50)) || 0))}" />
          <span id="reader-lightness-val" style="font-size:12px;min-width:38px;text-align:right">50%</span>
        </div>
        <div class="eh-reader-controls">
          <button id="btn-reader-settings" class="eh-reader-pill-btn">⚙ 阅读设置</button>
          <button id="btn-reader-mode" class="eh-reader-pill-btn">方向: ${modeLabels[this.reader.readingMode]}</button>
          <button id="btn-reader-scale" class="eh-reader-pill-btn">缩放: ${scaleLabels[this.reader.scaleMode]}</button>
          <button id="btn-reader-zoom" class="eh-reader-pill-btn">倍率: 1.0x</button>
          <button id="btn-reader-auto" class="eh-reader-pill-btn">自动翻页: 关</button>
          <button id="btn-reader-bg" class="eh-reader-pill-btn">背景: ${bgLabels[readTheme] || '黑色'}</button>
          <button id="btn-reader-save" class="eh-reader-pill-btn">💾 保存本页</button>
          <button id="btn-reader-fs" class="eh-reader-pill-btn">全屏</button>
        </div>
      </div>
    `;

    this._applyReaderPreferences();
    this._startStatusTicker();

    this.overlay.querySelector('#btn-reader-close')?.addEventListener('click', () => this.close());
    this.overlay.querySelector('#btn-reader-reload')?.addEventListener('click', () => this._reloadCurrentPage());

    const slider = this.overlay.querySelector('#reader-slider');
    slider?.addEventListener('input', () => {
      this.reader.goToPage(Number(slider.value));
      this._renderCurrentView();
    });

    // nhentai-style reader top bar: type a page number and press Enter to jump
    const pageInput = this.overlay.querySelector('#reader-page-input');
    const jumpToTypedPage = () => {
      if (!this.reader || !pageInput) return;
      const n = parseInt(pageInput.value, 10);
      if (!Number.isFinite(n)) {
        pageInput.value = String(this.reader.currentPage + 1);
        return;
      }
      const target = Math.max(1, Math.min(this.reader.totalPages, n)) - 1;
      this.goToPage(target);
    };
    pageInput?.addEventListener('change', jumpToTypedPage);
    pageInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        jumpToTypedPage();
        pageInput.blur();
      }
    });
    this.overlay.querySelector('#btn-reader-settings')?.addEventListener('click', () => this._toggleReaderSettingsPanel());

    this.overlay.querySelector('#btn-reader-mode')?.addEventListener('click', () => {
      const order = [READING_MODE.RTL, READING_MODE.LTR, READING_MODE.WEBTOON, READING_MODE.DOUBLE];
      const next = order[(order.indexOf(this.reader.readingMode) + 1) % order.length];
      this.reader.setReadingMode(next);
      this.store.setSetting('readingMode', next);
      this._renderShell();
      this.reader.hudVisible = true;
      this._syncHud();
      this._renderCurrentView({ notifyPageChange: false });
    });

    this.overlay.querySelector('#btn-reader-scale')?.addEventListener('click', () => {
      const order = [SCALE_MODE.FIT_SCREEN, SCALE_MODE.FIT_WIDTH, SCALE_MODE.FIT_HEIGHT, SCALE_MODE.ORIGINAL];
      const next = order[(order.indexOf(this.reader.scaleMode) + 1) % order.length];
      this.reader.setScaleMode(next);
      this.store.setSetting('scaleMode', next);
      this._renderShell();
      this.reader.hudVisible = true;
      this._syncHud();
      this._renderCurrentView({ notifyPageChange: false });
    });

    this.overlay.querySelector('#btn-reader-zoom')?.addEventListener('click', () => {
      if (this.reader.readingMode === READING_MODE.WEBTOON) return;
      this.reader.toggleDoubleTapZoom();
      this._applyZoom();
    });

    this.overlay.querySelector('#btn-reader-fs')?.addEventListener('click', () => this._toggleFullscreen());
    this.overlay.querySelector('#btn-reader-save')?.addEventListener('click', () => this._saveCurrentPage());

    this.overlay.querySelector('#btn-reader-auto')?.addEventListener('click', () => {
      if (this._autoTurnTimer) {
        this._stopAutoTurn();
        showSnackbar('已关闭自动翻页');
      } else {
        const sec = Math.max(1, Number(this.store.getSetting('autoTurnInterval', 0)) || 5);
        this._startAutoTurn();
        showSnackbar(`已开启自动翻页（每 ${sec} 秒）`);
      }
    });

    this.overlay.querySelector('#btn-reader-bg')?.addEventListener('click', () => {
      const order = ['black', 'white', 'gray'];
      const cur = this.store.getSetting('readTheme', 'black');
      const next = order[(order.indexOf(cur) + 1) % order.length];
      this.store.setSetting('readTheme', next);
      this._applyReaderPreferences();
      const btn = this.overlay.querySelector('#btn-reader-bg');
      if (btn) btn.textContent = `背景: ${bgLabels[next]}`;
    });

    const lightnessSlider = this.overlay.querySelector('#reader-lightness');
    lightnessSlider?.addEventListener('input', () => {
      const val = Math.max(0, Math.min(100, Number(lightnessSlider.value) || 0));
      this.store.setSetting('customScreenLightness', true);
      this.store.setSetting('screenLightness', val);
      this._applyScreenLightness();
    });

    // Stage Tap Zones + Double Tap + Swipe
    const stage = this.overlay.querySelector('#reader-stage');
    let lastTap = 0;
    let touchStartX = 0;

    // ---- Zoomed image panning: drag the zoomed page with mouse / touch ----
    const suppressClick = () => this._suppressClickUntil && Date.now() < this._suppressClickUntil;
    stage?.addEventListener('click', (e) => {
      if (!this.reader) return;
      if (suppressClick()) {
        this._suppressClickUntil = 0;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (this.reader.readingMode === READING_MODE.WEBTOON) {
        this.reader.hudVisible = !this.reader.hudVisible;
        this._syncHud();
        return;
      }
      const now = Date.now();
      if (now - lastTap < 260) {
        this.reader.toggleDoubleTapZoom();
        this._applyZoom();
        lastTap = 0;
        return;
      }
      lastTap = now;
      const rect = stage.getBoundingClientRect();
      const ratioX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const before = this.reader.currentPage;
      const res = this.reader.handleTap(ratioX);
      if (res.action === 'toggle-hud') {
        this._syncHud();
      } else {
        if (res.action === 'next' && this.reader.currentPage === before && before >= this.reader.totalPages - 1) {
          if (this._maybeOpenNextGallery()) return;
        }
        this._renderCurrentView();
      }
    });

    stage?.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) touchStartX = e.touches[0].clientX;
    }, { passive: true });

    stage?.addEventListener('touchend', (e) => {
      if (!this.reader) return;
      if (this.reader.readingMode === READING_MODE.WEBTOON || this.reader.zoom > 1.05) return;
      const dx = (e.changedTouches[0]?.clientX ?? touchStartX) - touchStartX;
      if (Math.abs(dx) < 55) return;
      if (dx < 0) {
        if (this.reader.readingMode === READING_MODE.RTL) this._nextPageFromUI();
        else this._prevPageFromUI();
      } else {
        if (this.reader.readingMode === READING_MODE.RTL) this._prevPageFromUI();
        else this._nextPageFromUI();
      }
    }, { passive: true });

    // Mouse wheel / trackpad two-finger scroll turns pages in paged modes (webtoon keeps native scrolling).
    let wheelLockUntil = 0;
    stage?.addEventListener('wheel', (e) => {
      if (!this.reader || this.reader.readingMode === READING_MODE.WEBTOON || this.reader.zoom > 1.05) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || Math.abs(e.deltaY) < 8) return;
      e.preventDefault();
      const now = Date.now();
      if (now < wheelLockUntil) return;
      wheelLockUntil = now + 320;
      if (e.deltaY > 0) this._nextPageFromUI();
      else this._prevPageFromUI();
    }, { passive: false });

    // Pointer drag panning while zoomed (mouse + touch; touch-action:none on non-webtoon stage)
    const startPan = (e) => {
      if (!this.reader || this.reader.readingMode === READING_MODE.WEBTOON) return;
      if (!this.reader.canPan()) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this._panDrag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: this.reader.panX,
        startPanY: this.reader.panY,
        moved: false,
      };
      try {
        stage.setPointerCapture?.(e.pointerId);
      } catch (_) {}
    };
    const movePan = (e) => {
      const drag = this._panDrag;
      if (!drag || !this.reader || e.pointerId !== drag.pointerId) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (!drag.moved) return;
      const rect = stage.getBoundingClientRect();
      this.reader.panTo(
        drag.startPanX + dx,
        drag.startPanY + dy,
        rect.width,
        rect.height,
        this.store.getSetting('startPosition', 'center')
      );
      this._applyZoom();
      if (e.cancelable) e.preventDefault();
    };
    const endPan = (e) => {
      const drag = this._panDrag;
      if (!drag || (e && e.pointerId !== undefined && e.pointerId !== drag.pointerId)) return;
      const moved = drag.moved;
      this._panDrag = null;
      try {
        stage.releasePointerCapture?.(drag.pointerId);
      } catch (_) {}
      if (moved) this._suppressClickUntil = Date.now() + 300;
    };
    stage?.addEventListener('pointerdown', startPan);
    stage?.addEventListener('pointermove', movePan);
    stage?.addEventListener('pointerup', endPan);
    stage?.addEventListener('pointercancel', endPan);
    stage?.addEventListener('dragstart', (e) => {
      if (this.reader?.canPan()) e.preventDefault();
    });
  }

  _syncHud() {
    const top = this.overlay?.querySelector('#reader-hud-top');
    const bottom = this.overlay?.querySelector('#reader-hud-bottom');
    const hidden = !this.reader?.hudVisible;
    top?.classList.toggle('eh-reader-hud-hidden', hidden);
    bottom?.classList.toggle('eh-reader-hud-hidden', hidden);
  }

  _refreshReaderHudLabels() {
    if (!this.overlay || !this.reader) return;
    const modeBtn = this.overlay.querySelector('#btn-reader-mode');
    if (modeBtn) modeBtn.textContent = `方向: ${READER_MODE_LABELS[this.reader.readingMode] || this.reader.readingMode}`;
    const scaleBtn = this.overlay.querySelector('#btn-reader-scale');
    if (scaleBtn) scaleBtn.textContent = `缩放: ${READER_SCALE_LABELS[this.reader.scaleMode] || this.reader.scaleMode}`;
    const bgBtn = this.overlay.querySelector('#btn-reader-bg');
    if (bgBtn) bgBtn.textContent = `背景: ${READER_BG_LABELS[this.store.getSetting('readTheme', 'black')] || '黑色'}`;
  }

  _closeReaderSettingsPanel() {
    this.overlay?.querySelector('#reader-settings-panel')?.remove();
  }

  _toggleReaderSettingsPanel() {
    if (this.overlay?.querySelector('#reader-settings-panel')) {
      this._closeReaderSettingsPanel();
      return;
    }
    this._openReaderSettingsPanel();
  }

  /** nhentai-style quick reader settings sheet: page fit / direction+layout / preload / background. */
  _openReaderSettingsPanel() {
    if (!this.overlay || !this.reader) return;
    this._closeReaderSettingsPanel();
    const preload = Number(this.store.getSetting('preloadPages', 3)) || 0;
    const theme = this.store.getSetting('readTheme', 'black');
    const panel = document.createElement('div');
    panel.id = 'reader-settings-panel';
    panel.className = 'eh-reader-settings-panel';
    const chip = (attr, value, label, active) =>
      `<button type="button" class="eh-rs-chip ${active ? 'active' : ''}" ${attr}="${value}">${label}</button>`;
    panel.innerHTML = `
      <div class="eh-rs-head">
        <strong>阅读设置</strong>
        <button type="button" class="eh-rs-close" id="btn-rs-close" aria-label="关闭">✕</button>
      </div>
      <div class="eh-rs-group">
        <div class="eh-rs-label">页面适配 (Page Fit)</div>
        <div class="eh-rs-row">
          ${Object.entries(READER_SCALE_LABELS)
            .map(([id, label]) => chip('data-rs-scale', id, label, this.reader.scaleMode === id))
            .join('')}
        </div>
      </div>
      <div class="eh-rs-group">
        <div class="eh-rs-label">阅读方向 / 布局 (Layout)</div>
        <div class="eh-rs-row">
          ${Object.entries(READER_MODE_LABELS)
            .map(([id, label]) => chip('data-rs-mode', id, label, this.reader.readingMode === id))
            .join('')}
        </div>
      </div>
      <div class="eh-rs-group">
        <div class="eh-rs-label">预加载页数 (Preload)</div>
        <div class="eh-rs-row">
          ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
            .map((n) => chip('data-rs-preload', String(n), n === 0 ? '关闭' : `${n} 页`, preload === n))
            .join('')}
        </div>
      </div>
      <div class="eh-rs-group">
        <div class="eh-rs-label">阅读背景</div>
        <div class="eh-rs-row">
          ${Object.entries(READER_BG_LABELS)
            .map(([id, label]) => chip('data-rs-theme', id, label, theme === id))
            .join('')}
        </div>
      </div>
    `;
    panel.addEventListener('click', (e) => e.stopPropagation());
    this.overlay.appendChild(panel);
    panel.querySelector('#btn-rs-close')?.addEventListener('click', () => this._closeReaderSettingsPanel());
    panel.querySelectorAll('[data-rs-scale]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = btn.dataset.rsScale;
        if (!this.reader) return;
        this.reader.setScaleMode(id);
        this.store.setSetting('scaleMode', id);
        this._refreshReaderHudLabels();
        this._renderCurrentView({ notifyPageChange: false });
        this._openReaderSettingsPanel();
      })
    );
    panel.querySelectorAll('[data-rs-mode]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = btn.dataset.rsMode;
        if (!this.reader) return;
        this.store.setSetting('readingMode', id);
        this.reader.setReadingMode(id);
        this._renderShell();
        this.reader.hudVisible = true;
        this._syncHud();
        this._renderCurrentView({ notifyPageChange: false });
        this._openReaderSettingsPanel();
      })
    );
    panel.querySelectorAll('[data-rs-preload]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (!this.reader) return;
        const n = Math.max(0, Math.min(10, parseInt(btn.dataset.rsPreload, 10) || 0));
        this.store.setSetting('preloadPages', n);
        this.reader.preloadCount = n;
        this._preloadImages(this.reader.getPreloadIndices());
        this._openReaderSettingsPanel();
      })
    );
    panel.querySelectorAll('[data-rs-theme]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = btn.dataset.rsTheme;
        this.store.setSetting('readTheme', id);
        this._applyReaderPreferences();
        this._refreshReaderHudLabels();
        this._openReaderSettingsPanel();
      })
    );
  }

  _applyZoom() {
    const wrap = this.overlay?.querySelector('.eh-reader-page-wrap');
    const startPos = this.store.getSetting('startPosition', 'center');
    const stage = this.overlay?.querySelector('#reader-stage');
    if (this.reader && stage) {
      const rect = stage.getBoundingClientRect();
      this.reader.clampPan(this.reader.panX, this.reader.panY, rect.width, rect.height, startPos);
      stage.classList.toggle('eh-reader-pannable', this.reader.canPan());
    }
    if (wrap) {
      wrap.style.transform = `translate(${this.reader.panX}px, ${this.reader.panY}px) scale(${this.reader.zoom})`;
      const originMap = {
        center: 'center center',
        'top-left': 'left top',
        'top-right': 'right top',
        'bottom-left': 'left bottom',
        'bottom-right': 'right bottom',
      };
      wrap.style.transformOrigin = originMap[startPos] || 'center center';
    }
    const btn = this.overlay?.querySelector('#btn-reader-zoom');
    if (btn) btn.textContent = `倍率: ${this.reader.zoom.toFixed(1)}x`;
  }

  _formatDuration(ms) {
    const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  _statusText() {
    if (!this.reader) return '';
    const parts = [];
    if (this.store.getSetting('galleryShowProgress', true)) {
      parts.push(`${this.reader.currentPage + 1} / ${this.reader.totalPages}`);
    }
    if (this.store.getSetting('galleryShowClock', true)) {
      const d = new Date();
      parts.push(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    }
    if (this.store.getSetting('galleryShowBattery', true) && this._batteryLevel !== null && this._batteryLevel !== undefined) {
      parts.push(`${Math.round(this._batteryLevel * 100)}%`);
    }
    if (this.store.getSetting('galleryShowPageInterval', false)) {
      parts.push(`本页 ${this._formatDuration(Date.now() - this._pageEnteredAt)}`);
    }
    if (this.store.getSetting('autoTurnInterval', 0) > 0 && this._autoTurnTimer) {
      parts.push('自动翻页中');
    }
    return parts.join(' · ') || `${this.reader.currentPage + 1} / ${this.reader.totalPages}`;
  }

  _refreshStatusBar() {
    const el = this.overlay?.querySelector('#reader-status-bar');
    if (el && this.reader) el.textContent = this._statusText();
  }

  _startStatusTicker() {
    if (this._statusTimer || typeof setInterval !== 'function') return;
    this._statusTimer = setInterval(() => {
      if (!this.reader || !this._isOpen) return;
      this._refreshStatusBar();
    }, 1000);
  }

  _syncAutoTurnButton() {
    const btn = this.overlay?.querySelector('#btn-reader-auto');
    if (btn) btn.textContent = this._autoTurnTimer ? '自动翻页: 开' : '自动翻页: 关';
  }

  _stopAutoTurn() {
    if (this._autoTurnTimer) {
      clearInterval(this._autoTurnTimer);
      this._autoTurnTimer = null;
    }
    this._syncAutoTurnButton();
  }

  _startAutoTurn() {
    if (this._autoTurnTimer || typeof setInterval !== 'function') return;
    const sec = Math.max(1, Math.min(600, Number(this.store.getSetting('autoTurnInterval', 0)) || 5));
    this._autoTurnTimer = setInterval(() => {
      if (!this.reader) {
        this._stopAutoTurn();
        return;
      }
      if (this.reader.currentPage >= this.reader.totalPages - 1) {
        this._stopAutoTurn();
        if (this._maybeOpenNextGallery()) return;
        showSnackbar('已到最后一页，自动翻页停止');
        return;
      }
      this.reader.nextPage();
      this._renderCurrentView();
    }, sec * 1000);
    this._syncAutoTurnButton();
  }

  /**
   * Resolves the image URL for a page.
   * Order:
   *  1. offline download manifest (cached by the Service Worker, works with zero network)
   *  2. in-memory page cache
   *  3. showpage API when a showKey is already known (fast JSON path, like EhViewer)
   *  4. HTML page `/s/<pToken>/<gid>-<n>` (pToken resolved through PreviewCache for pages > 20)
   *  5. showpage API fallback if the HTML page failed
   */
  async _resolvePage(index, { forceNl = false, ignoreOffline = false } = {}) {
    if (!forceNl && !ignoreOffline && this.offlineImages && this.offlineImages[index]) {
      return {
        imageUrl: this.offlineImages[index],
        originImageUrl: this.offlineImages[index],
        skipHathKey: null,
        showKey: null,
        fromOfflineCache: true,
      };
    }
    if (!forceNl && this.pageCache.has(index)) {
      return this.pageCache.get(index);
    }

    const pv = this.previewCache ? await this.previewCache.ensurePreview(index) : this.gallery.previews?.[index];
    const pageUrl = pv?.pageUrl || null;
    if (!pageUrl) {
      throw new EhException(`无法解析第 ${index + 1} 页的页面地址 (pToken)`, 'PTOKEN_FAILED');
    }
    const pToken = extractPTokenFromPageUrl(pageUrl);
    const prevSkip = forceNl ? this.pageCache.get(index)?.skipHathKey || null : null;

    if (!forceNl && this.showKey && pToken) {
      try {
        const apiData = await this.engine.getGalleryPageApi(this.gallery.gid, index, pToken, this.showKey, null);
        this.pageCache.set(index, apiData);
        return apiData;
      } catch (_) {
        // showKey expired or API refused — fall through to the HTML page
      }
    }

    try {
      const data = await this.engine.getGalleryPage(pageUrl, prevSkip);
      if (data.showKey) this.showKey = data.showKey;
      this.pageCache.set(index, data);
      return data;
    } catch (err) {
      if (this.showKey && pToken) {
        try {
          const apiData = await this.engine.getGalleryPageApi(this.gallery.gid, index, pToken, this.showKey, prevSkip);
          this.pageCache.set(index, apiData);
          return apiData;
        } catch (_) {
          // keep the original HTML error
        }
      }
      throw err;
    }
  }

  async _reloadCurrentPage() {
    if (!this.reader) return;
    showSnackbar('正在切换 H@H 节点重新加载当前页...');
    await this._resolvePage(this.reader.currentPage, { forceNl: true }).catch(() => {});
    if (this.reader.readingMode === READING_MODE.WEBTOON && this._webtoonHolders) {
      const holder = this._webtoonHolders[this.reader.currentPage];
      const img = holder?.querySelector('img');
      if (img) {
        delete img.dataset.loaded;
        delete img.dataset.loading;
        this._loadWebtoonPage(this.reader.currentPage);
      }
      return;
    }
    await this._renderCurrentView({ notifyPageChange: false });
  }

  _updatePageIndicators() {
    if (!this.overlay || !this.reader) return;
    const label = `${this.reader.currentPage + 1} / ${this.reader.totalPages}`;
    const statusEl = this.overlay.querySelector('#reader-status-bar');
    const pageNumEl = this.overlay.querySelector('#reader-page-num');
    const pageInput = this.overlay.querySelector('#reader-page-input');
    const pageTotal = this.overlay.querySelector('#reader-page-total');
    const slider = this.overlay.querySelector('#reader-slider');
    if (pageNumEl) pageNumEl.textContent = label;
    if (pageInput && document.activeElement !== pageInput) pageInput.value = String(this.reader.currentPage + 1);
    if (pageTotal) pageTotal.textContent = `/ ${this.reader.totalPages}`;
    if (slider) slider.value = String(this.reader.currentPage);
    if (this._lastIndicatorPage !== this.reader.currentPage) {
      this._lastIndicatorPage = this.reader.currentPage;
      this._pageEnteredAt = Date.now();
    }
    if (statusEl) statusEl.textContent = this._statusText();
  }

  async _loadImageInto(img, idx) {
    try {
      const d = await this._resolvePage(idx);
      if (d.fromOfflineCache) {
        img.addEventListener('error', () => this._retryPageImageFromNetwork(img, idx), { once: true });
      }
      img.src = d.imageUrl;
    } catch (err) {
      showSnackbar(`第 ${idx + 1} 页加载失败：${err.message}`);
      img.alt = `第 ${idx + 1} 页加载失败`;
    }
  }

  /** Offline cache entry missing (e.g. cache cleared) — retry the page over the network. */
  async _retryPageImageFromNetwork(img, idx) {
    try {
      this.pageCache.delete(idx);
      const d = await this._resolvePage(idx, { ignoreOffline: true });
      if (d && d.imageUrl) img.src = d.imageUrl;
    } catch (_) {
      // stay on the broken image while offline
    }
  }

  _preloadImages(indices) {
    if (typeof Image === 'undefined') return;
    if (!this._preloadedPages) this._preloadedPages = new Set();
    for (const idx of indices) {
      const page = Number(idx);
      if (!Number.isFinite(page) || page < 0 || page >= (this.reader?.totalPages ?? Infinity)) continue;
      if (this._preloadedPages.has(page)) continue;
      this._preloadedPages.add(page);
      this._resolvePage(page)
        .then((d) => {
          if (!d || !d.imageUrl) {
            this._preloadedPages.delete(page);
            return;
          }
          // Warm the browser cache with a detached Image (even when page metadata was already resolved)
          const pre = new Image();
          pre.decoding = 'async';
          pre.src = d.imageUrl;
        })
        .catch(() => {
          this._preloadedPages.delete(page);
        });
    }
  }

  _teardownWebtoon() {
    if (this._webtoonLazy) {
      this._webtoonLazy.disconnect();
      this._webtoonLazy = null;
    }
    if (this._webtoonStage && this._webtoonScrollHandler) {
      this._webtoonStage.removeEventListener('scroll', this._webtoonScrollHandler);
    }
    this._webtoonScrollHandler = null;
    this._webtoonStage = null;
    this._webtoonHolders = null;
    this._webtoonShownPage = -1;
    this._webtoonIgnoreScrollUntil = 0;
    if (this._webtoonRaf) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._webtoonRaf);
      else clearTimeout(this._webtoonRaf);
    }
    this._webtoonRaf = 0;
  }

  _renderWebtoon(stage) {
    stage.classList.add('webtoon');

    if (this._webtoonStage !== stage) {
      this._teardownWebtoon();
      this._webtoonStage = stage;
      this._webtoonShownPage = -1;
      stage.innerHTML = '';
      const holders = [];
      for (let i = 0; i < this.reader.totalPages; i++) {
        const holder = document.createElement('div');
        holder.className = 'eh-webtoon-page';
        holder.dataset.pageIndex = String(i);
        holder.style.minHeight = '60vh';
        const img = document.createElement('img');
        img.className = 'eh-reader-img';
        img.alt = `Page ${i + 1}`;
        img.loading = 'lazy';
        img.dataset.pageIndex = String(i);
        holder.appendChild(img);
        stage.appendChild(holder);
        holders.push(holder);
      }
      this._webtoonHolders = holders;

      if (typeof IntersectionObserver !== 'undefined') {
        this._webtoonLazy = new IntersectionObserver(
          (entries, observer) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              observer.unobserve(entry.target);
              this._loadWebtoonPage(Number(entry.target.dataset.pageIndex));
            }
          },
          { root: stage, rootMargin: '1500px 0px' }
        );
        holders.forEach((h) => this._webtoonLazy.observe(h));
      } else {
        holders.forEach((_, i) => this._loadWebtoonPage(i));
      }

      this._webtoonScrollHandler = () => this._onWebtoonScroll(stage);
      stage.addEventListener('scroll', this._webtoonScrollHandler, { passive: true });
    }

    // Keep the viewport on the current page (only move when the page changed externally)
    if (this._webtoonShownPage !== this.reader.currentPage) {
      const target = this._webtoonHolders?.[this.reader.currentPage];
      if (target) {
        this._webtoonShownPage = this.reader.currentPage;
        this._webtoonIgnoreScrollUntil = this._now() + 300;
        stage.scrollTop = target.offsetTop;
      }
      this._loadWebtoonPage(this.reader.currentPage);
      if (this.reader.currentPage + 1 < this.reader.totalPages) {
        this._loadWebtoonPage(this.reader.currentPage + 1);
      }
    }
    // Preload the next X pages (preload_image / 预加载后面 x 张) in webtoon mode as well
    this._preloadImages(this.reader.getPreloadIndices());
  }

  _loadWebtoonPage(index) {
    const holder = this._webtoonHolders?.[index];
    if (!holder) return;
    const img = holder.querySelector('img');
    if (!img || img.dataset.loaded === '1' || img.dataset.loading === '1') return;
    img.dataset.loading = '1';
    this._resolvePage(index)
      .then((d) => {
        delete img.dataset.loading;
        img.dataset.loaded = '1';
        holder.classList.remove('eh-webtoon-error');
        img.addEventListener('load', () => {
          holder.style.minHeight = '';
        }, { once: true });
        // Already-complete cached image may not fire load after src assignment
        if (d.fromOfflineCache) {
          img.addEventListener('error', () => this._retryPageImageFromNetwork(img, index), { once: true });
        }
        img.src = d.imageUrl;
      })
      .catch((err) => {
        delete img.dataset.loading;
        holder.style.minHeight = '';
        holder.classList.add('eh-webtoon-error');
        img.alt = `第 ${index + 1} 页加载失败：${err.message}`;
      });
  }

  _computeWebtoonPage(stage) {
    const holders = this._webtoonHolders || [];
    if (!holders.length) return this.reader.currentPage;
    const anchor = stage.scrollTop + Math.max(1, stage.clientHeight) * 0.35;
    let page = 0;
    for (let i = 0; i < holders.length; i++) {
      if (holders[i].offsetTop <= anchor) page = i;
      else break;
    }
    return Math.max(0, Math.min(this.reader.totalPages - 1, page));
  }

  _onWebtoonScroll(stage) {
    if (!this.reader || this.reader.readingMode !== READING_MODE.WEBTOON) return;
    if (this._now() < this._webtoonIgnoreScrollUntil) return;
    if (this._webtoonRaf) return;
    const run = () => {
      this._webtoonRaf = 0;
      if (!this.reader || this.reader.readingMode !== READING_MODE.WEBTOON) return;
      const page = this._computeWebtoonPage(stage);
      if (page === this.reader.currentPage) return;
      this.reader.currentPage = page;
      this._webtoonShownPage = page;
      this._updatePageIndicators();
      this.store.saveReadingProgress(this.gallery.gid, page, this.reader.totalPages);
      if (typeof this.onPageChange === 'function') {
        this.onPageChange(this.gallery, page);
      }
      this._preloadImages(this.reader.getPreloadIndices());
    };
    if (typeof requestAnimationFrame === 'function') this._webtoonRaf = requestAnimationFrame(run);
    else this._webtoonRaf = setTimeout(run, 80);
  }

  async _renderCurrentView({ notifyPageChange = true } = {}) {
    if (!this.reader || !this.gallery) return;

    this.store.saveReadingProgress(this.gallery.gid, this.reader.currentPage, this.reader.totalPages);
    if (notifyPageChange && typeof this.onPageChange === 'function') {
      this.onPageChange(this.gallery, this.reader.currentPage);
    }

    if (!this.overlay) return;
    const stage = this.overlay.querySelector('#reader-stage');
    if (!stage) return;

    this._updatePageIndicators();

    if (this.reader.readingMode === READING_MODE.WEBTOON) {
      this._renderWebtoon(stage);
      return;
    }

    this._teardownWebtoon();
    stage.classList.remove('webtoon');
    const visible = this.reader.getVisiblePages();
    stage.innerHTML = '<div class="eh-reader-page-wrap"></div>';
    const wrap = stage.querySelector('.eh-reader-page-wrap');
    const startPos = ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(
      this.store.getSetting('startPosition', 'center')
    )
      ? this.store.getSetting('startPosition', 'center')
      : 'center';
    wrap.classList.add(`eh-start-${startPos}`);

    for (const idx of visible) {
      const img = document.createElement('img');
      img.className = `eh-reader-img ${this.reader.scaleMode}`;
      img.alt = `Page ${idx + 1}`;
      wrap.appendChild(img);
      await this._loadImageInto(img, idx);
    }
    this._applyZoom();

    // Background preload ahead (resolves URLs through PreviewCache + warms the browser cache)
    this._preloadImages(this.reader.getPreloadIndices());
  }
}