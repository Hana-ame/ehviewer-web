import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Cloudflare Pages build: build script, _headers, and package build command are wired', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.build, 'node scripts/build.mjs');
  const build = read('scripts/build.mjs');
  for (const file of ['index.html', 'manifest.webmanifest', 'sw.js', '_headers']) {
    assert.ok(build.includes(`'${file}'`), `build script copies ${file}`);
  }
  for (const dir of ['css', 'src', 'icons', 'data']) {
    assert.ok(build.includes(`'${dir}'`), `build script copies ${dir}`);
  }
  assert.ok(build.includes('APP_SHELL_ASSETS'));
  assert.ok(build.includes('dist'));
  const headers = read('_headers');
  assert.ok(headers.includes('/sw.js') && headers.includes('Cache-Control: no-cache'));
  assert.ok(headers.includes('/index.html') && headers.includes('/manifest.webmanifest'));
  assert.ok(headers.includes('X-Content-Type-Options: nosniff'));
  const gi = read('.gitignore');
  assert.ok(gi.includes('dist/'));
  const readme = read('README.md');
  assert.ok(readme.includes('ehwv.moonchan.xyz'));
  assert.ok(readme.includes('npm test && npm run build'));
  assert.ok(readme.includes('dist'));
});