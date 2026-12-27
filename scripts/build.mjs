#!/usr/bin/env node
/**
 * Build the static PWA bundle for Cloudflare Pages.
 *
 * The app is dependency-free native ES Modules; the build step copies only
 * runtime files into dist/, verifies every app-shell asset referenced by
 * index.html and sw.js exists, and keeps Cloudflare Pages _headers in sync.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');

const FILES = ['index.html', 'manifest.webmanifest', 'sw.js', '_headers'];
const DIRS = ['css', 'src', 'icons', 'data'];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const file of FILES) {
  const src = path.join(ROOT, file);
  if (!fs.existsSync(src)) throw new Error(`[build] missing required file: ${file}`);
  fs.copyFileSync(src, path.join(OUT, file));
}
for (const dir of DIRS) {
  const src = path.join(ROOT, dir);
  if (!fs.existsSync(src)) throw new Error(`[build] missing required directory: ${dir}`);
  fs.cpSync(src, path.join(OUT, dir), { recursive: true });
}

// Verify relative href/src references in index.html resolve inside dist/.
const html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
const htmlRefs = [...html.matchAll(/(?:href|src)="\.\/([^"#?]+)"/g)].map((m) => m[1]);
for (const ref of new Set(htmlRefs)) {
  if (!fs.existsSync(path.join(OUT, ref))) throw new Error(`[build] index.html references missing asset: ${ref}`);
}

// Verify every Service Worker app-shell precache entry exists in dist/.
const sw = fs.readFileSync(path.join(OUT, 'sw.js'), 'utf8');
const shellMatch = sw.match(/APP_SHELL_ASSETS\s*=\s*\[([\s\S]*?)\];/);
if (!shellMatch) throw new Error('[build] cannot find APP_SHELL_ASSETS in sw.js');
const shellAssets = [...shellMatch[1].matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean);
for (const asset of shellAssets) {
  if (!fs.existsSync(path.join(OUT, asset))) throw new Error(`[build] sw.js APP_SHELL_ASSETS references missing asset: ${asset}`);
}

// Guard against serving the wrong site on the custom domain.
const headers = fs.readFileSync(path.join(OUT, '_headers'), 'utf8');
if (!headers.includes('/sw.js') || !headers.includes('no-cache')) {
  throw new Error('[build] _headers must disable caching for /sw.js');
}

let fileCount = 0;
let totalBytes = 0;
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else {
      fileCount += 1;
      totalBytes += fs.statSync(full).size;
    }
  }
};
walk(OUT);

console.log(
  `[build] dist ready: ${fileCount} files, ${(totalBytes / 1024).toFixed(1)} KiB ` +
    `(html refs: ${new Set(htmlRefs).size}, sw precache: ${shellAssets.length})`
);