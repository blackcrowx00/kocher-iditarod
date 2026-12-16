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

// The admin page (and only it) talks to GitHub's API to save, and links to
// GitHub's token settings. app/links.js holds the links out to iditarod.com.
// Nothing else may name another server.
const ADMIN_ALLOWED = ['https://api.github.com', 'https://github.com/settings/'];

test('the site loads nothing from other servers (no CDNs, remote fonts or trackers)', () => {
  const bad = siteFiles().flatMap(lines)
    .filter((l) => {
      let text = l.text.replaceAll('http://www.w3.org/', '');
      if (l.rel.startsWith(path.join('app', 'admin'))) ADMIN_ALLOWED.forEach((u) => { text = text.replaceAll(u, ''); });
      if (l.rel === path.join('app', 'links.js')) text = text.replaceAll('https://iditarod.com/', '');
      return /https?:\/\//.test(text);
    });
  assert.deepEqual(bad.map((l) => `${l.rel}:${l.n}: ${l.text.trim()}`), []);
});

test('only the admin page talks to GitHub, and the token never leaves app/admin/', () => {
  // app/visits.js may keep one thing in the browser: the time of the last visit (checked below).
  const bad = siteFiles().filter((f) => !f.startsWith(path.join('app', 'admin'))).flatMap(lines)
    .filter((l) => /api\.github\.com/.test(l.text) || (l.rel !== path.join('app', 'visits.js') && /localStorage|sessionStorage/.test(l.text)));
  assert.deepEqual(bad.map((l) => `${l.rel}:${l.n}: ${l.text.trim()}`), []);
});

test('app/visits.js stores only the time of the last visit', () => {
  const text = fs.readFileSync(path.join(ROOT, 'app/visits.js'), 'utf8');
  const uses = text.split('\n').filter((l) => /localStorage/.test(l)).map((l) => l.trim());
  assert.deepEqual(uses, [
    'before = localStorage.getItem(KEY(year));',
    'localStorage.setItem(KEY(year), new Date().toISOString());',
  ]);
  assert.doesNotMatch(text, /sessionStorage|token|fetch|import /);
});

test('every file the page shell and manifest point to exists', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/(?:href|src)="([^"#]+)"/g)].map((m) => m[1]);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  refs.push(...manifest.icons.map((i) => i.src));
  const missing = refs.filter((r) => !fs.existsSync(path.join(ROOT, r)));
  assert.deepEqual(missing, []);
});

test('app/links.js only holds links (nothing in it loads or sends anything)', () => {
  const text = fs.readFileSync(path.join(ROOT, 'app/links.js'), 'utf8');
  assert.doesNotMatch(text, /\b(fetch|import|XMLHttpRequest|WebSocket|sendBeacon|src|Image)\b/);
  const urls = [...text.matchAll(/https?:\/\/[^'`\s]+/g)].map((m) => m[0]);
  assert.ok(urls.length > 0);
  assert.ok(urls.every((u) => u.startsWith('https://iditarod.com/')), urls.join(' '));
});
