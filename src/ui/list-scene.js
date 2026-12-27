/* Gallery List, Popular, Toplist, Favorites, History, and Downloads Scenes */

import { BACKUP_PROXY_ENDPOINT, CATEGORY_META, DOWNLOAD_SORTS, EhUtils, LIST_MODE } from '../core/constants.js';
import { formatBytes, purgeOfflineImages } from '../core/offline.js';
import { activeTagFilterRules, isTagFilteredOut } from '../core/tag-rules.js';
import { ListUrlBuilder } from '../core/url-builder.js';
import { computeMasonryColumnCount, estimateCardHeight, WATERFALL_MIN_COL_WIDTH } from '../core/waterfall.js';
import { attachImageWithFallback, createGalleryCard, escapeHtml, showModal, showSnackbar } from './components.js';

export class ListSceneController {
  constructor({
    store,
    engine,
    onOpenDetail,
    onOpenReader,
    onSearchByTag,
    onSearchByUploader,
    onStartDownload,
    onOpenSettings,
    onRefresh = null,
    onPauseDownload = null,
    onResumeDownload = null,
    onDeleteDownload = null,
    onClearDownloads = null,
    onIsDownloadActive = null,
    onGetDownloadSummary = null,
    onRequestPersist = null,
    onCleanRedundancy = null,
  }) {
    this.store = store;
    this.engine = engine;
    this.onOpenDetail = onOpenDetail;
    this.onOpenReader = onOpenReader;
    this.onSearchByTag = onSearchByTag;
    this.onSearchByUploader = onSearchByUploader;
    this.onStartDownload = onStartDownload;
    this.onOpenSettings = onOpenSettings;
    this.onRefresh = onRefresh;
    this.onPauseDownload = onPauseDownload;
    this.onResumeDownload = onResumeDownload;
    this.onDeleteDownload = onDeleteDownload;
    this.onClearDownloads = onClearDownloads;
    this.onIsDownloadActive = onIsDownloadActive;
    this.onGetDownloadSummary = onGetDownloadSummary;
    this.onRequestPersist = onRequestPersist;
    this.onCleanRedundancy = onCleanRedundancy;

    this.currentBuilder = new ListUrlBuilder();
    this.lastResult = null;

    // Infinite-scroll / waterfall state for the current gallery list
    this._listState = null; // { builder, res, loading }
    this._listRoot = null;
    this._cardsHost = null;
    this._cardItems = null;
    this._wfHeights = null;
    this._sentinelObserver = null;
    this._resizeHandler = null;
    this._renderSeq = 0;
    // Round 3: favorites/history search & sort, downloads status filter
    this._historyQuery = '';
    this._favQuery = '';
    this._favSort = 'time';
    this._dlFilter = 'all';
    this._dlCategory = 'all'; // SXJ 绿E: filter downloads by gallery category
    this._dlSearch = ''; // SXJ 绿E: download page search controller
    this._dlDragGid = null;
    this.combinedQueries = null; // SXJ 多标签搜索组合页面
    // Round 6: Epix/SXJ download batch selection + sort; quick fav repaint hook
    this._dlSelectMode = false;
    this._dlSelected = new Set();
    this._repaintCards = null;
  }

  _cleanupList() {
    if (this._sentinelObserver) {
      this._sentinelObserver.disconnect();
      this._sentinelObserver = null;
    }
    if (this._resizeHandler && typeof window !== 'undefined') {
      window.removeEventListener('resize', this._resizeHandler);
    }
    this._resizeHandler = null;
    this._listState = null;
    this._listRoot = null;
    this._cardsHost = null;
    this._cardItems = null;
    this._wfHeights = null;
    this._repaintCards = null;
    // Bumping the sequence invalidates any in-flight list/favorites request so a
    // slow response from a previous scene can never paint over the current one.
    this._renderSeq = (this._renderSeq || 0) + 1;
    return this._renderSeq;
  }

  _bindResize() {
    if (this._resizeHandler || typeof window === 'undefined') return;
    let timer = 0;
    this._resizeHandler = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!this._cardsHost || !this._cardsHost.isConnected) return;
        if (!this._cardItems || !this._cardItems.length) return;
        if (this.store.getSetting('viewMode', 'waterfall') !== 'waterfall') return;
        this._renderCards(this._cardsHost, this._cardItems);
      }, 180);
    };
    window.addEventListener('resize', this._resizeHandler);
  }

  async renderGalleryList(root, builder) {
    const seq = this._cleanupList();
    this.combinedQueries = null;
    this.currentBuilder = builder || new ListUrlBuilder();
    root.innerHTML = '';
    this._renderActiveTagFilterBar(root, () => this.renderGalleryList(root, this.currentBuilder));

    // Popular / Toplist scope switcher hidden in Round 12: current proxy endpoint
    // does not proxy toplist.php, so the whole ranking series is unavailable.

    // Active seek indicator banner if jumped by date/offset
    if (this.currentBuilder.jumpTo) {
      const seekBar = document.createElement('div');
      seekBar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding:6px 10px;background:var(--surface);border-radius:6px;font-size:12px';
      seekBar.innerHTML = `<span>📅 日期跳转 (seek): <strong>${escapeHtml(this.currentBuilder.jumpTo)}</strong></span>`;
      const clearSeek = document.createElement('button');
      clearSeek.className = 'eh-btn eh-btn-text';
      clearSeek.style.padding = '2px 8px';
      clearSeek.textContent = '清除跳转';
      clearSeek.addEventListener('click', () => {
        this.currentBuilder.setJumpTo(null);
        this.renderGalleryList(root, this.currentBuilder);
      });
      seekBar.appendChild(clearSeek);
      root.appendChild(seekBar);
    }

    const loading = document.createElement('div');
    loading.className = 'eh-empty';
    loading.textContent =
      this.currentBuilder.mode === LIST_MODE.WHATS_HOT
        ? `正在请求热门画廊 (${this.engine.ehUrl.popularUrl})...`
        : `正在加载画廊列表 (${this.store.getActiveEndpoint()})...`;
    root.appendChild(loading);

    try {
      const url = this.currentBuilder.build(this.engine.ehUrl);
      const res =
        this.currentBuilder.mode === LIST_MODE.WHATS_HOT
          ? await this.engine.getPopularList()
          : await this.engine.getGalleryList(url);
      if (seq !== this._renderSeq) return; // a newer scene render superseded this request
      this.lastResult = res;
      loading.remove();

      if (!res.galleryInfoList.length) {
        root.insertAdjacentHTML('beforeend', '<div class="eh-empty">未找到符合条件的画廊</div>');
        return;
      }

      // First page + infinite scroll (EhViewer endless list): cards render into a
      // dedicated host so later pages can be appended without repainting.
      this._listRoot = root;
      this._listState = { builder: this.currentBuilder, res, loading: false };
      this._cardsHost = document.createElement('div');
      this._cardsHost.className = 'eh-list-cards-host';
      root.appendChild(this._cardsHost);
      this._cardItems = [...res.galleryInfoList];
      this._renderCards(this._cardsHost, res.galleryInfoList);
      this._renderLoadMore(root);
      this._bindResize();
    } catch (err) {
      if (seq !== this._renderSeq) return;
      loading.innerHTML = `
        <p style="color:var(--accent);font-weight:600">加载失败：${escapeHtml(err.message)}</p>
        <p style="font-size:12px">当前端点：<code>${escapeHtml(this.store.getActiveEndpoint())}</code>。真实请求失败时不会回退假数据。</p>
        <div style="display:flex;justify-content:center;gap:8px;margin-top:12px;flex-wrap:wrap">
          <button id="btn-err-retry" class="eh-btn eh-btn-primary">重试</button>
          <button id="btn-err-switch-backup" class="eh-btn">切换至 ${BACKUP_PROXY_ENDPOINT}</button>
          <button id="btn-err-open-settings" class="eh-btn">打开设置配置 CORS 代理</button>
        </div>
      `;
      loading.querySelector('#btn-err-retry')?.addEventListener('click', () => {
        this.renderGalleryList(root, this.currentBuilder);
      });
      loading.querySelector('#btn-err-switch-backup')?.addEventListener('click', () => {
        this.store.setPrimaryEndpoint(BACKUP_PROXY_ENDPOINT);
        showSnackbar(`已切换端点至 ${BACKUP_PROXY_ENDPOINT}`);
        this.renderGalleryList(root, this.currentBuilder);
      });
      loading.querySelector('#btn-err-open-settings')?.addEventListener('click', () => {
        if (this.onOpenSettings) this.onOpenSettings();
      });
    }
  }

  /** SXJ 绿E 多标签搜索组合页面: search several queries, merge & dedupe by GID into one list. */
  async renderCombinedSearch(root, queries = []) {
    const clean = (Array.isArray(queries) ? queries : []).map((q) => String(q || '').trim()).filter(Boolean);
    const seq = this._cleanupList();
    this.combinedQueries = [...clean];
    this.currentBuilder = new ListUrlBuilder();
    this.lastResult = null;
    root.innerHTML = '';
    this._renderActiveTagFilterBar(root, () => this.renderCombinedSearch(root, clean));

    const header = document.createElement('div');
    header.className = 'eh-combo-search-header';
    header.style.cssText = 'margin:0 0 10px;padding:10px 12px;background:var(--surface);border-radius:8px;border:1px solid var(--divider)';
    header.innerHTML = `
      <div style="font-weight:600;margin-bottom:6px">🔀 多标签搜索组合 (SXJ)</div>
      <div class="eh-sub-tabs eh-combo-chips" style="margin-bottom:6px">
        ${clean.map((q, i) => `<button type="button" class="eh-pill eh-combo-chip" data-idx="${i}" title="单独搜索此条件">${escapeHtml(q)}</button>`).join('')}
      </div>
      <div id="combo-meta" style="font-size:12px;color:var(--text-muted)">正在并行检索 ${clean.length} 个搜索条件...</div>
    `;
    root.appendChild(header);
    header.querySelectorAll('.eh-combo-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = clean[Number(btn.dataset.idx)];
        if (q && this.onSearchByTag) this.onSearchByTag(q, LIST_MODE.NORMAL);
      });
    });

    const loading = document.createElement('div');
    loading.className = 'eh-empty';
    loading.id = 'combo-loading';
    loading.textContent = `正在并行检索 ${clean.length} 个搜索条件并合并去重...`;
    root.appendChild(loading);

    try {
      const settled = await Promise.allSettled(
        clean.map((q) => {
          const b = new ListUrlBuilder({ mode: LIST_MODE.NORMAL, keyword: q });
          return this.engine.getGalleryList(b.build(this.engine.ehUrl));
        })
      );
      if (seq !== this._renderSeq) return;
      const merged = [];
      const seen = new Set();
      const errMsgs = [];
      settled.forEach((r, i) => {
        if (r.status !== 'fulfilled') {
          errMsgs.push(`${clean[i]}: ${r.reason?.message || r.reason}`);
          return;
        }
        for (const gi of r.value?.galleryInfoList || []) {
          const gid = Number(gi.gid);
          if (seen.has(gid)) continue;
          seen.add(gid);
          merged.push(gi);
        }
      });
      this.lastResult = { galleryInfoList: merged, queries: clean, failed: errMsgs.length, errors: errMsgs };
      loading.remove();
      const meta = header.querySelector('#combo-meta');
      if (meta) {
        meta.textContent = `${clean.length} 个条件 · 合并去重后共 ${merged.length} 本${errMsgs.length ? ` · ${errMsgs.length} 个条件失败` : ''}`;
      }
      if (errMsgs.length) {
        root.insertAdjacentHTML(
          'beforeend',
          `<div class="eh-combo-errors" style="font-size:12px;color:var(--accent);margin:0 0 8px">${errMsgs.map((m) => escapeHtml(m)).join('<br>')}</div>`
        );
      }
      if (!merged.length) {
        root.insertAdjacentHTML('beforeend', '<div class="eh-empty">组合搜索没有找到符合条件的画廊</div>');
        return;
      }
      this._listRoot = root;
      this._listState = { builder: null, res: this.lastResult, loading: false, combined: true };
      this._cardsHost = document.createElement('div');
      this._cardsHost.className = 'eh-list-cards-host';
      root.appendChild(this._cardsHost);
      this._cardItems = merged;
      this._renderCards(this._cardsHost, merged);
      this._bindResize();
    } catch (err) {
      if (seq !== this._renderSeq) return;
      loading.innerHTML = `<p style="color:var(--accent)">组合搜索失败：${escapeHtml(err.message)}</p>`;
    }
  }

  /** Show enabled tag-filter rules above a list with one-tap removal. */
  _renderActiveTagFilterBar(root, onChanged) {
    const rules = activeTagFilterRules(this.store.getSetting('tagFilterRules', []));
    if (!rules.length) return;
    const bar = document.createElement('div');
    bar.id = 'tag-filter-active-bar';
    bar.className = 'eh-tag-filter-bar';
    bar.innerHTML = `
      <span class="eh-tag-filter-bar-label">🏷️ 标签筛选：</span>
      ${rules
        .map(
          (r) =>
            `<button type="button" class="eh-pill eh-tag-filter-chip ${r.mode === 'include' ? 'is-include' : 'is-exclude'}" data-rule-id="${escapeHtml(r.id)}" title="点击移除该规则">${r.mode === 'include' ? '＋' : '－'} ${escapeHtml(r.pattern)} ✕</button>`
        )
        .join('')}
      <button type="button" class="eh-btn eh-btn-text" id="btn-clear-tag-filters">清除全部</button>
    `;
    bar.querySelectorAll('.eh-tag-filter-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.ruleId;
        const next = this.store.getSetting('tagFilterRules', []).filter((r) => r.id !== id);
        this.store.setSetting('tagFilterRules', next);
        if (onChanged) onChanged();
      });
    });
    bar.querySelector('#btn-clear-tag-filters')?.addEventListener('click', () => {
      this.store.setSetting('tagFilterRules', []);
      showSnackbar('已清除全部标签筛选');
      if (onChanged) onChanged();
    });
    root.appendChild(bar);
  }

  async renderFavorites(root) {
    this._cleanupList();
    root.innerHTML = '';
    this._renderActiveTagFilterBar(root, () => this.renderFavorites(root));

    // 收藏夹只保留本地的：不再有云端收藏夹槽位，全部收藏都在本机存储里。
    const toolbar = document.createElement('div');
    toolbar.className = 'eh-filter-toolbar';
    toolbar.innerHTML = `
      <input id="fav-search-input" class="eh-input eh-filter-input" type="search" placeholder="搜索本地收藏标题 / 上传者 / 标签 / 备注…" value="${escapeHtml(this._favQuery)}" />
      <select id="fav-sort" class="eh-input" style="width:auto" title="排序方式">
        <option value="time">最近收藏</option>
        <option value="rating">评分最高</option>
        <option value="pages">页数最多</option>
        <option value="title">按标题</option>
      </select>
      <span style="color:var(--text-muted);font-size:12px;white-space:nowrap">仅保存在本机</span>
    `;
    root.appendChild(toolbar);
    const sortSel = toolbar.querySelector('#fav-sort');
    sortSel.value = this._favSort;
    const host = document.createElement('div');
    root.appendChild(host);
    const paint = () => {
      const localAll = this.store.getLocalFavorites();
      const list = this._filterAndSortLocalFavorites(localAll);
      host.innerHTML = '';
      if (!list.length) {
        const emptyText = localAll.length
          ? '没有匹配的收藏（试试搜索词或清除标签筛选）'
          : '本地收藏夹为空，在画廊详情点击「收藏」添加';
        host.innerHTML = `<div class="eh-empty">${emptyText}</div>`;
        return;
      }
      this._renderCards(host, list);
      this._cardsHost = host;
      this._cardItems = list;
      this._repaintCards = paint;
    };
    toolbar.querySelector('#fav-search-input').addEventListener('input', (e) => {
      this._favQuery = e.target.value;
      paint();
    });
    sortSel.addEventListener('change', (e) => {
      this._favSort = e.target.value;
      paint();
    });
    paint();
  }

  _filterAndSortLocalFavorites(localList) {
    const q = this._favQuery.trim().toLowerCase();
    const tagRules = this.store.getSetting('tagFilterRules', []);
    const out = localList.filter((g) => {
      if (isTagFilteredOut(g, tagRules)) return false;
      if (!q) return true;
      const hay = [g.title, g.titleJpn, g.uploader, g.favoriteNote, ...(g.simpleTags || [])]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    const sort = this._favSort;
    out.sort((a, b) => {
      if (sort === 'rating') return (Number(b.rating) || 0) - (Number(a.rating) || 0);
      if (sort === 'pages') return (Number(b.pages) || 0) - (Number(a.pages) || 0);
      if (sort === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh');
      return (Number(b.favoritedAt) || 0) - (Number(a.favoritedAt) || 0);
    });
    return out;
  }

  renderHistory(root) {
    this._cleanupList();
    root.innerHTML = '';
    const all = this.store.getHistory();
    if (!all.length) {
      root.innerHTML = '<div class="eh-empty">暂无浏览历史</div>';
      return;
    }
    const bar = document.createElement('div');
    bar.className = 'eh-filter-toolbar';
    bar.innerHTML = `
      <input id="history-search-input" class="eh-input eh-filter-input" type="search" placeholder="搜索浏览历史…" value="${escapeHtml(this._historyQuery)}" />
      <span id="history-count" style="color:var(--text-muted);font-size:12px;white-space:nowrap"></span>
      <button class="eh-btn eh-btn-text" id="btn-history-clear">清空历史</button>
    `;
    root.appendChild(bar);
    const host = document.createElement('div');
    root.appendChild(host);
    const paint = () => {
      const query = this._historyQuery.trim().toLowerCase();
      const list = query
        ? all.filter((g) =>
            [g.title, g.titleJpn, g.uploader, ...(g.simpleTags || [])]
              .filter(Boolean)
              .join(' ')
              .toLowerCase()
              .includes(query)
          )
        : all;
      const cnt = bar.querySelector('#history-count');
      if (cnt) cnt.textContent = query ? `匹配 ${list.length} / 共 ${all.length} 条` : `共 ${all.length} 条浏览记录`;
      host.innerHTML = '';
      if (!list.length) host.innerHTML = '<div class="eh-empty">没有匹配的浏览记录</div>';
      else {
        this._renderCards(host, list);
        this._cardsHost = host;
        this._cardItems = list;
        this._repaintCards = paint;
      }
    };
    bar.querySelector('#history-search-input').addEventListener('input', (e) => {
      this._historyQuery = e.target.value;
      paint();
    });
    bar.querySelector('#btn-history-clear').addEventListener('click', () => {
      this.store.clearHistory();
      this._historyQuery = '';
      this.renderHistory(root);
      showSnackbar('已清空浏览历史');
    });
    paint();
  }

  renderDownloads(root) {
    this._cleanupList();
    root.innerHTML = '';
    const rawList = this.store.getDownloads();
    if (!rawList.length) {
      this._dlSelectMode = false;
      this._dlSelected.clear();
      this._dlSearch = '';
      root.innerHTML =
        '<div class="eh-empty">暂无离线下载任务。在画廊详情点击「离线下载」即可缓存至 PWA 离线阅读；下载后可暂停 / 继续或删除。</div>';
      return;
    }
    // Prune selections for downloads that no longer exist
    const existGids = new Set(rawList.map((d) => Number(d.gid)));
    for (const gid of [...this._dlSelected]) if (!existGids.has(gid)) this._dlSelected.delete(gid);
    const sortKey = this.store.getSetting('downloadSort', 'added');
    const list = this._sortDownloads(rawList, sortKey, (gid) => Boolean(this.onIsDownloadActive && this.onIsDownloadActive(gid)));

    const completed = list.filter((d) => d.status === '已完成').length;
    const cachedPages = list.reduce((n, d) => n + (d.downloadedPages || 0), 0);
    const resumable = list.filter((d) => (d.pages || 0) > (d.downloadedPages || 0));
    const activeCount = list.filter((d) => Boolean(this.onIsDownloadActive && this.onIsDownloadActive(d.gid))).length;

    const summary = document.createElement('div');
    summary.className = 'eh-dl-summary';
    summary.innerHTML = `
      <div class="eh-dl-summary-text" id="dl-summary-text">共 ${list.length} 本 · 已完成 ${completed} 本 · 已缓存 ${cachedPages} 页<span id="dl-storage-info"></span></div>
      <div class="eh-dl-summary-actions">
        ${resumable.length ? `<button class="eh-btn eh-btn-text" id="btn-dl-resume-all" style="padding:6px 10px">全部继续 (${resumable.length})</button>` : ''}
        ${resumable.length ? `<button class="eh-btn eh-btn-text" id="btn-dl-start-reversed" style="padding:6px 10px" title="按列表倒序开始全部任务 (download_start_all_reversed)">全部开始（倒序）</button>` : ''}
        ${activeCount ? `<button class="eh-btn eh-btn-text" id="btn-dl-pause-all" style="padding:6px 10px">全部停止 (${activeCount})</button>` : ''}
        <button class="eh-btn eh-btn-text eh-dl-persist eh-hidden" id="btn-dl-persist" style="padding:6px 10px">开启持久化存储</button>
        <button class="eh-btn eh-btn-text eh-dl-clean" id="btn-dl-clean" style="padding:6px 10px">清理冗余</button>
        <button class="eh-btn eh-btn-text eh-dl-clear" id="btn-dl-clear" style="padding:6px 10px">清空全部</button>
      </div>
    `;
    root.appendChild(summary);

    const infoEl = summary.querySelector('#dl-storage-info');
    const persistBtn = summary.querySelector('#btn-dl-persist');
    if (this.onGetDownloadSummary) {
      this.onGetDownloadSummary()
        .then((info) => {
          if (infoEl && infoEl.isConnected) {
            infoEl.textContent = ` · 缓存 ${info.count} 张 · 占用约 ${formatBytes(info.bytes)}`;
          }
          if (persistBtn && persistBtn.isConnected && info.persistSupported && !info.persisted) {
            persistBtn.classList.remove('eh-hidden');
          }
        })
        .catch(() => {});
    }
    persistBtn?.addEventListener('click', async () => {
      if (!this.onRequestPersist) return;
      const ok = await this.onRequestPersist();
      showSnackbar(ok ? '已开启持久化存储，离线内容不会被自动清理' : '未能开启持久化存储（浏览器未授予）');
      persistBtn.classList.add('eh-hidden');
    });
    summary.querySelector('#btn-dl-resume-all')?.addEventListener('click', () => {
      let started = 0;
      for (const dl of resumable) {
        if (this.onIsDownloadActive && this.onIsDownloadActive(dl.gid)) continue;
        if (this.onResumeDownload) this.onResumeDownload(dl);
        else if (this.onStartDownload) this.onStartDownload(dl);
        started++;
      }
      showSnackbar(`已继续 ${started} 个下载任务`);
    });
    summary.querySelector('#btn-dl-start-reversed')?.addEventListener('click', () => {
      let started = 0;
      for (const dl of [...resumable].reverse()) {
        if (this.onIsDownloadActive && this.onIsDownloadActive(dl.gid)) continue;
        if (this.onResumeDownload) this.onResumeDownload(dl);
        else if (this.onStartDownload) this.onStartDownload(dl);
        started++;
      }
      showSnackbar(`已按倒序开始 ${started} 个下载任务`);
    });
    summary.querySelector('#btn-dl-pause-all')?.addEventListener('click', () => {
      let paused = 0;
      for (const dl of list) {
        if (!(this.onIsDownloadActive && this.onIsDownloadActive(dl.gid))) continue;
        this.onPauseDownload?.(dl);
        paused++;
      }
      showSnackbar(paused ? `正在暂停全部 ${paused} 个下载任务…` : '当前没有正在下载的任务');
    });
    summary.querySelector('#btn-dl-clean')?.addEventListener('click', async () => {
      if (this.onCleanRedundancy) {
        await this.onCleanRedundancy();
        this.renderDownloads(root);
      }
    });
    summary.querySelector('#btn-dl-clear')?.addEventListener('click', async () => {
      const ok = typeof window !== 'undefined' && window.confirm
        ? window.confirm(`确定删除全部 ${list.length} 本离线下载并清空缓存？`)
        : true;
      if (!ok) return;
      if (this.onClearDownloads) {
        await this.onClearDownloads();
      } else {
        for (const d of list) await purgeOfflineImages(d.imageUrls || []);
        for (const d of list) this.store.removeDownload(d.gid);
        this.renderDownloads(root);
        showSnackbar('已清空全部离线下载');
      }
    });

    // Status filter chips (下载中 / 已暂停 / 已完成)
    const dlStatus = (d) =>
      d.status === '已完成' ? 'done' : d.status === '已暂停' || d.status === '暂停' ? 'paused' : this.onIsDownloadActive && this.onIsDownloadActive(d.gid) ? 'active' : d.status === '下载中' ? 'active' : d.status === '已失败' || d.status === '失败' ? 'failed' : 'paused';
    const filterDefs = [
      { id: 'all', label: '全部', test: () => true },
      { id: 'active', label: '下载中', test: (d) => dlStatus(d) === 'active' },
      { id: 'paused', label: '已暂停', test: (d) => dlStatus(d) === 'paused' },
      { id: 'done', label: '已完成', test: (d) => dlStatus(d) === 'done' },
    ];
    const filterBar = document.createElement('div');
    filterBar.className = 'eh-sub-tabs eh-dl-filter';
    filterDefs.forEach((f) => {
      const count = f.id === 'all' ? list.length : list.filter(f.test).length;
      const b = document.createElement('button');
      b.className = `eh-pill ${this._dlFilter === f.id ? 'active' : ''}`;
      b.textContent = `${f.label} (${count})`;
      b.dataset.filter = f.id;
      b.addEventListener('click', () => {
        this._dlFilter = f.id;
        this.renderDownloads(root);
      });
      filterBar.appendChild(b);
    });
    root.appendChild(filterBar);

    // SXJ 绿E / Epix 绿E MOD: download sort + batch selection toolbar
    const dlCategories = CATEGORY_META.filter((m) => list.some((d) => Number(d.category) === m.id));
    if (this._dlCategory !== 'all' && !dlCategories.some((m) => String(m.id) === String(this._dlCategory))) {
      this._dlCategory = 'all';
    }
    const dlToolbar = document.createElement('div');
    dlToolbar.className = 'eh-dl-toolbar';
    dlToolbar.innerHTML = `
      <input id="dl-search" type="search" class="eh-input" style="width:160px" placeholder="搜索下载标题..." value="${escapeHtml(this._dlSearch)}" title="搜索下载内容 (SXJ 下载搜索)" />
      <select id="dl-sort" class="eh-input" style="width:auto" title="下载列表排序">
        ${DOWNLOAD_SORTS.map((o) => `<option value="${o.id}" ${sortKey === o.id ? 'selected' : ''}>${o.label}</option>`).join('')}
      </select>
      ${dlCategories.length ? `<select id="dl-category" class="eh-input" style="width:auto" title="按分类筛选下载内容 (SXJ 绿E)">
        <option value="all" ${this._dlCategory === 'all' ? 'selected' : ''}>全部分类</option>
        ${dlCategories.map((m) => `<option value="${m.id}" ${String(this._dlCategory) === String(m.id) ? 'selected' : ''}>${escapeHtml(m.zh || m.label)}</option>`).join('')}
      </select>` : ''}
      <button type="button" class="eh-btn eh-btn-text" id="btn-dl-select">${this._dlSelectMode ? '退出批量' : '批量选择'}</button>
    `;
    root.appendChild(dlToolbar);
    dlToolbar.querySelector('#dl-search')?.addEventListener('input', (e) => {
      this._dlSearch = e.target.value || '';
      this.renderDownloads(root);
      const next = root.querySelector('#dl-search');
      if (next) {
        next.focus();
        try { next.setSelectionRange(next.value.length, next.value.length); } catch (_) {}
      }
    });
    dlToolbar.querySelector('#dl-sort')?.addEventListener('change', (e) => {
      this.store.setSetting('downloadSort', e.target.value);
      this.renderDownloads(root);
    });
    dlToolbar.querySelector('#dl-category')?.addEventListener('change', (e) => {
      this._dlCategory = e.target.value || 'all';
      this.renderDownloads(root);
    });
    dlToolbar.querySelector('#btn-dl-select')?.addEventListener('click', () => {
      this._dlSelectMode = !this._dlSelectMode;
      if (!this._dlSelectMode) this._dlSelected.clear();
      this.renderDownloads(root);
    });

    const activeFilter = filterDefs.find((f) => f.id === this._dlFilter) || filterDefs[0];
    const catMatch = (d) => this._dlCategory === 'all' || Number(d.category) === Number(this._dlCategory);
    const searchMatch = (d) => {
      const q = this._dlSearch.trim().toLowerCase();
      if (!q) return true;
      return String(d.title || '').toLowerCase().includes(q);
    };
    const visibleList = list.filter(activeFilter.test).filter(catMatch).filter(searchMatch);
    if (!visibleList.length) {
      const extra = this._dlSearch.trim() ? `，搜索「${escapeHtml(this._dlSearch.trim())}」` : '';
      root.insertAdjacentHTML('beforeend', `<div class="eh-empty">当前筛选「${escapeHtml(activeFilter.label)}」${extra} 下没有下载任务</div>`);
      return;
    }

    const statusOf = (d) => dlStatus(d);
    if (this._dlSelectMode) {
      const visibleIds = visibleList.map((d) => Number(d.gid));
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => this._dlSelected.has(id));
      const selCount = visibleIds.filter((id) => this._dlSelected.has(id)).length;
      const bar = document.createElement('div');
      bar.className = 'eh-dl-batch-bar';
      bar.id = 'dl-batch-bar';
      bar.innerHTML = `
        <span class="eh-dl-batch-count" id="dl-batch-count">已选 ${selCount} / ${visibleIds.length}</span>
        <button type="button" class="eh-btn eh-btn-text" id="btn-dl-select-all" style="padding:4px 10px">${allSelected ? '取消全选' : '全选'}</button>
        <button type="button" class="eh-btn eh-btn-text" id="btn-dl-select-below" style="padding:4px 10px" ${selCount ? '' : 'disabled'} title="从首个已选条目起选择以下所有画廊 (Epix)">选择以下所有</button>
        <button type="button" class="eh-btn eh-btn-text" id="btn-dl-select-read" style="padding:4px 10px" title="选择至少读过 2 页的画廊 (Epix)">选择已读</button>
        <button type="button" class="eh-btn eh-btn-text" id="btn-dl-select-done" style="padding:4px 10px" title="选择已下载完成的画廊 (Epix)">选择已下载</button>
        <button type="button" class="eh-btn eh-btn-text" id="btn-dl-batch-start" style="padding:4px 10px" ${selCount ? '' : 'disabled'}>开始所选</button>
        <button type="button" class="eh-btn eh-btn-text" id="btn-dl-batch-pause" style="padding:4px 10px" ${selCount ? '' : 'disabled'}>暂停所选</button>
        <button type="button" class="eh-btn eh-btn-text" id="btn-dl-batch-delete" style="padding:4px 10px;color:var(--accent)" ${selCount ? '' : 'disabled'}>删除所选</button>
      `;
      root.appendChild(bar);
      const selectedDls = () => visibleList.filter((d) => this._dlSelected.has(Number(d.gid)));
      bar.querySelector('#btn-dl-select-all')?.addEventListener('click', () => {
        if (allSelected) visibleIds.forEach((id) => this._dlSelected.delete(id));
        else visibleIds.forEach((id) => this._dlSelected.add(id));
        this.renderDownloads(root);
      });
      bar.querySelector('#btn-dl-select-below')?.addEventListener('click', () => {
        const firstIdx = visibleList.findIndex((d) => this._dlSelected.has(Number(d.gid)));
        if (firstIdx < 0) {
          showSnackbar('请先勾选一个起点条目');
          return;
        }
        let n = 0;
        for (const d of visibleList.slice(firstIdx)) {
          const gid = Number(d.gid);
          if (!this._dlSelected.has(gid)) {
            this._dlSelected.add(gid);
            n++;
          }
        }
        this.renderDownloads(root);
        showSnackbar(n ? `已选择以下 ${n} 个画廊` : '以下条目已全部选中');
      });
      bar.querySelector('#btn-dl-select-read')?.addEventListener('click', () => {
        // Epix 绿E MOD: "至少读过 2 页才计入已读" → reading progress page index >= 1
        let n = 0;
        for (const d of visibleList) {
          const progress = this.store.getReadingProgress(d.gid);
          if (progress && Number(progress.page) >= 1) {
            this._dlSelected.add(Number(d.gid));
            n++;
          }
        }
        this.renderDownloads(root);
        showSnackbar(n ? `已选择 ${n} 个已读画廊` : '当前列表没有已读画廊');
      });
      bar.querySelector('#btn-dl-select-done')?.addEventListener('click', () => {
        let n = 0;
        for (const d of visibleList) {
          if (dlStatus(d) === 'done') {
            this._dlSelected.add(Number(d.gid));
            n++;
          }
        }
        this.renderDownloads(root);
        showSnackbar(n ? `已选择 ${n} 个已下载画廊` : '当前列表没有已下载完成的画廊');
      });
      bar.querySelector('#btn-dl-batch-start')?.addEventListener('click', () => {
        let started = 0;
        for (const dl of selectedDls()) {
          if (statusOf(dl) === 'done' || (this.onIsDownloadActive && this.onIsDownloadActive(dl.gid))) continue;
          if (this.onResumeDownload) this.onResumeDownload(dl);
          else if (this.onStartDownload) this.onStartDownload(dl);
          started++;
        }
        showSnackbar(`已开始所选 ${started} 个任务`);
      });
      bar.querySelector('#btn-dl-batch-pause')?.addEventListener('click', () => {
        let paused = 0;
        for (const dl of selectedDls()) {
          if (!(this.onIsDownloadActive && this.onIsDownloadActive(dl.gid))) continue;
          this.onPauseDownload?.(dl);
          paused++;
        }
        showSnackbar(paused ? `正在暂停所选 ${paused} 个任务…` : '所选任务中没有正在下载的任务');
      });
      bar.querySelector('#btn-dl-batch-delete')?.addEventListener('click', async () => {
        const targets = selectedDls();
        if (!targets.length) return;
        const ok = typeof window !== 'undefined' && window.confirm ? window.confirm(`确定删除所选的 ${targets.length} 个离线下载并清理缓存？`) : true;
        if (!ok) return;
        for (const dl of targets) {
          this._dlSelected.delete(Number(dl.gid));
          if (this.onDeleteDownload) await this.onDeleteDownload(dl);
          else {
            await purgeOfflineImages(dl.imageUrls || []);
            this.store.removeDownload(dl.gid);
          }
        }
        this.renderDownloads(root);
        showSnackbar(`已删除所选 ${targets.length} 个下载`);
      });
    }

    const wrap = document.createElement('div');
    wrap.className = 'eh-gallery-list';
    visibleList.forEach((dl) => {
      const pct = dl.pages ? Math.min(100, Math.round(((dl.downloadedPages || 0) / dl.pages) * 100)) : 0;
      const active = Boolean(this.onIsDownloadActive && this.onIsDownloadActive(dl.gid));
      const done = (dl.pages || 0) > 0 && (dl.downloadedPages || 0) >= (dl.pages || 0);
      const hasImages = (dl.imageUrls || []).some(Boolean);
      const sideBtn = active
        ? '<button class="eh-btn eh-btn-text eh-dl-pause" style="padding:6px 10px">暂停</button>'
        : done
          ? ''
          : `<button class="eh-btn eh-btn-text eh-dl-resume" style="padding:6px 10px">${(dl.downloadedPages || 0) > 0 ? '继续下载' : '重试下载'}</button>`;
      const card = document.createElement('div');
      card.className = 'eh-card-list';
      const checked = this._dlSelected.has(Number(dl.gid));
      const dragEnabled = this.store.getSetting('downloadDragSort', true) && !this._dlSelectMode;
      if (dragEnabled) {
        card.draggable = true;
        card.dataset.gid = String(dl.gid);
        card.title = '拖动可调整下载顺序（SXJ 拖拽排序）';
      }
      const sizeText = Number(dl.bytes) > 0 ? ` · ${formatBytes(dl.bytes)}` : '';
      card.innerHTML = `
        ${this._dlSelectMode ? `<input type="checkbox" class="eh-dl-check" ${checked ? 'checked' : ''} aria-label="选择下载任务" />` : ''}
        <div class="eh-card-thumb"><img alt="" referrerpolicy="no-referrer" /></div>
        <div class="eh-card-body">
          <div class="eh-card-title">${escapeHtml(dl.title)}</div>
          <div class="eh-card-uploader">离线状态：${escapeHtml(dl.status)} (${dl.downloadedPages || 0}/${dl.pages || 0} 页 · ${pct}%${sizeText})</div>
          <div style="height:6px;background:var(--surface-2);border-radius:3px;overflow:hidden;margin:6px 0">
            <div style="width:${pct}%;height:100%;background:var(--primary)"></div>
          </div>
          <div class="eh-dl-actions" style="display:flex;flex-wrap:wrap;gap:8px">
            <button class="eh-btn eh-btn-primary eh-dl-read" style="padding:6px 12px" ${hasImages ? '' : 'disabled'}>离线阅读</button>
            ${sideBtn}
            ${this._readingProgressOf(dl) ? '<button class="eh-btn eh-btn-text eh-dl-reset-progress" style="padding:6px 10px" title="清除此画廊的阅读进度 (download_reset_reading_progress)">重置阅读进度</button>' : ''}
            <button class="eh-btn eh-btn-text eh-dl-del" style="padding:6px 10px">删除</button>
          </div>
        </div>
      `;
      const img = card.querySelector('img');
      if (img && dl.thumb) attachImageWithFallback(img, dl.thumb, this.engine);

      if (dragEnabled) {
        // SXJ 绿E: drag-sort download list — drop onto a target card moves the dragged entry to that position
        card.addEventListener('dragstart', (e) => {
          this._dlDragGid = Number(dl.gid);
          if (e.dataTransfer) {
            try {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', String(dl.gid));
            } catch (_) {}
          }
        });
        card.addEventListener('dragover', (e) => {
          e.preventDefault();
          if (this._dlDragGid && this._dlDragGid !== Number(dl.gid)) card.classList.add('eh-dl-dragover');
        });
        card.addEventListener('dragleave', () => card.classList.remove('eh-dl-dragover'));
        card.addEventListener('drop', (e) => {
          e.preventDefault();
          card.classList.remove('eh-dl-dragover');
          let from = Number(this._dlDragGid) || 0;
          if (!from && e.dataTransfer && typeof e.dataTransfer.getData === 'function') from = Number(e.dataTransfer.getData('text/plain')) || 0;
          this._dlDragGid = null;
          const to = Number(dl.gid);
          if (!from || from === to) return;
          const visibleIds = visibleList.map((d) => Number(d.gid));
          const fromIdx = visibleIds.indexOf(from);
          const toIdx = visibleIds.indexOf(to);
          if (fromIdx < 0 || toIdx < 0) return;
          const [moved] = visibleIds.splice(fromIdx, 1);
          visibleIds.splice(toIdx, 0, moved);
          const visibleSet = new Set(visibleIds);
          let vi = 0;
          const newOrder = list.map((d) => {
            const gid = Number(d.gid);
            return visibleSet.has(gid) ? visibleIds[vi++] : gid;
          });
          this.store.reorderDownloads(newOrder);
          this.store.setSetting('downloadSort', 'manual');
          this.renderDownloads(root);
          showSnackbar('已调整下载顺序（手动排序）');
        });
        card.addEventListener('dragend', () => {
          this._dlDragGid = null;
          card.classList.remove('eh-dl-dragover');
        });
      }

      card.querySelector('.eh-dl-check')?.addEventListener('click', (e) => e.stopPropagation());
      card.querySelector('.eh-dl-check')?.addEventListener('change', (e) => {
        if (e.target.checked) this._dlSelected.add(Number(dl.gid));
        else this._dlSelected.delete(Number(dl.gid));
        this.renderDownloads(root);
      });

      card.querySelector('.eh-dl-read')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onOpenReader(dl, 0);
      });
      card.querySelector('.eh-dl-pause')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onPauseDownload?.(dl);
        showSnackbar('正在暂停下载…');
      });
      card.querySelector('.eh-dl-resume')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.onResumeDownload) this.onResumeDownload(dl);
        else this.onStartDownload(dl);
      });
      card.querySelector('.eh-dl-reset-progress')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.store.clearReadingProgress(dl.gid);
        showSnackbar('已重置阅读进度');
        this.renderDownloads(root);
      });
      card.querySelector('.eh-dl-del')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (this.onDeleteDownload) {
          await this.onDeleteDownload(dl);
        } else {
          await purgeOfflineImages(dl.imageUrls || []);
          this.store.removeDownload(dl.gid);
          this.renderDownloads(root);
          showSnackbar('已删除下载记录并清理离线缓存');
        }
      });
      card.addEventListener('click', () => {
        if (this._dlSelectMode) {
          if (this._dlSelected.has(Number(dl.gid))) this._dlSelected.delete(Number(dl.gid));
          else this._dlSelected.add(Number(dl.gid));
          this.renderDownloads(root);
          return;
        }
        this.onOpenDetail(dl);
      });
      wrap.appendChild(card);
    });
    root.appendChild(wrap);
  }

  _sortDownloads(list, sortKey, isActive = () => false) {
    const out = [...list];
    if (sortKey === 'manual') return out; // SXJ 绿E: manual drag order = stored order
    const pctOf = (d) => (d.pages ? Math.min(1, (d.downloadedPages || 0) / d.pages) : 0);
    if (sortKey === 'random') {
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    }
    const authorOf = (d) => String(d.uploader || '');
    const catOf = (d) => EhUtils.getCategoryMeta(d.category).zh;
    out.sort((a, b) => {
      if (sortKey === 'size') return (Number(b.bytes) || 0) - (Number(a.bytes) || 0);
      if (sortKey === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh');
      if (sortKey === 'title_desc') return String(b.title || '').localeCompare(String(a.title || ''), 'zh');
      if (sortKey === 'author') return authorOf(a).localeCompare(authorOf(b), 'zh');
      if (sortKey === 'author_desc') return authorOf(b).localeCompare(authorOf(a), 'zh');
      if (sortKey === 'category') return catOf(a).localeCompare(catOf(b), 'zh');
      if (sortKey === 'category_desc') return catOf(b).localeCompare(catOf(a), 'zh');
      if (sortKey === 'pages') return (Number(b.pages) || 0) - (Number(a.pages) || 0);
      if (sortKey === 'downloaded') return (Number(b.downloadedPages) || 0) - (Number(a.downloadedPages) || 0);
      if (sortKey === 'added_asc') return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
      if (sortKey === 'progress') {
        const act = Number(isActive(b.gid)) - Number(isActive(a.gid));
        if (act !== 0) return act;
        return pctOf(b) - pctOf(a);
      }
      return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
    });
    return out;
  }

  /** nhentai-style card heart: toggle default local favorite slot and repaint cards in place. */
  _toggleQuickFavorite(gi) {
    const added = this.store.toggleLocalFavorite(gi, -1);
    showSnackbar(added ? '已加入本地收藏' : '已移出收藏');
    if (this._repaintCards) {
      this._repaintCards();
    } else if (this._cardsHost && this._cardItems) {
      this._renderCards(this._cardsHost, this._cardItems);
    }
  }

  _cardOptions() {
    return {
      showJpnTitle: this.store.getSetting('showJpnTitle', true),
      tagTranslation: this.store.getSetting('tagTranslation', true),
      showPages: this.store.getSetting('showGalleryPages', true),
      showTitle: this.store.getSetting('thumbShowTitle', true),
      showTags: this.store.getSetting('thumbnailTags', true),
      tagHighlights: this.store.getSetting('tagHighlights', []),
      engine: this.engine,
      onOpen: (item) => this.onOpenDetail(item),
      onContext: (item) => this._openCardContextMenu(item),
      onQuickDownload: (item) => this.onStartDownload(item),
      onQuickFavorite: (item) => this._toggleQuickFavorite(item),
    };
  }

  _quickCardFlags(gi, downloadedGids) {
    const quickDlOn = Boolean(this.store.getSetting('quickDownloadButton', true));
    const quickFavOn = Boolean(this.store.getSetting('quickFavoriteButton', true));
    return {
      quickFavorite: quickFavOn,
      quickDownload: quickDlOn && !downloadedGids.has(Number(gi.gid)) && !this._readingProgressOf(gi),
    };
  }

  _readingProgressOf(gi) {
    const p = this.store.getReadingProgress(gi.gid);
    return p && Number(p.page) > 0 ? p : null;
  }

  _renderCards(root, list, { append = false } = {}) {
    const viewMode = this.store.getSetting('viewMode', 'waterfall');
    const opts = this._cardOptions();

    if (viewMode === 'waterfall') {
      let container = append ? root.querySelector('.eh-gallery-waterfall') : null;
      if (!container) {
        root.querySelectorAll('.eh-gallery-waterfall, .eh-gallery-grid, .eh-gallery-list').forEach((el) => el.remove());
        container = document.createElement('div');
        container.className = 'eh-gallery-waterfall';
        root.appendChild(container);
      }
      this._appendWaterfallCards(container, list, opts, append);
      return;
    }

    const isGrid = viewMode === 'grid';
    const containerClass = isGrid ? 'eh-gallery-grid' : 'eh-gallery-list';
    const size = isGrid
      ? this.store.getSetting('gridThumbSize', 'medium')
      : this.store.getSetting('listThumbSize', 'medium');
    let container = append ? root.querySelector(`.${containerClass}`) : null;
    if (!container) {
      root.querySelectorAll('.eh-gallery-waterfall, .eh-gallery-grid, .eh-gallery-list').forEach((el) => el.remove());
      container = document.createElement('div');
      container.className = `${containerClass} eh-size-${size}`;
      root.appendChild(container);
    }
    const downloadedGids = new Set(this.store.getDownloads().map((d) => Number(d.gid)));
    list.forEach((gi) => {
      const card = createGalleryCard(gi, {
        ...opts,
        ...this._quickCardFlags(gi, downloadedGids),
        viewMode,
        readingProgress: this._readingProgressOf(gi),
        isFavorited: this.store.isFavorited(gi.gid),
      });
      container.appendChild(card);
    });
  }

  _appendWaterfallCards(container, list, opts, append) {
    const sizeKey = this.store.getSetting('gridThumbSize', 'medium');
    const minCol = WATERFALL_MIN_COL_WIDTH[sizeKey] || WATERFALL_MIN_COL_WIDTH.medium;
    const gap = 10;
    const width =
      container.clientWidth ||
      (typeof window !== 'undefined' && window.innerWidth ? Math.min(window.innerWidth - 24, 1280) : 1000);
    const colCount = computeMasonryColumnCount(width, minCol, gap);
    let cols = Array.from(container.querySelectorAll(':scope > .eh-masonry-col'));
    let heights = this._wfHeights;

    if (!append || !cols.length || cols.length !== colCount || !heights || heights.length !== colCount) {
      container.innerHTML = '';
      cols = [];
      heights = [];
      for (let i = 0; i < colCount; i++) {
        const col = document.createElement('div');
        col.className = 'eh-masonry-col';
        container.appendChild(col);
        cols.push(col);
        heights.push(0);
      }
    }
    this._wfHeights = heights;
    container.dataset.columns = String(colCount);

    const colWidth = Math.max(80, Math.floor((width - gap * (colCount - 1)) / colCount));
    const downloadedGids = new Set(this.store.getDownloads().map((d) => Number(d.gid)));
    list.forEach((gi) => {
      const card = createGalleryCard(gi, {
        ...opts,
        ...this._quickCardFlags(gi, downloadedGids),
        viewMode: 'waterfall',
        readingProgress: this._readingProgressOf(gi),
        isFavorited: this.store.isFavorited(gi.gid),
      });
      let best = 0;
      for (let c = 1; c < cols.length; c++) {
        if (heights[c] < heights[best]) best = c;
      }
      cols[best].appendChild(card);
      heights[best] += estimateCardHeight(gi, colWidth, { showTitle: opts.showTitle });
    });
  }

  _renderLoadMore(root) {
    if (!root) return;
    root.querySelector('.eh-load-more-wrap')?.remove();
    const state = this._listState;
    if (!state) return;
    const loaded = this._cardItems?.length || 0;
    const hasMore = Boolean(state.res?.next);
    const wrap = document.createElement('div');
    wrap.className = 'eh-load-more-wrap';
    wrap.innerHTML = `
      <div class="eh-load-status">已加载 ${loaded} 条${hasMore ? '，向下滚动自动加载更多' : ' · 已全部加载'}</div>
      ${hasMore ? '<button type="button" class="eh-btn eh-load-more-btn">加载更多</button><div class="eh-load-sentinel" aria-hidden="true"></div>' : ''}
    `;
    root.appendChild(wrap);

    wrap.querySelector('.eh-load-more-btn')?.addEventListener('click', () => this._loadNextPage());
    const sentinel = wrap.querySelector('.eh-load-sentinel');
    if (sentinel && typeof IntersectionObserver !== 'undefined') {
      if (this._sentinelObserver) this._sentinelObserver.disconnect();
      this._sentinelObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) this._loadNextPage();
          }
        },
        { rootMargin: '600px 0px' }
      );
      this._sentinelObserver.observe(sentinel);
    }
  }

  async _loadNextPage() {
    const state = this._listState;
    if (!state || state.loading || !state.res?.next) return;
    state.loading = true;
    const wrap = this._listRoot?.querySelector('.eh-load-more-wrap');
    const btn = wrap?.querySelector('.eh-load-more-btn');
    const status = wrap?.querySelector('.eh-load-status');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '正在加载…';
    }
    if (status) status.textContent = `已加载 ${this._cardItems?.length || 0} 条，正在加载下一页…`;

    try {
      // Use a copy of the base builder so refresh / view-toggle still reload page 1
      // of the current query instead of the last infinite-scroll cursor.
      const nextBuilder = new ListUrlBuilder(state.builder);
      nextBuilder.setIndex(state.res.next, true);
      const url = nextBuilder.build(this.engine.ehUrl);
      const res = await this.engine.getGalleryList(url);
      if (this._listState !== state) return;
      const items = res.galleryInfoList || [];
      state.res = { ...res, prev: res.prev || state.res.prev };
      state.loading = false;
      this._cardItems = [...(this._cardItems || []), ...items];
      if (items.length) this._renderCards(this._cardsHost, items, { append: true });
      this._renderLoadMore(this._listRoot);
    } catch (err) {
      if (this._listState !== state) return;
      state.loading = false;
      const curWrap = this._listRoot?.querySelector('.eh-load-more-wrap');
      const curBtn = curWrap?.querySelector('.eh-load-more-btn');
      const curStatus = curWrap?.querySelector('.eh-load-status');
      if (curBtn) {
        curBtn.disabled = false;
        curBtn.textContent = '加载失败，点击重试';
      }
      if (curStatus) curStatus.textContent = `加载下一页失败：${err.message}`;
    }
  }

  _openCardContextMenu(gi) {
    const extracted = EhUtils.extractTitle(gi.title);
    showModal({
      title: EhUtils.getSuitableTitle(gi, this.store.getSetting('showJpnTitle', true)),
      bodyHtml: `<div style="display:flex;flex-direction:column;gap:8px" id="ctx-actions"></div>`,
      actions: [{ label: '取消' }],
    });
    const host = document.getElementById('ctx-actions');
    const inHistory = this.store.getHistory().some((h) => Number(h.gid) === Number(gi.gid));
    const btns = [
      { label: '📖 立即阅读', fn: () => this.onOpenReader(gi, this.store.getReadingProgress(gi.gid)?.page || 0) },
      { label: '❤️ 加入/移出本地收藏', fn: () => {
        if (this.store.isFavorited(gi.gid)) {
          this.store.removeFavorite(gi.gid);
          showSnackbar('已移出收藏');
        } else {
          this.store.upsertFavorite(gi, -1);
          showSnackbar('已加入本地收藏');
        }
      }},
      { label: '⬇️ 离线下载整本画廊', fn: () => this.onStartDownload(gi) },
      this.store.getReadingProgress(gi.gid)?.page > 0
        ? {
            label: '↺ 重置阅读进度 (SXJ)',
            fn: () => {
              this.store.clearReadingProgress(gi.gid);
              showSnackbar('已重置阅读进度');
              if (this._repaintCards) this._repaintCards();
              else if (this._cardsHost && this._cardItems) this._renderCards(this._cardsHost, this._cardItems);
              else if (this.onRefresh) this.onRefresh();
            },
          }
        : null,
      extracted ? { label: `🔍 搜索相似画廊 (${extracted.slice(0, 18)})`, fn: () => this.onSearchByTag(extracted, LIST_MODE.NORMAL) } : null,
      gi.uploader ? { label: `👤 查看上传者: ${gi.uploader}`, fn: () => this.onSearchByUploader(gi.uploader) } : null,
      {
        label: '🔗 复制画廊链接',
        fn: () => {
          const url = this.engine.ehUrl.getGalleryDetailUrl(gi.gid, gi.token);
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(url).then(() => showSnackbar('已复制画廊链接'), () => showSnackbar(url));
          } else {
            showSnackbar(url);
          }
        },
      },
      {
        label: '🌐 在浏览器打开原站',
        fn: () => {
          const url = this.engine.ehUrl.getGalleryDetailUrl(gi.gid, gi.token);
          if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
        },
      },
      inHistory ? { label: '🗑️ 从浏览历史移除', fn: () => {
        this.store.removeHistory(gi.gid);
        showSnackbar('已从浏览历史移除');
        if (this.onRefresh) this.onRefresh();
      }} : null,
    ].filter(Boolean);

    btns.forEach((b) => {
      const btn = document.createElement('button');
      btn.className = 'eh-btn';
      btn.style.textAlign = 'left';
      btn.textContent = b.label;
      btn.addEventListener('click', () => {
        document.getElementById('modal-root')?.classList.add('eh-hidden');
        b.fn();
      });
      host.appendChild(btn);
    });
  }
}
