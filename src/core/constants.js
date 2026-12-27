/* Core constants & EhUtils ported from Hana-ame/EhViewer */

export const SITE_E = 0;
export const SITE_EX = 1;

export const DEFAULT_PROXY_ENDPOINT = 'ex.4545810.xyz';
export const BACKUP_PROXY_ENDPOINT = 'ex.moonchan.xyz';
export const PRESET_ENDPOINTS = Object.freeze([
  DEFAULT_PROXY_ENDPOINT,
  BACKUP_PROXY_ENDPOINT,
]);
export const ENDPOINT_API_URL = 'https://ex.4545810.xyz/endpoint';

export const CATEGORY = Object.freeze({
  NONE: -1,
  MISC: 0x1,
  DOUJINSHI: 0x2,
  MANGA: 0x4,
  ARTIST_CG: 0x8,
  GAME_CG: 0x10,
  IMAGE_SET: 0x20,
  COSPLAY: 0x40,
  ASIAN_PORN: 0x80,
  NON_H: 0x100,
  WESTERN: 0x200,
  ALL_CATEGORY: 0x3ff,
  PRIVATE: 0x400,
  UNKNOWN: 0x800,
});

export const CATEGORY_META = Object.freeze([
  { id: CATEGORY.DOUJINSHI, key: 'doujinshi', label: 'Doujinshi', zh: '同人志', color: '#F44336', aliases: ['doujinshi'] },
  { id: CATEGORY.MANGA, key: 'manga', label: 'Manga', zh: '漫画', color: '#FF9800', aliases: ['manga'] },
  { id: CATEGORY.ARTIST_CG, key: 'artistcg', label: 'Artist CG', zh: '画师CG', color: '#FBC02D', aliases: ['artistcg', 'Artist CG Sets', 'Artist CG'] },
  { id: CATEGORY.GAME_CG, key: 'gamecg', label: 'Game CG', zh: '游戏CG', color: '#4CAF50', aliases: ['gamecg', 'Game CG Sets', 'Game CG'] },
  { id: CATEGORY.WESTERN, key: 'western', label: 'Western', zh: '西方', color: '#8BC34A', aliases: ['western'] },
  { id: CATEGORY.NON_H, key: 'non-h', label: 'Non-H', zh: '无H', color: '#2196F3', aliases: ['non-h'] },
  { id: CATEGORY.IMAGE_SET, key: 'imageset', label: 'Image Set', zh: '图集', color: '#3F51B5', aliases: ['imageset', 'Image Sets', 'Image Set'] },
  { id: CATEGORY.COSPLAY, key: 'cosplay', label: 'Cosplay', zh: 'Cosplay', color: '#9C27B0', aliases: ['cosplay'] },
  { id: CATEGORY.ASIAN_PORN, key: 'asianporn', label: 'Asian Porn', zh: '亚洲', color: '#9575CD', aliases: ['asianporn', 'Asian Porn'] },
  { id: CATEGORY.MISC, key: 'misc', label: 'Misc', zh: '杂项', color: '#F06292', aliases: ['misc'] },
]);

export const ADVANCE_SEARCH = Object.freeze({
  SH: 0x1,   // Show Expunged
  STO: 0x2,  // Only with Torrents
  SFL: 0x4,  // Disable default language filter
  SFU: 0x8,  // Disable default uploader filter
  SFT: 0x10, // Disable default tag filter
});

export const LIST_MODE = Object.freeze({
  NORMAL: 0x0,
  UPLOADER: 0x1,
  TAG: 0x2,
  WHATS_HOT: 0x3,
  IMAGE_SEARCH: 0x4,
  SUBSCRIPTION: 0x5,
  TOPLIST: 0x6,
});

// 当前代理端点没有代理 toplist.php（返回无关页面），整个排行榜系列在 UI 中隐藏；
// 这里保留协议常量供归档/单测使用。
export const TOPLIST_SCOPES = Object.freeze([
  { id: '15', label: '日排行 (Yesterday)' },
  { id: '13', label: '月排行 (Past Month)' },
  { id: '12', label: '年排行 (Past Year)' },
  { id: '11', label: '总排行 (All-Time)' },
]);

export const JUMP_QUICK_OFFSETS = Object.freeze([
  { value: '1d', label: '1 天前 (1d)' },
  { value: '7d', label: '7 天前 (7d)' },
  { value: '2w', label: '2 周前 (2w)' },
  { value: '1m', label: '1 个月前 (1m)' },
  { value: '1y', label: '1 年前 (1y)' },
]);

export const READING_MODE = Object.freeze({
  LTR: 'ltr',
  RTL: 'rtl',
  WEBTOON: 'webtoon',
  DOUBLE: 'double',
});

export const SCALE_MODE = Object.freeze({
  FIT_SCREEN: 'fit-screen',
  FIT_WIDTH: 'fit-width',
  FIT_HEIGHT: 'fit-height',
  ORIGINAL: 'original',
});

export const VIEW_MODE = Object.freeze({
  LIST: 'list',
  GRID: 'grid',
  WATERFALL: 'waterfall',
});

export const VIEW_MODE_CYCLE = Object.freeze([VIEW_MODE.WATERFALL, VIEW_MODE.GRID, VIEW_MODE.LIST]);

export const VIEW_MODE_META = Object.freeze({
  [VIEW_MODE.WATERFALL]: { icon: '▦', label: '瀑布流' },
  [VIEW_MODE.GRID]: { icon: '⊞', label: '网格' },
  [VIEW_MODE.LIST]: { icon: '☰', label: '列表' },
});

export const LAUNCH_PAGE_OPTIONS = Object.freeze([
  { id: 'home', label: '首页' },
  { id: 'subscription', label: '订阅' },
  { id: 'popular', label: '热门' },
]);

export const READER_START_POSITIONS = Object.freeze([
  { id: 'center', label: '中心' },
  { id: 'top-left', label: '左上角' },
  { id: 'top-right', label: '右上角' },
  { id: 'bottom-left', label: '左下角' },
  { id: 'bottom-right', label: '右下角' },
]);

export const READ_THEME_OPTIONS = Object.freeze([
  { id: 'black', label: '黑色' },
  { id: 'white', label: '白色' },
  { id: 'gray', label: '灰色' },
]);

export const SCREEN_ROTATION_OPTIONS = Object.freeze([
  { id: 'default', label: '系统默认' },
  { id: 'portrait', label: '竖屏' },
  { id: 'landscape', label: '横屏' },
  { id: 'sensor', label: '自动旋转' },
]);

/** EhViewer-Overhauled (彩E) style Material 3 accent palettes (主题色). */
export const ACCENT_COLORS = Object.freeze([
  { id: 'teal', label: '默认青绿 (EhViewer)', primary: '#009688', dark: '#00796b', light: '#4db6ac' },
  { id: 'purple', label: 'Material You 紫', primary: '#6750a4', dark: '#4f378b', light: '#9a82db' },
  { id: 'blue', label: '天蓝', primary: '#1976d2', dark: '#115293', light: '#63a4ff' },
  { id: 'green', label: '翠绿', primary: '#2e7d32', dark: '#1b5e20', light: '#60ad5e' },
  { id: 'orange', label: '暖橙', primary: '#e65100', dark: '#ac1900', light: '#ff833a' },
  { id: 'pink', label: '樱花粉', primary: '#c2185b', dark: '#8e0038', light: '#fa5788' },
  { id: 'red', label: '暗红', primary: '#c62828', dark: '#8e0000', light: '#ff5f52' },
  { id: 'indigo', label: '靛蓝', primary: '#3949ab', dark: '#1a237e', light: '#6f74dd' },
]);

export const DEFAULT_ACCENT_COLOR = 'teal';

/** Download list sort modes (SXJ 绿E: 时间 / 标题 / 页数 / 大小; progress added). */
export const DOWNLOAD_SORTS = Object.freeze([
  { id: 'added', label: '添加时间（新→旧）' },
  { id: 'added_asc', label: '添加时间（旧→新）' },
  { id: 'title', label: '标题（A→Z）' },
  { id: 'title_desc', label: '标题（Z→A）' },
  { id: 'pages', label: '按页数' },
  { id: 'downloaded', label: '按已下载页数' },
  { id: 'progress', label: '按进度' },
  { id: 'size', label: '按占用大小' },
  { id: 'author', label: '按作者（A→Z）' },
  { id: 'author_desc', label: '按作者（Z→A）' },
  { id: 'category', label: '按分类（A→Z）' },
  { id: 'category_desc', label: '按分类（Z→A）' },
  { id: 'random', label: '随机打乱' },
  { id: 'manual', label: '手动排序（拖拽）' },
]);

/** EhViewer previewSize (1..10) → cell width in CSS px (40dp × value, matching Settings.kt). */
export function previewCellWidth(size) {
  const raw = parseInt(size, 10);
  const n = Number.isFinite(raw) ? Math.max(1, Math.min(10, raw)) : 3;
  return 40 * n;
}

const PATTERN_TITLE_PREFIX = /^(?:\([^)]*\)|\[[^\]]*]|\{[^}]*\}|~[^~]*~|\s+)*/;
const PATTERN_TITLE_SUFFIX = /(?:\s+ch\.[\s\d-]+)?(?:\([^)]*\)|\[[^\]]*]|\{[^}]*\}|~[^~]*~|\s+)*$/i;

export const EhUtils = {
  getCategory(input) {
    if (typeof input === 'number') {
      const meta = CATEGORY_META.find((c) => c.id === input);
      return meta ? meta.key : 'unknown';
    }
    const str = String(input || '').trim().toLowerCase();
    for (const meta of CATEGORY_META) {
      if (meta.aliases.some((a) => a.toLowerCase() === str) || meta.label.toLowerCase() === str) {
        return meta.id;
      }
    }
    if (str === 'private') return CATEGORY.PRIVATE;
    return CATEGORY.UNKNOWN;
  },

  getCategoryMeta(categoryId) {
    return (
      CATEGORY_META.find((c) => c.id === categoryId) || {
        id: CATEGORY.UNKNOWN,
        key: 'unknown',
        label: 'Unknown',
        zh: '未知',
        color: '#607D8B',
      }
    );
  },

  getCategoryColor(categoryId) {
    return this.getCategoryMeta(categoryId).color;
  },

  getSuitableTitle(gi, showJpnTitle = true) {
    if (!gi) return '';
    if (showJpnTitle) {
      return (gi.titleJpn && gi.titleJpn.trim()) || gi.title || '';
    }
    return (gi.title && gi.title.trim()) || gi.titleJpn || '';
  },

  extractTitle(fullTitle) {
    if (!fullTitle) return null;
    let title = String(fullTitle)
      .replace(PATTERN_TITLE_PREFIX, '')
      .replace(PATTERN_TITLE_SUFFIX, '');
    const pipeIdx = title.indexOf('|');
    if (pipeIdx >= 0) {
      title = title.slice(0, pipeIdx);
    }
    title = title.trim();
    return title.length > 0 ? title : null;
  },

  detectSimpleLanguage(tags = []) {
    if (!Array.isArray(tags)) return null;
    const map = {
      'language:chinese': 'ZH',
      'language:japanese': 'JA',
      'language:english': 'EN',
      'language:korean': 'KO',
      'language:russian': 'RU',
      'language:french': 'FR',
      'language:spanish': 'ES',
      'language:german': 'DE',
    };
    for (const t of tags) {
      const lower = String(t).toLowerCase();
      if (map[lower]) return map[lower];
    }
    return null;
  },
};
