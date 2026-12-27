/* EhFilter ported from Hana-ame/EhViewer */

export const FILTER_MODE = Object.freeze({
  TITLE: 0,
  UPLOADER: 1,
  TAG: 2,
  TAG_NAMESPACE: 3,
});

export class EhFilter {
  constructor(rules = []) {
    this.rules = Array.isArray(rules) ? rules.map((r) => ({ ...r })) : [];
  }

  setRules(rules) {
    this.rules = Array.isArray(rules) ? rules.map((r) => ({ ...r })) : [];
  }

  addRule(mode, text, enable = true) {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const rule = {
      id: `flt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      mode,
      text: clean,
      enable: Boolean(enable),
    };
    this.rules.push(rule);
    return rule;
  }

  removeRule(id) {
    this.rules = this.rules.filter((r) => r.id !== id);
  }

  toggleRule(id) {
    const r = this.rules.find((item) => item.id === id);
    if (r) r.enable = !r.enable;
    return r;
  }

  needTags() {
    return this.rules.some(
      (r) => r.enable && (r.mode === FILTER_MODE.TAG || r.mode === FILTER_MODE.TAG_NAMESPACE)
    );
  }

  filterTitle(gi) {
    const title = `${gi.title || ''} ${gi.titleJpn || ''}`.toLowerCase();
    for (const r of this.rules) {
      if (r.enable && r.mode === FILTER_MODE.TITLE) {
        if (title.includes(r.text.toLowerCase())) return false;
      }
    }
    return true;
  }

  filterUploader(gi) {
    if (!gi.uploader) return true;
    const uploader = gi.uploader.toLowerCase();
    for (const r of this.rules) {
      if (r.enable && r.mode === FILTER_MODE.UPLOADER) {
        if (uploader === r.text.toLowerCase()) return false;
      }
    }
    return true;
  }

  filterTag(gi) {
    const tags = gi.simpleTags || [];
    if (!tags.length) return true;
    const lowerTags = tags.map((t) => String(t).toLowerCase());
    for (const r of this.rules) {
      if (r.enable && r.mode === FILTER_MODE.TAG) {
        const needle = r.text.toLowerCase();
        if (lowerTags.some((t) => t === needle || t.endsWith(`:${needle}`))) {
          return false;
        }
      }
    }
    return true;
  }

  filterTagNamespace(gi) {
    const tags = gi.simpleTags || [];
    if (!tags.length) return true;
    for (const r of this.rules) {
      if (r.enable && r.mode === FILTER_MODE.TAG_NAMESPACE) {
        const ns = `${r.text.toLowerCase()}:`;
        if (tags.some((t) => String(t).toLowerCase().startsWith(ns))) {
          return false;
        }
      }
    }
    return true;
  }

  matches(gi) {
    return (
      this.filterTitle(gi) &&
      this.filterUploader(gi) &&
      this.filterTag(gi) &&
      this.filterTagNamespace(gi)
    );
  }

  apply(list) {
    return (list || []).filter((gi) => this.matches(gi));
  }
}
