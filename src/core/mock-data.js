/* Realistic offline/demo mock data & SVG artwork generator for EhViewer PWA */

import { CATEGORY } from './constants.js';

function makeSvgDataUri(title, subtitle, bg1, bg2, pageLabel = '') {
  const esc = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 840">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="600" height="840" fill="url(#g)"/>
    <rect x="28" y="28" width="544" height="784" rx="18" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="3"/>
    <circle cx="300" cy="300" r="120" fill="rgba(255,255,255,0.12)"/>
    <circle cx="300" cy="300" r="72" fill="rgba(255,255,255,0.18)"/>
    <text x="300" y="314" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="44" font-weight="700">${esc(pageLabel || 'Eh')}</text>
    <text x="300" y="510" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="26" font-weight="700">${esc(title.slice(0, 26))}</text>
    <text x="300" y="554" text-anchor="middle" fill="rgba(255,255,255,0.82)" font-family="sans-serif" font-size="18">${esc(subtitle)}</text>
    <text x="300" y="760" text-anchor="middle" fill="rgba(255,255,255,0.6)" font-family="monospace" font-size="15">EhViewer PWA · Demo Preview</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const MOCK_GALLERIES = [
  {
    gid: 3010001,
    token: 'a1b2c3d4e5',
    title: '[Circle Hana] Material Design Sketchbook Vol.1 (Chinese) [Digital]',
    titleJpn: '[サークル花] マテリアルデザイン・スケッチブック Vol.1 [中国翻訳]',
    category: CATEGORY.DOUJINSHI,
    thumb: makeSvgDataUri('Material Sketchbook', 'Doujinshi · 12P', '#00695C', '#004D40', 'VOL.1'),
    thumbWidth: 250,
    thumbHeight: 350,
    posted: '2026-12-24 14:20',
    uploader: 'Hana_Ame',
    rating: 4.8,
    ratingCount: 142,
    pages: 12,
    size: '48.6 MiB',
    language: 'Chinese TR',
    favoriteCount: 980,
    favoriteSlot: 0,
    simpleTags: ['language:chinese', 'language:translated', 'parody:original', 'other:full color', 'artist:hana'],
    simpleLanguage: 'ZH',
    tags: [
      { groupName: 'language', tags: ['chinese', 'translated'] },
      { groupName: 'parody', tags: ['original'] },
      { groupName: 'artist', tags: ['hana'] },
      { groupName: 'other', tags: ['full color', 'artbook'] },
    ],
    comments: [
      { id: 101, user: 'Hana_Ame', posted: '24 December 2026, 14:25', score: 32, isUploader: true, comment: '感谢支持！本画集适配左右翻页与条漫模式。' },
      { id: 102, user: 'MD2Lover', posted: '25 December 2026, 09:10', score: 15, isUploader: false, comment: '色彩和构图非常舒服，PWA 阅读器翻页很流畅！' },
    ],
    colors: ['#00695C', '#004D40'],
  },
  {
    gid: 3010002,
    token: 'f6e5d4c3b2',
    title: '(C107) [Starlight Works] Midnight Tokyo Watercolor Collection',
    titleJpn: '(C107) [スターライト] 真夜中の東京水彩画集',
    category: CATEGORY.ARTIST_CG,
    thumb: makeSvgDataUri('Midnight Tokyo', 'Artist CG · 16P', '#283593', '#1A237E', 'C107'),
    thumbWidth: 250,
    thumbHeight: 350,
    posted: '2026-12-23 22:15',
    uploader: 'Starlight_JP',
    rating: 4.9,
    ratingCount: 256,
    pages: 16,
    size: '72.4 MiB',
    language: 'Japanese',
    favoriteCount: 1540,
    favoriteSlot: -2,
    simpleTags: ['language:japanese', 'parody:original', 'other:full color', 'other:artbook'],
    simpleLanguage: 'JA',
    tags: [
      { groupName: 'language', tags: ['japanese'] },
      { groupName: 'parody', tags: ['original'] },
      { groupName: 'group', tags: ['starlight works'] },
      { groupName: 'other', tags: ['full color', 'artbook'] },
    ],
    comments: [
      { id: 201, user: 'NightOwl', posted: '24 December 2026, 01:02', score: 19, isUploader: false, comment: '水彩质感绝了，建议开启双页模式欣赏跨页。' },
    ],
    colors: ['#283593', '#1A237E'],
  },
  {
    gid: 3010003,
    token: '12345abcde',
    title: '[Pixel Studio] Cyber Shrine Maiden Concept Art [English]',
    titleJpn: '[ピクセルスタジオ] サイバー巫女コンセプトアート',
    category: CATEGORY.GAME_CG,
    thumb: makeSvgDataUri('Cyber Shrine', 'Game CG · 10P', '#2E7D32', '#1B5E20', 'CG'),
    thumbWidth: 250,
    thumbHeight: 350,
    posted: '2026-12-22 18:00',
    uploader: 'PixelForge',
    rating: 4.5,
    ratingCount: 89,
    pages: 10,
    size: '31.2 MiB',
    language: 'English',
    favoriteCount: 620,
    favoriteSlot: 2,
    simpleTags: ['language:english', 'parody:touhou project', 'female:kimono', 'other:full color'],
    simpleLanguage: 'EN',
    tags: [
      { groupName: 'language', tags: ['english'] },
      { groupName: 'parody', tags: ['touhou project'] },
      { groupName: 'female', tags: ['kimono'] },
      { groupName: 'other', tags: ['full color'] },
    ],
    comments: [],
    colors: ['#2E7D32', '#1B5E20'],
  },
  {
    gid: 3010004,
    token: '99887766aa',
    title: '[Kaze Manga] Autumn Tea House Short Stories Ch.1-4 [Chinese]',
    titleJpn: '[風漫画] 秋の茶屋短編集 第1-4話 [中国語]',
    category: CATEGORY.MANGA,
    thumb: makeSvgDataUri('Autumn Tea House', 'Manga · 14P', '#E65100', '#BF360C', 'MANGA'),
    thumbWidth: 250,
    thumbHeight: 350,
    posted: '2026-12-21 11:45',
    uploader: 'KazeTrans',
    rating: 4.6,
    ratingCount: 110,
    pages: 14,
    size: '24.8 MiB',
    language: 'Chinese TR',
    favoriteCount: 745,
    favoriteSlot: -2,
    simpleTags: ['language:chinese', 'language:translated', 'other:tankoubon', 'other:story arc'],
    simpleLanguage: 'ZH',
    tags: [
      { groupName: 'language', tags: ['chinese', 'translated'] },
      { groupName: 'other', tags: ['tankoubon', 'story arc'] },
    ],
    comments: [],
    colors: ['#E65100', '#BF360C'],
  },
  {
    gid: 3010005,
    token: 'bbccddeeff',
    title: '[Skyline Archive] Nordic Winter Architecture Photography Set',
    titleJpn: '[スカイライン] 北欧の冬建築写真集',
    category: CATEGORY.NON_H,
    thumb: makeSvgDataUri('Nordic Winter', 'Non-H · 8P', '#0277BD', '#01579B', 'PHOTO'),
    thumbWidth: 250,
    thumbHeight: 350,
    posted: '2026-12-20 08:30',
    uploader: 'ArchLens',
    rating: 4.7,
    ratingCount: 64,
    pages: 8,
    size: '55.0 MiB',
    language: 'English',
    favoriteCount: 410,
    favoriteSlot: -2,
    simpleTags: ['language:english', 'other:full color', 'other:artbook'],
    simpleLanguage: 'EN',
    tags: [
      { groupName: 'language', tags: ['english'] },
      { groupName: 'other', tags: ['full color', 'artbook'] },
    ],
    comments: [],
    colors: ['#0277BD', '#01579B'],
  },
  {
    gid: 3010006,
    token: '5544332211',
    title: '[Lumina Cos] Blue Archive Millenium Lab Photobook',
    titleJpn: '[ルミナ] ブルーアーカイブ ミレニアム写真集',
    category: CATEGORY.COSPLAY,
    thumb: makeSvgDataUri('Millenium Lab', 'Cosplay · 10P', '#6A1B9A', '#4A148C', 'COS'),
    thumbWidth: 250,
    thumbHeight: 350,
    posted: '2026-12-19 19:50',
    uploader: 'LuminaStudio',
    rating: 4.4,
    ratingCount: 51,
    pages: 10,
    size: '61.3 MiB',
    language: 'Chinese',
    favoriteCount: 530,
    favoriteSlot: -2,
    simpleTags: ['language:chinese', 'parody:blue archive', 'female:glasses', 'other:full color'],
    simpleLanguage: 'ZH',
    tags: [
      { groupName: 'language', tags: ['chinese'] },
      { groupName: 'parody', tags: ['blue archive'] },
      { groupName: 'female', tags: ['glasses'] },
    ],
    comments: [],
    colors: ['#6A1B9A', '#4A148C'],
  },
];

export function getMockPageImage(gid, pageIndex) {
  const g = MOCK_GALLERIES.find((x) => x.gid === Number(gid)) || MOCK_GALLERIES[0];
  const [c1, c2] = g.colors || ['#00695C', '#004D40'];
  return makeSvgDataUri(
    g.title,
    `第 ${pageIndex + 1} / ${g.pages} 页 · GID ${g.gid}`,
    c1,
    c2,
    `P.${pageIndex + 1}`
  );
}

export function getMockGalleryDetail(gid) {
  const g = MOCK_GALLERIES.find((x) => x.gid === Number(gid)) || MOCK_GALLERIES[0];
  const previews = Array.from({ length: g.pages }, (_, i) => ({
    index: i,
    pageUrl: `https://ex.4545810.xyz/s/mockptoken${i}/${g.gid}-${i + 1}`,
    imageUrl: getMockPageImage(g.gid, i),
    width: 200,
    height: 280,
    offsetX: 0,
    isSprite: false,
  }));
  return {
    ...g,
    apiUid: 10001,
    apiKey: 'mockapikey123456',
    visible: 'Yes',
    previews,
    previewPages: 1,
    torrentCount: 2,
    torrentUrl: `https://ex.4545810.xyz/gallerytorrents.php?gid=${g.gid}&t=${g.token}`,
    archiveUrl: `https://ex.4545810.xyz/archiver.php?gid=${g.gid}&token=${g.token}`,
  };
}
