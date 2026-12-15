// Loads season files from the site. Relative URLs, so it works at any path.
import { assembleSeason } from '../lib/season.js';

async function getJson(url, { optional = false } = {}) {
  const res = await fetch(url, { cache: 'no-store' });
  if (optional && res.status === 404) return null;
  if (!res.ok) throw new Error(`Couldn't load ${url} (HTTP ${res.status})`);
  return res.json();
}

export function loadIndex() {
  return getJson('seasons/index.json');
}

export async function loadSeason(year) {
  const base = `seasons/${year}/`;
  const [config, roster, picks, final, overrides] = await Promise.all([
    getJson(base + 'config.json'),
    getJson(base + 'roster.json'),
    getJson(base + 'picks.json', { optional: true }),
    getJson(base + 'final.json', { optional: true }),
    getJson(base + 'overrides.json', { optional: true }),
  ]);
  const live = final ? null : await getJson(base + 'standings.json', { optional: true });
  return assembleSeason({ config, roster, picks, final, live, overrides });
}
