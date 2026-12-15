// Hard rule: zero code changes per season. Years live only in seasons/.
// Legacy files from the old site are exempt until later phases replace them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../scripts/load-seasons.js';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'seasons', 'docs', 'tests']);
const LEGACY = new Set(['standings.json', 'scrape-standings.cjs', 'README.md']); // old scraper and its output, replaced in Phase 4
const CODE = /\.(js|cjs|mjs|html|css|json|yml|yaml)$/;
const YEAR = /\b(19|20)\d\d\b/;

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(full);
    } else {
      yield full;
    }
  }
}

test('no year is hard-coded outside seasons/', () => {
  const offenders = [];
  for (const file of walk(ROOT)) {
    const rel = path.relative(ROOT, file);
    if (LEGACY.has(rel) || rel === 'package-lock.json' || !CODE.test(rel)) continue;
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      // The SVG namespace address contains "2000" but isn't a season year.
      if (YEAR.test(line.replaceAll('http://www.w3.org/2000/svg', ''))) offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, []);
});
