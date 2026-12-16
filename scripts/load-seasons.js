// Node-only helper: read season files from disk into the shape lib/ expects.
// (The browser will load the same files with fetch.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleSeason } from '../lib/season.js';
import { usualRouteKind } from '../lib/route.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEASONS = path.join(ROOT, 'seasons');

function readJson(file, { optional = false } = {}) {
  if (optional && !fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function seasonIndex() {
  return readJson(path.join(SEASONS, 'index.json'));
}

export function loadSeason(year) {
  const dir = path.join(SEASONS, String(year));
  const read = (name) => readJson(path.join(dir, name), { optional: true });
  return assembleSeason({
    config: readJson(path.join(dir, 'config.json')),
    roster: readJson(path.join(dir, 'roster.json')),
    picks: read('picks.json'),
    final: read('final.json'),
    live: read('standings.json'),
    overrides: read('overrides.json'),
    route: read('route.json') ?? readJson(path.join(SEASONS, 'routes', `${usualRouteKind(year)}.json`), { optional: true }),
    routeUsual: !read('route.json'),
    history: read('history.json'),
  });
}

export function loadAllSeasons() {
  return seasonIndex().seasons.map((year) => ({ year, season: loadSeason(year) }));
}
