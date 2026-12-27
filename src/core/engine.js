/* EhEngine: Network client对接 Hana-ame/EhViewer 真实后端 (ex.4545810.xyz / ex.moonchan.xyz) */

import { SITE_EX } from './constants.js';
import {
  EhException,
  FavoritesParser,
  GalleryDetailParser,
  GalleryListParser,
  GalleryNotAvailableParser,
  GalleryPageApiParser,
  GalleryPageParser,
  ParseException,
  RateGalleryParser,
} from './parsers.js';
import { EhUrl } from './url-builder.js';
import { MOCK_GALLERIES, getMockGalleryDetail, getMockPageImage } from './mock-data.js';
import { applyTagFilters } from './tag-rules.js';

export function classifyBackendError(status, body, originalError, isExHentai = false) {
  const text = String(body || '');
  if (!text) {
    if (isExHentai) throw new EhException('Sad Panda\n(without panda)', 'SAD_PANDA');
    throw new EhException('IP banned or empty response', 'IP_BANNED');
  }
  if (text.includes('Backend fetch failed')) {
    throw new EhException('Error 503\nBackend fetch failed', 'BACKEND_503');
  }
  if (text.includes('Gallery Not Available - ')) {
    const err = GalleryNotAvailableParser.parse(text);
    if (err) throw new EhException(err, 'GALLERY_NOT_AVAILABLE');
  }
  if (status >= 400) {
    throw new EhException(`HTTP Status ${status}`, `HTTP_${status}`);
  }
  if (originalError instanceof ParseException) {
    if (!text.includes('<')) {
      throw new EhException(text.trim(), 'EH_TEXT_ERROR');
    }
    throw originalError;
  }
  throw originalError || new EhException('Unknown network error');
}

export class EhEngine {
  constructor({
    store,
    filter,
    fetchImpl = (...args) => globalThis.fetch(...args),
  }) {
    this.store = store;
    this.filter = filter;
    this.fetchImpl = fetchImpl;
    this.ehUrl = new EhUrl(
      () => this.store.getActiveEndpoint(),
      () => this.store.getSetting('gallerySite', 0)
    );
  }

  get isMockMode() {
    return Boolean(this.store.getSetting('mockMode', false));
  }

  get isExHentai() {
    return this.store.getSetting('gallerySite', 0) === SITE_EX;
  }

  buildProxiedRequestUrl(targetUrl) {
    const corsProxy = (this.store.getSetting('corsProxyPrefix', '') || '').trim();
    if (!corsProxy) return targetUrl;
    if (corsProxy.includes('{url}')) {
      return corsProxy.replace('{url}', encodeURIComponent(targetUrl));
    }
    return `${corsProxy}${targetUrl}`;
  }

  async requestText(url, options = {}) {
    const finalUrl = this.buildProxiedRequestUrl(url);
    const headers = {
      Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      ...(options.headers || {}),
    };
    const cookies = this.store.getCookieHeader();
    if (cookies && this.store.getSetting('sendCookieHeader', false)) {
      headers['X-Eh-Cookie'] = cookies;
    }

    let res;
    try {
      res = await this.fetchImpl(finalUrl, {
        method: options.method || 'GET',
        body: options.body,
        headers,
        credentials: this.store.getSetting('corsProxyPrefix', '') ? 'omit' : 'include',
      });
    } catch (err) {
      // Explicit error on network / CORS failure — NEVER silently fall back to fake/mock data
      throw new EhException(
        `网络或浏览器 CORS 拦截，无法请求 ${url}（${err && err.message ? err.message : 'Failed to fetch'}）。请在「设置」中切换备用端点 (ex.moonchan.xyz) 或配置 CORS 代理前缀。`,
        'NETWORK_OR_CORS_ERROR'
      );
    }

    const body = await res.text();
    return { status: res.status, ok: res.ok, body };
  }

  async executeAndParse(url, parserFn, options = {}) {
    const { status, body } = await this.requestText(url, options);
    try {
      return parserFn(body);
    } catch (err) {
      classifyBackendError(status, body, err, this.isExHentai);
    }
  }

  async getPopularList({ applyFilter = true } = {}) {
    const url = this.ehUrl.popularUrl;
    if (this.isMockMode) {
      let list = [...MOCK_GALLERIES]
        .sort((a, b) => (b.favoriteCount || 0) - (a.favoriteCount || 0))
        .map((g, idx) => ({ ...g, popularRank: idx + 1 }));
      if (applyFilter && this.filter) list = this.filter.apply(list);
      list = applyTagFilters(list, this.store?.getSetting?.('tagFilterRules', []) || []);
      return { prev: null, next: null, isPopular: true, galleryInfoList: list };
    }

    const result = await this.executeAndParse(url, (body) =>
      GalleryListParser.parsePopular(body, this.ehUrl.host)
    );
    if (applyFilter && this.filter) {
      result.galleryInfoList = this.filter.apply(result.galleryInfoList);
    }
    result.galleryInfoList = applyTagFilters(result.galleryInfoList, this.store?.getSetting?.('tagFilterRules', []) || []);
    return result;
  }

  async getGalleryList(url, { applyFilter = true } = {}) {
    if (new URL(url).pathname === '/popular') {
      return this.getPopularList({ applyFilter });
    }

    if (this.isMockMode) {
      let list = MOCK_GALLERIES.map((g) => ({ ...g }));
      const parsedUrl = new URL(url);
      const q = (parsedUrl.searchParams.get('f_search') || '').toLowerCase();
      const catsParam = parsedUrl.searchParams.get('f_cats');
      if (catsParam !== null) {
        const excluded = parseInt(catsParam, 10) || 0;
        list = list.filter((g) => (g.category & excluded) === 0);
      }
      if (q) {
        list = list.filter(
          (g) =>
            g.title.toLowerCase().includes(q) ||
            (g.titleJpn || '').toLowerCase().includes(q) ||
            g.uploader.toLowerCase().includes(q) ||
            (g.simpleTags || []).some((t) => t.toLowerCase().includes(q))
        );
      }
      if (parsedUrl.pathname.startsWith('/uploader/')) {
        const u = decodeURIComponent(parsedUrl.pathname.replace('/uploader/', '')).toLowerCase();
        list = list.filter((g) => g.uploader.toLowerCase() === u);
      }
      if (parsedUrl.pathname.startsWith('/tag/')) {
        const tag = decodeURIComponent(parsedUrl.pathname.replace('/tag/', '')).toLowerCase();
        list = list.filter((g) => (g.simpleTags || []).some((t) => t.toLowerCase().includes(tag)));
      }
      if (applyFilter && this.filter) {
        list = this.filter.apply(list);
      }
      list = applyTagFilters(list, this.store?.getSetting?.('tagFilterRules', []) || []);
      return { prev: null, next: null, galleryInfoList: list };
    }

    const result = await this.executeAndParse(url, (body) =>
      GalleryListParser.parse(body, this.ehUrl.host)
    );
    if (applyFilter && this.filter) {
      result.galleryInfoList = this.filter.apply(result.galleryInfoList);
    }
    result.galleryInfoList = applyTagFilters(result.galleryInfoList, this.store?.getSetting?.('tagFilterRules', []) || []);
    return result;
  }

  async getGalleryDetail(gid, token, pageIndex = 0, allComment = false) {
    if (this.isMockMode) {
      return getMockGalleryDetail(gid);
    }
    const url = this.ehUrl.getGalleryDetailUrl(gid, token, pageIndex, allComment);
    return this.executeAndParse(url, (body) => GalleryDetailParser.parse(body, this.ehUrl.host));
  }

  async getGalleryPage(pageUrl, skipHathKey = null) {
    if (this.isMockMode) {
      const m = /\/(\d+)-(\d+)$/.exec(pageUrl);
      const gid = m ? Number(m[1]) : MOCK_GALLERIES[0].gid;
      const idx = m ? Math.max(0, Number(m[2]) - 1) : 0;
      return {
        imageUrl: getMockPageImage(gid, idx),
        skipHathKey: `mock_nl_${idx}`,
        originImageUrl: getMockPageImage(gid, idx),
        showKey: 'mockshowkey01',
      };
    }
    const u = new URL(pageUrl);
    if (skipHathKey) u.searchParams.set('nl', skipHathKey);
    return this.executeAndParse(u.toString(), (body) => GalleryPageParser.parse(body));
  }

  async getGalleryPageApi(gid, index, pToken, showKey, skipHathKey = null) {
    if (this.isMockMode) {
      return {
        imageUrl: getMockPageImage(gid, index),
        skipHathKey: `mock_nl_api_${index}`,
        originImageUrl: getMockPageImage(gid, index),
      };
    }
    const payload = {
      method: 'showpage',
      gid,
      page: index + 1,
      imgkey: pToken,
      showkey: showKey,
    };
    if (skipHathKey) payload.nl = skipHathKey;
    return this.executeAndParse(
      this.ehUrl.apiUrl,
      (body) => GalleryPageApiParser.parse(body),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
      }
    );
  }

  async rateGallery(apiUid, apiKey, gid, token, rating) {
    if (this.isMockMode) {
      return { rating: Number(rating), ratingCount: 143 };
    }
    const payload = {
      method: 'rategallery',
      apiuid: apiUid,
      apikey: apiKey,
      gid,
      token,
      rating: Math.ceil(rating * 2),
    };
    return this.executeAndParse(
      this.ehUrl.apiUrl,
      (body) => RateGalleryParser.parse(body),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
      }
    );
  }

  async commentGallery(gid, token, commentText) {
    if (this.isMockMode) {
      return [
        {
          id: Date.now(),
          user: this.store.getSetting('displayName', '游客'),
          posted: new Date().toISOString().slice(0, 16).replace('T', ' '),
          score: 0,
          isUploader: false,
          comment: commentText,
        },
      ];
    }
    const url = this.ehUrl.getGalleryDetailUrl(gid, token);
    const body = new URLSearchParams({ commenttext_new: commentText }).toString();
    return this.executeAndParse(
      url,
      (html) => GalleryDetailParser.parseComments(html),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      }
    );
  }

  async getFavorites(url) {
    if (this.isMockMode) {
      const local = this.store.getLocalFavorites();
      return {
        catArray: [],
        countArray: [],
        prev: null,
        next: null,
        galleryInfoList: local,
      };
    }
    return this.executeAndParse(url, (body) => FavoritesParser.parse(body, this.ehUrl.host));
  }

  async addFavorites(gid, token, dstCat, note = '') {
    if (dstCat < -1 || dstCat > 9) throw new EhException(`Invalid dstCat: ${dstCat}`);
    if (this.isMockMode) return true;
    const url = this.ehUrl.getAddFavoritesUrl(gid, token);
    const body = new URLSearchParams({
      favcat: dstCat === -1 ? 'favdel' : String(dstCat),
      favnote: String(note || '').slice(0, 250),
      submit: 'Apply Changes',
      update: '1',
    }).toString();
    await this.requestText(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    return true;
  }

  resolveThumbCandidates(rawUrl) {
    // 不使用任何第三方图片代理：缩略图只走原始直连地址。
    return rawUrl ? [rawUrl] : [];
  }
}
