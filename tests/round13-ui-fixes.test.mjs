import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderStars } from '../src/ui/components.js';
import { PreviewCache, PREVIEW_PER_PAGE } from '../src/core/preview-cache.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Round 13: half-star rating uses CSS clipped star bar instead of missing glyph', () => {
  const html = renderStars(4.5);
  assert.ok(html.includes('class="eh-star-rating"'));
  assert.ok(html.includes('class="eh-star-fill"'));
  assert.ok(html.includes('style="width:90%"'));
  assert.ok(html.includes('aria-label="4.5 / 5"'));
  assert.equal(html.includes('⯪'), false);
  const css = read('css/app.css');
  assert.ok(css.includes('.eh-star-rating'));
  assert.ok(css.includes('.eh-star-bg'));
  assert.ok(css.includes('.eh-star-fill'));
  assert.ok(css.includes('overflow: hidden'));
  const components = read('src/ui/components.js');
  assert.equal(components.includes('⯪'), false);
});

test('Round 13: preview load-more can expand past previewNum cap to all 74 pages', async () => {
  const pages = 74;
  const first = [];
  for (let i = 0; i < 20; i++) first.push({ index: i, pageUrl: `https://ex.test/s/pt0/900-${i + 1}` });
  const calls = [];
  const engine = {
    async getGalleryDetail(gid, token, pageIndex = 0) {
      calls.push(pageIndex);
      const start = pageIndex * PREVIEW_PER_PAGE;
      const end = Math.min(pages, start + PREVIEW_PER_PAGE);
      const previews = [];
      for (let i = start; i < end; i++) previews.push({ index: i, pageUrl: `https://ex.test/s/pt${pageIndex}/${gid}-${i + 1}` });
      return { gid, token, pages, previewPages: 4, previews };
    },
  };
  const cache = new PreviewCache({ engine, detail: { gid: 900, token: 'tok', pages, previewPages: 4, previews: first } });
  assert.equal(cache.totalPreviewPages, 4);
  assert.equal(cache.nextGroupToLoad, 1);
  await cache.loadNextGroup();
  await cache.loadNextGroup();
  assert.equal(cache.list().length, 60);
  assert.equal(cache.nextGroupToLoad, 3);
  await cache.loadNextGroup();
  assert.equal(cache.list().length, pages);
  assert.equal(cache.list()[pages - 1].index, pages - 1);
  assert.equal(cache.nextGroupToLoad, null);
  assert.deepEqual(calls, [1, 2, 3]);

  const detail = read('src/ui/detail-scene.js');
  assert.ok(detail.includes('_effectivePreviewLimit(d)'));
  assert.ok(detail.includes('_previewExpandedGid = d.gid'));
  assert.equal(detail.includes('loaded >= max'), false, 'load-more must not stop at previewNum');
  assert.ok(detail.includes('cache.nextGroupToLoad === null || loaded >= total'));
  assert.ok(detail.includes('_fillPreviewGrid(previewGrid, d)') || detail.includes('this._fillPreviewGrid(grid, d)'));
});

test('Round 13: top-level pages exit to home and offline reader returns to downloads list', () => {
  const app = read('src/app.js');
  assert.ok(app.includes("if (this.sceneStack.length > 0) {\n      const prev = this.sceneStack.pop();"));
  assert.ok(app.includes("if (this.currentRoute !== 'home') {\n      this.navigate('home');"));
  assert.ok(app.includes("this.router?.replace({ type: 'top', route: normalizeSourceRoute(from) })"));
  assert.ok(app.includes('this.sceneStack.length > 0 && this.detailScene.currentDetail'));
  // Store stays intact for downloads route round-trip
  const store = new AppStore(createMemoryStorage());
  assert.equal(typeof store.getDownloads, 'function');
  assert.equal(store.getSetting('previewNum', 60), 60);
});