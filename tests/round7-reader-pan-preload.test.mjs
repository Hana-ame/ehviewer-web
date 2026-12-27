import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReaderEngine } from '../src/core/reader-engine.js';
import { READING_MODE, SCALE_MODE } from '../src/core/constants.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('ReaderEngine pan: clamp bounds follow transform-origin, reset on zoom/page/mode change', () => {
  const r = new ReaderEngine({ totalPages: 10, initialPage: 2, preloadCount: 3 });
  // Not zoomed: pan is always clamped to 0
  assert.equal(r.canPan(), false);
  assert.deepEqual(r.panTo(120, -80, 400, 600, 'center'), { x: 0, y: 0 });

  // 2.25x center origin on a 400x600 stage: ±250, ±375
  r.setZoom(2.25);
  assert.equal(r.canPan(), true);
  let p = r.panTo(9999, -9999, 400, 600, 'center');
  assert.equal(p.x, 250);
  assert.equal(p.y, -375);
  p = r.panTo(-9999, 9999, 400, 600, 'center');
  assert.equal(p.x, -250);
  assert.equal(p.y, 375);
  p = r.panTo(100, -50, 400, 600, 'center');
  assert.deepEqual(p, { x: 100, y: -50 });
  assert.equal(r.panX, 100);
  assert.equal(r.panY, -50);

  // top-left origin: scaled content extends right/down, so pan range is [-(z-1)W, 0]
  p = r.panTo(500, 500, 400, 600, 'top-left');
  assert.deepEqual(p, { x: 0, y: 0 });
  p = r.panTo(-9999, -9999, 400, 600, 'top-left');
  assert.deepEqual(p, { x: -500, y: -750 });

  // bottom-right origin: range is [0, (z-1)W]
  p = r.panTo(-9999, -9999, 400, 600, 'bottom-right');
  assert.deepEqual(p, { x: 0, y: 0 });
  p = r.panTo(9999, 9999, 400, 600, 'bottom-right');
  assert.deepEqual(p, { x: 500, y: 750 });

  // Changing zoom resets pan
  r.panTo(100, 50, 400, 600, 'center');
  r.setZoom(1);
  assert.equal(r.panX, 0);
  assert.equal(r.panY, 0);
  assert.equal(r.canPan(), false);

  // Changing zoom level resets pan; page change resets zoom+pan
  r.setZoom(2);
  r.panTo(50, 50, 400, 600, 'center');
  r.setZoom(3);
  assert.equal(r.panX, 0);
  assert.equal(r.panY, 0);
  r.panTo(50, 50, 400, 600, 'center');
  r.goToPage(3);
  assert.equal(r.zoom, 1);
  assert.equal(r.panX, 0);

  // Mode / scale change resets pan
  r.setZoom(2);
  r.panTo(40, 40, 400, 600, 'center');
  r.setReadingMode(READING_MODE.LTR);
  assert.equal(r.panX, 0);
  assert.equal(r.zoom, 1);
  r.setZoom(2);
  r.panTo(40, 40, 400, 600, 'center');
  r.setScaleMode(SCALE_MODE.FIT_WIDTH);
  assert.equal(r.panX, 0);
  assert.equal(r.zoom, 1);
});

test('ReaderEngine preload: next x images after current page (preload_image) + previous page', () => {
  const r = new ReaderEngine({ totalPages: 12, initialPage: 2, preloadCount: 4 });
  assert.deepEqual(r.getPreloadIndices(), [3, 4, 5, 6, 1]);

  // Near the end: only existing next pages + previous
  r.goToPage(10);
  assert.deepEqual(r.getPreloadIndices(), [11, 9]);

  // preload 0 disables next-page preloading (still allows previous page)
  r.preloadCount = 0;
  assert.deepEqual(r.getPreloadIndices(), [9]);
  r.preloadCount = 10;
  assert.deepEqual(r.getPreloadIndices(), [11, 9]);

  // clamping preload count to 0..10
  const over = new ReaderEngine({ totalPages: 5, preloadCount: 99 });
  assert.equal(over.preloadCount, 10);
  const neg = new ReaderEngine({ totalPages: 5, preloadCount: -3 });
  assert.equal(neg.preloadCount, 0);
});

test('Round 7 wiring: zoom pan handlers, preload warming (webtoon + normal), settings range 0-10, download batch extras, mobile warning', () => {
  const reader = read('src/ui/reader-scene.js');
  for (const token of [
    'pointerdown',
    'pointermove',
    'pointerup',
    'startPan',
    'movePan',
    'endPan',
    'setPointerCapture',
    '_suppressClickUntil',
    'translate(${this.reader.panX}px, ${this.reader.panY}px) scale(${this.reader.zoom})',
    'eh-reader-pannable',
    'canPan()',
    'panTo(',
    '_preloadedPages',
    '[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]',
    'pre.decoding =',
  ]) {
    assert.ok(reader.includes(token), `reader-scene should include ${token}`);
  }
  assert.equal(reader.includes('if (this.pageCache.has(idx)) continue;'), false, 'preload must warm images even when metadata is cached');
  // webtoon mode preloads next X pages on render and scroll sync
  const webtoonBlock = /_renderWebtoon\(stage\) \{[\s\S]*?\n  \}/.exec(reader);
  assert.ok(webtoonBlock && webtoonBlock[0].includes('_preloadImages(this.reader.getPreloadIndices())'));
  const scrollBlock = /_onWebtoonScroll\(stage\) \{[\s\S]*?\n  \}/.exec(reader);
  assert.ok(scrollBlock && scrollBlock[0].includes('_preloadImages(this.reader.getPreloadIndices())'));

  const settings = read('src/ui/settings-scene.js');
  assert.ok(settings.includes('预加载后面 x 张图片'));
  assert.ok(settings.includes('id="set-preload-pages" class="eh-input" style="width:96px" min="0" max="10"'));
  assert.ok(settings.includes("bindNumber('#set-preload-pages', 'preloadPages', { min: 0, max: 10, fallback: 3 })"));
  assert.ok(settings.includes('id="set-mobile-network-warning"'));
  assert.ok(settings.includes("bindCheck('#set-mobile-network-warning', 'mobileNetworkWarning')"));

  const css = read('css/app.css');
  assert.ok(css.includes('.eh-reader-stage:not(.webtoon) { touch-action: none; }'));
  assert.ok(css.includes('.eh-reader-stage.eh-reader-pannable { cursor: grab; }'));
  assert.ok(css.includes('-webkit-user-drag: none;'));

  const list = read('src/ui/list-scene.js');
  for (const token of ['btn-dl-start-reversed', 'btn-dl-pause-all', 'download_start_all_reversed', 'btn-dl-select-read', 'btn-dl-select-done', 'added_asc', 'title_desc']) {
    assert.ok(list.includes(token), `list-scene should include ${token}`);
  }

  const app = read('src/app.js');
  assert.ok(app.includes('mobileNetworkWarning'));
  assert.ok(app.includes("netType === 'cellular'"));
  assert.ok(app.includes('当前为移动网络，离线下载将消耗流量，是否继续？'));

  const store = new AppStore(createMemoryStorage());
  assert.equal(store.getSetting('mobileNetworkWarning'), true);
  assert.equal(store.getSetting('preloadPages'), 3);
});