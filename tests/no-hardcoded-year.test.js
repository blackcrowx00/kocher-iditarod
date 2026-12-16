// Hard rule: zero code changes per season. Years live only in seasons/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../scripts/load-seasons.js';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'seasons', 'docs', 'tests']);
const SKIP_PATHS = new Set([path.join('scraper', 'output')]); // pages the scraper saved locally (gitignored)
const CODE = /\.(js|cjs|mjs|html|css|json|yml|yaml)$/;
const YEAR = /\b(19|20)\d\d\b/;

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !SKIP_PATHS.has(path.relative(ROOT, full))) yield* walk(full);
    } else {
      yield full;
    }
  }
}

test('no year is hard-coded outside seasons/', () => {
  const offenders = [];
  for (const file of walk(ROOT)) {
    const rel = path.relative(ROOT, file);
    if (rel === 'package-lock.json' || !CODE.test(rel)) continue;
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      // Two dates that aren't season years: the SVG namespace address, and the
      // GitHub REST API version the admin page asks for.
      const text = line.replaceAll('http://www.w3.org/2000/svg', '').replace(/'X-GitHub-Api-Version': '\d{4}-\d\d-\d\d'/, '');
      if (YEAR.test(text)) offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, []);
});
