/* EhUrl, ListUrlBuilder, FavListUrlBuilder ported from Hana-ame/EhViewer */

import {
  ADVANCE_SEARCH,
  CATEGORY,
  DEFAULT_PROXY_ENDPOINT,
  LIST_MODE,
  SITE_E,
} from './constants.js';

const PATTERN_ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PATTERN_RELATIVE_OFFSET = /^\d+[dwmy]$/i;

/**
 * Formats a calendar date (YYYY-MM-DD) or EhViewer relative offset (e.g. 7d, 2w, 1m, 1y)
 * into a valid EhViewer `seek` query parameter value.
 */
export function formatJumpSeekValue({ date = '', offset = '' } = {}) {
  const cleanOffset = String(offset || '').trim().toLowerCase();
  if (PATTERN_RELATIVE_OFFSET.test(cleanOffset)) {
    return cleanOffset;
  }
  const cleanDate = String(date || '').trim();
  if (PATTERN_ISO_DATE.test(cleanDate)) {
    return cleanDate;
  }
  return null;
}

export class EhUrl {
  constructor(getEndpoint = () => DEFAULT_PROXY_ENDPOINT, getSite = () => SITE_E) {
    this._getEndpoint = getEndpoint;
    this._getSite = getSite;
  }

  get domain() {
    return this._getEndpoint() || DEFAULT_PROXY_ENDPOINT;
  }

  get site() {
    return this._getSite();
  }

  get host() {
    return `https://${this.domain}/`;
  }

  get apiUrl() {
    return `https://${this.domain}/api.php`;
  }

  get favoritesUrl() {
    return `${this.host}favorites.php`;
  }

  get popularUrl() {
    return `${this.host}popular`;
  }

  get watchedUrl() {
    return `${this.host}watched`;
  }

  get imageSearchUrl() {
    return `https://${this.domain}/upload/image_lookup.php`;
  }

  get myTagsUrl() {
    return `${this.host}mytags`;
  }

  get uConfigUrl() {
    return `${this.host}uconfig.php`;
  }

  get homeUrl() {
    return `${this.host}home.php`;
  }

  get referer() {
    return `https://${this.domain}`;
  }

  get origin() {
    return `https://${this.domain}`;
  }

  getGalleryDetailUrl(gid, token, index = 0, allComment = false, sha1 = false) {
    const u = new URL(`${this.host}g/${gid}/${token}/`);
    if (index > 0) u.searchParams.set('p', String(index));
    if (allComment) u.searchParams.set('hc', '1');
    if (sha1) u.searchParams.set('datatags', '1');
    return u.toString();
  }

  getGalleryMultiPageViewerUrl(gid, token, sha1 = false) {
    const u = new URL(`${this.host}mpv/${gid}/${token}/`);
    if (sha1) u.searchParams.set('datatags', '1');
    return u.toString();
  }

  getPageUrl(gid, index, pToken) {
    return `${this.host}s/${pToken}/${gid}-${index + 1}`;
  }

  getAddFavoritesUrl(gid, token) {
    return `${this.host}gallerypopups.php?gid=${gid}&t=${token}&act=addfav`;
  }

  getDownloadArchiveUrl(gid, token) {
    return `${this.host}archiver.php?gid=${gid}&token=${token}`;
  }

  static getTagDefinitionUrl(tag) {
    return `https://ehwiki.org/wiki/${encodeURIComponent(String(tag).replace(/\s+/g, '_'))}`;
  }
}

export class ListUrlBuilder {
  constructor(init = {}) {
    this.reset();
    Object.assign(this, init);
  }

  reset() {
    this.mode = LIST_MODE.NORMAL;
    this.prev = null;
    this.next = null;
    this.jumpTo = null;
    this.category = CATEGORY.NONE;
    this.keyword = null;
    this.hash = null;
    this.advanceSearch = -1;
    this.minRating = -1;
    this.pageFrom = -1;
    this.pageTo = -1;
    this.isShowExpunged = false;
    return this;
  }

  setIndex(index, isNext = true) {
    this.next = isNext ? index || null : null;
    this.prev = !isNext ? index || null : null;
    return this;
  }

  setJumpTo(jumpTo) {
    this.jumpTo = jumpTo || null;
    if (jumpTo) {
      this.prev = null;
      this.next = null;
    }
    return this;
  }

  get displayKeyword() {
    if (this.mode === LIST_MODE.UPLOADER && this.keyword) {
      return `uploader:${this.keyword}`;
    }
    return this.keyword || '';
  }

  toQuickSearch(name = '') {
    return {
      id: `qs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name || this.displayKeyword || '快速搜索',
      mode: this.mode,
      category: this.category,
      keyword: this.keyword,
      advanceSearch: this.advanceSearch,
      minRating: this.minRating,
      pageFrom: this.pageFrom,
      pageTo: this.pageTo,
    };
  }

  applyQuickSearch(q) {
    this.reset();
    this.mode = q.mode ?? LIST_MODE.NORMAL;
    this.category = q.category ?? CATEGORY.NONE;
    this.keyword = q.keyword ?? null;
    this.advanceSearch = q.advanceSearch ?? -1;
    this.minRating = q.minRating ?? -1;
    this.pageFrom = q.pageFrom ?? -1;
    this.pageTo = q.pageTo ?? -1;
    return this;
  }

  setQuery(queryString) {
    this.reset();
    if (!queryString) return this;
    const params = new URLSearchParams(queryString.replace(/^\?/, ''));
    let category = 0;
    let hasCat = false;
    let enableAdv = false;
    let advFlags = 0;
    let enableMinRating = false;
    let minRating = -1;
    let enablePage = false;
    let pageFrom = -1;
    let pageTo = -1;

    const flagMap = {
      f_doujinshi: CATEGORY.DOUJINSHI,
      f_manga: CATEGORY.MANGA,
      f_artistcg: CATEGORY.ARTIST_CG,
      f_gamecg: CATEGORY.GAME_CG,
      f_western: CATEGORY.WESTERN,
      'f_non-h': CATEGORY.NON_H,
      f_imageset: CATEGORY.IMAGE_SET,
      f_cosplay: CATEGORY.COSPLAY,
      f_asianporn: CATEGORY.ASIAN_PORN,
      f_misc: CATEGORY.MISC,
    };

    for (const [k, v] of params.entries()) {
      if (k === 'f_cats') {
        const cats = Number.parseInt(v, 10);
        if (!Number.isNaN(cats)) {
          category |= (~cats) & CATEGORY.ALL_CATEGORY;
          hasCat = true;
        }
      } else if (flagMap[k] && v === '1') {
        category |= flagMap[k];
        hasCat = true;
      } else if (k === 'f_search') {
        this.keyword = v;
      } else if (k === 'f_shash') {
        this.hash = v;
      } else if (k === 'prev') {
        this.prev = v;
      } else if (k === 'next') {
        this.next = v;
      } else if (k === 'seek') {
        this.jumpTo = v;
      } else if (k === 'advsearch' && v === '1') {
        enableAdv = true;
      } else if (k === 'f_sh' && v === 'on') {
        advFlags |= ADVANCE_SEARCH.SH;
      } else if (k === 'f_sto' && v === 'on') {
        advFlags |= ADVANCE_SEARCH.STO;
      } else if (k === 'f_sfl' && v === 'on') {
        advFlags |= ADVANCE_SEARCH.SFL;
      } else if (k === 'f_sfu' && v === 'on') {
        advFlags |= ADVANCE_SEARCH.SFU;
      } else if (k === 'f_sft' && v === 'on') {
        advFlags |= ADVANCE_SEARCH.SFT;
      } else if (k === 'f_sr' && v === 'on') {
        enableMinRating = true;
      } else if (k === 'f_srdd') {
        const n = Number.parseInt(v, 10);
        if (!Number.isNaN(n)) minRating = n;
      } else if (k === 'f_sp' && v === 'on') {
        enablePage = true;
      } else if (k === 'f_spf') {
        const n = Number.parseInt(v, 10);
        if (!Number.isNaN(n)) pageFrom = n;
      } else if (k === 'f_spt') {
        const n = Number.parseInt(v, 10);
        if (!Number.isNaN(n)) pageTo = n;
      }
    }

    this.category = hasCat ? category : CATEGORY.NONE;
    if (enableAdv) {
      this.advanceSearch = advFlags;
      this.minRating = enableMinRating ? minRating : -1;
      this.pageFrom = enablePage ? pageFrom : -1;
      this.pageTo = enablePage ? pageTo : -1;
    }
    return this;
  }

  build(ehUrl) {
    const urlHelper = ehUrl || new EhUrl();
    switch (this.mode) {
      case LIST_MODE.NORMAL:
      case LIST_MODE.SUBSCRIPTION: {
        const base = this.mode === LIST_MODE.NORMAL ? urlHelper.host : urlHelper.watchedUrl;
        const u = new URL(base);
        if (this.category !== CATEGORY.NONE) {
          u.searchParams.set('f_cats', String((~this.category) & CATEGORY.ALL_CATEGORY));
        }
        const cleanKeyword = sanitizeSearchKeyword(this.keyword);
        if (cleanKeyword) {
          u.searchParams.set('f_search', cleanKeyword);
        }
        if (this.hash) u.searchParams.set('f_shash', this.hash);
        if (this.jumpTo) u.searchParams.set('seek', this.jumpTo);
        if (this.prev) u.searchParams.set('prev', this.prev);
        if (this.next) u.searchParams.set('next', this.next);
        if (this.advanceSearch !== -1) {
          u.searchParams.set('advsearch', '1');
          if (this.advanceSearch & ADVANCE_SEARCH.SH) u.searchParams.set('f_sh', 'on');
          if (this.advanceSearch & ADVANCE_SEARCH.STO) u.searchParams.set('f_sto', 'on');
          if (this.advanceSearch & ADVANCE_SEARCH.SFL) u.searchParams.set('f_sfl', 'on');
          if (this.advanceSearch & ADVANCE_SEARCH.SFU) u.searchParams.set('f_sfu', 'on');
          if (this.advanceSearch & ADVANCE_SEARCH.SFT) u.searchParams.set('f_sft', 'on');
          if (this.minRating !== -1) {
            u.searchParams.set('f_sr', 'on');
            u.searchParams.set('f_srdd', String(this.minRating));
          }
          if (this.pageFrom !== -1 || this.pageTo !== -1) {
            u.searchParams.set('f_sp', 'on');
            u.searchParams.set('f_spf', this.pageFrom !== -1 ? String(this.pageFrom) : '');
            u.searchParams.set('f_spt', this.pageTo !== -1 ? String(this.pageTo) : '');
          }
        }
        return u.toString();
      }
      case LIST_MODE.UPLOADER: {
        const u = new URL(`${urlHelper.host}uploader/${encodeURIComponent(this.keyword || '')}`);
        if (this.prev) u.searchParams.set('prev', this.prev);
        if (this.next) u.searchParams.set('next', this.next);
        if (this.jumpTo) u.searchParams.set('seek', this.jumpTo);
        return u.toString();
      }
      case LIST_MODE.TAG: {
        const u = new URL(`${urlHelper.host}tag/${encodeURIComponent(this.keyword || '')}`);
        if (this.prev) u.searchParams.set('prev', this.prev);
        if (this.next) u.searchParams.set('next', this.next);
        if (this.jumpTo) u.searchParams.set('seek', this.jumpTo);
        return u.toString();
      }
      case LIST_MODE.WHATS_HOT:
        return urlHelper.popularUrl;
      case LIST_MODE.IMAGE_SEARCH: {
        const u = new URL(urlHelper.host);
        if (this.hash) u.searchParams.set('f_shash', this.hash);
        return u.toString();
      }
      case LIST_MODE.TOPLIST: {
        const u = new URL(`${urlHelper.host}toplist.php`);
        u.searchParams.set('tl', this.keyword || '15');
        if (this.jumpTo) u.searchParams.set('p', this.jumpTo);
        return u.toString();
      }
      default:
        throw new Error(`Unexpected ListUrlBuilder mode: ${this.mode}`);
    }
  }
}

/**
 * SXJ 绿E: strip newline characters from search input before building f_search
 * ("优化搜索文本过滤，直接移除换行符而非替换为空格").
 */
export function sanitizeSearchKeyword(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[\r\n]+/g, '').trim();
}

export class FavListUrlBuilder {
  constructor({ favCat = -2, keyword = null, prev = null, next = null, jumpTo = null } = {}) {
    this.favCat = favCat; // -2 = all, -1 = local, 0..9 = cloud slot
    this.keyword = keyword;
    this.prev = prev;
    this.next = next;
    this.jumpTo = jumpTo;
  }

  build(ehUrl) {
    const urlHelper = ehUrl || new EhUrl();
    const u = new URL(urlHelper.favoritesUrl);
    if (this.favCat >= 0 && this.favCat <= 9) {
      u.searchParams.set('favcat', String(this.favCat));
    }
    const cleanKeyword = sanitizeSearchKeyword(this.keyword);
    if (cleanKeyword) {
      u.searchParams.set('f_search', cleanKeyword);
    }
    if (this.prev) u.searchParams.set('prev', this.prev);
    if (this.next) u.searchParams.set('next', this.next);
    if (this.jumpTo) u.searchParams.set('seek', this.jumpTo);
    return u.toString();
  }
}
