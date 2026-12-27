/* Pure JS HTML & JSON parsers ported from Hana-ame/EhViewer
 * Works identically in Browser and Node.js without external DOM libraries.
 */

import { CATEGORY, EhUtils } from './constants.js';

export class EhException extends Error {
  constructor(message, code = 'EH_ERROR') {
    super(message);
    this.name = 'EhException';
    this.code = code;
  }
}

export class ParseException extends EhException {
  constructor(message) {
    super(message, 'PARSE_ERROR');
    this.name = 'ParseException';
  }
}

export class OffensiveException extends EhException {
  constructor() {
    super('Content Warning: Offensive gallery', 'OFFENSIVE');
    this.name = 'OffensiveException';
  }
}

export class PiningException extends EhException {
  constructor() {
    super('This gallery is pining for the fjords.', 'PINING');
    this.name = 'PiningException';
  }
}

const HTML_NAMED_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  times: '×',
});

export function unescapeHtml(str) {
  if (!str) return '';
  // Single pass so that a decoded entity is never decoded twice (e.g. &amp;lt; -> &lt;)
  return String(str).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0) return whole;
      try {
        return String.fromCodePoint(code);
      } catch (_) {
        return whole;
      }
    }
    const named = HTML_NAMED_ENTITIES[body.toLowerCase()];
    return named !== undefined ? named : whole;
  });
}

export function stripTags(html) {
  if (!html) return '';
  return unescapeHtml(String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).trim();
}

export function normalizeMediaUrl(rawUrl, baseHost = '') {
  const clean = unescapeHtml(String(rawUrl || '').trim().replace(/^['"]|['"]$/g, ''));
  if (!clean) return '';
  if (clean.startsWith('data:') || /^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith('//')) return `https:${clean}`;
  if (clean.startsWith('/') && baseHost) {
    return `${baseHost.replace(/\/+$/, '')}${clean}`;
  }
  return clean;
}

const PATTERN_DETAIL_URL = /\/g\/(\d+)\/([0-9a-f]{10})/i;
const PATTERN_RATING = /(-?\d+)px/g;
const PATTERN_FAV_SLOT_RGB = /background-color:\s*rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i;
const PATTERN_PREV = /prev=(\d+(?:-\d+)?)/;
const PATTERN_NEXT = /next=(\d+(?:-\d+)?)/;
const PATTERN_PAGES = /(\d+)\s*page/i;
const PATTERN_THUMB_SIZE = /(?:height:\s*(\d+)px;\s*width:\s*(\d+)px|width:\s*(\d+)px;\s*height:\s*(\d+)px)/i;

const FAVORITE_SLOT_RGB = [
  '0,0,0',
  '240,0,0',
  '240,160,0',
  '208,208,0',
  '0,128,0',
  '144,240,64',
  '64,176,240',
  '0,0,240',
  '80,0,128',
  '224,128,224',
];

export function parseGalleryDetailUrl(url) {
  const m = PATTERN_DETAIL_URL.exec(String(url || ''));
  if (!m) return null;
  return { gid: Number(m[1]), token: m[2] };
}

export function parseRatingFromStyle(style) {
  if (!style) return -1;
  const nums = [];
  let m;
  PATTERN_RATING.lastIndex = 0;
  while ((m = PATTERN_RATING.exec(style)) !== null && nums.length < 2) {
    nums.push(Math.abs(parseInt(m[1], 10)));
  }
  if (nums.length < 2) return -1;
  let rate = 5 - Math.floor(nums[0] / 16);
  if (nums[1] === 21) {
    rate -= 0.5;
  }
  return Math.max(0, Math.min(5, rate));
}

export function parseFavoriteSlotFromStyle(style) {
  if (!style) return -2;
  const m = PATTERN_FAV_SLOT_RGB.exec(style);
  if (!m) return -2;
  const key = `${m[1]},${m[2]},${m[3]}`;
  const idx = FAVORITE_SLOT_RGB.indexOf(key);
  return idx >= 0 ? idx : -2;
}

export const GalleryNotAvailableParser = {
  parse(body) {
    const m = /<div class="d">\s*<p>([\s\S]*?)<\/p>/i.exec(String(body || ''));
    return m ? stripTags(m[1]) : null;
  },
};

function splitGalleryItems(body) {
  if (body.includes('class="gl1t"')) {
    const parts = body.split(/<div class="gl1t"[^>]*>/i).slice(1);
    return parts.map((p) => p.split(/<\/div>\s*(?=<div class="gl1t"|<\/div>\s*<div class="searchnav"|$)/i)[0]);
  }
  const tableMatch = /<table class="itg[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(body);
  if (!tableMatch) return [];
  const rows = tableMatch[1].split(/<tr[^>]*>/i).slice(1);
  return rows.map((r) => r.split(/<\/tr>/i)[0]);
}

function extractThumbFromChunk(chunk, baseHost = '') {
  // Prioritize known EhViewer cover containers: glthumb, gl1e, gl3t
  const prioritizedRegions = [];
  const glthumb = /class="glthumb"[\s\S]*?<img[^>]+>/i.exec(chunk);
  if (glthumb) prioritizedRegions.push(glthumb[0]);
  const gl1e = /class="gl1e"[\s\S]*?<img[^>]+>/i.exec(chunk);
  if (gl1e) prioritizedRegions.push(gl1e[0]);
  const gl3t = /class="gl3t"[\s\S]*?<img[^>]+>/i.exec(chunk);
  if (gl3t) prioritizedRegions.push(gl3t[0]);

  const allImgs = chunk.match(/<img[^>]+>/gi) || [];
  const candidates = [...prioritizedRegions, ...allImgs];

  for (const tag of candidates) {
    const dataSrc = /data-src="([^"]+)"/i.exec(tag);
    const src = /src="([^"]+)"/i.exec(tag);
    const raw = (dataSrc && dataSrc[1]) || (src && src[1]) || '';
    if (!raw || /blank\.gif/i.test(raw)) continue;
    const url = normalizeMediaUrl(raw, baseHost);
    let thumbWidth = 250;
    let thumbHeight = 350;
    const sz = PATTERN_THUMB_SIZE.exec(tag);
    if (sz) {
      if (sz[1] && sz[2]) {
        thumbHeight = parseInt(sz[1], 10) || 350;
        thumbWidth = parseInt(sz[2], 10) || 250;
      } else if (sz[3] && sz[4]) {
        thumbWidth = parseInt(sz[3], 10) || 250;
        thumbHeight = parseInt(sz[4], 10) || 350;
      }
    }
    return { thumb: url, thumbWidth, thumbHeight };
  }

  // Fallback: CSS background url(...) on thumb container
  const bgUrl = /url\(([^)]+\.(?:jpg|jpeg|png|webp)[^)]*)\)/i.exec(chunk);
  if (bgUrl) {
    return { thumb: normalizeMediaUrl(bgUrl[1], baseHost), thumbWidth: 250, thumbHeight: 350 };
  }
  return { thumb: '', thumbWidth: 250, thumbHeight: 350 };
}

function parseSingleGalleryChunk(chunk, baseHost = '') {
  const linkMatch = /href="([^"]*\/g\/(\d+)\/([0-9a-f]{10})\/?[^"]*)"/i.exec(chunk);
  if (!linkMatch) return null;

  const gid = Number(linkMatch[2]);
  const token = linkMatch[3];

  let title = '';
  const glink = /class="glink"[^>]*>([\s\S]*?)<\/div>/i.exec(chunk);
  const gl4t = /class="gl4t[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(chunk);
  const glname = /class="glname"[^>]*>([\s\S]*?)<\/td>/i.exec(chunk);
  if (glink) title = stripTags(glink[1]);
  else if (gl4t) title = stripTags(gl4t[1]);
  else if (glname) title = stripTags(glname[1]);
  if (!title) return null;

  const catMatch = /class="(?:cn|cs)[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(chunk);
  const category = catMatch ? EhUtils.getCategory(stripTags(catMatch[1])) : CATEGORY.UNKNOWN;

  const { thumb, thumbWidth, thumbHeight } = extractThumbFromChunk(chunk, baseHost);

  let posted = '';
  let favoriteSlot = -2;
  const postedRe = new RegExp(`id="posted_${gid}"([^>]*)>([\\s\\S]*?)<\\/div>`, 'i');
  const postedMatch = postedRe.exec(chunk);
  if (postedMatch) {
    posted = stripTags(postedMatch[2]);
    favoriteSlot = parseFavoriteSlotFromStyle(postedMatch[1]);
  }

  let rating = -1;
  let rated = false;
  const irMatch = /class="ir([^"]*)"[^>]*style="([^"]+)"/i.exec(chunk);
  if (irMatch) {
    rating = parseRatingFromStyle(irMatch[2]);
    rated = /\b(irr|irg|irb)\b/.test(irMatch[1]);
  }

  let uploader = '';
  let disowned = false;
  const uploaderLink = /href="[^"]*\/uploader\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(chunk);
  if (uploaderLink) {
    uploader = stripTags(uploaderLink[1]);
  } else if (/opacity:\s*0\.5/i.test(chunk)) {
    uploader = '(Disowned)';
    disowned = true;
  }

  let pages = 0;
  const pagesMatch = PATTERN_PAGES.exec(chunk);
  if (pagesMatch) {
    pages = parseInt(pagesMatch[1], 10) || 0;
  }

  const simpleTags = [];
  const tagRe = /class="gtl?"[^>]*title="([^"]+)"/gi;
  let tm;
  while ((tm = tagRe.exec(chunk)) !== null) {
    simpleTags.push(unescapeHtml(tm[1]));
  }

  const noteMatch = /class="glfnote"[^>]*>([\s\S]*?)<\/div>/i.exec(chunk);
  const favoriteNote = noteMatch ? stripTags(noteMatch[1]).replace(/^Note:\s*/i, '') : null;

  return {
    gid,
    token,
    title,
    titleJpn: null,
    category,
    thumb,
    thumbWidth,
    thumbHeight,
    posted,
    uploader,
    disowned,
    rating,
    rated,
    pages,
    simpleTags,
    simpleLanguage: EhUtils.detectSimpleLanguage(simpleTags),
    favoriteSlot,
    favoriteNote,
  };
}

export const GalleryListParser = {
  NO_UNFILTERED_TEXT:
    'No unfiltered results in this page range. You either requested an invalid page or used too aggressive filters.',

  parse(body, baseHost = '') {
    const html = String(body || '');
    if (html.includes(this.NO_UNFILTERED_TEXT) || html.includes('No hits found')) {
      return { prev: null, next: null, galleryInfoList: [] };
    }

    let prev = null;
    let next = null;
    const uprev = /id="uprev"[^>]*href="([^"]+)"/i.exec(html);
    const unext = /id="unext"[^>]*href="([^"]+)"/i.exec(html);
    if (uprev) {
      const m = PATTERN_PREV.exec(unescapeHtml(uprev[1]));
      if (m) prev = m[1];
    }
    if (unext) {
      const m = PATTERN_NEXT.exec(unescapeHtml(unext[1]));
      if (m) next = m[1];
    }

    const chunks = splitGalleryItems(html);
    const galleryInfoList = [];
    for (const chunk of chunks) {
      const gi = parseSingleGalleryChunk(chunk, baseHost);
      if (gi) galleryInfoList.push(gi);
    }

    if (!galleryInfoList.length && !uprev && !unext && !html.includes('itg')) {
      throw new ParseException('Cannot parse gallery list');
    }

    return { prev, next, galleryInfoList };
  },

  parsePopular(body, baseHost = '') {
    const res = this.parse(body, baseHost);
    return {
      ...res,
      isPopular: true,
      galleryInfoList: res.galleryInfoList.map((gi, idx) => ({
        ...gi,
        popularRank: idx + 1,
      })),
    };
  },
};

export const GalleryDetailParser = {
  OFFENSIVE_STRING:
    '<p>(And if you choose to ignore this warning, you lose all rights to complain about it in the future.)</p>',
  PINING_STRING: '<p>This gallery is pining for the fjords.</p>',

  parse(body, baseHost = '') {
    const html = String(body || '');
    if (html.includes(this.OFFENSIVE_STRING)) throw new OffensiveException();
    if (html.includes(this.PINING_STRING)) throw new PiningException();

    const errMatch = /<div class="d">\s*<p>([^<]+)<\/p>/i.exec(html);
    if (errMatch) throw new EhException(unescapeHtml(errMatch[1]));

    const detailMatch =
      /var gid = (\d+);[\s\S]*?var token = "([a-f0-9]+)";[\s\S]*?var apiuid = ([\-\d]+);[\s\S]*?var apikey = "([a-f0-9]+)";/i.exec(
        html
      );
    if (!detailMatch) {
      throw new ParseException('Can not parse gallery detail metadata');
    }

    const gid = Number(detailMatch[1]);
    const token = detailMatch[2];
    const apiUid = Number(detailMatch[3]);
    const apiKey = detailMatch[4];

    const titleMatch = /<h1 id="gn">([\s\S]*?)<\/h1>/i.exec(html);
    const titleJpnMatch = /<h1 id="gj">([\s\S]*?)<\/h1>/i.exec(html);
    const title = titleMatch ? stripTags(titleMatch[1]) : '';
    const titleJpn = titleJpnMatch ? stripTags(titleJpnMatch[1]) : '';

    // Cover: support BOTH CSS background url(...) inside #gd1 AND <img> inside #gd1
    let thumb = '';
    let thumbWidth = 250;
    let thumbHeight = 350;
    const gd1BlockM = /<div id="gd1"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i.exec(html) || /id="gd1"([\s\S]{0,600})/i.exec(html);
    if (gd1BlockM) {
      const gd1Chunk = gd1BlockM[1];
      const sz = PATTERN_THUMB_SIZE.exec(gd1Chunk);
      if (sz) {
        if (sz[1] && sz[2]) {
          thumbHeight = parseInt(sz[1], 10) || 350;
          thumbWidth = parseInt(sz[2], 10) || 250;
        } else if (sz[3] && sz[4]) {
          thumbWidth = parseInt(sz[3], 10) || 250;
          thumbHeight = parseInt(sz[4], 10) || 350;
        }
      }
      const urlM = /url\(([^)]+)\)/i.exec(gd1Chunk);
      const imgM = /<img[^>]+(?:data-src|src)="([^"]+)"/i.exec(gd1Chunk);
      if (urlM) {
        thumb = normalizeMediaUrl(urlM[1], baseHost);
      } else if (imgM) {
        thumb = normalizeMediaUrl(imgM[1], baseHost);
      }
    }

    const gdc = /id="gdc"[\s\S]*?<div[^>]*>([\s\S]*?)<\/div>/i.exec(html);
    const category = gdc ? EhUtils.getCategory(stripTags(gdc[1])) : CATEGORY.UNKNOWN;

    // #gdn holds either <a href="/uploader/Name">Name</a> or plain text.
    // Extract the whole <div id="gdn">…</div> block first so the <a> path is not skipped by regex alternation.
    const gdnBlock = /id="gdn"[^>]*>([\s\S]*?)<\/div>/i.exec(html);
    let uploader = '';
    if (gdnBlock) {
      const gdnLink = /<a[^>]*>([\s\S]*?)<\/a>/i.exec(gdnBlock[1]);
      uploader = stripTags(gdnLink ? gdnLink[1] : gdnBlock[1]);
    }

    const extractField = (label) => {
      const re = new RegExp(`>${label}:<\\/td>\\s*<td[^>]*>([\\s\\S]*?)<\\/td>`, 'i');
      const m = re.exec(html);
      return m ? stripTags(m[1]) : '';
    };
    const posted = extractField('Posted');
    const visible = extractField('Visible');
    const language = extractField('Language');
    const size = extractField('File Size');
    const lengthStr = extractField('Length');
    const pages = parseInt(lengthStr.replace(/,/g, ''), 10) || 0;
    const favCountStr = extractField('Favorited');
    const favoriteCount = parseInt(favCountStr.replace(/,/g, ''), 10) || 0;

    const ratingLabel = /id="rating_label"[^>]*>Average:\s*([\d.]+)/i.exec(html);
    const ratingCountM = /id="rating_count"[^>]*>(\d+)/i.exec(html);
    const rating = ratingLabel ? parseFloat(ratingLabel[1]) : 0;
    const ratingCount = ratingCountM ? parseInt(ratingCountM[1], 10) : 0;

    let favoriteSlot = -2;
    let favoriteName = null;
    const favSlotM = /\/fav\.png\);\s*background-position:\s*0px\s*-(\d+)px/i.exec(html);
    if (favSlotM) {
      favoriteSlot = Math.floor((parseInt(favSlotM[1], 10) - 2) / 19);
    }
    const favLinkM = /id="favoritelink"[^>]*>([\s\S]*?)<\/a>/i.exec(html);
    if (favLinkM) {
      const txt = stripTags(favLinkM[1]);
      if (txt && txt !== 'Add to Favorites') favoriteName = txt;
    }

    const tags = this.parseTagGroups(html);
    const simpleTags = [];
    for (const grp of tags) {
      for (const t of grp.tags) {
        simpleTags.push(`${grp.groupName}:${t}`);
      }
    }

    const comments = this.parseComments(html);
    const previews = this.parsePreviews(html, baseHost);
    const previewPages = this.parsePreviewPages(html);

    const torrentM = /onclick="return popUp\('([^']+)'[^)]+\)">Torrent Download \((\d+)\)/i.exec(html);
    const archiveM = /onclick="return popUp\('([^']+)'[^)]+\)">Archive Download/i.exec(html);

    return {
      gid,
      token,
      apiUid,
      apiKey,
      title,
      titleJpn,
      category,
      thumb,
      thumbWidth,
      thumbHeight,
      uploader,
      posted,
      visible,
      language,
      size,
      pages,
      favoriteCount,
      favoriteSlot,
      favoriteName,
      rating,
      ratingCount,
      tags,
      simpleTags,
      simpleLanguage: EhUtils.detectSimpleLanguage(simpleTags),
      comments,
      previews,
      previewPages,
      torrentUrl: torrentM ? unescapeHtml(torrentM[1]) : null,
      torrentCount: torrentM ? parseInt(torrentM[2], 10) : 0,
      archiveUrl: archiveM ? unescapeHtml(archiveM[1]) : null,
    };
  },

  parseTagGroups(html) {
    const groups = [];
    const tagListM = /id="taglist"[\s\S]*?<table[^>]*>([\s\S]*?)<\/table>/i.exec(html);
    if (!tagListM) return groups;
    const rows = tagListM[1].split(/<tr[^>]*>/i).slice(1);
    for (const row of rows) {
      const nsM = /class="tc"[^>]*>([^<:]+):?<\/td>/i.exec(row);
      if (!nsM) continue;
      const groupName = stripTags(nsM[1]).replace(/:$/, '');
      const tags = [];
      const aRe = /<a[^>]*>([\s\S]*?)<\/a>/gi;
      let am;
      while ((am = aRe.exec(row)) !== null) {
        const tagText = stripTags(am[1]);
        if (tagText) tags.push(tagText);
      }
      if (tags.length) groups.push({ groupName, tags });
    }
    return groups;
  },

  parseComments(html) {
    const comments = [];
    const blocks = html.split(/<div class="c1">/i).slice(1);
    for (const block of blocks) {
      const idM = /<a name="c(\d+)"><\/a>/i.exec(block);
      const timeUserM = /class="c3"[^>]*>Posted on ([^<]+) by:\s*(?:&nbsp;)?(?:<a[^>]*>)?([^<]+)/i.exec(block);
      const scoreM = /id="comment_score_\d+"[^>]*>([+\-\d]+)/i.exec(block);
      const bodyM = /class="c6"[^>]*id="comment_\d+"[^>]*>([\s\S]*?)<\/div>/i.exec(block);
      const uploader = /class="c4"[^>]*>Uploader Comment/i.test(block);
      comments.push({
        id: idM ? Number(idM[1]) : comments.length + 1,
        posted: timeUserM ? stripTags(timeUserM[1]) : '',
        user: timeUserM ? stripTags(timeUserM[2]) : 'Anonymous',
        score: scoreM ? parseInt(scoreM[1], 10) : 0,
        isUploader: uploader,
        comment: bodyM ? bodyM[1].trim() : '',
      });
    }
    return comments;
  },

  parsePreviews(html, baseHost = '') {
    const items = [];
    const spriteRe =
      /<a href="([^"]+)">(?:<div>)?<div[^>]*title="Page (\d+)[^"]*"[^>]*style="[^"]*width:(\d+)px;\s*height:(\d+)px;[^"]*url\(([^)]+)\)(?:\s*-(\d+)px)?[^"]*"/gi;
    let m;
    while ((m = spriteRe.exec(html)) !== null) {
      items.push({
        pageUrl: normalizeMediaUrl(m[1], baseHost),
        index: parseInt(m[2], 10) - 1,
        width: parseInt(m[3], 10),
        height: parseInt(m[4], 10),
        imageUrl: normalizeMediaUrl(m[5], baseHost),
        offsetX: m[6] ? parseInt(m[6], 10) : 0,
        isSprite: Boolean(m[6] !== undefined),
      });
    }
    if (!items.length) {
      const largeRe =
        /<a href="([^"]*\/s\/[0-9a-z]+\/\d+-\d+)"[^>]*>\s*<img[^>]*alt="(\d+)"[^>]*src="([^"]+)"/gi;
      while ((m = largeRe.exec(html)) !== null) {
        items.push({
          pageUrl: normalizeMediaUrl(m[1], baseHost),
          index: parseInt(m[2], 10) - 1,
          width: 200,
          height: 280,
          imageUrl: normalizeMediaUrl(m[3], baseHost),
          offsetX: 0,
          isSprite: false,
        });
      }
    }
    return items;
  },

  parsePreviewPages(html) {
    const m = /<td[^>]*><a[^>]*>([\d,]+)<\/a><\/td><td[^>]*>(?:<a[^>]*>)?&gt;(?:<\/a>)?<\/td>/i.exec(html);
    return m ? parseInt(m[1].replace(/,/g, ''), 10) || 1 : 1;
  },
};

export const GalleryPageParser = {
  parse(body) {
    const html = String(body || '');
    const imgM = /<img[^>]*src="([^"]+)"\s+style/i.exec(html);
    const nlM = /onclick="return nl\('([^')]+)'\)"/i.exec(html);
    const origM = /<a href="([^"]+)fullimg([^"]+)">/i.exec(html);
    const showKeyM = /var showkey="([0-9a-z]+)";/i.exec(html);

    const imageUrl = imgM ? unescapeHtml(imgM[1].trim()) : null;
    const skipHathKey = nlM ? unescapeHtml(nlM[1].trim()) : null;
    const originImageUrl = origM ? unescapeHtml(origM[1]) + 'fullimg' + unescapeHtml(origM[2]) : null;
    const showKey = showKeyM ? showKeyM[1] : null;

    if (!imageUrl || !showKey) {
      throw new ParseException('Parse image url and showkey error');
    }
    return { imageUrl, skipHathKey, originImageUrl, showKey };
  },
};

export const GalleryPageApiParser = {
  parse(body) {
    let jo;
    try {
      jo = typeof body === 'string' ? JSON.parse(body) : body;
    } catch (_) {
      throw new ParseException("Can't parse json");
    }
    if (jo.error) throw new ParseException(String(jo.error));
    const i3 = String(jo.i3 || '');
    const i6 = String(jo.i6 || '');
    const imgM = /<img[^>]*src="([^"]+)"\s+style/i.exec(i3);
    const nlM = /onclick="return nl\('([^')]+)'\)"/i.exec(i6);
    const origM = /<a href="([^"]+)fullimg([^"]+)">/i.exec(i6);

    const imageUrl = imgM ? unescapeHtml(imgM[1].trim()) : null;
    if (!imageUrl) throw new ParseException('Parse image url and skip hath key error');
    return {
      imageUrl,
      skipHathKey: nlM ? unescapeHtml(nlM[1].trim()) : null,
      originImageUrl: origM ? unescapeHtml(origM[1]) + 'fullimg' + unescapeHtml(origM[2]) : null,
    };
  },
};

export const FavoritesParser = {
  parse(body, baseHost = '') {
    const html = String(body || '');
    const catArray = new Array(10).fill('').map((_, i) => `Favorites ${i}`);
    const countArray = new Array(10).fill(0);

    const fpRe = /class="fp"[\s\S]*?>(\d+)<\/div>[\s\S]*?title="([^"]*)"/gi;
    let idx = 0;
    let m;
    while ((m = fpRe.exec(html)) !== null && idx < 10) {
      countArray[idx] = parseInt(m[1], 10) || 0;
      if (m[2]) catArray[idx] = unescapeHtml(m[2]);
      idx++;
    }

    const listResult = GalleryListParser.parse(html, baseHost);
    return {
      catArray,
      countArray,
      ...listResult,
    };
  },
};

export const RateGalleryParser = {
  parse(body) {
    let jo;
    try {
      jo = typeof body === 'string' ? JSON.parse(body) : body;
    } catch (_) {
      throw new ParseException("Can't parse rate json");
    }
    return {
      rating: Number(jo.rating_avg ?? 0),
      ratingCount: Number(jo.rating_cnt ?? 0),
    };
  },
};
