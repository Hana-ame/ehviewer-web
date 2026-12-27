/* Floating MD2 Search Bar & Expandable Category/Advance Search Panel */

import {
  ADVANCE_SEARCH,
  CATEGORY,
  CATEGORY_META,
  LIST_MODE,
  VIEW_MODE,
  VIEW_MODE_CYCLE,
  VIEW_MODE_META,
} from '../core/constants.js';
import { ListUrlBuilder, sanitizeSearchKeyword } from '../core/url-builder.js';
import {
  TagSuggester,
  insertTagSuggestion,
} from '../core/tag-suggest.js';
import { escapeHtml, showModal, showSnackbar } from './components.js';

const SEARCH_MODE_PLACEHOLDER = {
  normal: '搜索标题 / 标签 / 上传者…',
  subscription: '在订阅中搜索…',
  uploader: '输入上传者名称（如 Hana_Ame）',
  tag: '输入单个标签（如 language:chinese）',
};

function renderSuggestionMatch(part) {
  const text = String(part?.text || '');
  const range = part?.range;
  if (!range || !Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 0 || range.end > text.length || range.start >= range.end) {
    return escapeHtml(text);
  }
  return `${escapeHtml(text.slice(0, range.start))}<mark>${escapeHtml(text.slice(range.start, range.end))}</mark>${escapeHtml(text.slice(range.end))}`;
}

export class SearchBarController {
  constructor({ store, onSearch, onCombinedSearch = null, onToggleViewMode, tagSuggester = null }) {
    this.store = store;
    this.onSearch = onSearch;
    this.onCombinedSearch = onCombinedSearch;
    this.onToggleViewMode = onToggleViewMode;
    this.selectedCategories = CATEGORY.ALL_CATEGORY;
    this.searchTab = 'normal';
    this.searchMode = 'normal'; // EhViewer SearchLayout normal mode: normal | subscription | uploader | tag

    this.input = document.getElementById('search-input');
    this.clearBtn = document.getElementById('btn-clear-search');
    this.panel = document.getElementById('search-panel');
    this.catGrid = document.getElementById('search-category-grid');
    this.advCheck = document.getElementById('chk-adv-search');
    this.advBox = document.getElementById('adv-search-box');
    this.suggestBox = document.getElementById('search-suggest');
    this._suggestHideTimer = null;
    this._lastSuggestions = [];
    this._suggestItems = [];
    this._suggestSeq = 0;
    this._activeSuggestIndex = -1;
    this._ctrlHeld = false;
    this.tagSuggester = tagSuggester || new TagSuggester();

    this._renderCategoryChips();
    this._bindEvents();
    this._setSearchMode('normal');
    this.syncViewModeButton();
    this.renderHistory();
  }

  syncViewModeButton() {
    const btn = document.getElementById('btn-view-mode');
    if (!btn) return;
    const mode = this.store.getSetting('viewMode', VIEW_MODE.WATERFALL);
    const meta = VIEW_MODE_META[mode] || VIEW_MODE_META[VIEW_MODE.WATERFALL];
    btn.textContent = meta.icon;
    btn.title = `当前视图：${meta.label}（点击切换 瀑布流/网格/列表）`;
    btn.setAttribute('aria-label', `切换视图，当前${meta.label}`);
  }

  _renderCategoryChips() {
    if (!this.catGrid) return;
    this.catGrid.innerHTML = '';
    CATEGORY_META.forEach((meta) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'eh-cat-chip';
      btn.dataset.catId = String(meta.id);
      btn.style.background = meta.color;
      btn.textContent = meta.zh;
      btn.addEventListener('click', () => {
        this.selectedCategories ^= meta.id;
        this._syncCategoryChips();
      });
      this.catGrid.appendChild(btn);
    });
    this._syncCategoryChips();
  }

  _syncCategoryChips() {
    this.catGrid?.querySelectorAll('.eh-cat-chip').forEach((btn) => {
      const id = Number(btn.dataset.catId);
      btn.classList.toggle('inactive', (this.selectedCategories & id) === 0);
    });
  }

  _bindEvents() {
    this.input?.addEventListener('input', () => {
      this.clearBtn?.classList.toggle('eh-hidden', !this.input.value);
      this.renderSuggestions();
    });

    this.input?.addEventListener('focus', () => {
      clearTimeout(this._suggestHideTimer);
      if (this._tagSuggestionsEnabled()) this.tagSuggester.ensureLoaded().catch(() => {});
      this.renderSuggestions();
    });

    this.input?.addEventListener('blur', () => {
      clearTimeout(this._suggestHideTimer);
      this._suggestHideTimer = setTimeout(() => this.hideSuggestions(), 160);
    });

    this.input?.addEventListener('keydown', (e) => {
      this._ctrlHeld = Boolean(e.ctrlKey || e.metaKey);
      this._syncSuggestExcludeState();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!this.suggestBox?.classList.contains('eh-hidden') && this._suggestItems.length) {
          e.preventDefault();
          this._moveActiveSuggestion(e.key === 'ArrowDown' ? 1 : -1);
          return;
        }
      }
      if (e.key === 'Enter') {
        if (
          this._activeSuggestIndex >= 0 &&
          this._suggestItems[this._activeSuggestIndex] &&
          !this.suggestBox.classList.contains('eh-hidden')
        ) {
          e.preventDefault();
          this._selectSuggestion(this._suggestItems[this._activeSuggestIndex], e);
          return;
        }
        e.preventDefault();
        this.hideSuggestions();
        // Main search input always performs a normal keyword search
        if (this.searchTab !== 'normal') this._setSearchTab('normal');
        this.submitSearch();
      } else if (e.key === 'Escape') {
        this.hideSuggestions();
      }
    });

    this.input?.addEventListener('keyup', (e) => {
      this._ctrlHeld = Boolean(e.ctrlKey || e.metaKey);
      this._syncSuggestExcludeState();
    });

    this.clearBtn?.addEventListener('click', () => {
      if (this.input) this.input.value = '';
      this.clearBtn.classList.add('eh-hidden');
      this.hideSuggestions();
      this.input?.focus();
    });

    document.getElementById('btn-search-expand')?.addEventListener('click', () => {
      this.panel?.classList.toggle('eh-hidden');
      this.renderHistory();
    });

    document.getElementById('btn-view-mode')?.addEventListener('click', () => {
      const current = this.store.getSetting('viewMode', VIEW_MODE.WATERFALL);
      const idx = VIEW_MODE_CYCLE.indexOf(current);
      const next = VIEW_MODE_CYCLE[(idx + 1) % VIEW_MODE_CYCLE.length];
      this.store.setSetting('viewMode', next);
      this.syncViewModeButton();
      showSnackbar(`已切换视图：${(VIEW_MODE_META[next] || {}).label || next}`);
      this.onToggleViewMode(next);
    });

    this.advCheck?.addEventListener('change', () => {
      this.advBox?.classList.toggle('eh-hidden', !this.advCheck.checked);
    });

    document.querySelectorAll('[data-search-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        this._setSearchTab(tab.dataset.searchTab);
      });
    });

    document.querySelectorAll('input[name="search-mode"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        if (radio.checked) this._setSearchMode(radio.value);
      });
    });
    document.getElementById('btn-search-mode-help')?.addEventListener('click', () => {
      showModal({
        title: '搜索模式说明 (EhViewer)',
        bodyHtml: `
          <div style="font-size:13px;line-height:1.7">
            <p><strong>普通搜索：</strong>直接按关键词搜索全站画廊。</p>
            <p><strong>订阅搜索：</strong>只在你的订阅 (Watched) 中搜索。</p>
            <p><strong>指定上传者：</strong>搜索指定上传者的全部画廊，其他搜索选项将被忽略。</p>
            <p><strong>指定标签：</strong>只接受一个标签，其他搜索选项将被忽略。</p>
          </div>
        `,
        actions: [{ label: '知道了', primary: true }],
      });
    });

    // Local image SHA-1 calculation for Image Search
    document.getElementById('input-image-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file || !crypto?.subtle) return;
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-1', buf);
      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
      const hashInput = document.getElementById('input-image-hash');
      if (hashInput) hashInput.value = hex;
      showSnackbar(`已计算 SHA-1: ${hex.slice(0, 12)}...`);
    });

    document.getElementById('btn-search-reset')?.addEventListener('click', () => {
      if (this.input) this.input.value = '';
      this.selectedCategories = CATEGORY.ALL_CATEGORY;
      this._syncCategoryChips();
      if (this.advCheck) this.advCheck.checked = false;
      this.advBox?.classList.add('eh-hidden');
      ['adv-sh', 'adv-sto', 'adv-sfl', 'adv-sfu', 'adv-sft'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.checked = false;
      });
      const mr = document.getElementById('adv-min-rating');
      if (mr) mr.value = '-1';
      ['adv-page-from', 'adv-page-to', 'input-image-hash'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      const fi = document.getElementById('input-image-file');
      if (fi) fi.value = '';
      const comboEl = document.getElementById('input-combo-queries');
      if (comboEl) comboEl.value = '';
    });

    document.getElementById('btn-search-submit')?.addEventListener('click', () => this.submitSearch());
  }

  _setSearchTab(tab) {
    const valid = tab === 'image' || tab === 'combo' ? tab : 'normal';
    this.searchTab = valid;
    document.querySelectorAll('[data-search-tab]').forEach((t) => t.classList.toggle('active', t.dataset.searchTab === valid));
    document.getElementById('search-tab-normal')?.classList.toggle('eh-hidden', valid !== 'normal');
    document.getElementById('search-tab-image')?.classList.toggle('eh-hidden', valid !== 'image');
    document.getElementById('search-tab-combo')?.classList.toggle('eh-hidden', valid !== 'combo');
  }

  _setSearchMode(mode) {
    const valid = ['normal', 'subscription', 'uploader', 'tag'].includes(mode) ? mode : 'normal';
    this.searchMode = valid;
    document.querySelectorAll('input[name="search-mode"]').forEach((r) => {
      r.checked = r.value === valid;
    });
    if (this.input) this.input.placeholder = SEARCH_MODE_PLACEHOLDER[valid];
    const hint = document.getElementById('search-mode-hint');
    if (hint) {
      hint.textContent =
        valid === 'uploader' || valid === 'tag'
          ? '此模式只使用输入框关键词，分类与高级搜索选项将被忽略（与 EhViewer 一致）'
          : valid === 'subscription'
            ? '只在订阅列表中搜索，可使用分类与高级选项'
            : '';
      hint.classList.toggle('eh-hidden', valid === 'normal');
    }
  }

  /** Sync search bar UI (keyword + mode radio) from a builder, e.g. when applying a quick search. */
  syncFromBuilder(builder) {
    if (!builder) return;
    const modeMap = {
      [LIST_MODE.NORMAL]: 'normal',
      [LIST_MODE.SUBSCRIPTION]: 'subscription',
      [LIST_MODE.UPLOADER]: 'uploader',
      [LIST_MODE.TAG]: 'tag',
    };
    const mode = modeMap[builder.mode] || 'normal';
    this._setSearchTab('normal');
    this._setSearchMode(mode);
    this.setKeyword(mode === 'normal' || mode === 'subscription' ? builder.displayKeyword : builder.keyword || '');
    if (builder.category !== undefined) {
      this.selectedCategories = builder.category === CATEGORY.NONE ? CATEGORY.ALL_CATEGORY : builder.category;
      this._syncCategoryChips();
    }
  }

  /** SXJ 绿E 多标签搜索组合页面: one query per line, merged & deduped by GID. */
  getComboQueries() {
    const raw = document.getElementById('input-combo-queries')?.value || '';
    const seen = new Set();
    const out = [];
    for (const line of raw.split(/\r?\n/)) {
      const q = sanitizeSearchKeyword(line);
      if (!q) continue;
      const key = q.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(q);
    }
    return out;
  }

  /** Search history + quick-search completion shown under the search input (SXJ). */
  _suggestTerms() {
    const q = (this.input?.value || '').trim().toLowerCase();
    const entries = [];
    const seen = new Set();
    const add = (term, source) => {
      const t = String(term || '').trim();
      if (!t) return;
      const key = t.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({ term: t, source });
    };
    for (const term of this.store.getSearchHistory?.() || []) add(term, '历史');
    for (const qs of this.store.getQuickSearches?.() || []) add(qs.keyword, qs.name || '快速搜索');
    return entries.filter((e) => !q || e.term.toLowerCase().includes(q));
  }

  _tagSuggestionsEnabled() {
    // Normal / tag / watched search all accept E-Hentai tags; uploader search does not.
    return this.searchTab === 'normal' && this.searchMode !== 'uploader';
  }

  /**
   * Show local history/quick-search matches and EhSyringe-style tag hints.
   * Empty input keeps the SXJ quick-search dropdown; non-empty input shows local
   * matches first (so existing one-click quick search still works) followed by
   * Chinese/English tag suggestions with <mark> highlights.
   */
  async renderSuggestions() {
    if (!this.suggestBox) return;
    const seq = ++this._suggestSeq;
    const raw = this.input?.value || '';
    const localItems = this._suggestTerms().map((e) => ({ type: 'local', ...e }));
    if (!raw.trim()) {
      this._renderSuggestItems(localItems.slice(0, 8), raw);
      return;
    }
    const localLimited = localItems.slice(0, 3);
    if (localLimited.length) {
      this._renderSuggestItems(localLimited, raw);
    } else {
      // Avoid leaving stale rows visible while the tag dictionary loads/queries.
      this._suggestItems = [];
      this.suggestBox.classList.add('eh-hidden');
    }
    if (!this._tagSuggestionsEnabled()) {
      if (!localLimited.length) this._renderSuggestItems([], raw);
      return;
    }
    let tags = [];
    try {
      tags = await this.tagSuggester.getSuggestions(raw, { limit: 60 });
    } catch {
      tags = [];
    }
    if (seq !== this._suggestSeq || (this.input?.value || '') !== raw) return;
    const items = [
      ...localLimited,
      ...tags.map((s) => ({ type: 'tag', ...s })),
    ];
    this._renderSuggestItems(items, raw);
  }

  _renderSuggestItems(items, raw) {
    if (!this.suggestBox) return;
    this._suggestItems = items;
    this._lastSuggestions = items;
    this._activeSuggestIndex = -1;
    if (!items.length) {
      this.hideSuggestions();
      return;
    }
    this.suggestBox.innerHTML = items
      .map((item, i) => {
        if (item.type === 'local') {
          return `<button type="button" class="eh-suggest-item eh-suggest-local" role="option" aria-selected="false" data-index="${i}" data-term="${escapeHtml(item.term)}"><span class="eh-suggest-term">${escapeHtml(item.term)}</span><span class="eh-suggest-src">${escapeHtml(item.source)}</span></button>`;
        }
        const display = TagSuggester.buildDisplay(item);
        const nsPart = display.nsLabel ? `<span class="eh-suggest-ns">${escapeHtml(display.nsLabel)}：</span>` : '';
        return `<button type="button" class="eh-suggest-item eh-suggest-tag" role="option" aria-selected="false" data-index="${i}" data-full-tag="${escapeHtml(display.fullTag)}" title="${escapeHtml(display.fullTag)}"><span class="eh-suggest-cn">${nsPart}${renderSuggestionMatch(display.cn)}</span><span class="eh-suggest-key">${renderSuggestionMatch(display.key)}</span></button>`;
      })
      .join('');
    this.suggestBox.classList.remove('eh-hidden');
    this._syncSuggestExcludeState();
    this.suggestBox.querySelectorAll('.eh-suggest-item').forEach((btn) => {
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', (e) => {
        const item = this._suggestItems[Number(btn.dataset.index)];
        this._selectSuggestion(item, e);
      });
    });
  }

  _syncSuggestExcludeState() {
    if (!this.suggestBox) return;
    const exclude = Boolean(this._ctrlHeld && !this.suggestBox.classList.contains('eh-hidden'));
    this.suggestBox.classList.toggle('eh-suggest-exclude', exclude);
  }

  _moveActiveSuggestion(delta) {
    const buttons = Array.from(this.suggestBox?.querySelectorAll('.eh-suggest-item') || []);
    if (!buttons.length) return;
    let idx = this._activeSuggestIndex;
    if (idx < 0) idx = delta > 0 ? 0 : buttons.length - 1;
    else idx = (idx + delta + buttons.length) % buttons.length;
    this._activeSuggestIndex = idx;
    buttons.forEach((btn, i) => {
      const selected = i === idx;
      btn.classList.toggle('selected', selected);
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
    });
    buttons[idx].scrollIntoView?.({ block: 'nearest' });
  }

  _selectSuggestion(item, event) {
    if (!item) return;
    clearTimeout(this._suggestHideTimer);
    if (item.type === 'local') {
      this.hideSuggestions();
      this._setSearchTab('normal');
      this.setKeyword(item.term);
      this.submitSearch();
      return;
    }
    const exclude = Boolean(event?.ctrlKey || event?.metaKey || this._ctrlHeld);
    const nextValue = insertTagSuggestion(this.input?.value || '', item, { exclude });
    this.setKeyword(nextValue);
    this.hideSuggestions();
    if (this.input) {
      this.input.focus();
      try {
        this.input.setSelectionRange(nextValue.length, nextValue.length);
      } catch (_) {
        // Some input states (e.g. hidden scene) may reject setSelectionRange.
      }
    }
  }

  hideSuggestions() {
    this.suggestBox?.classList.add('eh-hidden');
    this.suggestBox?.classList.remove('eh-suggest-exclude');
    if (this.suggestBox) this.suggestBox.innerHTML = '';
    this._suggestItems = [];
    this._activeSuggestIndex = -1;
  }

  buildCurrentListUrlBuilder() {
    const builder = new ListUrlBuilder();
    if (this.searchTab === 'image') {
      builder.mode = LIST_MODE.IMAGE_SEARCH;
      builder.hash = (document.getElementById('input-image-hash')?.value || '').trim();
      return builder;
    }

    const modeMap = {
      normal: LIST_MODE.NORMAL,
      subscription: LIST_MODE.SUBSCRIPTION,
      uploader: LIST_MODE.UPLOADER,
      tag: LIST_MODE.TAG,
    };
    const mode = modeMap[this.searchMode] || LIST_MODE.NORMAL;
    const keyword = sanitizeSearchKeyword(this.input?.value || '') || null;
    builder.mode = mode;
    builder.keyword = keyword;
    if (mode === LIST_MODE.UPLOADER || mode === LIST_MODE.TAG) {
      // EhViewer: uploader/tag modes only use the keyword, other options are ignored.
      return builder;
    }
    builder.category = this.selectedCategories === CATEGORY.ALL_CATEGORY ? CATEGORY.NONE : this.selectedCategories;

    if (this.advCheck?.checked) {
      let flags = 0;
      if (document.getElementById('adv-sh')?.checked) flags |= ADVANCE_SEARCH.SH;
      if (document.getElementById('adv-sto')?.checked) flags |= ADVANCE_SEARCH.STO;
      if (document.getElementById('adv-sfl')?.checked) flags |= ADVANCE_SEARCH.SFL;
      if (document.getElementById('adv-sfu')?.checked) flags |= ADVANCE_SEARCH.SFU;
      if (document.getElementById('adv-sft')?.checked) flags |= ADVANCE_SEARCH.SFT;
      builder.advanceSearch = flags;
      builder.minRating = Number(document.getElementById('adv-min-rating')?.value ?? -1);
      const pf = parseInt(document.getElementById('adv-page-from')?.value || '', 10);
      const pt = parseInt(document.getElementById('adv-page-to')?.value || '', 10);
      const pageFrom = Number.isNaN(pf) ? -1 : pf;
      const pageTo = Number.isNaN(pt) ? -1 : pt;
      // EhViewer SearchLayout page-range validation (search_sp_err0..3)
      if (pageFrom !== -1 && pageFrom > 1000) throw new Error('页数范围最小值不能超过 1000');
      if (pageTo !== -1 && pageTo < 10) throw new Error('页数范围最大值不能低于 10');
      if (pageFrom !== -1 && pageTo !== -1 && pageTo - pageFrom < 20) throw new Error('页数范围至少为 20 页');
      if (pageFrom !== -1 && pageTo !== -1 && pageFrom / pageTo > 0.5) throw new Error('页数范围比例不能超过 0.5');
      builder.pageFrom = pageFrom;
      builder.pageTo = pageTo;
    }
    return builder;
  }

  submitSearch() {
    if (this.searchTab === 'combo') {
      const queries = this.getComboQueries();
      if (!queries.length) {
        showSnackbar('请输入至少一个搜索条件（每行一个）');
        return;
      }
      queries.forEach((q) => this.store.addSearchHistory(q));
      this.panel?.classList.add('eh-hidden');
      if (this.onCombinedSearch) this.onCombinedSearch(queries.slice(0, 12));
      else showSnackbar('组合搜索不可用');
      return;
    }
    let builder;
    try {
      builder = this.buildCurrentListUrlBuilder();
    } catch (err) {
      showSnackbar(err.message || '搜索参数无效');
      return;
    }
    if (this.searchTab === 'image' && !builder.hash) {
      showSnackbar('请先选择图片或输入图片 SHA-1 哈希');
      return;
    }
    if ((this.searchMode === 'uploader' || this.searchMode === 'tag') && !builder.keyword) {
      showSnackbar(this.searchMode === 'uploader' ? '请输入上传者名称' : '请输入标签名');
      return;
    }
    if (builder.keyword) this.store.addSearchHistory(builder.keyword);
    this.panel?.classList.add('eh-hidden');
    this.onSearch(builder);
  }

  setKeyword(kw) {
    if (this.input) this.input.value = kw || '';
    this.clearBtn?.classList.toggle('eh-hidden', !kw);
  }

  renderHistory() {
    const host = document.getElementById('search-history-chips');
    if (!host) return;
    const hist = this.store.getSearchHistory();
    host.innerHTML = hist
      .map((term) => `<button type="button" class="eh-history-chip" data-term="${escapeHtml(term)}">${escapeHtml(term)}</button>`)
      .join('');
    host.querySelectorAll('.eh-history-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setKeyword(btn.dataset.term);
        this.submitSearch();
      });
    });
  }
}
