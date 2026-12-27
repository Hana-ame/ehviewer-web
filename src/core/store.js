/* Persistent state store for EhViewer PWA (localStorage + in-memory fallback for Node tests) */

import {
  BACKUP_PROXY_ENDPOINT,
  DEFAULT_PROXY_ENDPOINT,
  READING_MODE,
  SCALE_MODE,
  SITE_E,
} from './constants.js';
import { normalizeEndpoint } from './endpoint.js';

export const STORAGE_KEY = 'ehviewer_pwa_state_v3';
export const DEFAULT_HISTORY_SIZE = 200;

const DEFAULT_SETTINGS = {
  gallerySite: SITE_E,
  proxyEndpointPrimary: DEFAULT_PROXY_ENDPOINT,
  proxyEndpointRemote: BACKUP_PROXY_ENDPOINT,
  preferRemoteEndpoint: false,
  corsProxyPrefix: '',
  mockMode: false, // Default FALSE: connect to real backend (ex.4545810.xyz / ex.moonchan.xyz) on startup
  sendCookieHeader: false,
  theme: 'dark', // 'light' | 'dark' | 'amoled'
  accentColor: 'teal', // Material 3 accent palette id (ACCENT_COLORS, 彩E 主题色)
  viewMode: 'waterfall', // 'list' | 'grid' | 'waterfall'
  thumbnailTags: true, // nhentai-style: show up to 3 tag chips on waterfall/grid cards
  quickDownloadButton: true, // Epix 绿E MOD: quick download button on gallery cards
  quickFavoriteButton: true, // nhentai-style: heart button on gallery cards
  autoOpenNext: false, // Epix 绿E MOD: auto-open the next gallery after the last page
  historySize: DEFAULT_HISTORY_SIZE, // SXJ 绿E: configurable history length (20-1000)
  commentBlacklist: '', // SXJ 绿E: comma/newline separated comment usernames to hide
  downloadSort: 'added', // download list sort mode (DOWNLOAD_SORTS)
  launchPage: 'home', // 'home' | 'subscription' | 'popular'
  listThumbSize: 'medium', // 'small' | 'medium' | 'large' (详情列表模式缩略图大小)
  gridThumbSize: 'medium', // 'small' | 'medium' | 'large' (网格/瀑布流列宽)
  thumbShowTitle: true, // 缩略图模式下显示标题
  showGalleryPages: true, // 列表卡片显示页数
  showGalleryComments: true, // 详情页显示评论
  commentThreshold: -101, // 隐藏分数 <= 阈值的评论；-101 禁用
  previewNum: 60, // 画廊详情页预览图最大数量 (0-200，0 = 不显示预览)
  previewSize: 3, // 画廊详情页预览图大小 (1-10 → 40px × N 单元格宽度)
  showJpnTitle: true,
  tagTranslation: true,
  readingMode: READING_MODE.RTL,
  scaleMode: SCALE_MODE.FIT_SCREEN,
  startPosition: 'center', // 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
  readTheme: 'black', // 'black' | 'white' | 'gray'
  readingFullscreen: false,
  screenRotation: 'default', // 'default' | 'portrait' | 'landscape' | 'sensor'
  preloadPages: 3, // 阅读时预加载后面 x 张图片（0-10，0=关闭）
  keepScreenOn: true,
  galleryShowClock: true,
  galleryShowProgress: true,
  galleryShowBattery: true,
  galleryShowPageInterval: false,
  autoTurnInterval: 0, // 秒；0 = 关闭
  volumePage: false, // EhViewer volume_page: 音量键 / PageUp/PageDown 翻页
  reverseVolumePage: false, // EhViewer reverse_volume_page: 反转音量键翻页方向
  customScreenLightness: false,
  screenLightness: 50, // 0..100
  downloadThread: 3,
  downloadDelay: 1000,
  downloadTimeout: 10, // 秒 (SXJ 绿E 2026/12: 下载超时默认改为 10 秒)
  mobileNetworkWarning: true, // SXJ 绿E: warn before offline downloading on cellular networks
  downloadDragSort: true, // SXJ 绿E: allow drag-sorting the download list
  syncDownloadOnRead: false, // SXJ 绿E: start offline download automatically when opening a gallery in reader
  securityPattern: '', // 图案保护哈希（空 = 未启用；只存 SHA-256，不存原始手势）
  tagHighlights: [], // [{ id, pattern, color, enabled }] 高亮 tag 规则
  tagFilterRules: [], // [{ id, mode: 'include'|'exclude', pattern, enabled }] 筛选 tag 规则
  displayName: '游客模式',
  cookies: {
    ipb_member_id: '',
    ipb_pass_hash: '',
    igneous: '',
  },
};

export function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

export class AppStore {
  constructor(storage = null) {
    this.storage = storage || (typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : createMemoryStorage());
    this.listeners = new Set();
    this.state = this._load();
  }

  _defaultState() {
    return {
      settings: { ...DEFAULT_SETTINGS, cookies: { ...DEFAULT_SETTINGS.cookies } },
      localFavorites: [],
      history: [],
      quickSearches: [
        { id: 'qs_default_zh', name: '中文热门', mode: 0, category: -1, keyword: 'language:chinese', advanceSearch: -1, minRating: -1, pageFrom: -1, pageTo: -1 },
        { id: 'qs_default_fc', name: '全彩画集', mode: 0, category: -1, keyword: 'other:"full color"', advanceSearch: -1, minRating: -1, pageFrom: -1, pageTo: -1 },
      ],
      searchHistory: [],
      filters: [],
      readingProgress: {},
      downloads: [],
    };
  }

  _load() {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return this._defaultState();
      const parsed = JSON.parse(raw);
      const def = this._defaultState();
      return {
        ...def,
        ...parsed,
        settings: {
          ...def.settings,
          ...(parsed.settings || {}),
          cookies: { ...def.settings.cookies, ...((parsed.settings && parsed.settings.cookies) || {}) },
        },
      };
    } catch (_) {
      return this._defaultState();
    }
  }

  _save() {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (_) {
      // Ignore quota error
    }
    for (const fn of this.listeners) fn(this.state);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getSetting(key, fallback = undefined) {
    return key in this.state.settings ? this.state.settings[key] : fallback;
  }

  setSetting(key, value) {
    this.state.settings[key] = value;
    this._save();
  }

  setCookies(cookies) {
    this.state.settings.cookies = { ...this.state.settings.cookies, ...cookies };
    if (cookies.ipb_member_id) {
      this.state.settings.displayName = `UID ${cookies.ipb_member_id}`;
    }
    this._save();
  }

  getCookieHeader() {
    const c = this.state.settings.cookies || {};
    return Object.entries(c)
      .filter(([, v]) => Boolean(v && String(v).trim()))
      .map(([k, v]) => `${k}=${String(v).trim()}`)
      .join('; ');
  }

  getActiveEndpoint() {
    const s = this.state.settings;
    if (s.preferRemoteEndpoint && s.proxyEndpointRemote) {
      return s.proxyEndpointRemote;
    }
    return s.proxyEndpointPrimary || DEFAULT_PROXY_ENDPOINT;
  }

  setPrimaryEndpoint(raw) {
    const normalized = normalizeEndpoint(raw);
    const fallback = this.state.settings.proxyEndpointRemote || DEFAULT_PROXY_ENDPOINT;
    this.state.settings.proxyEndpointPrimary = normalized || fallback;
    this.state.settings.preferRemoteEndpoint = false;
    this._save();
    return this.state.settings.proxyEndpointPrimary;
  }

  getLocalFavorites() {
    return [...this.state.localFavorites];
  }

  isFavorited(gid) {
    return this.state.localFavorites.some((f) => f.gid === Number(gid));
  }

  /** Favorites are local-only: every saved favorite lives in the single local slot (-1). */
  getFavoriteSlot(gid) {
    const item = this.state.localFavorites.find((f) => f.gid === Number(gid));
    return item ? -1 : -2;
  }

  upsertFavorite(galleryInfo, _slot = -1, note = '') {
    const gid = Number(galleryInfo.gid);
    this.state.localFavorites = this.state.localFavorites.filter((f) => f.gid !== gid);
    this.state.localFavorites.unshift({
      ...galleryInfo,
      gid,
      favoriteSlot: -1,
      favoriteNote: note || null,
      favoritedAt: Date.now(),
    });
    this._save();
  }

  removeFavorite(gid) {
    this.state.localFavorites = this.state.localFavorites.filter((f) => f.gid !== Number(gid));
    this._save();
  }

  getHistory() {
    return [...this.state.history];
  }

  addHistory(galleryInfo) {
    const gid = Number(galleryInfo.gid);
    this.state.history = this.state.history.filter((h) => h.gid !== gid);
    this.state.history.unshift({
      gid,
      token: galleryInfo.token,
      title: galleryInfo.title,
      titleJpn: galleryInfo.titleJpn || null,
      category: galleryInfo.category,
      thumb: galleryInfo.thumb,
      uploader: galleryInfo.uploader,
      rating: galleryInfo.rating,
      pages: galleryInfo.pages,
      posted: galleryInfo.posted,
      simpleLanguage: galleryInfo.simpleLanguage || null,
      visitedAt: Date.now(),
    });
    const cap = Math.max(20, Math.min(1000, parseInt(this.state.settings.historySize, 10) || DEFAULT_HISTORY_SIZE));
    if (this.state.history.length > cap) {
      this.state.history.length = cap;
    }
    this._save();
  }

  removeHistory(gid) {
    this.state.history = this.state.history.filter((h) => h.gid !== Number(gid));
    this._save();
  }

  clearHistory() {
    this.state.history = [];
    this._save();
  }

  getQuickSearches() {
    return [...this.state.quickSearches];
  }

  addQuickSearch(qs) {
    this.state.quickSearches.push(qs);
    this._save();
  }

  removeQuickSearch(id) {
    this.state.quickSearches = this.state.quickSearches.filter((q) => q.id !== id);
    this._save();
  }

  addSearchHistory(term) {
    const clean = String(term || '').trim();
    if (!clean) return;
    this.state.searchHistory = [clean, ...this.state.searchHistory.filter((t) => t !== clean)].slice(0, 20);
    this._save();
  }

  getSearchHistory() {
    return [...this.state.searchHistory];
  }

  clearSearchHistory() {
    this.state.searchHistory = [];
    this._save();
  }

  /** Reset every persisted setting/list/history to defaults ("clear site data" for forgotten pattern). */
  resetAll() {
    this.state = this._defaultState();
    try {
      this.storage.removeItem(STORAGE_KEY);
    } catch (_) {
      // ignore
    }
    this._save();
  }

  getFilters() {
    return [...this.state.filters];
  }

  setFilters(rules) {
    this.state.filters = [...rules];
    this._save();
  }

  getReadingProgress(gid) {
    return this.state.readingProgress[String(gid)] || null;
  }

  saveReadingProgress(gid, page, total) {
    this.state.readingProgress[String(gid)] = {
      page: Math.max(0, Number(page) || 0),
      total: Math.max(1, Number(total) || 1),
      updatedAt: Date.now(),
    };
    this._save();
  }

  /** SXJ 绿E "重置阅读进度": forget the saved page for a gallery. */
  clearReadingProgress(gid) {
    const key = String(gid);
    if (key in this.state.readingProgress) {
      delete this.state.readingProgress[key];
      this._save();
      return true;
    }
    return false;
  }

  /** nhentai-style card heart: add to / remove from the default local favorite slot (-1). */
  toggleLocalFavorite(galleryInfo, _slot = -1) {
    if (this.isFavorited(galleryInfo.gid)) {
      this.removeFavorite(galleryInfo.gid);
      return false;
    }
    this.upsertFavorite(galleryInfo, -1);
    return true;
  }

  getDownloads() {
    return [...this.state.downloads];
  }

  upsertDownload(entry) {
    const gid = Number(entry.gid);
    const idx = this.state.downloads.findIndex((d) => d.gid === gid);
    if (idx >= 0) {
      this.state.downloads[idx] = { ...this.state.downloads[idx], ...entry, gid };
    } else {
      this.state.downloads.unshift({ ...entry, gid, createdAt: Date.now() });
    }
    this._save();
  }

  removeDownload(gid) {
    this.state.downloads = this.state.downloads.filter((d) => d.gid !== Number(gid));
    this._save();
  }

  /** SXJ 绿E: drag-sort downloads — persist a manual gid order (unknown gids appended in existing order). */
  reorderDownloads(gidOrder = []) {
    const order = (Array.isArray(gidOrder) ? gidOrder : []).map((g) => Number(g));
    const rank = new Map(order.map((gid, idx) => [gid, idx]));
    const withRank = this.state.downloads.map((d, idx) => ({ d, r: rank.has(d.gid) ? rank.get(d.gid) : order.length + idx }));
    withRank.sort((a, b) => a.r - b.r);
    this.state.downloads = withRank.map((x) => x.d);
    this._save();
    return this.getDownloads();
  }

  exportBackup() {
    return JSON.stringify(this.state, null, 2);
  }

  importBackup(jsonStr) {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== 'object' || !parsed.settings) {
      throw new Error('Invalid backup format');
    }
    const def = this._defaultState();
    this.state = {
      ...def,
      ...parsed,
      settings: { ...def.settings, ...parsed.settings },
    };
    this._save();
    return true;
  }
}
