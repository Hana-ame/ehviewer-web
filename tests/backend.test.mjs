import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EndpointUpdater,
  isEhgtHost,
  normalizeEndpoint,
  parseEndpointBody,
} from '../src/core/endpoint.js';
import { EhEngine, classifyBackendError } from '../src/core/engine.js';
import { EhFilter } from '../src/core/filter.js';
import { ParseException } from '../src/core/parsers.js';
import { AppStore, createMemoryStorage } from '../src/core/store.js';

test('Endpoint parsing & normalization handles bare domains, URLs, whitespace, and rejects invalid input', () => {
  assert.equal(parseEndpointBody('ex.4545810.xyz'), 'ex.4545810.xyz');
  assert.equal(parseEndpointBody('\n  https://EX.4545810.XYZ/path?a=1 \nignored line'), 'ex.4545810.xyz');
  assert.equal(parseEndpointBody('http://mirror.example.org.'), 'mirror.example.org');
  assert.equal(normalizeEndpoint('not a domain'), null);
  assert.equal(normalizeEndpoint('localhost'), null);
  assert.equal(normalizeEndpoint(''), null);
  assert.equal(normalizeEndpoint('https://<script>.com'), null);
});

test('EndpointUpdater: stays on primary when primary responds to HEAD probe', async () => {
  let remoteSaved = null;
  let preferRemote = false;
  const updater = new EndpointUpdater({
    getPrimary: () => 'ex.4545810.xyz',
    getRemote: () => remoteSaved,
    setRemote: (v) => { remoteSaved = v; },
    setPreferRemote: (v) => { preferRemote = v; },
    fetchImpl: async (url) => {
      if (url.endsWith('/endpoint')) return new Response('backup.4545810.xyz\n', { status: 200 });
      return new Response('', { status: 200 });
    },
  });
  const res = await updater.checkAndUpdate();
  assert.equal(remoteSaved, 'backup.4545810.xyz');
  assert.equal(preferRemote, false);
  assert.equal(res.active, 'ex.4545810.xyz');
  assert.equal(res.switched, false);
});

test('EndpointUpdater: switches to remote fallback when primary is down and remote answers', async () => {
  let remoteSaved = null;
  let preferRemote = false;
  const updater = new EndpointUpdater({
    getPrimary: () => 'ex.4545810.xyz',
    getRemote: () => remoteSaved,
    setRemote: (v) => { remoteSaved = v; },
    setPreferRemote: (v) => { preferRemote = v; },
    fetchImpl: async (url, opts) => {
      if (url.endsWith('/endpoint')) return new Response('backup.4545810.xyz', { status: 200 });
      if (opts?.method === 'HEAD' && url.includes('ex.4545810.xyz')) throw new Error('Connection refused');
      return new Response('', { status: 403 }); // Any HTTP answer counts as alive
    },
  });
  const res = await updater.checkAndUpdate();
  assert.equal(preferRemote, true);
  assert.equal(res.active, 'backup.4545810.xyz');
  assert.equal(res.switched, true);
});

test('EndpointUpdater: keeps primary silently when /endpoint fails or both probes fail', async () => {
  let preferRemote = true;
  const updater = new EndpointUpdater({
    getPrimary: () => 'ex.4545810.xyz',
    getRemote: () => 'backup.4545810.xyz',
    setPreferRemote: (v) => { preferRemote = v; },
    fetchImpl: async () => { throw new Error('Network offline'); },
  });
  const res = await updater.checkAndUpdate();
  assert.equal(preferRemote, false);
  assert.equal(res.active, 'ex.4545810.xyz');
});

test('isEhgtHost only matches ehgt.org and its subdomains', () => {
  assert.equal(isEhgtHost('ehgt.org'), true);
  assert.equal(isEhgtHost('s.ehgt.org'), true);
  assert.equal(isEhgtHost('EVIL-ehgt.org'), false);
});

test('classifyBackendError: accurately maps Sad Panda, IP Ban, 503, Gallery Not Available, HTTP 4xx/5xx', () => {
  assert.throws(() => classifyBackendError(200, '', new Error(), true), /Sad Panda/);
  assert.throws(() => classifyBackendError(200, '', new Error(), false), /IP banned/);
  assert.throws(() => classifyBackendError(503, 'Backend fetch failed', new Error()), /Error 503/);
  assert.throws(
    () => classifyBackendError(404, 'Gallery Not Available - <div class="d"><p>This gallery has been removed.</p></div>', new Error()),
    /This gallery has been removed/
  );
  assert.throws(() => classifyBackendError(403, '<html>Forbidden</html>', new Error()), /HTTP Status 403/);
  assert.throws(() => classifyBackendError(200, 'Your IP address has been temporarily banned', new ParseException('parse')), /temporarily banned/);
});

test('EhEngine: CORS proxy rewriting, cookie header, rating ceiling, and addFavorites validation', async () => {
  const store = new AppStore(createMemoryStorage());
  store.setSetting('mockMode', false);
  store.setSetting('corsProxyPrefix', 'https://cors.test/?u={url}');
  store.setSetting('sendCookieHeader', true);
  store.setCookies({ ipb_member_id: '42', ipb_pass_hash: 'abc', igneous: 'xyz' });

  const captured = [];
  const engine = new EhEngine({
    store,
    filter: new EhFilter(),
    fetchImpl: async (url, opts) => {
      captured.push({ url, opts });
      return new Response(JSON.stringify({ rating_avg: 4.75, rating_cnt: 99 }), { status: 200 });
    },
  });

  const rateRes = await engine.rateGallery(42, 'key123', 1001, 'aabbccddee', 4.5);
  assert.equal(rateRes.rating, 4.75);
  assert.equal(rateRes.ratingCount, 99);
  assert.equal(
    captured[0].url,
    `https://cors.test/?u=${encodeURIComponent('https://ex.4545810.xyz/api.php')}`
  );
  assert.equal(captured[0].opts.headers['X-Eh-Cookie'], 'ipb_member_id=42; ipb_pass_hash=abc; igneous=xyz');
  assert.equal(JSON.parse(captured[0].opts.body).rating, 9); // ceil(4.5 * 2) = 9

  await assert.rejects(() => engine.addFavorites(1001, 'tok', 10), /Invalid dstCat/);
  await assert.rejects(() => engine.addFavorites(1001, 'tok', -2), /Invalid dstCat/);
});
