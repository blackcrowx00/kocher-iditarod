// Node-only helper: read season files from disk into the shape lib/ expects.
// (The browser will load the same files with fetch.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEASONS = path.join(ROOT, 'seasons');

function readJson(file, { optional = false } = {}) {
  if (optional && !fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function seasonIndex() {
  return readJson(path.join(SEASONS, 'index.json'));
}

// final.json wins over standings.json once a season is frozen.
export function loadSeason(year) {
  const dir = path.join(SEASONS, String(year));
  const final = readJson(path.join(dir, 'final.json'), { optional: true });
  const live = final ? null : readJson(path.join(dir, 'standings.json'), { optional: true });
  const source = final ?? live;
  return {
    config: readJson(path.join(dir, 'config.json')),
    roster: readJson(path.join(dir, 'roster.json')),
    picks: readJson(path.join(dir, 'picks.json'), { optional: true }),
    standings: source?.standings ?? null,
    winnerElapsedSeconds: source?.winnerElapsedSeconds ?? null,
    frozen: !!final,
  };
}

export function loadAllSeasons() {
  return seasonIndex().seasons.map((year) => ({ year, season: loadSeason(year) }));
}
