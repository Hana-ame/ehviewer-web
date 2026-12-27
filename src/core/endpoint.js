/* EndpointUpdater ported from Hana-ame/EhViewer */

import {
  DEFAULT_PROXY_ENDPOINT,
  ENDPOINT_API_URL,
} from './constants.js';

export const DOMAIN_PATTERN =
  /^(?=.{1,253}$)[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$/;

export function parseEndpointBody(body) {
  if (!body || typeof body !== 'string') return null;
  const line = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return null;
  const domain = line
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .replace(/\.+$/, '')
    .toLowerCase();
  return DOMAIN_PATTERN.test(domain) ? domain : null;
}

export function normalizeEndpoint(input) {
  return parseEndpointBody(input);
}

export function isEhgtHost(host) {
  const normalized = String(host || '').toLowerCase().replace(/\.+$/, '');
  return normalized === 'ehgt.org' || normalized.endsWith('.ehgt.org');
}

export class EndpointUpdater {
  constructor({
    fetchImpl = (...args) => globalThis.fetch(...args),
    apiUrl = ENDPOINT_API_URL,
    getPrimary = () => DEFAULT_PROXY_ENDPOINT,
    getRemote = () => null,
    setRemote = () => {},
    setPreferRemote = () => {},
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.apiUrl = apiUrl;
    this.getPrimary = getPrimary;
    this.getRemote = getRemote;
    this.setRemote = setRemote;
    this.setPreferRemote = setPreferRemote;
  }

  async fetchRemoteEndpoint() {
    try {
      const res = await this.fetchImpl(this.apiUrl, {
        method: 'GET',
        headers: { Accept: 'text/plain', 'Cache-Control': 'no-cache' },
      });
      if (!res || !res.ok) return null;
      const text = await res.text();
      return parseEndpointBody(text);
    } catch (_) {
      return null;
    }
  }

  async probe(domain) {
    try {
      await this.fetchImpl(`https://${domain}/`, { method: 'HEAD' });
      return true;
    } catch (_) {
      return false;
    }
  }

  async checkAndUpdate() {
    const fetched = await this.fetchRemoteEndpoint();
    if (fetched && fetched !== this.getRemote()) {
      this.setRemote(fetched);
    }

    const remote = this.getRemote();
    const primary = this.getPrimary() || DEFAULT_PROXY_ENDPOINT;
    if (!remote || remote === primary) {
      this.setPreferRemote(false);
      return { active: primary, remote, switched: false };
    }

    if (await this.probe(primary)) {
      this.setPreferRemote(false);
      return { active: primary, remote, switched: false };
    }

    if (await this.probe(remote)) {
      this.setPreferRemote(true);
      return { active: remote, remote, switched: true };
    }

    this.setPreferRemote(false);
    return { active: primary, remote, switched: false };
  }
}
