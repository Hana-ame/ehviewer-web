import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = buf.subarray(0, 8);
  assert.deepEqual(
    [...sig],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    `${filePath} must have valid PNG magic bytes`
  );
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

test('PWA Manifest: valid JSON with all installability requirements', () => {
  const manifestPath = path.join(ROOT, 'manifest.webmanifest');
  assert.ok(fs.existsSync(manifestPath), 'manifest.webmanifest must exist');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.ok(manifest.name && manifest.name.length > 0);
  assert.ok(manifest.short_name && manifest.short_name.length > 0);
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.start_url);
  assert.ok(manifest.scope);
  assert.match(manifest.theme_color, /^#[0-9a-fA-F]{6}$/);
  assert.match(manifest.background_color, /^#[0-9a-fA-F]{6}$/);
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 3);

  const has192 = manifest.icons.some((i) => i.sizes === '192x192' && i.type === 'image/png');
  const has512 = manifest.icons.some((i) => i.sizes === '512x512' && i.type === 'image/png');
  const hasMaskable = manifest.icons.some((i) => String(i.purpose || '').includes('maskable'));
  assert.ok(has192, 'Must declare 192x192 PNG icon');
  assert.ok(has512, 'Must declare 512x512 PNG icon');
  assert.ok(hasMaskable, 'Must declare maskable icon');

  for (const icon of manifest.icons) {
    const abs = path.join(ROOT, icon.src.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs), `Icon missing: ${icon.src}`);
    const [w, h] = icon.sizes.split('x').map(Number);
    const dims = readPngDimensions(abs);
    assert.equal(dims.width, w, `Icon width mismatch for ${icon.src}`);
    assert.equal(dims.height, h, `Icon height mismatch for ${icon.src}`);
  }
});

test('index.html: contains required PWA meta tags, manifest link, and valid asset references', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<link[^>]+rel="manifest"[^>]+href="\.\/manifest\.webmanifest"/);
  assert.match(html, /<meta[^>]+name="theme-color"/);
  assert.match(html, /<meta[^>]+name="viewport"/);
  assert.match(html, /<link[^>]+rel="apple-touch-icon"/);
  assert.match(html, /<script[^>]+type="module"[^>]+src="\.\/src\/app\.js"/);

  // Verify every local href/src in index.html exists on disk
  const assetRe = /(?:href|src)="(\.\/[^"]+)"/g;
  let m;
  while ((m = assetRe.exec(html)) !== null) {
    const rel = m[1].replace(/^\.\//, '');
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Referenced asset missing: ${rel}`);
  }
});

test('sw.js: every asset listed in APP_SHELL_ASSETS exists on disk', () => {
  const swText = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const block = /const APP_SHELL_ASSETS = \[([\s\S]*?)\];/.exec(swText);
  assert.ok(block, 'APP_SHELL_ASSETS array must exist in sw.js');
  const entries = [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(entries.length >= 15, 'Should precache all app shell modules');

  for (const entry of entries) {
    if (entry === './') continue;
    const rel = entry.replace(/^\.\//, '');
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `SW precache asset missing on disk: ${entry}`);
  }
});

test('DOM Contract: all static IDs queried in app.js/drawers.js/search-bar.js exist in index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const requiredIds = [
    'app',
    'drawer-backdrop',
    'left-drawer',
    'right-drawer',
    'left-drawer-nav',
    'quicksearch-list',
    'btn-site-switch',
    'btn-add-quicksearch',
    'btn-install-pwa',
    'drawer-network-status',
    'search-bar-container',
    'search-input',
    'btn-clear-search',
    'btn-search-expand',
    'btn-view-mode',
    'btn-quicksearch-open',
    'search-panel',
    'search-category-grid',
    'chk-adv-search',
    'adv-search-box',
    'sub-toolbar',
    'sub-toolbar-title',
    'btn-back',
    'scene-root',
    'fab-stack',
    'fab-jump',
    'fab-refresh',
    'reader-overlay',
    'modal-root',
    'snackbar-root',
  ];
  for (const id of requiredIds) {
    assert.ok(html.includes(`id="${id}"`), `Missing DOM element id="${id}" in index.html`);
  }
});
