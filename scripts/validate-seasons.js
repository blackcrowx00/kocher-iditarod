// CI check: every season's config, roster, picks and standings are consistent.
// Exits non-zero on any error so a bad pick never deploys.
import { loadAllSeasons, seasonIndex, ROOT } from './load-seasons.js';
import fs from 'node:fs';
import path from 'node:path';
import { validateSeason } from '../lib/validate.js';
import { checkHistory } from '../lib/history.js';
import { checkRoute, checkpointIndex, usualRouteKind } from '../lib/route.js';

const readOptional = (p) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null);
for (const kind of ['northern', 'southern']) {
  for (const e of checkRoute(readOptional(path.join(ROOT, `seasons/routes/${kind}.json`)))) {
    console.error(`error: seasons/routes/${kind}.json: ${e}`);
    process.exitCode = 1;
  }
}

let failed = false;
const index = seasonIndex();
if (!index.seasons.includes(index.current)) {
  console.error(`seasons/index.json: current season ${index.current} is not in the list`);
  failed = true;
}
for (const { year, season } of loadAllSeasons()) {
  const { errors, warnings } = validateSeason(season);
  // The race replay and the map: history.json and route.json, if present.
  const dir = path.join(ROOT, 'seasons', String(year));
  const history = readOptional(path.join(dir, 'history.json'));
  const ownRoute = readOptional(path.join(dir, 'route.json'));
  if (ownRoute) errors.push(...checkRoute(ownRoute).map((e) => `${year}: ${e}`));
  if (history) {
    errors.push(...checkHistory(history, season.roster).map((e) => `${year}: ${e}`));
    const route = ownRoute ?? readOptional(path.join(ROOT, `seasons/routes/${usualRouteKind(year)}.json`));
    const off = route ? history.checkpoints.filter((c) => checkpointIndex(route, c) < 0) : [];
    if (off.length) warnings.push(`${year}: checkpoints not on the ${ownRoute ? 'season' : 'usual'} route (the map puts them at the start): ${off.join(', ')}`);
  }
  for (const w of warnings) console.warn(`warning: ${w}`);
  for (const e of errors) console.error(`error: ${e}`);
  if (season.config.year !== year) {
    console.error(`error: seasons/${year}/config.json says year ${season.config.year}`);
    failed = true;
  }
  if (errors.length) failed = true;
  else console.log(`${year}: ok`);
}
process.exit(failed || process.exitCode ? 1 : 0);
