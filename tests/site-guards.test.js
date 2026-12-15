// Guards for the site code (index.html, manifest, app/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../scripts/load-seasons.js';

function siteFiles() {
  const out = ['index.html', 'manifest.webmanifest'];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.(js|css|html|svg|webmanifest)$/.test(e.name)) out.push(rel);
    }
  };
  walk('app');
  return out;
}

const lines = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n').map((text, i) => ({ rel, n: i + 1, text }));

test('site code never inserts HTML strings (scraped names stay text)', () => {
  const bad = siteFiles().filter((f) => f.endsWith('.js')).flatMap(lines)
    .filter((l) => /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/.test(l.text));
  assert.deepEqual(bad.map((l) => `${l.rel}:${l.n}`), []);
});

test('the site loads nothing from other servers (no CDNs, remote fonts or trackers)', () => {
  const bad = siteFiles().flatMap(lines)
    .filter((l) => /https?:\/\//.test(l.text.replaceAll('http://www.w3.org/', '')));
  assert.deepEqual(bad.map((l) => `${l.rel}:${l.n}: ${l.text.trim()}`), []);
});

test('every file the page shell and manifest point to exists', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:href|src)="([^"#]+)"/g)].map((m) => m[1]);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  refs.push(...manifest.icons.map((i) => i.src));
  const missing = refs.filter((r) => !fs.existsSync(path.join(ROOT, r)));
  assert.deepEqual(missing, []);
});
