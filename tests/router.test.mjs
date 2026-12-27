import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  HashRouter,
  buildHashRoute,
  parseHashRoute,
} from '../src/core/router.js';
import { EhEngine } from '../src/core/engine.js';
import { EhFilter } from '../src/core/filter.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';
import { ReaderSceneController } from '../src/ui/reader-scene.js';

function createMockWindow(initialHash = '#home') {
  const historyStack = [initialHash];
  let historyIndex = 0;
  const listeners = new Map();

  const emit = (type) => {
    for (const fn of listeners.get(type) || []) {
      fn();
    }
  };

  const win = {
    location: {
      pathname: '/ehviewer-web/',
      search: '',
      get hash() {
        return historyStack[historyIndex] || '';
      },
      set hash(val) {
        const next = val.startsWith('#') ? val : `#${val}`;
        if (next === historyStack[historyIndex]) return;
        historyStack.splice(historyIndex + 1);
        historyStack.push(next);
        historyIndex = historyStack.length - 1;
        emit('hashchange');
      },
    },
    history: {
      replaceState(_state, _title, url) {
        const idx = String(url).indexOf('#');
        const next = idx >= 0 ? String(url).slice(idx) : '';
        historyStack[historyIndex] = next;
      },
      back() {
        if (historyIndex > 0) {
          historyIndex--;
          emit('hashchange');
        }
      },
      forward() {
        if (historyIndex < historyStack.length - 1) {
          historyIndex++;
          emit('hashchange');
        }
      },
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    _getStack() {
      return [...historyStack];
    },
    _getIndex() {
      return historyIndex;
    },
  };

  return win;
}

test('Router: parseHashRoute & buildHashRoute handle top-level, gallery detail, reader page, and source list param', () => {
  assert.deepEqual(parseHashRoute(''), { type: 'top', route: 'home' });
  assert.deepEqual(parseHashRoute('#popular'), { type: 'top', route: 'popular' });
  assert.deepEqual(parseHashRoute('#unknown-route'), { type: 'top', route: 'home' });

  assert.deepEqual(parseHashRoute('#gallery/900100/AABBCCDDEE'), {
    type: 'gallery',
    gid: 900100,
    token: 'aabbccddee',
    from: 'home',
  });
  assert.deepEqual(parseHashRoute('#gallery/900100/aabbccddee?from=popular'), {
    type: 'gallery',
    gid: 900100,
    token: 'aabbccddee',
    from: 'popular',
  });

  assert.deepEqual(parseHashRoute('#reader/900100/aabbccddee/3?from=favorites'), {
    type: 'reader',
    gid: 900100,
    token: 'aabbccddee',
    page: 3,
    pageIndex: 2,
    from: 'favorites',
  });
  // Missing or zero page clamps to page 1 (pageIndex 0)
  assert.equal(parseHashRoute('#reader/900100/aabbccddee').page, 1);
  assert.equal(parseHashRoute('#reader/900100/aabbccddee/0').page, 1);

  assert.equal(buildHashRoute({ type: 'top', route: 'popular' }), '#popular');
  assert.equal(
    buildHashRoute({ type: 'gallery', gid: 900100, token: 'aabbccddee', from: 'home' }),
    '#gallery/900100/aabbccddee'
  );
  assert.equal(
    buildHashRoute({ type: 'gallery', gid: 900100, token: 'aabbccddee', from: 'popular' }),
    '#gallery/900100/aabbccddee?from=popular'
  );
  assert.equal(
    buildHashRoute({ type: 'reader', gid: 900100, token: 'aabbccddee', pageIndex: 4, from: 'popular' }),
    '#reader/900100/aabbccddee/5?from=popular'
  );
});

test('Router: push creates history entry, replace updates reader page without redundant history, and Back/Forward fires onRoute', () => {
  const win = createMockWindow('#popular');
  const events = [];
  const router = new HashRouter({
    win,
    onRoute: (parsed, meta) => events.push({ parsed, source: meta.source }),
  });

  router.start();
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].parsed, { type: 'top', route: 'popular' });

  // Open detail -> pushes history without re-triggering onRoute
  router.push({ type: 'gallery', gid: 12345, token: 'abcdef1234', from: 'popular' });
  assert.equal(win.location.hash, '#gallery/12345/abcdef1234?from=popular');
  assert.equal(win._getStack().length, 2);
  assert.equal(events.length, 1);

  // Open reader -> pushes history
  router.push({ type: 'reader', gid: 12345, token: 'abcdef1234', pageIndex: 0, from: 'popular' });
  assert.equal(win.location.hash, '#reader/12345/abcdef1234/1?from=popular');
  assert.equal(win._getStack().length, 3);

  // Flip pages 2 -> 3 -> 4 via replace(): hash updates, history length stays 3!
  router.replace({ type: 'reader', gid: 12345, token: 'abcdef1234', pageIndex: 1, from: 'popular' });
  router.replace({ type: 'reader', gid: 12345, token: 'abcdef1234', pageIndex: 2, from: 'popular' });
  router.replace({ type: 'reader', gid: 12345, token: 'abcdef1234', pageIndex: 3, from: 'popular' });
  assert.equal(win.location.hash, '#reader/12345/abcdef1234/4?from=popular');
  assert.equal(win._getStack().length, 3, 'Page turns must NOT create redundant browser history entries');

  // Browser Back -> gallery detail
  win.history.back();
  assert.equal(win.location.hash, '#gallery/12345/abcdef1234?from=popular');
  assert.equal(events.length, 2);
  assert.equal(events[1].parsed.type, 'gallery');
  assert.equal(events[1].parsed.from, 'popular');

  // Browser Back again -> source list (#popular)
  win.history.back();
  assert.equal(win.location.hash, '#popular');
  assert.equal(events.length, 3);
  assert.deepEqual(events[2].parsed, { type: 'top', route: 'popular' });

  // Browser Forward -> gallery -> reader at page 4
  win.history.forward();
  assert.equal(events[3].parsed.type, 'gallery');
  win.history.forward();
  assert.equal(events[4].parsed.type, 'reader');
  assert.equal(events[4].parsed.page, 4);

  router.destroy();
});

test('Router + ReaderScene + Real API: cold refresh on #reader/<gid>/<token>/<page> recovers from real backend and page turns sync hash', async () => {
  const requested = [];
  const mockBackend = http.createServer((req, res) => {
    const u = req.url || '/';
    requested.push(u);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (u.startsWith('/g/900100/aabbccddee/')) {
      res.end(`
        <script>var gid = 900100; var token = "aabbccddee"; var apiuid = 77; var apikey = "1122334455";</script>
        <div id="gd1"><div style="width:250px;height:350px;background:url(https://s.ehgt.org/t/9/0.jpg)"></div></div>
        <h1 id="gn">Deep Link Gallery</h1>
        <div id="gdc"><div class="cs">Doujinshi</div></div>
        <div id="gdn"><a>Tester</a></div>
        <div id="gdd"><table><tr><td>Length:</td><td>3 pages</td></tr></table></div>
        <div id="gdt">
          <a href="http://127.0.0.1:${port}/s/ptok11/900100-1"><img alt="1" src="https://s.ehgt.org/t/1.jpg" /></a>
          <a href="http://127.0.0.1:${port}/s/ptok22/900100-2"><img alt="2" src="https://s.ehgt.org/t/2.jpg" /></a>
          <a href="http://127.0.0.1:${port}/s/ptok33/900100-3"><img alt="3" src="https://s.ehgt.org/t/3.jpg" /></a>
        </div>
      `);
      return;
    }
    res.end(`<img id="img" src="https://hath.live/page.jpg" />`);
  });

  await new Promise((resolve) => mockBackend.listen(0, '127.0.0.1', resolve));
  const { port } = mockBackend.address();

  try {
    const store = new AppStore(createMemoryStorage());
    const engine = new EhEngine({
      store,
      filter: new EhFilter(),
      fetchImpl: (url, opts) => fetch(String(url).replace('https://ex.4545810.xyz', `http://127.0.0.1:${port}`), opts),
    });

    // Simulate cold refresh directly on #reader/900100/aabbccddee/2?from=popular
    const win = createMockWindow('#reader/900100/aabbccddee/2?from=popular');
    let sourceRoute = 'home';
    let router;

    const readerScene = new ReaderSceneController({
      store,
      engine,
      onPageChange: (gallery, pageIndex) => {
        router.replace({
          type: 'reader',
          gid: gallery.gid,
          token: gallery.token,
          pageIndex,
          from: sourceRoute,
        });
      },
      onClose: (gallery) => {
        router.push({
          type: 'gallery',
          gid: gallery.gid,
          token: gallery.token,
          from: sourceRoute,
        });
      },
    });

    let initPromise = Promise.resolve();
    router = new HashRouter({
      win,
      onRoute: (parsed) => {
        if (parsed.type === 'reader') {
          sourceRoute = parsed.from;
          initPromise = readerScene.open({ gid: parsed.gid, token: parsed.token }, parsed.pageIndex);
        }
      },
    });

    router.start();
    await initPromise;

    assert.ok(requested.some((p) => p.startsWith('/g/900100/aabbccddee/')), 'Cold refresh must fetch detail from real API');
    assert.equal(readerScene.isOpen, true);
    assert.equal(readerScene.reader.currentPage, 1, 'Page 2 in hash maps to 0-based pageIndex 1');
    assert.equal(win.location.hash, '#reader/900100/aabbccddee/2?from=popular');
    assert.equal(win._getStack().length, 1);

    // Turn to page 3 -> hash syncs to /3 via replaceState without adding history
    await readerScene.goToPage(2, { notifyPageChange: true });
    assert.equal(win.location.hash, '#reader/900100/aabbccddee/3?from=popular');
    assert.equal(win._getStack().length, 1);

    // Close reader -> hash moves to #gallery/900100/aabbccddee?from=popular
    readerScene.close();
    assert.equal(readerScene.isOpen, false);
    assert.equal(win.location.hash, '#gallery/900100/aabbccddee?from=popular');

    // Return to source list -> hash restores to #popular
    router.push({ type: 'top', route: sourceRoute });
    assert.equal(win.location.hash, '#popular');

    router.destroy();
  } finally {
    mockBackend.close();
  }
});
