/* Main Application Bootstrap for EhViewer PWA */

import { ACCENT_COLORS, DEFAULT_ACCENT_COLOR, JUMP_QUICK_OFFSETS, LIST_MODE } from './core/constants.js';
import { EndpointUpdater } from './core/endpoint.js';
import { EhEngine } from './core/engine.js';
import { EhFilter } from './core/filter.js';
import {
  cleanRedundantOfflineImages,
  clearOfflineCache,
  fetchImageForOffline,
  getOfflineCacheSummary,
  getStoragePersistState,
  isDownloadBanSignal,
  purgeOfflineImages,
  requestStoragePersist,
} from './core/offline.js';
import { PreviewCache } from './core/preview-cache.js';
import { HashRouter, normalizeSourceRoute } from './core/router.js';
import { AppStore } from './core/store.js';
import { ListUrlBuilder, formatJumpSeekValue } from './core/url-builder.js';
import { closeModal, showModal, showSnackbar } from './ui/components.js';
import { DetailSceneController } from './ui/detail-scene.js';
import { DrawerController } from './ui/drawers.js';
import { ListSceneController } from './ui/list-scene.js';
import { ReaderSceneController } from './ui/reader-scene.js';
import { SearchBarController } from './ui/search-bar.js';
import { showPatternLockScreen } from './ui/pattern-lock-view.js';
import { SettingsSceneController } from './ui/settings-scene.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class EhViewerApp {
  constructor() {
    this.store = new AppStore();
    this.filter = new EhFilter(this.store.getFilters());
    this.engine = new EhEngine({ store: this.store, filter: this.filter });
    this.endpointUpdater = new EndpointUpdater({
      getPrimary: () => this.store.getSetting('proxyEndpointPrimary'),
      getRemote: () => this.store.getSetting('proxyEndpointRemote'),
      setRemote: (val) => this.store.setSetting('proxyEndpointRemote', val),
      setPreferRemote: (val) => this.store.setSetting('preferRemoteEndpoint', val),
    });

    this.sceneRoot = document.getElementById('scene-root');
    this.searchBarWrap = document.getElementById('search-bar-container');
    this.subToolbar = document.getElementById('sub-toolbar');
    this.subTitle = document.getElementById('sub-toolbar-title');
    this.fabStack = document.getElementById('fab-stack');

    this.currentRoute = 'home';
    this.sourceListRoute = 'home';
    this.combinedQueries = null; // SXJ 多标签搜索组合页面 queries
    this.sceneStack = [];
    this.deferredInstallPrompt = null;
    this.activeDownloads = new Map(); // gid -> { cancelled, finished }

    this.applyTheme(this.store.getSetting('theme', 'dark'));
    this.applyAccent(this.store.getSetting('accentColor', DEFAULT_ACCENT_COLOR));
    this._initControllers();
    this._bindGlobalControls();
    this._registerServiceWorker();
    this._setupInstallPrompt();

    // Non-blocking startup /endpoint auto-discovery (matching EndpointUpdater.kt)
    if (!this.store.getSetting('mockMode', false)) {
      this.endpointUpdater.checkAndUpdate().then(() => this.drawers.syncHeader()).catch(() => {});
    }

    this.router = new HashRouter({
      win: window,
      onRoute: (parsed, meta) => this._handleRouteChange(parsed, meta),
    });
    this.router.start();
    this._maybeLockWithPattern();
  }

  /** Pattern-protection lock screen at startup (EhViewer `security` preference). */
  _maybeLockWithPattern() {
    const hash = this.store.getSetting('securityPattern', '');
    if (!hash) return;
    showPatternLockScreen({
      hash,
      onUnlock: () => {},
      onForgot: () => {
        showModal({
          title: '忘记图案？',
          bodyHtml: '<p style="margin:0;line-height:1.6">继续将清除本机全部 EhViewer 数据（收藏、历史、设置与缓存索引），以解除锁定。此操作不可撤销。</p>',
          actions: [
            { label: '取消', close: true },
            {
              label: '清除本机数据',
              danger: true,
              close: true,
              onClick: () => {
                this.store.resetAll();
                if (typeof location !== 'undefined') location.reload();
              },
            },
          ],
        });
      },
    });
  }

  _initControllers() {
    this.readerScene = new ReaderSceneController({
      store: this.store,
      engine: this.engine,
      onAutoNext: (gallery) => this.openNextGallery(gallery),
      onPageChange: (gallery, pageIndex) => {
        if (!gallery || !this.router) return;
        // Replace state on page turn so flipping pages syncs hash without flooding history
        this.router.replace({
          type: 'reader',
          gid: gallery.gid,
          token: gallery.token,
          pageIndex,
          from: this.sourceListRoute,
        });
      },
      onClose: (gallery) => {
        if (!gallery) return;
        const from = this.sourceListRoute || 'home';
        if (this.sceneStack.length > 0 && this.detailScene.currentDetail && this.detailScene.currentDetail.gid === gallery.gid) {
          this.sceneStack = [{ route: from }];
          this._setToolbarMode('sub', this.detailScene.currentDetail.title || '画廊详情');
          this.router?.push({
            type: 'gallery',
            gid: gallery.gid,
            token: gallery.token,
            from,
          });
        } else if (this.sceneStack.length > 0) {
          this.openDetail(gallery, { from });
        } else {
          // Reader opened directly from Downloads / history / quick-read: close back to that list
          // instead of forcing a network detail fetch (offline-safe exit).
          this.router?.replace({ type: 'top', route: normalizeSourceRoute(from) });
        }
      },
    });

    this.listScene = new ListSceneController({
      store: this.store,
      engine: this.engine,
      onOpenDetail: (gi) => this.openDetail(gi),
      onOpenReader: (gi, page) => this.openReader(gi, page),
      onSearchByTag: (kw, mode) => this._runSearch(new ListUrlBuilder({ mode, keyword: kw })),
      onSearchByUploader: (u) => this._runSearch(new ListUrlBuilder({ mode: LIST_MODE.UPLOADER, keyword: u })),
      onStartDownload: (gi) => this.startOfflineDownload(gi),
      onOpenSettings: () => this.navigate('settings'),
      onRefresh: () => this.refreshCurrentScene(),
      onPauseDownload: (dl) => this.pauseOfflineDownload(dl.gid),
      onResumeDownload: (dl) => this.startOfflineDownload(dl),
      onDeleteDownload: (dl) => this.deleteDownload(dl.gid),
      onClearDownloads: () => this.clearAllDownloads(),
      onIsDownloadActive: (gid) => this.isDownloadActive(gid),
      onGetDownloadSummary: async () => {
        const [summary, persist] = await Promise.all([getOfflineCacheSummary(), getStoragePersistState()]);
        return { ...summary, persisted: persist.persisted, persistSupported: persist.supported };
      },
      onRequestPersist: () => requestStoragePersist(),
      onCleanRedundancy: () => this.cleanDownloadRedundancy(),
    });

    this.detailScene = new DetailSceneController({
      store: this.store,
      engine: this.engine,
      filter: this.filter,
      onOpenReader: (d, page) => this.openReader(d, page),
      onSearchByTag: (kw, mode) => this._runSearch(new ListUrlBuilder({ mode, keyword: kw })),
      onSearchByUploader: (u) => this._runSearch(new ListUrlBuilder({ mode: LIST_MODE.UPLOADER, keyword: u })),
      onStartDownload: (d) => this.startOfflineDownload(d),
      onDetailLoaded: (d) => {
        if (this.sceneStack.length > 0 && this.subTitle && d?.title) {
          this.subTitle.textContent = d.title;
        }
      },
    });

    this.settingsScene = new SettingsSceneController({
      store: this.store,
      filter: this.filter,
      endpointUpdater: this.endpointUpdater,
      onThemeChange: (t) => this.applyTheme(t),
      onAccentChange: (id) => this.applyAccent(id),
      onEndpointChange: () => this.drawers.syncHeader(),
      onCleanRedundancy: () => this.cleanDownloadRedundancy(),
      onSearchHistoryCleared: () => this.searchBar?.renderHistory(),
      onSecurityChanged: () => {},
    });

    this.searchBar = new SearchBarController({
      store: this.store,
      onSearch: (builder) => this._runSearch(builder),
      onCombinedSearch: (queries) => this.runCombinedSearch(queries),
      onToggleViewMode: () => {
        const ls = this.listScene;
        if (ls && ls._cardsHost && ls._cardsHost.isConnected && ls._cardItems) {
          // Re-layout already loaded pages in the new view mode (keeps infinite-scroll pages)
          ls._renderCards(ls._cardsHost, ls._cardItems);
        } else {
          this.refreshCurrentScene();
        }
      },
    });

    this.drawers = new DrawerController({
      store: this.store,
      onNavigate: (route) => this.navigate(route),
      onApplyQuickSearch: (qs) => {
        const b = new ListUrlBuilder().applyQuickSearch(qs);
        this.searchBar.syncFromBuilder(b);
        this._runSearch(b);
      },
      onSaveQuickSearch: () => {
        const qs = this.listScene.currentBuilder.toQuickSearch();
        this.store.addQuickSearch(qs);
        showSnackbar(`已保存快速搜索：${qs.name}`);
      },
      onSiteSwitch: () => this.refreshCurrentScene(),
    });
  }

  _bindGlobalControls() {
    document.getElementById('btn-back')?.addEventListener('click', () => this.goBack());

    document.getElementById('fab-refresh')?.addEventListener('click', () => {
      this.refreshCurrentScene();
      showSnackbar('已刷新');
    });

    document.getElementById('fab-jump')?.addEventListener('click', () => this._openJumpDateDialog());

    const syncOnline = () => {
      const el = document.getElementById('drawer-network-status');
      if (el) el.textContent = navigator.onLine ? '在线' : '离线 (PWA 缓存模式)';
    };
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    syncOnline();
  }

  async _handleRouteChange(parsed, meta = null) {
    if (!parsed) return;

    // EhViewer "启动页" (launch_page): on cold start with no explicit hash, open the configured scene
    if (parsed.type === 'top' && meta && meta.source === 'init' && meta.rawHash === '#home') {
      const launch = this.store.getSetting('launchPage', 'home');
      if (launch && launch !== 'home') {
        this.navigate(launch);
        return;
      }
    }

    if (parsed.type === 'top') {
      if (this.readerScene.isOpen) {
        this.readerScene.close({ silent: true });
      }
      this.navigate(parsed.route, { updateHash: false });
      return;
    }

    if (parsed.type === 'gallery') {
      const from = normalizeSourceRoute(parsed.from);
      this.sourceListRoute = from;
      this.currentRoute = from;
      this.drawers.setActiveNav(from);
      if (this.readerScene.isOpen) {
        this.readerScene.close({ silent: true });
      }
      const existing = this.detailScene.currentDetail;
      const sameGallery = existing && existing.gid === parsed.gid && existing.token === parsed.token;
      this.sceneStack = [{ route: from }];
      this._setToolbarMode('sub', sameGallery ? existing.title : `画廊 #${parsed.gid}`);
      await this.detailScene.render(
        this.sceneRoot,
        sameGallery ? existing : { gid: parsed.gid, token: parsed.token },
        { skipFetch: sameGallery }
      );
      return;
    }

    if (parsed.type === 'reader') {
      const from = normalizeSourceRoute(parsed.from);
      this.sourceListRoute = from;
      this.currentRoute = from;
      this.drawers.setActiveNav(from);

      if (
        this.readerScene.isOpen &&
        this.readerScene.gallery &&
        this.readerScene.gallery.gid === parsed.gid &&
        this.readerScene.gallery.token === parsed.token
      ) {
        await this.readerScene.goToPage(parsed.pageIndex, { notifyPageChange: false });
        return;
      }

      const cachedDetail =
        this.detailScene.currentDetail &&
        this.detailScene.currentDetail.gid === parsed.gid &&
        this.detailScene.currentDetail.token === parsed.token
          ? this.detailScene.currentDetail
          : { gid: parsed.gid, token: parsed.token };

      try {
        const detail = await this.readerScene.open(cachedDetail, parsed.pageIndex, { notifyPageChange: true });
        if (detail && (!this.detailScene.currentDetail || this.detailScene.currentDetail.gid !== detail.gid)) {
          this.sceneStack = [{ route: from }];
          this._setToolbarMode('sub', detail.title || '画廊详情');
          await this.detailScene.render(this.sceneRoot, detail, { skipFetch: true });
        }
      } catch (err) {
        showSnackbar(`阅读器恢复失败：${err.message}`);
        this.sceneStack = [{ route: from }];
        this._setToolbarMode('sub', `画廊 #${parsed.gid}`);
        await this.detailScene.render(this.sceneRoot, { gid: parsed.gid, token: parsed.token });
      }
    }
  }

  _openJumpDateDialog() {
    const todayIso = new Date().toISOString().slice(0, 10);
    const currentSeek = this.listScene.currentBuilder.jumpTo || '';
    const defaultDate = /^\d{4}-\d{2}-\d{2}$/.test(currentSeek) ? currentSeek : todayIso;

    showModal({
      title: '按日期跳转 (EhViewer Seek)',
      bodyHtml: `
        <div style="display:flex;flex-direction:column;gap:12px">
          <div>
            <label for="jump-date-input" style="display:block;font-size:12px;color:var(--text-2);margin-bottom:6px">选择目标日期（日历）</label>
            <input id="jump-date-input" type="date" class="eh-input" value="${defaultDate}" max="${todayIso}" />
          </div>
          <div>
            <div style="font-size:12px;color:var(--text-2);margin-bottom:6px">或点击快捷时间偏移立即跳转</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px" id="jump-quick-offsets">
              ${JUMP_QUICK_OFFSETS.map(
                (o) => `<button type="button" class="eh-pill eh-jump-offset-btn" data-offset="${o.value}">${o.label}</button>`
              ).join('')}
            </div>
          </div>
        </div>
      `,
      actions: [
        { label: '取消' },
        {
          label: '跳转至所选日期',
          primary: true,
          onClick: (root) => {
            const dateVal = root.querySelector('#jump-date-input')?.value || '';
            const seek = formatJumpSeekValue({ date: dateVal });
            if (!seek) {
              showSnackbar('请选择有效日期');
              return;
            }
            this._applyJumpSeek(seek);
          },
        },
      ],
    });

    document.querySelectorAll('.eh-jump-offset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const seek = formatJumpSeekValue({ offset: btn.dataset.offset });
        if (seek) {
          closeModal();
          this._applyJumpSeek(seek);
        }
      });
    });
  }

  _applyJumpSeek(seekVal) {
    // Popular has no seek parameter; switch to normal homepage list if currently on popular
    if (this.listScene.currentBuilder.mode === LIST_MODE.WHATS_HOT) {
      this.listScene.currentBuilder = new ListUrlBuilder({ mode: LIST_MODE.NORMAL });
    }
    this.listScene.currentBuilder.setJumpTo(seekVal);
    showSnackbar(`正在跳转到 ${seekVal}...`);
    this.listScene.renderGalleryList(this.sceneRoot, this.listScene.currentBuilder);
  }

  applyTheme(theme) {
    document.documentElement.dataset.theme = theme || 'dark';
  }

  /** 彩E (EhViewer-Overhauled) Material 3 accent palette: recolour --primary tokens live. */
  applyAccent(accentId) {
    const palette = ACCENT_COLORS.find((a) => a.id === accentId) || ACCENT_COLORS.find((a) => a.id === DEFAULT_ACCENT_COLOR) || ACCENT_COLORS[0];
    const root = document.documentElement;
    root.dataset.accent = palette.id;
    root.style.setProperty('--primary', palette.primary);
    root.style.setProperty('--primary-dark', palette.dark);
    root.style.setProperty('--primary-light', palette.light);
  }

  _setToolbarMode(mode, title = '') {
    const isList = mode === 'list';
    this.searchBarWrap?.classList.toggle('eh-hidden', !isList);
    this.subToolbar?.classList.toggle('eh-hidden', isList);
    this.fabStack?.classList.toggle('eh-hidden', !isList);
    if (this.subTitle) this.subTitle.textContent = title;
  }

  _runSearch(builder) {
    if (this.readerScene.isOpen) {
      this.readerScene.close({ silent: true });
    }
    this.currentRoute = 'home';
    this.sourceListRoute = 'home';
    this.combinedQueries = null;
    this.sceneStack = [];
    this.drawers.setActiveNav('home');
    this.router?.push({ type: 'top', route: 'home' });
    this._setToolbarMode('list');
    this.listScene.renderGalleryList(this.sceneRoot, builder);
  }

  /** SXJ 绿E 多标签搜索组合页面: run several keyword searches, merge & dedupe the results. */
  runCombinedSearch(queries = []) {
    const clean = (Array.isArray(queries) ? queries : [])
      .map((q) => String(q || '').trim())
      .filter(Boolean)
      .slice(0, 12);
    if (!clean.length) {
      showSnackbar('请输入至少一个搜索条件');
      return;
    }
    if (this.readerScene.isOpen) {
      this.readerScene.close({ silent: true });
    }
    this.currentRoute = 'home';
    this.sourceListRoute = 'home';
    this.combinedQueries = clean;
    this.sceneStack = [];
    this.drawers.setActiveNav('home');
    this.router?.push({ type: 'top', route: 'home' });
    this._setToolbarMode('list');
    return this.listScene.renderCombinedSearch(this.sceneRoot, clean);
  }

  navigate(route, { updateHash = true } = {}) {
    const safeRoute = normalizeSourceRoute(route);
    this.combinedQueries = null;
    if (this.readerScene.isOpen) {
      this.readerScene.close({ silent: true });
    }
    this.currentRoute = safeRoute;
    this.sourceListRoute = safeRoute;
    this.sceneStack = [];
    this.drawers.setActiveNav(safeRoute);
    if (updateHash) {
      this.router?.push({ type: 'top', route: safeRoute });
    }

    if (safeRoute === 'home') {
      this._setToolbarMode('list');
      this.listScene.renderGalleryList(this.sceneRoot, new ListUrlBuilder({ mode: LIST_MODE.NORMAL }));
    } else if (safeRoute === 'subscription') {
      this._setToolbarMode('list');
      this.listScene.renderGalleryList(this.sceneRoot, new ListUrlBuilder({ mode: LIST_MODE.SUBSCRIPTION }));
    } else if (safeRoute === 'popular') {
      this._setToolbarMode('list');
      this.listScene.renderGalleryList(this.sceneRoot, new ListUrlBuilder({ mode: LIST_MODE.WHATS_HOT }));
    } else if (safeRoute === 'favorites') {
      this._setToolbarMode('sub', '我的收藏');
      this.listScene.renderFavorites(this.sceneRoot);
    } else if (safeRoute === 'history') {
      this._setToolbarMode('sub', '浏览历史');
      this.listScene.renderHistory(this.sceneRoot);
    } else if (safeRoute === 'downloads') {
      this._setToolbarMode('sub', '离线下载');
      this.listScene.renderDownloads(this.sceneRoot);
    } else if (safeRoute === 'settings') {
      this._setToolbarMode('sub', '设置');
      this.settingsScene.render(this.sceneRoot);
    }
  }

  openDetail(galleryInfo, { from = null, updateHash = true } = {}) {
    const sourceRoute = normalizeSourceRoute(from || this.sourceListRoute || this.currentRoute);
    this.sourceListRoute = sourceRoute;
    this.sceneStack = [{ route: sourceRoute }];
    this._setToolbarMode('sub', galleryInfo.title || `画廊 #${galleryInfo.gid}`);
    if (updateHash) {
      this.router?.push({
        type: 'gallery',
        gid: galleryInfo.gid,
        token: galleryInfo.token,
        from: sourceRoute,
      });
    }
    return this.detailScene.render(this.sceneRoot, galleryInfo);
  }

  async openReader(galleryDetailOrInfo, initialPage = 0, { from = null, updateHash = true } = {}) {
    const sourceRoute = normalizeSourceRoute(from || this.sourceListRoute || this.currentRoute);
    this.sourceListRoute = sourceRoute;
    const startPage = Math.max(0, Number.isFinite(initialPage) ? Math.floor(initialPage) : 0);
    if (updateHash) {
      this.router?.push({
        type: 'reader',
        gid: galleryDetailOrInfo.gid,
        token: galleryDetailOrInfo.token,
        pageIndex: startPage,
        from: sourceRoute,
      });
    }
    try {
      const detail = await this.readerScene.open(galleryDetailOrInfo, startPage, { notifyPageChange: true });
      // SXJ 绿E: 「观看时同步下载」— opening a gallery in the reader queues an offline download automatically.
      if (detail && this.store.getSetting('syncDownloadOnRead', false) && detail.token) {
        const gid = Number(detail.gid);
        const already = this.store.getDownloads().some((d) => Number(d.gid) === gid);
        if (!already && !this.activeDownloads.has(gid)) {
          showSnackbar('阅读时同步下载：已加入离线下载队列');
          Promise.resolve(this.startOfflineDownload(detail)).catch(() => {});
        }
      }
      return detail;
    } catch (err) {
      showSnackbar(`打开阅读器失败：${err.message}`);
      return null;
    }
  }

  /** Epix 绿E MOD "最后一页后自动打开下一本": pick the next gallery from downloads or the current gallery list. */
  openNextGallery(gallery) {
    if (!gallery) return false;
    const gid = Number(gallery.gid);
    const downloads = this.store.getDownloads();
    const curDl = downloads.find((d) => Number(d.gid) === gid);
    const open = (next) => {
      if (!next) return false;
      const from = normalizeSourceRoute(this.sourceListRoute || this.currentRoute);
      // replaceState only — avoids a second concurrent reader.open() from hashchange
      this.router?.replace({ type: 'reader', gid: next.gid, token: next.token, pageIndex: 0, from });
      this.readerScene.open(next, 0, { notifyPageChange: false }).catch((err) => showSnackbar(`打开下一本失败：${err.message}`));
      return true;
    };
    if (curDl) {
      const di = downloads.indexOf(curDl);
      if (di >= 0 && di + 1 < downloads.length) return open(downloads[di + 1]);
    }
    const queue = this.listScene?._cardItems || this.listScene?.lastResult?.galleryInfoList || [];
    const idx = queue.findIndex((g) => Number(g.gid) === gid);
    if (idx >= 0 && idx + 1 < queue.length) return open(queue[idx + 1]);
    return false;
  }

  goBack() {
    if (this.readerScene.isOpen) {
      this.readerScene.close();
      return;
    }
    if (this.sceneStack.length > 0) {
      const prev = this.sceneStack.pop();
      this.navigate(normalizeSourceRoute(prev?.route || 'home'));
      return;
    }
    // Top-level pages (downloads/settings/favorites/history) have no parent scene in the stack;
    // always let ← / back exit them to the home list instead of reloading the same page.
    if (this.currentRoute !== 'home') {
      this.navigate('home');
    }
  }

  refreshCurrentScene() {
    if (this.sceneStack.length > 0 && this.detailScene.currentDetail) {
      this.detailScene.render(this.sceneRoot, this.detailScene.currentDetail);
    } else if (this.currentRoute === 'home' && this.combinedQueries?.length) {
      this.listScene.renderCombinedSearch(this.sceneRoot, this.combinedQueries);
    } else if (this.currentRoute === 'home' || this.currentRoute === 'popular' || this.currentRoute === 'subscription') {
      this.listScene.renderGalleryList(this.sceneRoot, this.listScene.currentBuilder);
    } else {
      this.navigate(this.currentRoute);
    }
  }

  isDownloadActive(gid) {
    return this.activeDownloads.has(Number(gid));
  }

  pauseOfflineDownload(gid) {
    const job = this.activeDownloads.get(Number(gid));
    if (!job) return false;
    job.cancelled = true;
    return true;
  }

  _refreshDownloadsView() {
    if (this.currentRoute !== 'downloads' || !this.sceneRoot) return;
    this.listScene.renderDownloads(this.sceneRoot);
  }

  async deleteDownload(gid) {
    const dl = this.store.getDownloads().find((d) => Number(d.gid) === Number(gid));
    if (!dl) return false;
    const job = this.activeDownloads.get(Number(gid));
    if (job) {
      job.cancelled = true;
      try {
        await job.finished;
      } catch (_) {
        // ignore
      }
    }
    await purgeOfflineImages(dl.imageUrls || []);
    this.store.removeDownload(dl.gid);
    this._refreshDownloadsView();
    showSnackbar('已删除下载记录并清理离线缓存');
    return true;
  }

  async clearAllDownloads() {
    const list = this.store.getDownloads();
    const running = [];
    for (const dl of list) {
      const job = this.activeDownloads.get(Number(dl.gid));
      if (job) {
        job.cancelled = true;
        running.push(job.finished);
      }
    }
    if (running.length) await Promise.all(running.map((p) => p.catch(() => {})));
    await clearOfflineCache();
    for (const dl of list) this.store.removeDownload(dl.gid);
    this._refreshDownloadsView();
    showSnackbar(`已清空全部离线下载（${list.length} 本）`);
  }

  async cleanDownloadRedundancy() {
    const keep = [];
    for (const dl of this.store.getDownloads()) {
      for (const u of dl.imageUrls || []) if (u) keep.push(u);
    }
    const res = await cleanRedundantOfflineImages(keep);
    showSnackbar(res.removed > 0 ? `完成冗余清理，共清理 ${res.removed} 项` : '未发现冗余');
    return res;
  }

  async startOfflineDownload(galleryInfo) {
    const gid = Number(galleryInfo?.gid);
    if (this.activeDownloads.has(gid)) {
      showSnackbar('该画廊正在下载中');
      return;
    }
    // SXJ 绿E: mobile network warning before consuming cellular data for offline downloads
    if (this.store.getSetting('mobileNetworkWarning', true) && typeof navigator !== 'undefined' && typeof window !== 'undefined') {
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      const netType = String(conn?.type || '').toLowerCase();
      if (netType === 'cellular') {
        const ok = typeof window.confirm === 'function' ? window.confirm('当前为移动网络，离线下载将消耗流量，是否继续？') : true;
        if (!ok) {
          showSnackbar('已取消离线下载（移动网络）');
          return;
        }
      }
    }
    let detail = galleryInfo;
    try {
      if (!detail.previews?.length) {
        detail = await this.engine.getGalleryDetail(galleryInfo.gid, galleryInfo.token);
      }
    } catch (err) {
      if (galleryInfo.pages && Array.isArray(galleryInfo.imageUrls)) {
        detail = galleryInfo; // offline resume using the stored manifest
      } else {
        showSnackbar(`无法获取画廊详情：${err.message}`);
        return;
      }
    }

    const total = detail.pages || detail.previews?.length || 1;
    const existing = this.store.getDownloads().find((d) => Number(d.gid) === Number(detail.gid));
    const imageUrls = [];
    for (let i = 0; i < total; i++) {
      imageUrls.push((existing?.imageUrls && existing.imageUrls[i]) || null);
    }
    let done = imageUrls.filter(Boolean).length;
    let bytes = Number(existing?.bytes) || 0;

    this.store.upsertDownload({
      gid: detail.gid,
      token: detail.token,
      title: detail.title,
      thumb: detail.thumb,
      pages: total,
      downloadedPages: done,
      imageUrls: [...imageUrls],
      bytes,
      ...(Number.isFinite(Number(detail.category)) ? { category: Number(detail.category) } : {}),
      status: done >= total ? '已完成' : '下载中',
    });
    if (done >= total) {
      showSnackbar('该画廊已离线缓存，可在「下载」中直接离线阅读');
      this._refreshDownloadsView();
      return;
    }
    showSnackbar(`开始离线缓存：${detail.title}`);

    const job = { gid: Number(detail.gid), cancelled: false, finished: null };
    let resolveFinished = null;
    job.finished = new Promise((resolve) => { resolveFinished = resolve; });
    this.activeDownloads.set(job.gid, job);
    this._refreshDownloadsView();

    let paused = false;
    try {
      // PreviewCache resolves per-page pageUrl/pToken for >20-page galleries as well
      const previewCache = new PreviewCache({ engine: this.engine, detail });
      // EhViewer download_settings: concurrency (download_thread), delay (download_delay_2), timeout
      const threadCount = Math.max(1, Math.min(8, parseInt(this.store.getSetting('downloadThread', 3), 10) || 3));
      const delayMs = Math.max(0, Math.min(30000, parseInt(this.store.getSetting('downloadDelay', 1000), 10) || 0));
      const timeoutMs = Math.max(1000, (parseInt(this.store.getSetting('downloadTimeout', 10), 10) || 10) * 1000);
      const pending = [];
      for (let i = 0; i < total; i++) if (!imageUrls[i]) pending.push(i);
      let nextPending = 0;

      // Epix 绿E MOD: a 509 bandwidth error / IP ban aborts every active download
      let banStopped = false;
      const triggerBan = () => {
        if (banStopped) return;
        banStopped = true;
        for (const other of this.activeDownloads.values()) {
          other.banStopped = true;
          other.cancelled = true;
        }
        showSnackbar('检测到 509 / IP 封禁，已停止全部下载任务');
      };
      const worker = async () => {
        while (true) {
          if (job.cancelled) {
            paused = true;
            return;
          }
          if (banStopped) return;
          const i = pending[nextPending++];
          if (i === undefined) return;
          try {
            const pv = await previewCache.ensurePreview(i);
            if (!pv?.pageUrl) throw new Error('无法解析页面地址');
            const page = await this.engine.getGalleryPage(pv.pageUrl);
            if (!page.imageUrl) throw new Error('图片缓存失败');
            const res = await fetchImageForOffline(page.imageUrl, { timeoutMs });
            if (res && res.ban) {
              triggerBan();
              paused = true;
              return;
            }
            if (!res || !res.ok) throw new Error('图片缓存失败');
            imageUrls[i] = page.imageUrl;
            bytes += Number(res.bytes) || 0;
            done = imageUrls.filter(Boolean).length;
            this.store.upsertDownload({
              gid: detail.gid,
              downloadedPages: done,
              imageUrls: [...imageUrls],
              bytes,
              status: done >= total ? '已完成' : '下载中',
            });
            this._refreshDownloadsView();
            if (job.cancelled) {
              paused = true;
              return;
            }
          } catch (err) {
            if (isDownloadBanSignal(err && err.message)) {
              triggerBan();
              paused = true;
              return;
            }
            // continue remaining pages
          }
          if (delayMs > 0 && !job.cancelled) await sleep(delayMs);
        }
      };

      const workers = Math.max(1, Math.min(threadCount, pending.length || 1));
      await Promise.all(Array.from({ length: workers }, () => worker()));
    } finally {
      this.activeDownloads.delete(job.gid);
      resolveFinished();
    }

    const complete = done >= total;
    const stillExists = this.store.getDownloads().some((d) => Number(d.gid) === Number(detail.gid));
    if (stillExists) {
      this.store.upsertDownload({
        gid: detail.gid,
        downloadedPages: done,
        imageUrls: [...imageUrls],
        bytes,
        status: paused ? '已暂停' : complete ? '已完成' : '部分完成',
      });
    }
    this._refreshDownloadsView();
    showSnackbar(paused ? `已暂停 (${done}/${total} 页)` : `离线缓存${complete ? '完成' : '结束'} (${done}/${total} 页)`);
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  _setupInstallPrompt() {
    const btn = document.getElementById('btn-install-pwa');
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      btn?.classList.remove('eh-hidden');
    });
    btn?.addEventListener('click', async () => {
      if (!this.deferredInstallPrompt) return;
      this.deferredInstallPrompt.prompt();
      await this.deferredInstallPrompt.userChoice;
      this.deferredInstallPrompt = null;
      btn.classList.add('eh-hidden');
    });
  }
}

if (typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    window.__ehViewerApp = new EhViewerApp();
  });
}
