/* Gallery Detail Scene replicating Hana-ame/EhViewer MD2 Detail UI */

import { EhUtils, LIST_MODE, previewCellWidth } from '../core/constants.js';
import { findTagHighlight, normalizeTag, tagHighlightStyle } from '../core/tag-rules.js';
import { filterComments } from '../core/comment-filter.js';
import { FILTER_MODE } from '../core/filter.js';
import { PreviewCache } from '../core/preview-cache.js';
import { translateNamespace, translateTag } from '../core/tag-translations.js';
import { EhUrl } from '../core/url-builder.js';
import { attachImageWithFallback, closeModal, escapeHtml, renderStars, showModal, showSnackbar } from './components.js';

const HIGHLIGHT_PALETTE = ['#ffb300', '#ff5722', '#e91e63', '#9c27b0', '#3f51b5', '#2196f3', '#009688', '#4caf50', '#ff9800', '#795548'];

export class DetailSceneController {
  constructor({ store, engine, filter, onOpenReader, onSearchByTag, onSearchByUploader, onStartDownload, onDetailLoaded }) {
    this.store = store;
    this.engine = engine;
    this.filter = filter;
    this.onOpenReader = onOpenReader;
    this.onSearchByTag = onSearchByTag;
    this.onSearchByUploader = onSearchByUploader;
    this.onStartDownload = onStartDownload;
    this.onDetailLoaded = onDetailLoaded;
    this.currentDetail = null;
    this._previewCache = null;
    this._previewScene = null;
    this._previewExpandedGid = null;
    this._previewKeyHandler = null;
  }

  async render(root, galleryInfo, { skipFetch = false } = {}) {
    this._closePreviewScene();
    if (skipFetch && galleryInfo && galleryInfo.previews) {
      this._previewExpandedGid = null;
      this.currentDetail = galleryInfo;
      this._previewCache = new PreviewCache({ engine: this.engine, detail: galleryInfo });
      this.store.addHistory(galleryInfo);
      this._paint(root, galleryInfo);
      this.onDetailLoaded?.(galleryInfo);
      return galleryInfo;
    }

    root.innerHTML = '<div class="eh-empty">正在加载画廊详情...</div>';
    try {
      const detail = await this.engine.getGalleryDetail(galleryInfo.gid, galleryInfo.token);
      this._previewExpandedGid = null;
      if (!detail.thumb && galleryInfo.thumb) {
        detail.thumb = galleryInfo.thumb;
      }
      this.currentDetail = detail;
      this._previewCache = new PreviewCache({ engine: this.engine, detail });
      this.store.addHistory(detail);
      this._paint(root, detail);
      this.onDetailLoaded?.(detail);
      return detail;
    } catch (err) {
      root.innerHTML = `<div class="eh-empty" style="color:var(--accent)">详情加载失败：${escapeHtml(err.message)}</div>`;
      return null;
    }
  }

  _paint(root, d) {
    const showJpn = this.store.getSetting('showJpnTitle', true);
    const trans = this.store.getSetting('tagTranslation', true);
    const catMeta = EhUtils.getCategoryMeta(d.category);
    const progress = this.store.getReadingProgress(d.gid);
    const isFav = this.store.isFavorited(d.gid);
    const showComments = this.store.getSetting('showGalleryComments', true);
    const detailUrl = this.engine.ehUrl.getGalleryDetailUrl(d.gid, d.token);

    root.innerHTML = `
      <section class="eh-detail-header">
        <div class="eh-detail-cover" id="detail-cover-wrap" title="点击查看大图 (SXJ)"><img id="detail-cover-img" alt="${escapeHtml(d.title)}" referrerpolicy="no-referrer" /></div>
        <div class="eh-detail-info">
          <h2 class="eh-detail-title" id="detail-title" title="点击复制标题 (SXJ)" style="cursor:pointer">${escapeHtml(EhUtils.getSuitableTitle(d, showJpn))}</h2>
          ${d.titleJpn && d.title && d.titleJpn !== d.title ? `<div class="eh-detail-title-jpn">${escapeHtml(showJpn ? d.title : d.titleJpn)}</div>` : ''}
          <div>
            <span class="eh-cat-badge" style="background:${catMeta.color}">${escapeHtml(catMeta.label)}</span>
            <button id="btn-detail-uploader" class="eh-btn eh-btn-text" style="padding:2px 8px">👤 ${escapeHtml(d.uploader || 'Unknown')}</button>
          </div>
          <div class="eh-detail-stats">
            <span class="eh-stars">${renderStars(d.rating)} ${d.rating.toFixed(2)} (${d.ratingCount})</span>
            <span>📄 ${d.pages} 页</span>
            <span>💾 ${escapeHtml(d.size || '-')}</span>
            <span>🌐 ${escapeHtml(d.language || '-')}</span>
            <span>❤️ ${d.favoriteCount}</span>
            <span>📅 ${escapeHtml(d.posted || '')}</span>
          </div>
        </div>
      </section>

      <section class="eh-action-bar">
        <button id="btn-detail-read" class="eh-btn eh-btn-primary">📖 ${progress ? `继续阅读 (P.${progress.page + 1})` : '开始阅读'}</button>
        ${progress ? '<button id="btn-detail-reset-progress" class="eh-btn">↺ 重置进度</button>' : ''}
        <button id="btn-detail-download" class="eh-btn">⬇️ 离线下载</button>
        <button id="btn-detail-fav" class="eh-btn">${isFav ? '❤️ 已收藏' : '🤍 收藏'}</button>
        <button id="btn-detail-rate" class="eh-btn">⭐ 评分</button>
        <button id="btn-detail-similar" class="eh-btn">🔍 相似画廊</button>
        <button id="btn-detail-info" class="eh-btn">ℹ️ 详细信息</button>
        <button id="btn-detail-open" class="eh-btn">🌐 原站</button>
        <button id="btn-detail-share" class="eh-btn">🔗 分享链接</button>
      </section>

      <section class="eh-section-card" id="detail-tags-section">
        <h3 class="eh-section-title"><span>标签 (${d.simpleTags?.length || 0})</span></h3>
        <div id="detail-tags-body"></div>
      </section>

      ${
        d.torrentUrl || d.archiveUrl
          ? `<section class="eh-section-card" id="detail-links-section">
        <h3 class="eh-section-title"><span>下载链接 (Torrent / Archive)</span></h3>
        <div class="eh-detail-links">
          ${d.torrentUrl ? `<button id="btn-detail-torrent" class="eh-btn">🧲 Torrent 种子${d.torrentCount ? ` (${d.torrentCount})` : ''}</button>` : ''}
          ${d.archiveUrl ? '<button id="btn-detail-archive" class="eh-btn">🗜️ Archive 归档下载</button>' : ''}
        </div>
      </section>`
          : ''
      }

      ${
        showComments
          ? `<section class="eh-section-card" id="detail-comments-section">
        <h3 class="eh-section-title">
          <span>评论 (${d.comments?.length || 0})</span>
          <button id="btn-post-comment" class="eh-btn eh-btn-text" style="padding:2px 8px">发表评论</button>
        </h3>
        <div id="detail-comments-body"></div>
      </section>`
          : ''
      }

      <section class="eh-section-card">
        <h3 class="eh-section-title"><span id="detail-preview-title">预览 (${d.previews?.length || 0} / ${d.pages} 页)</span></h3>
        <div class="eh-preview-grid" id="detail-preview-grid"></div>
        <div id="detail-preview-more"></div>
      </section>
    `;

    const coverImg = root.querySelector('#detail-cover-img');
    const coverUrl = d.thumb || (d.previews && d.previews[0] && d.previews[0].imageUrl) || '';
    if (coverImg && coverUrl) {
      attachImageWithFallback(coverImg, coverUrl, this.engine);
    }
    root.querySelector('#detail-cover-wrap')?.addEventListener('click', () => this._openCoverDialog(d, coverUrl));
    root.querySelector('#detail-title')?.addEventListener('click', () => {
      const text = EhUtils.getSuitableTitle(d, showJpn);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(
          () => showSnackbar('已复制画廊标题'),
          () => showSnackbar(text)
        );
      } else {
        showSnackbar(text);
      }
    });
    root.querySelector('#btn-detail-reset-progress')?.addEventListener('click', () => {
      this.store.clearReadingProgress(d.gid);
      showSnackbar('已重置阅读进度');
      this._paint(root, d);
    });

    root.querySelector('#btn-detail-uploader')?.addEventListener('click', () => {
      if (d.uploader) this.onSearchByUploader(d.uploader);
    });
    root.querySelector('#btn-detail-read')?.addEventListener('click', () => {
      this.onOpenReader(d, progress ? progress.page : 0);
    });
    root.querySelector('#btn-detail-download')?.addEventListener('click', () => this.onStartDownload(d));
    root.querySelector('#btn-detail-fav')?.addEventListener('click', () => {
      const added = this.store.toggleLocalFavorite(d, -1);
      showSnackbar(added ? '已加入本地收藏' : '已移出本地收藏');
      this._paint(root, d);
    });
    root.querySelector('#btn-detail-rate')?.addEventListener('click', () => this._openRateDialog(root, d));
    root.querySelector('#btn-detail-similar')?.addEventListener('click', () => {
      const kw = EhUtils.extractTitle(d.title) || d.title;
      this.onSearchByTag(kw, LIST_MODE.NORMAL);
    });
    root.querySelector('#btn-detail-info')?.addEventListener('click', () => this._openInfoDialog(d));
    root.querySelector('#btn-post-comment')?.addEventListener('click', () => this._openCommentDialog(root, d));
    root.querySelector('#btn-detail-open')?.addEventListener('click', () => {
      window.open(detailUrl, '_blank', 'noopener');
    });
    root.querySelector('#btn-detail-share')?.addEventListener('click', () => this._shareGallery(d, detailUrl));
    root.querySelector('#btn-detail-torrent')?.addEventListener('click', () => {
      if (d.torrentUrl) window.open(d.torrentUrl, '_blank', 'noopener');
    });
    root.querySelector('#btn-detail-archive')?.addEventListener('click', () => this._openArchiveDialog(d));

    const tagsHost = root.querySelector('#detail-tags-body');
    if (!d.tags?.length) {
      tagsHost.innerHTML = '<div style="color:var(--text-muted)">暂无标签</div>';
    } else {
      d.tags.forEach((grp) => {
        const row = document.createElement('div');
        row.className = 'eh-tag-row';
        row.innerHTML = `<div class="eh-tag-ns">${escapeHtml(translateNamespace(grp.groupName, trans))}</div><div class="eh-tag-chips"></div>`;
        const chips = row.querySelector('.eh-tag-chips');
        grp.tags.forEach((t) => {
          const fullTag = `${grp.groupName}:${t}`;
          const btn = document.createElement('button');
          btn.dataset.tag = fullTag;
          const hl = findTagHighlight(fullTag, this.store.getSetting('tagHighlights', []));
          btn.className = hl ? 'eh-tag-chip eh-tag-highlighted' : 'eh-tag-chip';
          if (hl) btn.setAttribute('style', tagHighlightStyle(hl.color));
          btn.textContent = translateTag(grp.groupName, t, trans);
          btn.title = `${fullTag}（右键：筛选 / 高亮）`;
          btn.addEventListener('click', () => this.onSearchByTag(fullTag, LIST_MODE.TAG));
          btn.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            this._openTagMenu(fullTag, root, d);
          });
          chips.appendChild(btn);
        });
        tagsHost.appendChild(row);
      });
    }

    this._renderComments(root.querySelector('#detail-comments-body'), d.comments || []);

    const previewGrid = root.querySelector('#detail-preview-grid');
    if (previewGrid) {
      previewGrid.style.setProperty('--eh-preview-min', `${previewCellWidth(this._previewSize())}px`);
      this._fillPreviewGrid(previewGrid, d);
    }
    this._updatePreviewHeader(root, d);
    this._renderPreviewLoadMore(root, d);
  }

  _previewNum() {
    const raw = parseInt(this.store.getSetting('previewNum', 60), 10);
    if (Number.isNaN(raw)) return 60;
    return Math.max(0, Math.min(200, raw));
  }

  /** Initial preview_num caps the first paint; "加载更多预览" can expand beyond it up to all pages. */
  _effectivePreviewLimit(d) {
    const max = this._previewNum();
    if (max <= 0) return 0;
    if (this._previewExpandedGid !== null && Number(this._previewExpandedGid) === Number(d?.gid)) {
      return Math.max(max, Number(d?.pages) || max);
    }
    return max;
  }

  _previewSize() {
    const raw = parseInt(this.store.getSetting('previewSize', 3), 10);
    if (Number.isNaN(raw)) return 3;
    return Math.max(1, Math.min(10, raw));
  }

  _updatePreviewHeader(root, d) {
    const title = root?.querySelector('#detail-preview-title');
    if (!title) return;
    const max = this._previewNum();
    const limit = this._effectivePreviewLimit(d);
    const loaded = d.previews?.length || 0;
    if (max <= 0) {
      title.textContent = '预览 (已关闭)';
    } else if (!loaded) {
      title.textContent = '无预览';
    } else {
      title.textContent = `预览 (${Math.min(limit, loaded)} / ${d.pages || loaded} 页)`;
    }
  }

  _createPreviewCell(pv, d, { onPick } = {}) {
    const item = document.createElement('div');
    item.className = 'eh-preview-item eh-preview-scene-item';
    item.dataset.index = String(pv.index);
    if (pv.isSprite) {
      const spriteCandidates = this.engine.resolveThumbCandidates(pv.imageUrl);
      const spriteUrl = spriteCandidates[0] || pv.imageUrl;
      item.innerHTML = `
        <div class="eh-preview-thumb">
          <div style="width:${pv.width}px;height:${pv.height}px;background:url('${escapeHtml(spriteUrl)}') -${pv.offsetX}px 0 no-repeat"></div>
        </div>
        <div class="eh-preview-num">${pv.index + 1}</div>
      `;
    } else {
      item.innerHTML = `
        <div class="eh-preview-thumb"><img alt="Page ${pv.index + 1}" loading="lazy" referrerpolicy="no-referrer" /></div>
        <div class="eh-preview-num">${pv.index + 1}</div>
      `;
      const img = item.querySelector('img');
      if (img) attachImageWithFallback(img, pv.imageUrl, this.engine);
    }
    item.addEventListener('click', () => onPick?.(pv));
    return item;
  }

  _fillPreviewGrid(previewGrid, d) {
    previewGrid.innerHTML = '';
    const max = this._effectivePreviewLimit(d);
    (d.previews || []).slice(0, Math.max(0, max)).forEach((pv) => {
      // EhViewer parity: detail preview tap opens GalleryPreviewsScene (full preview grid),
      // tapping a page inside that scene starts reading from that page.
      previewGrid.appendChild(this._createPreviewCell(pv, d, { onPick: () => this._openPreviewScene(d, pv.index) }));
    });
  }

  _renderPreviewLoadMore(root, d) {
    const host = root.querySelector('#detail-preview-more');
    if (!host) return;
    host.innerHTML = '';
    const max = this._previewNum();
    const loaded = d.previews?.length || 0;
    const total = Math.max(loaded, Number(d.pages) || 0);
    const cache = this._previewCache;
    // preview_num only caps the initial grid; once the user asks for more, keep
    // lazily loading preview groups until every page in the gallery is reachable.
    if (max <= 0 || !cache || cache.nextGroupToLoad === null || loaded >= total) return;
    const remaining = Math.max(0, total - loaded);
    const btn = document.createElement('button');
    btn.id = 'btn-load-more-previews';
    btn.className = 'eh-btn';
    btn.style.cssText = 'display:block;margin:10px auto 0';
    btn.textContent = `加载更多预览（还有 ${remaining} 页）`;
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = '正在加载预览...';
      try {
        const list = await cache.loadNextGroup();
        this._previewExpandedGid = d.gid;
        d.previews = list;
        const grid = root.querySelector('#detail-preview-grid');
        if (grid) this._fillPreviewGrid(grid, d);
        this._updatePreviewHeader(root, d);
        this._renderPreviewLoadMore(root, d);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = '加载更多预览';
        showSnackbar(`加载预览失败：${err.message}`);
      }
    });
    host.appendChild(btn);
  }

  /**
   * GalleryPreviewsScene replica: full-screen numbered preview grid for every page in the
   * gallery, infinite loading of preview groups, "跳转" slider dialog, tap a page to read.
   */
  _openPreviewScene(d, startIndex = 0) {
    this._closePreviewScene();
    if (typeof document === 'undefined') return;
    const ctx = { d, observer: null, loading: false, gotoPage: Math.max(1, (Number(startIndex) || 0) + 1) };
    this._previewScene = ctx;
    let overlay = document.getElementById('preview-scene-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'preview-scene-overlay';
      overlay.className = 'eh-preview-overlay';
      document.body.appendChild(overlay);
    }
    overlay.classList.remove('eh-hidden');
    overlay.innerHTML = `
      <div class="eh-preview-topbar">
        <button id="btn-preview-back" class="eh-icon-btn eh-preview-back" title="返回 (Esc)">←</button>
        <div class="eh-preview-title">预览 <span id="preview-scene-count"></span></div>
        <button id="btn-preview-goto" class="eh-btn eh-btn-text" style="padding:4px 10px">跳转</button>
      </div>
      <div class="eh-preview-scene-body" id="preview-scene-body" style="--eh-preview-min:${previewCellWidth(this._previewSize())}px">
        <div class="eh-preview-grid" id="preview-scene-grid"></div>
        <div class="eh-preview-scene-footer" id="preview-scene-footer"></div>
      </div>
    `;
    overlay.querySelector('#btn-preview-back')?.addEventListener('click', () => this._closePreviewScene());
    overlay.querySelector('#btn-preview-goto')?.addEventListener('click', () => this._openPreviewGotoDialog(d));
    this._previewKeyHandler = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this._closePreviewScene();
      }
    };
    if (typeof window !== 'undefined') window.addEventListener('keydown', this._previewKeyHandler);
    this._renderPreviewSceneGrid(d, { scrollToIndex: startIndex });
  }

  _renderPreviewSceneGrid(d, { scrollToIndex = null } = {}) {
    const ctx = this._previewScene;
    if (!ctx) return;
    const overlay = document.getElementById('preview-scene-overlay');
    if (!overlay) return;
    const grid = overlay.querySelector('#preview-scene-grid');
    const cache = this._previewCache;
    const all = cache ? cache.list() : d.previews || [];
    // append only new cells (keeps already loaded <img> intact)
    for (let i = grid.children.length; i < all.length; i++) {
      const pv = all[i];
      grid.appendChild(
        this._createPreviewCell(pv, d, {
          onPick: (picked) => {
            this._closePreviewScene();
            this.onOpenReader(d, picked.index);
          },
        })
      );
    }
    const loaded = all.length;
    const total = d.pages || loaded;
    const countEl = overlay.querySelector('#preview-scene-count');
    if (countEl) countEl.textContent = `(${loaded} / ${total} 页)`;
    const footer = overlay.querySelector('#preview-scene-footer');
    const hasMore = Boolean(cache && cache.nextGroupToLoad !== null);
    footer.innerHTML = `
      <div class="eh-load-status">${hasMore ? `已加载 ${loaded} / ${total} 页，向下滚动继续加载` : `已全部加载 (${loaded} / ${total} 页)`}</div>
      ${
        hasMore
          ? '<button type="button" class="eh-btn eh-load-more-btn" id="btn-preview-scene-more">加载更多预览</button><div class="eh-load-sentinel" id="preview-scene-sentinel" aria-hidden="true"></div>'
          : ''
      }
    `;
    footer.querySelector('#btn-preview-scene-more')?.addEventListener('click', () => this._previewSceneLoadMore(d));
    if (ctx.observer) {
      ctx.observer.disconnect();
      ctx.observer = null;
    }
    const sentinel = footer.querySelector('#preview-scene-sentinel');
    if (sentinel && typeof IntersectionObserver !== 'undefined') {
      ctx.observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) if (entry.isIntersecting) this._previewSceneLoadMore(d);
        },
        { root: overlay.querySelector('#preview-scene-body'), rootMargin: '800px 0px' }
      );
      ctx.observer.observe(sentinel);
    }
    if (scrollToIndex !== null) {
      const target = grid.querySelector(`[data-index="${Number(scrollToIndex)}"]`);
      target?.scrollIntoView({ block: 'center' });
    }
  }

  async _previewSceneLoadMore(d) {
    const ctx = this._previewScene;
    if (!ctx || ctx.loading) return;
    const cache = this._previewCache;
    if (!cache || cache.nextGroupToLoad === null) return;
    ctx.loading = true;
    try {
      await cache.loadNextGroup();
      if (this._previewScene !== ctx) return;
      ctx.loading = false;
      this._renderPreviewSceneGrid(d);
    } catch (err) {
      ctx.loading = false;
      showSnackbar(`加载预览失败：${err.message}`);
    }
  }

  _openPreviewGotoDialog(d) {
    const total = Math.max(1, Number(d.pages) || 1);
    const cur = Math.max(1, Math.min(total, this._previewScene?.gotoPage || 1));
    showModal({
      title: '跳转到页面',
      bodyHtml: `
        <div style="display:flex;flex-direction:column;gap:10px">
          <input type="range" id="preview-goto-range" min="1" max="${total}" value="${cur}" style="width:100%" />
          <div style="display:flex;align-items:center;gap:8px">
            <span>页码</span>
            <input type="number" id="preview-goto-input" class="eh-input" min="1" max="${total}" value="${cur}" style="width:110px" />
            <span>/ ${total}</span>
          </div>
        </div>`,
      actions: [
        { label: '取消' },
        {
          label: '确定',
          primary: true,
          onClick: (rootEl) => {
            const val = parseInt(rootEl.querySelector('#preview-goto-input')?.value, 10);
            const page = Math.max(1, Math.min(total, Number.isNaN(val) ? cur : val));
            setTimeout(() => this._previewSceneGoTo(d, page - 1), 0);
          },
        },
      ],
    });
    const rootEl = document.getElementById('modal-root');
    const range = rootEl?.querySelector('#preview-goto-range');
    const input = rootEl?.querySelector('#preview-goto-input');
    range?.addEventListener('input', () => {
      if (input) input.value = range.value;
    });
    input?.addEventListener('input', () => {
      const v = parseInt(input.value, 10);
      if (range && Number.isFinite(v)) range.value = String(Math.max(1, Math.min(total, v)));
    });
  }

  async _previewSceneGoTo(d, index) {
    const ctx = this._previewScene;
    if (!ctx) return;
    const total = Math.max(1, Number(d.pages) || 1);
    const target = Math.max(0, Math.min(total - 1, Number(index) || 0));
    ctx.gotoPage = target + 1;
    const cache = this._previewCache;
    if (cache) {
      let guard = 0;
      while (!cache.getPreview(target) && cache.nextGroupToLoad !== null && guard++ < 60) {
        try {
          await cache.loadNextGroup();
        } catch (_) {
          break;
        }
      }
    }
    if (this._previewScene !== ctx) return;
    this._renderPreviewSceneGrid(d);
    const cell = document.querySelector(`#preview-scene-grid [data-index="${target}"]`);
    if (cell) {
      cell.scrollIntoView({ block: 'center', behavior: 'smooth' });
      cell.classList.add('eh-preview-flash');
      setTimeout(() => cell.classList.remove('eh-preview-flash'), 1200);
    } else {
      showSnackbar('该页预览无法加载');
    }
  }

  _closePreviewScene() {
    if (this._previewKeyHandler && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._previewKeyHandler);
    }
    this._previewKeyHandler = null;
    if (this._previewScene?.observer) this._previewScene.observer.disconnect();
    this._previewScene = null;
    const overlay = typeof document !== 'undefined' ? document.getElementById('preview-scene-overlay') : null;
    if (overlay) {
      overlay.classList.add('eh-hidden');
      overlay.innerHTML = '';
    }
  }

  /** SXJ 绿E "封面图像对话框": tap the cover to view the full image in a modal. */
  _openCoverDialog(d, coverUrl) {
    if (!coverUrl) return;
    showModal({
      title: EhUtils.getSuitableTitle(d, this.store.getSetting('showJpnTitle', true)),
      bodyHtml:
        '<div style="text-align:center"><img id="cover-dialog-img" alt="cover" referrerpolicy="no-referrer" style="max-width:100%;max-height:70vh;border-radius:8px;box-shadow:var(--shadow-2)" /></div>',
      actions: [{ label: '关闭', primary: true }],
    });
    const img = document.getElementById('cover-dialog-img');
    if (img) attachImageWithFallback(img, coverUrl, this.engine);
  }

  _renderComments(host, comments) {
    if (!host) return;
    const threshold = Number(this.store.getSetting('commentThreshold', -101));
    const blacklist = this.store.getSetting('commentBlacklist', '');
    const { visible, hiddenByThreshold, hiddenByBlacklist } = filterComments(comments, { threshold, blacklist });
    if (!visible.length) {
      const parts = [];
      if (hiddenByThreshold) parts.push(`${hiddenByThreshold} 条分数 ≤ ${threshold}`);
      if (hiddenByBlacklist) parts.push(`${hiddenByBlacklist} 条黑名单用户`);
      host.innerHTML = `<div style="color:var(--text-muted);font-size:13px">${
        parts.length ? `已隐藏 ${parts.join('、')} 的评论` : '暂无评论'
      }</div>`;
      return;
    }
    const notes = [];
    if (hiddenByThreshold) notes.push(`按分数阈值 (${threshold}) 隐藏 ${hiddenByThreshold} 条`);
    if (hiddenByBlacklist) notes.push(`按评论黑名单隐藏 ${hiddenByBlacklist} 条`);
    host.innerHTML =
      visible
        .map(
          (c) => `
      <div class="eh-comment-item">
        <div class="eh-comment-head">
          <span><strong>${escapeHtml(c.user)}</strong>${c.isUploader ? ' [上传者]' : ''} · ${escapeHtml(c.posted)}</span>
          <span>${c.score >= 0 ? `+${c.score}` : c.score}</span>
        </div>
        <div class="eh-comment-body">${escapeHtml(c.comment)}</div>
      </div>`
        )
        .join('') +
      (notes.length
        ? `<div style="color:var(--text-muted);font-size:12px;padding-top:6px">已隐藏评论：${notes.join(' · ')}</div>`
        : '');
  }

  _shareGallery(d, detailUrl) {
    const title = EhUtils.getSuitableTitle(d, this.store.getSetting('showJpnTitle', true));
    const shareData = { title, text: title, url: detailUrl };
    const copy = () => {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(detailUrl).then(
          () => showSnackbar('已复制画廊链接'),
          () => showSnackbar(detailUrl)
        );
      } else {
        showSnackbar(detailUrl);
      }
    };
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      navigator.share(shareData).catch(() => copy());
    } else {
      copy();
    }
  }

  _openRateDialog(root, d) {
    showModal({
      title: '为画廊评分',
      bodyHtml: `
        <div style="display:flex;align-items:center;gap:12px">
          <input id="rate-range" type="range" min="0.5" max="5" step="0.5" value="4.5" style="flex:1" />
          <strong id="rate-val">4.5 ★</strong>
        </div>
      `,
      actions: [
        { label: '取消' },
        {
          label: '提交评分',
          primary: true,
          onClick: async (modalRoot) => {
            const val = Number(modalRoot.querySelector('#rate-range')?.value || 4.5);
            try {
              const res = await this.engine.rateGallery(d.apiUid, d.apiKey, d.gid, d.token, val);
              d.rating = res.rating || val;
              d.ratingCount = res.ratingCount || d.ratingCount + 1;
              showSnackbar(`评分成功：${val} ★`);
              this._paint(root, d);
            } catch (err) {
              showSnackbar(`评分失败：${err.message}`);
            }
          },
        },
      ],
    });
    const slider = document.getElementById('rate-range');
    const valEl = document.getElementById('rate-val');
    slider?.addEventListener('input', () => {
      if (valEl) valEl.textContent = `${slider.value} ★`;
    });
  }

  _openArchiveDialog(d) {
    const base = d.archiveUrl;
    if (!base) return;
    const sep = base.includes('?') ? '&' : '?';
    const originalUrl = `${base}${sep}or=1`;
    const resampleUrl = `${base}${sep}or=0`;
    showModal({
      title: `归档下载：${d.title}`,
      bodyHtml: `
        <div style="display:flex;flex-direction:column;gap:10px;font-size:13px">
          <div><strong>画廊：</strong><span id="archive-gallery-title">${escapeHtml(d.title)}</span></div>
          <div id="archive-gallery-meta" style="color:var(--text-muted)">${d.pages || 0} 页${d.size ? ` · ${escapeHtml(d.size)}` : ''} · 归档下载消耗 GP/配额，页面无余额时以站点侧栏配额为准</div>
          <div style="display:flex;flex-direction:column;gap:6px">
            <button type="button" id="btn-archive-original" class="eh-btn eh-btn-primary">下载原图归档 (Original)</button>
            <button type="button" id="btn-archive-resample" class="eh-btn">下载重采样归档 (Resample)</button>
          </div>
          <div style="font-size:12px;color:var(--text-muted);word-break:break-all">原始链接：<span id="archive-link-preview">${escapeHtml(base)}</span></div>
        </div>
      `,
      actions: [
        {
          label: '复制链接',
          close: false,
          onClick: async () => {
            try {
              await navigator.clipboard?.writeText(originalUrl);
              showSnackbar('已复制归档下载链接');
            } catch (_) {
              showSnackbar(originalUrl);
            }
          },
        },
        { label: '关闭', primary: true },
      ],
    });
    const openArchive = (url, label) => {
      window.open(url, '_blank', 'noopener');
      showSnackbar(`已在新标签打开${label}归档下载（需登录并消耗配额）`);
      closeModal();
    };
    document.getElementById('btn-archive-original')?.addEventListener('click', () => openArchive(originalUrl, '原图'));
    document.getElementById('btn-archive-resample')?.addEventListener('click', () => openArchive(resampleUrl, '重采样'));
  }

  _openCommentDialog(root, d) {
    showModal({
      title: '发表评论',
      bodyHtml: `<textarea id="comment-textarea" class="eh-input" rows="4" placeholder="输入评论内容..."></textarea>`,
      actions: [
        { label: '取消' },
        {
          label: '发送',
          primary: true,
          onClick: async (modalRoot) => {
            const txt = (modalRoot.querySelector('#comment-textarea')?.value || '').trim();
            if (!txt) return;
            try {
              const updated = await this.engine.commentGallery(d.gid, d.token, txt);
              d.comments = [...(d.comments || []), ...updated];
              this._paint(root, d);
              showSnackbar('评论已发送');
            } catch (err) {
              showSnackbar(`发送失败：${err.message}`);
            }
          },
        },
      ],
    });
  }

  _openInfoDialog(d) {
    const url = this.engine.ehUrl.getGalleryDetailUrl(d.gid, d.token);
    showModal({
      title: '画廊详细信息',
      bodyHtml: `
        <div style="font-size:13px;display:flex;flex-direction:column;gap:6px">
          <div><strong>GID:</strong> ${d.gid}</div>
          <div><strong>Token:</strong> <code>${escapeHtml(d.token)}</code></div>
          <div><strong>标题:</strong> ${escapeHtml(d.title)}</div>
          <div><strong>日文标题:</strong> ${escapeHtml(d.titleJpn || '-')}</div>
          <div><strong>封面 URL:</strong> <code style="word-break:break-all">${escapeHtml(d.thumb || '-')}</code></div>
          <div><strong>后端链接:</strong> <code style="word-break:break-all">${escapeHtml(url)}</code></div>
          <div><strong>Torrent:</strong> <code style="word-break:break-all">${escapeHtml(d.torrentUrl || '-')}</code></div>
          <div><strong>Archive:</strong> <code style="word-break:break-all">${escapeHtml(d.archiveUrl || '-')}</code></div>
          <div><strong>页数 / 大小:</strong> ${d.pages} 页 / ${escapeHtml(d.size || '-')}</div>
        </div>
      `,
      actions: [{ label: '关闭', primary: true }],
    });
  }

  _addTagFilterRule(mode, fullTag, root, d) {
    const pattern = normalizeTag(fullTag);
    const rules = this.store.getSetting('tagFilterRules', []);
    const exists = rules.some((r) => normalizeTag(r.pattern) === pattern && (r.mode === 'include' ? 'include' : 'exclude') === mode);
    if (!exists) {
      rules.push({
        id: `tfr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        mode,
        pattern,
        enabled: true,
      });
      this.store.setSetting('tagFilterRules', rules);
    }
    showSnackbar(`${mode === 'include' ? '已加入包含筛选' : '已加入排除筛选'}：${pattern}`);
    if (root && d) this._paint(root, d);
  }

  _toggleTagHighlight(fullTag, root, d) {
    const pattern = normalizeTag(fullTag);
    const rules = this.store.getSetting('tagHighlights', []);
    const idx = rules.findIndex((r) => normalizeTag(r.pattern) === pattern);
    if (idx >= 0) {
      rules.splice(idx, 1);
      this.store.setSetting('tagHighlights', rules);
      showSnackbar(`已取消高亮：${pattern}`);
    } else {
      const color = HIGHLIGHT_PALETTE[rules.length % HIGHLIGHT_PALETTE.length];
      rules.push({
        id: `th_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        pattern,
        color,
        enabled: true,
      });
      this.store.setSetting('tagHighlights', rules);
      showSnackbar(`已高亮标签：${pattern}`);
    }
    if (root && d) this._paint(root, d);
  }

  _openTagMenu(fullTag, root = null, d = null) {
    showModal({
      title: fullTag,
      bodyHtml: `<div style="display:flex;flex-direction:column;gap:8px" id="tag-menu-actions"></div>`,
      actions: [{ label: '关闭' }],
    });
    const host = document.getElementById('tag-menu-actions');
    const highlights = this.store.getSetting('tagHighlights', []);
    const isHighlighted = highlights.some((r) => normalizeTag(r.pattern) === normalizeTag(fullTag));
    const items = [
      { label: '🔍 搜索此标签', fn: () => this.onSearchByTag(fullTag, LIST_MODE.TAG) },
      { label: '＋ 加入包含筛选（只看含此标签）', fn: () => this._addTagFilterRule('include', fullTag, root, d) },
      { label: '－ 加入排除筛选（隐藏含此标签）', fn: () => this._addTagFilterRule('exclude', fullTag, root, d) },
      { label: isHighlighted ? '🎨 取消高亮此标签' : '🎨 高亮此标签', fn: () => this._toggleTagHighlight(fullTag, root, d) },
      { label: '🚫 加入黑名单过滤', fn: () => {
        this.filter.addRule(FILTER_MODE.TAG, fullTag, true);
        this.store.setFilters(this.filter.rules);
        showSnackbar(`已屏蔽标签: ${fullTag}`);
      }},
      { label: '📖 查看 EhWiki 定义', fn: () => window.open(EhUrl.getTagDefinitionUrl(fullTag), '_blank') },
    ];
    items.forEach((it) => {
      const btn = document.createElement('button');
      btn.className = 'eh-btn';
      btn.style.textAlign = 'left';
      btn.textContent = it.label;
      btn.addEventListener('click', () => {
        document.getElementById('modal-root')?.classList.add('eh-hidden');
        it.fn();
      });
      host.appendChild(btn);
    });
  }
}
