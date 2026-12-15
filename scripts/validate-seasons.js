// CI check: every season's config, roster, picks and standings are consistent.
// Exits non-zero on any error so a bad pick never deploys.
import { loadAllSeasons, seasonIndex } from './load-seasons.js';
import { validateSeason } from '../lib/validate.js';

let failed = false;
const index = seasonIndex();
if (!index.seasons.includes(index.current)) {
  console.error(`seasons/index.json: current season ${index.current} is not in the list`);
  failed = true;
}
for (const { year, season } of loadAllSeasons()) {
  const { errors, warnings } = validateSeason(season);
  for (const w of warnings) console.warn(`warning: ${w}`);
  for (const e of errors) console.error(`error: ${e}`);
  if (season.config.year !== year) {
    console.error(`error: seasons/${year}/config.json says year ${season.config.year}`);
    failed = true;
  }
  if (errors.length) failed = true;
  else console.log(`${year}: ok`);
}
process.exit(failed ? 1 : 0);
