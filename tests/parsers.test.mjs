import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY } from '../src/core/constants.js';
import {
  EhException,
  FavoritesParser,
  GalleryDetailParser,
  GalleryListParser,
  GalleryPageApiParser,
  GalleryPageParser,
  OffensiveException,
  ParseException,
  PiningException,
  RateGalleryParser,
  parseFavoriteSlotFromStyle,
  parseGalleryDetailUrl,
  parseRatingFromStyle,
} from '../src/core/parsers.js';

test('parseGalleryDetailUrl extracts gid and 10-char hex token', () => {
  assert.deepEqual(
    parseGalleryDetailUrl('https://ex.4545810.xyz/g/2987654/a1b2c3d4e5/'),
    { gid: 2987654, token: 'a1b2c3d4e5' }
  );
  assert.equal(parseGalleryDetailUrl('https://ex.4545810.xyz/popular'), null);
});

test('parseRatingFromStyle decodes all 11 star ratings from 0.0 to 5.0', () => {
  assert.equal(parseRatingFromStyle('background-position:0px -1px;opacity:1'), 5);
  assert.equal(parseRatingFromStyle('background-position:0px -21px;opacity:1'), 4.5);
  assert.equal(parseRatingFromStyle('background-position:-16px -1px;opacity:1'), 4);
  assert.equal(parseRatingFromStyle('background-position:-16px -21px;opacity:1'), 3.5);
  assert.equal(parseRatingFromStyle('background-position:-32px -1px;opacity:1'), 3);
  assert.equal(parseRatingFromStyle('background-position:-48px -21px;opacity:1'), 1.5);
  assert.equal(parseRatingFromStyle('background-position:-80px -1px;opacity:1'), 0);
  assert.equal(parseRatingFromStyle('invalid'), -1);
});

test('parseFavoriteSlotFromStyle decodes all 10 cloud favorite slot RGB colors', () => {
  assert.equal(parseFavoriteSlotFromStyle('background-color:rgba(0,0,0,0.5)'), 0);
  assert.equal(parseFavoriteSlotFromStyle('background-color:rgba(240,0,0,0.5)'), 1);
  assert.equal(parseFavoriteSlotFromStyle('background-color:rgba(240,160,0,0.5)'), 2);
  assert.equal(parseFavoriteSlotFromStyle('background-color:rgba(0,128,0,0.5)'), 4);
  assert.equal(parseFavoriteSlotFromStyle('background-color:rgba(224,128,224,0.5)'), 9);
  assert.equal(parseFavoriteSlotFromStyle('background-color:rgba(1,2,3,0.5)'), -2);
});

test('GalleryListParser parses Compact/Extended table HTML with pagination, tags, rating, and fav slot', () => {
  const html = `
    <a id="uprev" href="https://ex.4545810.xyz/?prev=3000100">Prev</a>
    <a id="unext" href="https://ex.4545810.xyz/?next=2999900-1">Next</a>
    <table class="itg gltc">
      <tr><th>Type</th><th>Published</th><th>Name</th><th>Uploader</th></tr>
      <tr>
        <td><div class="cn">Doujinshi</div></td>
        <td>
          <div class="glthumb"><img data-src="https://s.ehgt.org/t/aa/bb/1.jpg" style="height:350px;width:250px" /></div>
          <div id="posted_123456" style="background-color:rgba(240,0,0,0.5)">2026-12-20 12:34</div>
          <div class="ir irr" style="background-position:-16px -21px"></div>
        </td>
        <td class="glname">
          <a href="https://ex.4545810.xyz/g/123456/abcdef1234/">
            <div class="glink">[Circle] Sample &amp; Title</div>
            <div><div class="gt" title="language:chinese">chinese</div><div class="gtl" title="other:full color">full color</div></div>
          </a>
        </td>
        <td><div><a href="https://ex.4545810.xyz/uploader/Tester">Tester</a></div><div>42 pages</div></td>
      </tr>
    </table>
  `;

  const res = GalleryListParser.parse(html);
  assert.equal(res.prev, '3000100');
  assert.equal(res.next, '2999900-1');
  assert.equal(res.galleryInfoList.length, 1);
  const g = res.galleryInfoList[0];
  assert.equal(g.gid, 123456);
  assert.equal(g.token, 'abcdef1234');
  assert.equal(g.title, '[Circle] Sample & Title');
  assert.equal(g.category, CATEGORY.DOUJINSHI);
  assert.equal(g.thumb, 'https://s.ehgt.org/t/aa/bb/1.jpg');
  assert.equal(g.thumbWidth, 250);
  assert.equal(g.thumbHeight, 350);
  assert.equal(g.posted, '2026-12-20 12:34');
  assert.equal(g.favoriteSlot, 1);
  assert.equal(g.rating, 3.5);
  assert.equal(g.rated, true);
  assert.equal(g.uploader, 'Tester');
  assert.equal(g.pages, 42);
  assert.deepEqual(g.simpleTags, ['language:chinese', 'other:full color']);
  assert.equal(g.simpleLanguage, 'ZH');
});

test('GalleryListParser parses Thumbnail grid mode (.gl1t) and handles empty results', () => {
  const thumbHtml = `
    <div class="itg gld">
      <div class="gl1t">
        <div class="gl4t glname"><a href="https://ex.4545810.xyz/g/777888/1122334455/">Grid Gallery</a></div>
        <div class="gl3t"><img src="https://ehgt.org/t/7/7.jpg" style="height:300px;width:210px" /></div>
        <div class="cs">Manga</div>
        <div>18 pages</div>
      </div>
    </div>
  `;
  const res = GalleryListParser.parse(thumbHtml);
  assert.equal(res.galleryInfoList.length, 1);
  assert.equal(res.galleryInfoList[0].gid, 777888);
  assert.equal(res.galleryInfoList[0].category, CATEGORY.MANGA);
  assert.equal(res.galleryInfoList[0].pages, 18);

  const empty = GalleryListParser.parse(`<p>${GalleryListParser.NO_UNFILTERED_TEXT}</p>`);
  assert.equal(empty.galleryInfoList.length, 0);

  assert.throws(() => GalleryListParser.parse('<html><body>broken</body></html>'), ParseException);
});

test('GalleryDetailParser parses full detail page including tags, comments, sprite previews, and warnings', () => {
  const detailHtml = `
    <script>var gid = 555111; var token = "deadbeef01"; var apiuid = 9001; var apikey = "cafebabe99";</script>
    <div id="gd1"><div style="width:250px; height:352px; background:transparent url(https://s.ehgt.org/t/cover.jpg) 0 0 no-repeat"></div></div>
    <h1 id="gn">English Title</h1>
    <h1 id="gj">日本語タイトル</h1>
    <div id="gdc"><div class="cs">Artist CG</div></div>
    <div id="gdn"><a href="/uploader/Alice">Alice</a></div>
    <div id="gdd"><table>
      <tr><td>Posted:</td><td>2026-12-01 10:00</td></tr>
      <tr><td>Visible:</td><td>Yes</td></tr>
      <tr><td>Language:</td><td>Chinese</td></tr>
      <tr><td>File Size:</td><td>128.4 MiB</td></tr>
      <tr><td>Length:</td><td>1,024 pages</td></tr>
      <tr><td>Favorited:</td><td>3,210 times</td></tr>
    </table></div>
    <td id="rating_label">Average: 4.82</td><span id="rating_count">512</span>
    <div style="background-image:url(https://ehgt.org/g/fav.png); background-position:0px -40px"></div>
    <a id="favoritelink">My Fav 2</a>
    <a onclick="return popUp('https://ex.4545810.xyz/gallerytorrents.php?gid=555111&amp;t=deadbeef01',610,590)">Torrent Download (3)</a>
    <a onclick="return popUp('https://ex.4545810.xyz/archiver.php?gid=555111&amp;token=deadbeef01',480,320)">Archive Download</a>
    <div id="taglist"><table>
      <tr><td class="tc">language:</td><td><div><a>chinese</a></div><div><a>translated</a></div></td></tr>
      <tr><td class="tc">artist:</td><td><div><a>alice</a></div></td></tr>
    </table></div>
    <div class="c1">
      <a name="c99"></a>
      <div class="c3">Posted on 01 December 2026, 12:00 by: <a>Alice</a></div>
      <div class="c4">Uploader Comment</div>
      <span id="comment_score_99">+42</span>
      <div class="c6" id="comment_99">Hello readers!</div>
    </div>
    <div id="gdt">
      <a href="https://ex.4545810.xyz/s/aaa111/555111-1"><div title="Page 1: 001.jpg" style="width:100px; height:144px; background:url(https://s.ehgt.org/m/sprite.jpg) -200px 0 no-repeat"></div></a>
    </div>
    <td><a>5</a></td><td>&gt;</td>
  `;

  const d = GalleryDetailParser.parse(detailHtml);
  assert.equal(d.gid, 555111);
  assert.equal(d.token, 'deadbeef01');
  assert.equal(d.apiUid, 9001);
  assert.equal(d.apiKey, 'cafebabe99');
  assert.equal(d.title, 'English Title');
  assert.equal(d.titleJpn, '日本語タイトル');
  assert.equal(d.category, CATEGORY.ARTIST_CG);
  assert.equal(d.pages, 1024);
  assert.equal(d.favoriteCount, 3210);
  assert.equal(d.favoriteSlot, 2);
  assert.equal(d.favoriteName, 'My Fav 2');
  assert.equal(d.rating, 4.82);
  assert.equal(d.ratingCount, 512);
  assert.equal(d.torrentCount, 3);
  assert.equal(d.tags.length, 2);
  assert.equal(d.comments.length, 1);
  assert.equal(d.comments[0].isUploader, true);
  assert.equal(d.comments[0].score, 42);
  assert.equal(d.previews.length, 1);
  assert.equal(d.previews[0].isSprite, true);
  assert.equal(d.previews[0].offsetX, 200);
  assert.equal(d.previewPages, 5);

  assert.throws(() => GalleryDetailParser.parse(GalleryDetailParser.OFFENSIVE_STRING), OffensiveException);
  assert.throws(() => GalleryDetailParser.parse(GalleryDetailParser.PINING_STRING), PiningException);
  assert.throws(() => GalleryDetailParser.parse('<div class="d">\n<p>Key missing</p></div>'), EhException);
});

test('GalleryPageParser & GalleryPageApiParser parse image URL, nl skipHathKey, fullimg, and showKey', () => {
  const pageHtml = `
    <script>var showkey="ab12cd34ef";</script>
    <img id="img" src="https://hath.node/image.jpg?a=1&amp;b=2" style="height:1200px" />
    <a onclick="return nl('12345-67890')">Reload</a>
    <a href="https://ex.4545810.xyz/fullimg/555/1/orig.png">Download original</a>
  `;
  const p = GalleryPageParser.parse(pageHtml);
  assert.equal(p.imageUrl, 'https://hath.node/image.jpg?a=1&b=2');
  assert.equal(p.skipHathKey, '12345-67890');
  assert.equal(p.originImageUrl, 'https://ex.4545810.xyz/fullimg/555/1/orig.png');
  assert.equal(p.showKey, 'ab12cd34ef');

  const apiJson = JSON.stringify({
    i3: '<img id="img" src="https://hath.node/page2.webp" style="width:900px" />',
    i6: '<a onclick="return nl(\'999-888\')">nl</a><a href="https://ex.4545810.xyz/fullimg.php?gid=1">orig</a>',
  });
  const pApi = GalleryPageApiParser.parse(apiJson);
  assert.equal(pApi.imageUrl, 'https://hath.node/page2.webp');
  assert.equal(pApi.skipHathKey, '999-888');
  assert.equal(pApi.originImageUrl, 'https://ex.4545810.xyz/fullimg.php?gid=1');

  assert.throws(() => GalleryPageApiParser.parse('{"error":"Invalid showkey"}'), ParseException);
});

test('FavoritesParser & RateGalleryParser parse slots and ratings accurately', () => {
  const favHtml = `
    <div class="fp"><div>12</div><div title="Top Picks"></div></div>
    <div class="fp"><div>5</div><div title="Read Later"></div></div>
    <table class="itg"></table>
  `;
  const f = FavoritesParser.parse(favHtml);
  assert.equal(f.catArray[0], 'Top Picks');
  assert.equal(f.countArray[0], 12);
  assert.equal(f.catArray[1], 'Read Later');
  assert.equal(f.countArray[1], 5);

  const r = RateGalleryParser.parse('{"rating_avg":4.65,"rating_cnt":210}');
  assert.equal(r.rating, 4.65);
  assert.equal(r.ratingCount, 210);
});
