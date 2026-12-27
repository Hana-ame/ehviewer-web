/* Reusable Material Design 2 UI Components for EhViewer PWA */

import { EhUtils } from '../core/constants.js';
import { translateFullTag } from '../core/tag-translations.js';
import { findTagHighlight, tagHighlightStyle } from '../core/tag-rules.js';
import { getThumbAspectRatio } from '../core/waterfall.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderStars(rating) {
  const r = Math.max(0, Math.min(5, Number(rating) || 0));
  const pct = Math.round((r / 5) * 1000) / 10;
  return `<span class="eh-star-rating" aria-label="${r} / 5"><span class="eh-star-bg" aria-hidden="true">★★★★★</span><span class="eh-star-fill" aria-hidden="true" style="width:${pct}%">★★★★★</span></span>`;
}

let snackbarTimer = null;
export function showSnackbar(message, durationMs = 2600) {
  const root = document.getElementById('snackbar-root');
  if (!root) return;
  root.innerHTML = `<div class="eh-snackbar">${escapeHtml(message)}</div>`;
  clearTimeout(snackbarTimer);
  snackbarTimer = setTimeout(() => {
    root.innerHTML = '';
  }, durationMs);
}

export function showModal({ title, bodyHtml, actions = [] }) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.classList.remove('eh-hidden');
  root.innerHTML = `
    <div class="eh-modal-card">
      <h3 class="eh-modal-title">${escapeHtml(title)}</h3>
      <div class="eh-modal-body">${bodyHtml}</div>
      <div class="eh-modal-actions" id="eh-modal-actions"></div>
    </div>
  `;
  const actionsWrap = root.querySelector('#eh-modal-actions');
  actions.forEach((act) => {
    const btn = document.createElement('button');
    btn.className = `eh-btn ${act.primary ? 'eh-btn-primary' : act.danger ? 'eh-btn-accent' : 'eh-btn-text'}`;
    btn.textContent = act.label;
    btn.addEventListener('click', () => {
      if (act.onClick) act.onClick(root);
      if (act.close !== false) closeModal();
    });
    actionsWrap.appendChild(btn);
  });

  root.onclick = (e) => {
    if (e.target === root) closeModal();
  };
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.classList.add('eh-hidden');
  root.innerHTML = '';
}

export function attachImageWithFallback(imgEl, rawUrl, engine) {
  if (!imgEl || !rawUrl) return;
  imgEl.referrerPolicy = 'no-referrer';
  const candidates = engine.resolveThumbCandidates ? engine.resolveThumbCandidates(rawUrl) : [rawUrl];
  if (!candidates.length) return;
  // 仅直连：不再回退任何第三方图片代理
  imgEl.src = candidates[0];
}

const LANG_SHORT = { ZH: '中', JA: '日', EN: '英', KO: '韩', RU: '俄', FR: '法', ES: '西', DE: '德' };

export function createGalleryCard(
  gi,
  {
    viewMode,
    showJpnTitle,
    tagTranslation = true,
    showPages = true,
    showTitle = true,
    showTags = false,
    tagHighlights = [],
    readingProgress = null,
    isFavorited,
    quickDownload = false,
    quickFavorite = false,
    engine,
    onOpen,
    onContext,
    onQuickDownload = null,
    onQuickFavorite = null,
  }
) {
  const catMeta = EhUtils.getCategoryMeta(gi.category);
  const title = EhUtils.getSuitableTitle(gi, showJpnTitle);
  const rankBadge = gi.popularRank
    ? `<span class="eh-cat-badge" style="background:#FF5722">#${gi.popularRank}</span>`
    : '';
  const renderTagChip = (t, cls) => {
    const hl = findTagHighlight(t, tagHighlights);
    const extraClass = hl ? ' eh-tag-highlighted' : '';
    const styleAttr = hl ? ` style="${tagHighlightStyle(hl.color)}"` : '';
    return `<span class="${cls}${extraClass}" data-tag="${escapeHtml(t)}"${styleAttr}>${escapeHtml(translateFullTag(t, tagTranslation))}</span>`;
  };
  const tagChipsHtml = (gi.simpleTags || [])
    .slice(0, 5)
    .map((t) => renderTagChip(t, 'eh-lang-badge'))
    .join('');
  const pagesBadge = showPages ? `<span class="eh-card-grid-pages">${gi.pages || '?'}P</span>` : '';

  // nhentai-style card extras: language badge, tag chips, heart (favorite) + quick download buttons
  const langBadge = gi.simpleLanguage
    ? `<span class="eh-card-lang-badge" title="语言: ${escapeHtml(gi.simpleLanguage)}">${escapeHtml(LANG_SHORT[gi.simpleLanguage] || gi.simpleLanguage)}</span>`
    : '';
  const quickFavBtn = quickFavorite
    ? `<button type="button" class="eh-card-quick-fav ${isFavorited ? 'active' : ''}" title="${isFavorited ? '移出收藏' : '快速收藏'}" aria-label="快速收藏">${isFavorited ? '❤️' : '🤍'}</button>`
    : '';
  const quickDlBtn = quickDownload
    ? '<button type="button" class="eh-card-quick-dl" title="加入离线下载" aria-label="离线下载">⬇</button>'
    : '';
  const tagsFor = (cls) =>
    showTags && (gi.simpleTags || []).length
      ? `<div class="${cls}">${(gi.simpleTags || [])
          .slice(0, 3)
          .map((t) => renderTagChip(t, 'eh-card-tag'))
          .join('')}</div>`
      : '';

  // Reading progress badge (EhViewer shows a progress bar on gallery list items;
  // Epix colours it by progress: red at the start → green once finished)
  const progTotal = Number(readingProgress?.total) || 0;
  const progPage = Number(readingProgress?.page) || 0;
  const progPct = progTotal > 0 && progPage > 0 ? Math.max(2, Math.min(100, Math.round(((progPage + 1) / progTotal) * 100))) : 0;
  const progColor = progPct > 0 ? `hsl(${Math.round((progPct / 100) * 120)}, 72%, 45%)` : '';
  const progressBar =
    progPct > 0
      ? `<span class="eh-card-progress" title="已读至 ${progPage + 1}/${progTotal} 页"><i style="width:${progPct}%;background:${progColor}"></i></span>`
      : '';
  const progressText =
    progPct > 0 ? `<span class="eh-card-progress-text" style="color:${progColor}">读至 ${progPage + 1}/${progTotal}</span>` : '';

  const el = document.createElement('article');

  if (viewMode === 'waterfall') {
    el.className = 'eh-card-wf';
    el.dataset.gid = String(gi.gid ?? '');
    const ratio = getThumbAspectRatio(gi);
    const w = 250;
    const h = Math.round(w * ratio);
    el.innerHTML = `
      <div class="eh-card-wf-thumb" style="aspect-ratio:${w} / ${h}">
        <img alt="${escapeHtml(title)}" loading="lazy" referrerpolicy="no-referrer" />
        <span class="eh-cat-badge eh-card-grid-badge" style="background:${catMeta.color}">${gi.popularRank ? `#${gi.popularRank} ` : ''}${escapeHtml(catMeta.zh)}</span>
        ${langBadge}
        ${quickFavBtn}
        ${quickDlBtn}
        ${pagesBadge}
        ${progressBar}
      </div>
      ${
        showTitle
          ? `<div class="eh-card-wf-body">
              <div class="eh-card-wf-title">${escapeHtml(title)}</div>
              ${tagsFor('eh-card-tags')}
              <div class="eh-card-wf-meta">
                <span class="eh-stars" title="${gi.rating}">${renderStars(gi.rating)}</span>
                ${gi.simpleLanguage ? `<span class="eh-lang-badge">${escapeHtml(gi.simpleLanguage)}</span>` : ''}
                <span class="eh-card-wf-uploader">${escapeHtml(gi.uploader || 'Unknown')}${isFavorited ? ' ❤️' : ''}</span>
              </div>
            </div>`
          : ''
      }
    `;
  } else if (viewMode === 'grid') {
    el.className = 'eh-card-grid';
    el.innerHTML = `
      <div class="eh-card-grid-thumb">
        <img alt="${escapeHtml(title)}" loading="lazy" referrerpolicy="no-referrer" />
        <span class="eh-cat-badge eh-card-grid-badge" style="background:${catMeta.color}">${gi.popularRank ? `#${gi.popularRank} ` : ''}${escapeHtml(catMeta.zh)}</span>
        ${langBadge}
        ${quickFavBtn}
        ${quickDlBtn}
        ${pagesBadge}
        ${progressBar}
      </div>
      ${showTitle ? `<div class="eh-card-grid-title">${escapeHtml(title)}</div>` : ''}
      ${showTitle ? tagsFor('eh-card-grid-tags') : ''}
    `;
  } else {
    el.className = 'eh-card-list';
    el.innerHTML = `
      <div class="eh-card-thumb">
        <img alt="${escapeHtml(title)}" loading="lazy" referrerpolicy="no-referrer" />
      </div>
      <div class="eh-card-body">
        <div>
          <div class="eh-card-title">${rankBadge} ${escapeHtml(title)}</div>
          <div class="eh-card-uploader">${escapeHtml(gi.uploader || 'Unknown')}${isFavorited ? ' ❤️' : ''}</div>
          ${tagChipsHtml ? `<div class="eh-card-meta-row" style="margin-bottom:6px">${tagChipsHtml}</div>` : ''}
        </div>
        <div class="eh-card-meta-row">
          <span class="eh-cat-badge" style="background:${catMeta.color}">${escapeHtml(catMeta.label)}</span>
          ${gi.simpleLanguage ? `<span class="eh-lang-badge">${escapeHtml(gi.simpleLanguage)}</span>` : ''}
          <span class="eh-stars" title="${gi.rating}">${renderStars(gi.rating)}</span>
          ${showPages ? `<span>${gi.pages || 0}P</span>` : ''}
          ${progressText}
          ${showTitle ? `<span>${escapeHtml(gi.posted || '')}</span>` : ''}
        </div>
      </div>
      <div class="eh-card-actions-mini">
        <button class="eh-icon-btn eh-card-more" title="更多操作" aria-label="更多操作">⋮</button>
      </div>
    `;
  }

  const img = el.querySelector('img');
  if (img && gi.thumb) {
    attachImageWithFallback(img, gi.thumb, engine);
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('.eh-card-more')) {
      e.stopPropagation();
      onContext(gi);
      return;
    }
    if (e.target.closest('.eh-card-quick-fav')) {
      e.stopPropagation();
      if (onQuickFavorite) onQuickFavorite(gi);
      return;
    }
    if (e.target.closest('.eh-card-quick-dl')) {
      e.stopPropagation();
      if (onQuickDownload) onQuickDownload(gi);
      return;
    }
    onOpen(gi);
  });

  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    onContext(gi);
  });

  return el;
}
