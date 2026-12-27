/* Left Navigation Drawer & Right Quick-Search Drawer with edge-swipe gestures */

import { SITE_E, SITE_EX } from '../core/constants.js';
import { escapeHtml, showSnackbar } from './components.js';

export class DrawerController {
  constructor({ store, onNavigate, onApplyQuickSearch, onSaveQuickSearch, onSiteSwitch }) {
    this.store = store;
    this.onNavigate = onNavigate;
    this.onApplyQuickSearch = onApplyQuickSearch;
    this.onSaveQuickSearch = onSaveQuickSearch;
    this.onSiteSwitch = onSiteSwitch;

    this.leftDrawer = document.getElementById('left-drawer');
    this.rightDrawer = document.getElementById('right-drawer');
    this.backdrop = document.getElementById('drawer-backdrop');
    this.qsList = document.getElementById('quicksearch-list');

    this._bindEvents();
    this.syncHeader();
    this.renderQuickSearches();
  }

  _bindEvents() {
    document.getElementById('btn-menu')?.addEventListener('click', () => this.openLeft());
    document.getElementById('btn-quicksearch-open')?.addEventListener('click', () => this.openRight());
    this.backdrop?.addEventListener('click', () => this.closeAll());

    document.getElementById('left-drawer-nav')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.eh-nav-item');
      if (!btn) return;
      const route = btn.dataset.route;
      this.setActiveNav(route);
      this.closeAll();
      this.onNavigate(route);
    });

    document.getElementById('btn-site-switch')?.addEventListener('click', () => {
      const next = this.store.getSetting('gallerySite', SITE_E) === SITE_E ? SITE_EX : SITE_E;
      this.store.setSetting('gallerySite', next);
      this.syncHeader();
      showSnackbar(`已切换至 ${next === SITE_EX ? 'ExHentai' : 'E-Hentai'}`);
      this.onSiteSwitch(next);
    });

    document.getElementById('btn-add-quicksearch')?.addEventListener('click', () => {
      this.onSaveQuickSearch();
      this.renderQuickSearches();
    });

    // Edge-swipe gesture (EhViewer FullDraggableDrawer habit)
    let startX = 0;
    let startY = 0;
    document.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    }, { passive: true });

    document.addEventListener('touchend', (e) => {
      if (!e.changedTouches.length) return;
      const endX = e.changedTouches[0].clientX;
      const endY = e.changedTouches[0].clientY;
      const dx = endX - startX;
      const dy = Math.abs(endY - startY);
      if (dy > 60) return;
      const readerOpen = !document.getElementById('reader-overlay')?.classList.contains('eh-hidden');
      if (readerOpen) return;

      if (startX < 28 && dx > 60) {
        this.openLeft();
      } else if (startX > window.innerWidth - 28 && dx < -60) {
        this.openRight();
      }
    }, { passive: true });
  }

  openLeft() {
    this.rightDrawer?.classList.remove('open');
    this.leftDrawer?.classList.add('open');
    this.backdrop?.classList.add('open');
  }

  openRight() {
    this.leftDrawer?.classList.remove('open');
    this.rightDrawer?.classList.add('open');
    this.backdrop?.classList.add('open');
    this.renderQuickSearches();
  }

  closeAll() {
    this.leftDrawer?.classList.remove('open');
    this.rightDrawer?.classList.remove('open');
    this.backdrop?.classList.remove('open');
  }

  setActiveNav(route) {
    document.querySelectorAll('#left-drawer-nav .eh-nav-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === route);
    });
  }

  syncHeader() {
    const userEl = document.getElementById('drawer-username');
    const epEl = document.getElementById('drawer-endpoint');
    const siteBtn = document.getElementById('btn-site-switch');
    const isEx = this.store.getSetting('gallerySite', SITE_E) === SITE_EX;
    if (userEl) userEl.textContent = this.store.getSetting('displayName', '游客模式');
    if (epEl) epEl.textContent = `${this.store.getActiveEndpoint()}${this.store.getSetting('mockMode', false) ? ' (演示)' : ''}`;
    if (siteBtn) siteBtn.textContent = isEx ? 'ExHentai' : 'E-Hentai';
  }

  renderQuickSearches() {
    if (!this.qsList) return;
    const list = this.store.getQuickSearches();
    if (!list.length) {
      this.qsList.innerHTML = '<div class="eh-empty">暂无快速搜索，点击右上角 ＋ 保存当前条件</div>';
      return;
    }
    this.qsList.innerHTML = '';
    list.forEach((qs) => {
      const row = document.createElement('div');
      row.className = 'eh-qs-item';
      row.innerHTML = `
        <div style="min-width:0">
          <div class="eh-qs-name">${escapeHtml(qs.name)}</div>
          <div class="eh-qs-sub">${escapeHtml(qs.keyword || '全部分类')}</div>
        </div>
        <button class="eh-icon-btn eh-qs-del" title="删除">✕</button>
      `;
      row.addEventListener('click', (e) => {
        if (e.target.closest('.eh-qs-del')) {
          e.stopPropagation();
          this.store.removeQuickSearch(qs.id);
          this.renderQuickSearches();
          return;
        }
        this.closeAll();
        this.onApplyQuickSearch(qs);
      });
      this.qsList.appendChild(row);
    });
  }
}
