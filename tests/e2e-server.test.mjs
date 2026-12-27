import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { EhEngine } from '../src/core/engine.js';
import { EhFilter } from '../src/core/filter.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectJsFiles(full, out);
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) out.push(full);
  }
  return out;
}

test('Syntax Integrity: every .js and .mjs file passes node --check with zero syntax errors', () => {
  const files = collectJsFiles(ROOT);
  assert.ok(files.length >= 20, `Expected >= 20 JS files, found ${files.length}`);
  for (const f of files) {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  }
});

test('E2E HTTP Server: serves PWA shell, manifest, service worker, CSS, JS modules, and PNG icons with valid MIME types', async () => {
  const mimeMap = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.webmanifest': 'application/manifest+json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
  };

  const server = http.createServer((req, res) => {
    const clean = decodeURIComponent((req.url || '/').split('?')[0]);
    const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '');
    const fp = path.join(ROOT, rel);
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { 'Content-Type': mimeMap[path.extname(fp)] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    } else {
      res.writeHead(404);
      res.end('Not Found');
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const checks = [
      ['/', 'text/html'],
      ['/manifest.webmanifest', 'application/manifest+json'],
      ['/sw.js', 'text/javascript'],
      ['/css/app.css', 'text/css'],
      ['/src/app.js', 'text/javascript'],
      ['/src/core/engine.js', 'text/javascript'],
      ['/src/core/parsers.js', 'text/javascript'],
      ['/icons/icon-192.png', 'image/png'],
      ['/icons/icon-512.png', 'image/png'],
      ['/icons/icon-maskable-512.png', 'image/png'],
      ['/icons/favicon.svg', 'image/svg+xml'],
    ];

    for (const [route, expectedMime] of checks) {
      const res = await fetch(`${base}${route}`);
      assert.equal(res.status, 200, `Expected 200 for ${route}`);
      assert.ok(
        (res.headers.get('content-type') || '').includes(expectedMime),
        `MIME mismatch on ${route}: got ${res.headers.get('content-type')}`
      );
      const buf = await res.arrayBuffer();
      assert.ok(buf.byteLength > 0, `Empty response for ${route}`);
    }
  } finally {
    server.close();
  }
});

test('E2E Simulated Backend: EhEngine executes live HTTP list -> detail -> page -> rate flow against local mock backend', async () => {
  const mockBackend = http.createServer((req, res) => {
    const url = req.url || '/';
    if (url.startsWith('/g/900100/aabbccddee/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`
        <script>var gid = 900100; var token = "aabbccddee"; var apiuid = 77; var apikey = "1122334455";</script>
        <div id="gd1"><div style="width:250px; height:350px; background:url(https://s.ehgt.org/t/9/0.jpg)"></div></div>
        <h1 id="gn">Live E2E Gallery</h1>
        <h1 id="gj">ライブE2E画廊</h1>
        <div id="gdc"><div class="cs">Doujinshi</div></div>
        <div id="gdn"><a>LiveUploader</a></div>
        <div id="gdd"><table><tr><td>Length:</td><td>2 pages</td></tr><tr><td>File Size:</td><td>10 MiB</td></tr></table></div>
        <td id="rating_label">Average: 4.50</td><span id="rating_count">10</span>
        <div id="gdt"><a href="http://127.0.0.1:${port}/s/ptok11/900100-1"><img alt="1" src="https://s.ehgt.org/t/1.jpg" /></a></div>
      `);
      return;
    }
    if (url.startsWith('/s/ptok11/900100-1')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`
        <script>var showkey="livekey001";</script>
        <img id="img" src="https://hath.live/page1.jpg" style="width:1000px" />
        <a onclick="return nl('55-66')">Reload</a>
      `);
      return;
    }
    if (url.startsWith('/api.php')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ rating_avg: 4.8, rating_cnt: 11 }));
      return;
    }
    // Gallery list
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`
      <a id="unext" href="/?next=899999">Next</a>
      <table class="itg gltc">
        <tr>
          <td><div class="cn">Doujinshi</div></td>
          <td><div class="glthumb"><img src="https://s.ehgt.org/t/9/0.jpg" style="height:350px;width:250px"/></div><div id="posted_900100">2026-12-26 00:00</div></td>
          <td class="glname"><a href="http://127.0.0.1:${port}/g/900100/aabbccddee/"><div class="glink">Live E2E Gallery</div></a></td>
          <td><div><a href="/uploader/LiveUploader">LiveUploader</a></div><div>2 pages</div></td>
        </tr>
      </table>
    `);
  });

  await new Promise((resolve) => mockBackend.listen(0, '127.0.0.1', resolve));
  const { port } = mockBackend.address();

  try {
    const store = new AppStore(createMemoryStorage());
    store.setSetting('mockMode', false);
    const engine = new EhEngine({
      store,
      filter: new EhFilter(),
      // Rewrite https://ex.4545810.xyz -> http://127.0.0.1:<port> for live HTTP roundtrip
      fetchImpl: (url, opts) => fetch(String(url).replace('https://ex.4545810.xyz', `http://127.0.0.1:${port}`), opts),
    });

    const list = await engine.getGalleryList(engine.ehUrl.host);
    assert.equal(list.next, '899999');
    assert.equal(list.galleryInfoList.length, 1);
    assert.equal(list.galleryInfoList[0].gid, 900100);

    const detail = await engine.getGalleryDetail(900100, 'aabbccddee');
    assert.equal(detail.titleJpn, 'ライブE2E画廊');
    assert.equal(detail.pages, 2);
    assert.equal(detail.previews.length, 1);

    const page = await engine.getGalleryPage(detail.previews[0].pageUrl);
    assert.equal(page.imageUrl, 'https://hath.live/page1.jpg');
    assert.equal(page.skipHathKey, '55-66');
    assert.equal(page.showKey, 'livekey001');

    const rated = await engine.rateGallery(detail.apiUid, detail.apiKey, detail.gid, detail.token, 5);
    assert.equal(rated.rating, 4.8);
    assert.equal(rated.ratingCount, 11);
  } finally {
    mockBackend.close();
  }
});
