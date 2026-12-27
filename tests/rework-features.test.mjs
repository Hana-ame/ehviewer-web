import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PROXY_ENDPOINT,
  BACKUP_PROXY_ENDPOINT,
  PRESET_ENDPOINTS,
  JUMP_QUICK_OFFSETS,
} from '../src/core/constants.js';
import { ListUrlBuilder, formatJumpSeekValue } from '../src/core/url-builder.js';
import { GalleryListParser, GalleryDetailParser, EhException } from '../src/core/parsers.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';
import { EhEngine } from '../src/core/engine.js';
import { EhFilter } from '../src/core/filter.js';
import { attachImageWithFallback } from '../src/ui/components.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Rework #1 (Covers): GalleryListParser skips blank.gif, reads data-src/CSS url/relative paths, and DetailParser parses #gd1 img & CSS', () => {
  const listHtml = `
    <table class="itg gltc">
      <tr>
        <td><div class="cn">Doujinshi</div></td>
        <td>
          <div class="glthumb">
            <img src="https://ehgt.org/g/blank.gif" data-src="https://s.ehgt.org/t/ab/cd/1001_l.jpg" style="height:350px;width:250px" />
          </div>
          <div id="posted_1001">2026-12-20 10:00</div>
        </td>
        <td class="glname"><a href="https://ex.4545810.xyz/g/1001/a1b2c3d4e5/"><div class="glink">BlankGif Lazy Gallery</div></a></td>
        <td><div><a href="/uploader/U1">U1</a></div><div>20 pages</div></td>
      </tr>
      <tr>
        <td><div class="cn">Manga</div></td>
        <td>
          <div class="glthumb" style="background:transparent url(/t/ef/12/1002_l.jpg) 0 0 no-repeat;width:240px;height:340px"></div>
          <div id="posted_1002">2026-12-21 10:00</div>
        </td>
        <td class="glname"><a href="https://ex.4545810.xyz/g/1002/f1e2d3c4b5/"><div class="glink">Relative CSS Cover Gallery</div></a></td>
        <td><div><a href="/uploader/U2">U2</a></div><div>30 pages</div></td>
      </tr>
      <tr>
        <td><div class="cn">Artist CG</div></td>
        <td>
          <div class="glthumb"><img src="//ehgt.org/t/55/66/1003_l.webp" /></div>
          <div id="posted_1003">2026-12-22 10:00</div>
        </td>
        <td class="glname"><a href="https://ex.4545810.xyz/g/1003/1122334455/"><div class="glink">Protocol Relative Cover</div></a></td>
        <td><div><a href="/uploader/U3">U3</a></div><div>15 pages</div></td>
      </tr>
    </table>
  `;

  const parsed = GalleryListParser.parse(listHtml, 'https://ex.4545810.xyz/');
  assert.equal(parsed.galleryInfoList.length, 3);
  assert.equal(parsed.galleryInfoList[0].thumb, 'https://s.ehgt.org/t/ab/cd/1001_l.jpg');
  assert.equal(parsed.galleryInfoList[1].thumb, 'https://ex.4545810.xyz/t/ef/12/1002_l.jpg');
  assert.equal(parsed.galleryInfoList[2].thumb, 'https://ehgt.org/t/55/66/1003_l.webp');

  // Detail page #gd1 with <img> tag instead of CSS background
  const detailImgHtml = `
    <script>var gid = 1001; var token = "a1b2c3d4e5"; var apiuid = 42; var apikey = "1122334455";</script>
    <div id="gd1"><img src="https://s.ehgt.org/t/ab/cd/1001_l.jpg" alt="cover" /></div>
    <h1 id="gn">Detail Img Cover</h1>
    <div id="gdc"><div class="cs">Doujinshi</div></div>
    <div id="gdn"><a>U1</a></div>
  `;
  const detail1 = GalleryDetailParser.parse(detailImgHtml, 'https://ex.4545810.xyz/g/1001/a1b2c3d4e5/');
  assert.equal(detail1.thumb, 'https://s.ehgt.org/t/ab/cd/1001_l.jpg');

  // Detail page #gd1 with CSS background url(...)
  const detailCssHtml = `
    <script>var gid = 1002; var token = "f1e2d3c4b5"; var apiuid = 42; var apikey = "1122334455";</script>
    <div id="gd1"><div style="width:250px;height:350px;background:transparent url(https://ehgt.org/t/ef/12/1002_l.jpg) 0 0 no-repeat"></div></div>
    <h1 id="gn">Detail CSS Cover</h1>
    <div id="gdc"><div class="cs">Manga</div></div>
    <div id="gdn"><a>U2</a></div>
  `;
  const detail2 = GalleryDetailParser.parse(detailCssHtml, 'https://ex.4545810.xyz/g/1002/f1e2d3c4b5/');
  assert.equal(detail2.thumb, 'https://ehgt.org/t/ef/12/1002_l.jpg');
});

test('Rework #1 (Covers): attachImageWithFallback sets no-referrer and uses the direct ehgt.org URL only', () => {
  const store = new AppStore(createMemoryStorage());
  const engine = new EhEngine({ store, filter: new EhFilter() });
  const listeners = new Map();
  const fakeImg = {
    src: '',
    referrerPolicy: '',
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
  };

  attachImageWithFallback(fakeImg, 'https://s.ehgt.org/t/ab/cd/999_l.jpg', engine);

  assert.equal(fakeImg.referrerPolicy, 'no-referrer');
  assert.equal(fakeImg.src, 'https://s.ehgt.org/t/ab/cd/999_l.jpg');
  assert.deepEqual(engine.resolveThumbCandidates('https://s.ehgt.org/t/ab/cd/999_l.jpg'), [
    'https://s.ehgt.org/t/ab/cd/999_l.jpg',
  ]);
  // No proxy fallback listener is installed anymore
  assert.equal(listeners.get('error'), undefined);
});

test('Rework #2 (Jump Date Picker): formatJumpSeekValue & ListUrlBuilder seek URL + date input UI contract', () => {
  assert.equal(formatJumpSeekValue({ date: '2026-12-01' }), '2026-12-01');
  assert.equal(formatJumpSeekValue({ offset: '7d' }), '7d');
  assert.equal(formatJumpSeekValue({ offset: '2w' }), '2w');
  assert.equal(formatJumpSeekValue({ offset: '1m' }), '1m');
  assert.equal(formatJumpSeekValue({ offset: '1y' }), '1y');
  assert.equal(formatJumpSeekValue({ date: 'invalid-date' }), null);
  assert.equal(formatJumpSeekValue({ offset: '99z' }), null);
  assert.equal(formatJumpSeekValue({}), null);

  assert.ok(JUMP_QUICK_OFFSETS.some((o) => o.value === '7d'));
  assert.ok(JUMP_QUICK_OFFSETS.some((o) => o.value === '2w'));

  const builder = new ListUrlBuilder();
  builder.next = '123456';
  builder.setJumpTo('2026-12-01');
  const url = builder.build();
  assert.ok(url.includes('seek=2026-12-01'), `Expected seek=2026-12-01 in ${url}`);
  assert.ok(!url.includes('next='), `Expected next cursor cleared in ${url}`);

  builder.setJumpTo('2w');
  assert.ok(builder.build().includes('seek=2w'));

  // Verify app.js uses a real <input type="date"> for #fab-jump
  const appSource = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.ok(appSource.includes('id="jump-date-input" type="date"'), 'app.js must render <input type="date"> for jump dialog');
  assert.ok(appSource.includes('formatJumpSeekValue'), 'app.js must convert date picker value via formatJumpSeekValue');
});

test('Rework #3 (Real API default & CORS error): mockMode defaults false, supports ex.moonchan.xyz, and fails explicitly without silent mock fallback', async () => {
  const store = new AppStore(createMemoryStorage());
  assert.equal(store.state.settings.mockMode, false, 'mockMode MUST default to false');
  assert.equal(store.state.settings.proxyEndpointPrimary, DEFAULT_PROXY_ENDPOINT);
  assert.equal(store.state.settings.proxyEndpointRemote, BACKUP_PROXY_ENDPOINT);
  assert.equal(DEFAULT_PROXY_ENDPOINT, 'ex.4545810.xyz');
  assert.equal(BACKUP_PROXY_ENDPOINT, 'ex.moonchan.xyz');
  assert.ok(PRESET_ENDPOINTS.includes('ex.4545810.xyz'));
  assert.ok(PRESET_ENDPOINTS.includes('ex.moonchan.xyz'));

  // Engine must throw explicit NETWORK_OR_CORS_ERROR on fetch failure, never return fake galleries
  const engine = new EhEngine({
    store,
    filter: new EhFilter(),
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });

  await assert.rejects(
    () => engine.getGalleryList(engine.ehUrl.host),
    (err) => {
      assert.ok(err instanceof EhException);
      assert.equal(err.code, 'NETWORK_OR_CORS_ERROR');
      assert.ok(err.message.includes('CORS'));
      return true;
    }
  );

  // Switching to ex.moonchan.xyz updates host and popularUrl immediately
  store.setSetting('proxyEndpointPrimary', 'ex.moonchan.xyz');
  assert.equal(engine.ehUrl.host, 'https://ex.moonchan.xyz/');
  assert.equal(engine.ehUrl.popularUrl, 'https://ex.moonchan.xyz/popular');
});

test('Rework #4 (Popular /popular): EhEngine requests real /popular endpoint and parses distinct popular galleries with ranks, covers, and tags', async () => {
  const requestedPaths = [];
  const mockBackend = http.createServer((req, res) => {
    const reqUrl = req.url || '/';
    requestedPaths.push(reqUrl);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (reqUrl.startsWith('/popular')) {
      res.end(`
        <table class="itg gltc">
          <tr>
            <td><div class="cn">Doujinshi</div></td>
            <td>
              <div class="glthumb"><img data-src="https://s.ehgt.org/t/pop/01/777001_l.jpg" src="https://ehgt.org/g/blank.gif" /></div>
              <div id="posted_777001">2026-12-25 18:00</div>
            </td>
            <td class="glname">
              <a href="https://ex.4545810.xyz/g/777001/abcdef1234/">
                <div class="glink">[Popular #1] Real Trending Gallery</div>
                <div class="gt" title="language:chinese">chinese</div>
                <div class="gt" title="parody:touhou project">touhou project</div>
              </a>
            </td>
            <td><div><a href="/uploader/PopMaster">PopMaster</a></div><div>48 pages</div></td>
          </tr>
          <tr>
            <td><div class="cn">Manga</div></td>
            <td>
              <div class="glthumb"><img src="https://ehgt.org/t/pop/02/777002_l.jpg" /></div>
              <div id="posted_777002">2026-12-25 17:00</div>
            </td>
            <td class="glname">
              <a href="https://ex.4545810.xyz/g/777002/1234abcdef/">
                <div class="glink">[Popular #2] Second Trending Gallery</div>
                <div class="gt" title="artist:example">example</div>
              </a>
            </td>
            <td><div><a href="/uploader/PopTwo">PopTwo</a></div><div>32 pages</div></td>
          </tr>
        </table>
      `);
      return;
    }
    res.end(`
      <table class="itg gltc">
        <tr>
          <td><div class="cn">Misc</div></td>
          <td><div class="glthumb"><img src="https://s.ehgt.org/t/home/111_l.jpg" /></div><div id="posted_111">2026-12-25 00:00</div></td>
          <td class="glname"><a href="https://ex.4545810.xyz/g/111/0011223344/"><div class="glink">Regular Homepage Gallery</div></a></td>
          <td><div><a href="/uploader/HomeUser">HomeUser</a></div><div>10 pages</div></td>
        </tr>
      </table>
    `);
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

    const home = await engine.getGalleryList(engine.ehUrl.host);
    const popular = await engine.getPopularList();

    assert.ok(requestedPaths.includes('/'), 'Homepage should request /');
    assert.ok(requestedPaths.includes('/popular'), 'Popular should request /popular');
    assert.equal(home.galleryInfoList[0].gid, 111);
    assert.equal(popular.isPopular, true);
    assert.equal(popular.galleryInfoList.length, 2);
    assert.equal(popular.galleryInfoList[0].gid, 777001);
    assert.equal(popular.galleryInfoList[0].popularRank, 1);
    assert.equal(popular.galleryInfoList[0].thumb, 'https://s.ehgt.org/t/pop/01/777001_l.jpg');
    assert.ok(popular.galleryInfoList[0].simpleTags.includes('language:chinese'));
    assert.equal(popular.galleryInfoList[1].popularRank, 2);
    assert.notEqual(popular.galleryInfoList[0].title, home.galleryInfoList[0].title);
  } finally {
    mockBackend.close();
  }
});
