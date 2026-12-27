/* Built-in EhTagTranslation zh-CN dictionary for common namespaces & tags */

export const NAMESPACE_ZH = Object.freeze({
  language: '语言',
  artist: '画师',
  group: '社团',
  parody: '原作',
  character: '角色',
  female: '女性',
  male: '男性',
  mixed: '混合',
  other: '其他',
  reclass: '重新分类',
  cosplayer: 'Coser',
  temp: '临时',
  misc: '杂项',
});

export const TAG_ZH = Object.freeze({
  'language:chinese': '中文',
  'language:japanese': '日语',
  'language:english': '英语',
  'language:korean': '韩语',
  'language:translated': '翻译',
  'language:rewrite': '改写',
  'other:full color': '全彩',
  'other:mosaic censorship': '马赛克修正',
  'other:uncensored': '无修正',
  'other:webtoon': '条漫',
  'other:tankoubon': '单行本',
  'other:anthology': '合集',
  'other:artbook': '画集',
  'other:multi-work series': '多部系列',
  'other:story arc': '剧情连载',
  'parody:original': '原创',
  'parody:touhou project': '东方Project',
  'parody:blue archive': '碧蓝档案',
  'parody:genshin impact': '原神',
  'parody:fate grand order': '命运-冠位指定',
  'parody:azur lane': '碧蓝航线',
  'parody:arknights': '明日方舟',
  'female:sole female': '唯一女性',
  'female:schoolgirl uniform': '校服',
  'female:stockings': '长筒袜',
  'female:twintails': '双马尾',
  'female:glasses': '眼镜',
  'female:maid': '女仆',
  'female:kimono': '和服',
  'female:catgirl': '猫娘',
  'female:elf': '精灵',
  'male:sole male': '唯一男性',
  'male:glasses': '眼镜',
  'mixed:ffm threesome': '三人行',
});

export function translateNamespace(ns, enabled = true) {
  if (!enabled) return ns;
  const key = String(ns || '').toLowerCase();
  return NAMESPACE_ZH[key] || ns;
}

export function translateTag(namespace, tag, enabled = true) {
  if (!enabled) return tag;
  const ns = String(namespace || '').toLowerCase();
  const cleanTag = String(tag || '').replace(/^_/, '').toLowerCase();
  const fullKey = ns ? `${ns}:${cleanTag}` : cleanTag;
  return TAG_ZH[fullKey] || tag;
}

export function translateFullTag(fullTag, enabled = true) {
  if (!enabled) return fullTag;
  const str = String(fullTag || '');
  const idx = str.indexOf(':');
  if (idx < 0) return translateTag('', str, enabled);
  const ns = str.slice(0, idx);
  const name = str.slice(idx + 1);
  const zh = TAG_ZH[`${ns.toLowerCase()}:${name.toLowerCase()}`];
  return zh ? `${translateNamespace(ns, true)}:${zh}` : str;
}
