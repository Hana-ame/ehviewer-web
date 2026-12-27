/* Hash Router for EhViewer PWA
 * Supports:
 *   - Top-level routes: #home, #popular, #subscription, #favorites, #history, #downloads, #settings
 *   - Gallery detail:   #gallery/<gid>/<token> (optional ?from=<sourceRoute>)
 *   - Reader page:      #reader/<gid>/<token>/<page> (1-based page, optional ?from=<sourceRoute>)
 */

export const TOP_ROUTES = Object.freeze([
  'home',
  'subscription',
  'popular',
  'favorites',
  'history',
  'downloads',
  'settings',
]);

const TOP_ROUTE_SET = new Set(TOP_ROUTES);

export function normalizeSourceRoute(from) {
  const clean = String(from || '').trim().toLowerCase();
  return TOP_ROUTE_SET.has(clean) ? clean : 'home';
}

export function parseHashRoute(rawHash) {
  const stripped = String(rawHash || '').replace(/^#/, '').replace(/^\/+/, '').trim();
  if (!stripped) {
    return { type: 'top', route: 'home' };
  }

  const qIdx = stripped.indexOf('?');
  const pathPart = (qIdx >= 0 ? stripped.slice(0, qIdx) : stripped).replace(/\/+$/, '');
  const queryPart = qIdx >= 0 ? stripped.slice(qIdx + 1) : '';
  const params = new URLSearchParams(queryPart);
  const from = normalizeSourceRoute(params.get('from'));

  const galleryMatch = /^gallery\/(\d+)\/([a-fA-F0-9]+)$/i.exec(pathPart);
  if (galleryMatch) {
    return {
      type: 'gallery',
      gid: Number(galleryMatch[1]),
      token: galleryMatch[2].toLowerCase(),
      from,
    };
  }

  const readerMatch = /^reader\/(\d+)\/([a-fA-F0-9]+)(?:\/(\d+))?$/i.exec(pathPart);
  if (readerMatch) {
    const parsedPage = readerMatch[3] ? Number.parseInt(readerMatch[3], 10) : 1;
    const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
    return {
      type: 'reader',
      gid: Number(readerMatch[1]),
      token: readerMatch[2].toLowerCase(),
      page,
      pageIndex: page - 1,
      from,
    };
  }

  const lower = pathPart.toLowerCase();
  if (TOP_ROUTE_SET.has(lower)) {
    return { type: 'top', route: lower };
  }

  return { type: 'top', route: 'home' };
}

export function buildHashRoute(routeObj) {
  if (!routeObj || routeObj.type === 'top') {
    const r = normalizeSourceRoute(routeObj?.route);
    return `#${r}`;
  }

  const from = normalizeSourceRoute(routeObj.from);
  const fromSuffix = from !== 'home' ? `?from=${encodeURIComponent(from)}` : '';

  if (routeObj.type === 'gallery') {
    const gid = Number(routeObj.gid);
    const token = String(routeObj.token || '').toLowerCase();
    return `#gallery/${gid}/${token}${fromSuffix}`;
  }

  if (routeObj.type === 'reader') {
    const gid = Number(routeObj.gid);
    const token = String(routeObj.token || '').toLowerCase();
    let page = 1;
    if (Number.isFinite(routeObj.page) && routeObj.page >= 1) {
      page = Math.floor(routeObj.page);
    } else if (Number.isFinite(routeObj.pageIndex) && routeObj.pageIndex >= 0) {
      page = Math.floor(routeObj.pageIndex) + 1;
    }
    return `#reader/${gid}/${token}/${page}${fromSuffix}`;
  }

  return '#home';
}

export class HashRouter {
  constructor({ win = typeof window !== 'undefined' ? window : null, onRoute = null } = {}) {
    this.win = win;
    this.onRoute = onRoute;
    this._activeHash = '';
    this._boundHashChange = () => this._handleHashChange();
  }

  start() {
    if (!this.win) return;
    this.win.addEventListener('hashchange', this._boundHashChange);
    const current = this.getCurrentHash() || '#home';
    this._activeHash = current;
    if (!this.win.location.hash) {
      this.replace({ type: 'top', route: 'home' });
    }
    if (typeof this.onRoute === 'function') {
      this.onRoute(parseHashRoute(current), { rawHash: current, source: 'init' });
    }
  }

  destroy() {
    if (this.win) {
      this.win.removeEventListener('hashchange', this._boundHashChange);
    }
  }

  getCurrentHash() {
    return this.win?.location?.hash || '';
  }

  push(routeObj) {
    const targetHash = buildHashRoute(routeObj);
    this._activeHash = targetHash;
    if (this.win && this.win.location.hash !== targetHash) {
      this.win.location.hash = targetHash;
    }
    return targetHash;
  }

  replace(routeObj) {
    const targetHash = buildHashRoute(routeObj);
    this._activeHash = targetHash;
    if (!this.win) return targetHash;
    if (this.win.location.hash === targetHash) return targetHash;

    if (this.win.history && typeof this.win.history.replaceState === 'function') {
      const base = `${this.win.location.pathname || ''}${this.win.location.search || ''}`;
      this.win.history.replaceState(null, '', `${base}${targetHash}`);
    } else {
      this.win.location.hash = targetHash;
    }
    return targetHash;
  }

  _handleHashChange() {
    const nextHash = this.getCurrentHash() || '#home';
    if (nextHash === this._activeHash) {
      return;
    }
    this._activeHash = nextHash;
    if (typeof this.onRoute === 'function') {
      this.onRoute(parseHashRoute(nextHash), { rawHash: nextHash, source: 'hashchange' });
    }
  }
}
