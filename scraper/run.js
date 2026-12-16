// The scraper. Run by .github/workflows/scrape-standings.yml, or by hand:
//   node scraper/run.js                      current season, normal schedule
//   node scraper/run.js --year <y>           another season
//   node scraper/run.js --only roster|standings   check just one page (ignores the dates)
//   node scraper/run.js --roster-file f.html --standings-file f.html   read saved pages instead of iditarod.com
//   node scraper/run.js --today YYYY-MM-DD    pretend it's another day (for testing)
//   node scraper/run.js --dry-run             report only; write nothing
//   node scraper/run.js --check --year <y>    just read both iditarod.com pages for that year and
//                                             report what was found (no season needed; writes nothing)
//   node scraper/run.js --route-dir <dir>     read the route pages from <dir> (list.html, race-map.html,
//                                             page-<n>.html) instead of iditarod.com
// It also keeps seasons/<year>/route.json (checkpoints, coordinates, trail miles)
// in step with the year's checkpoint list once iditarod.com posts it.
// Writes seasons/<year>/roster.json and standings.json only when musher data
// changed and the result passes every check; a standings change also adds a
// frame to history.json (the race replay). Saves the pages it read, and a
// report, in scraper/output/ (the workflow keeps them for 30 days).
// Exit code 0: fine (changed or not). 1: a page couldn't be read or looked
// wrong; nothing was written.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendHistory } from '../lib/history.js';
import { readStandingsPage, readMusherListPage, standingsUrl, musherListUrl, checkpointListUrl, readCheckpointList, readCheckpointPage, readRaceMap, RACE_MAP_URL } from './iditarod.js';
import { buildRoute, sameRoute, checkpointKey, isCeremonial } from '../lib/route.js';
import { scrapePlan, mergeMusherList, buildStandings, sameStandings, looksLikeName } from '../lib/scrape.js';
import { assembleSeason } from '../lib/season.js';
import { validateSeason } from '../lib/validate.js';
import { toJson } from '../lib/admin.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'Mozilla/5.0 (compatible; family Iditarod scoreboard; GitHub Actions)';

function parseArgs(argv) {
  const out = { dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[(i += 1)];
    if (a === '--year') out.year = Number(next());
    else if (a === '--only') out.only = next();
    else if (a === '--roster-file') out.rosterFile = next();
    else if (a === '--standings-file') out.standingsFile = next();
    else if (a === '--today') out.today = next();
    else if (a === '--now') out.now = next();
    else if (a === '--root') out.root = path.resolve(next());
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--check') out.check = true;
    else if (a === '--route-dir') out.routeDir = path.resolve(next());
    else throw new Error(`Unknown option ${a}`);
  }
  return out;
}

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

async function getPage(url, file) {
  if (file) return fs.readFileSync(file, 'utf8');
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
  throw new Error(`Couldn't load ${url}: ${lastErr.message}`);
}

// Read both pages for a year and report what they contain. A quick way to
// confirm, before race week, that the scraper still understands iditarod.com.
async function check(year, opts, log) {
  const list = readMusherListPage(await getPage(musherListUrl(year), opts.rosterFile));
  const standings = readStandingsPage(await getPage(standingsUrl(year), opts.standingsFile));
  const bad = [...list.entrants, ...list.withdrawn, ...standings.rows].filter((r) => !looksLikeName(r.name)).map((r) => r.name);
  const count = (rows, f) => rows.filter(f).length;
  log(`${musherListUrl(year)}\n  ${list.entrants.length} entrants (${count(list.entrants, (e) => e.rookie)} rookies, ${count(list.entrants, (e) => e.bib)} with bibs), ${list.withdrawn.length} withdrawn`);
  log(`  first few: ${list.entrants.slice(0, 5).map((e) => e.name).join(', ')}`);
  log(`${standingsUrl(year)}\n  ${standings.rows.length} rows${standings.asOf ? ` as of ${standings.asOf}` : ''}: ${['Finished', 'Racing', 'Scratched'].map((s) => `${count(standings.rows, (r) => r.status === s && !r.expedition)} ${s.toLowerCase()}`).join(', ')}, ${count(standings.rows, (r) => r.expedition)} Expedition`);
  if (bad.length) log(`  names that don't look right: ${bad.slice(0, 5).join(', ')}`);
  const ok = list.entrants.length > 0 && !bad.length;
  log(ok ? 'Both pages read fine.' : 'Something is off: see above.');
  return { year, check: true, ok, entrants: list.entrants.length, withdrawn: list.withdrawn.length, standingsRows: standings.rows.length };
}

export async function run(argv = process.argv.slice(2), log = console.log) {
  const opts = parseArgs(argv);
  if (opts.check) {
    if (!opts.year) throw new Error('--check needs --year');
    return check(opts.year, opts, log);
  }
  const root = opts.root ?? ROOT;
  const nowIso = opts.now ?? new Date().toISOString();
  const today = opts.today ?? nowIso.slice(0, 10);
  const index = readJson(path.join(root, 'seasons/index.json'));
  const year = opts.year ?? index.current;
  const dir = path.join(root, 'seasons', String(year));
  const outDir = path.join(root, 'scraper/output');
  fs.mkdirSync(outDir, { recursive: true });

  const files = {
    config: readJson(path.join(dir, 'config.json')),
    roster: readJson(path.join(dir, 'roster.json')) ?? { mushers: [] },
    picks: readJson(path.join(dir, 'picks.json')),
    standings: readJson(path.join(dir, 'standings.json')),
    overrides: readJson(path.join(dir, 'overrides.json')),
    final: readJson(path.join(dir, 'final.json')),
  };
  if (!files.config) throw new Error(`There is no ${year} season.`);

  const report = { year, at: nowIso, plan: null, roster: null, standings: null, ok: true };
  let plan = scrapePlan(files.config, { today, frozen: !!files.final });
  if (opts.only && !files.final) plan = { roster: opts.only === 'roster', standings: opts.only === 'standings', reason: `Asked to check the ${opts.only} page.` };
  report.plan = plan;
  log(`${year}: ${plan.reason}`);

  const errorsOf = (f) => validateSeason(assembleSeason({ config: f.config, roster: f.roster, picks: f.picks, final: f.final, live: f.standings, overrides: f.overrides })).errors;
  const baseline = new Set(errorsOf(files));
  // Every change is checked with the same validation as CI; anything that
  // would add a new problem is refused.
  const checkNew = (next) => errorsOf(next).filter((e) => !baseline.has(e) && !/needs a replacement pick/.test(e));
  const writes = {};

  if (plan.roster) {
    const url = musherListUrl(year);
    const html = await getPage(url, opts.rosterFile);
    fs.writeFileSync(path.join(outDir, 'musher-list.html'), html);
    const list = readMusherListPage(html);
    const r = mergeMusherList(files.roster, list);
    const problems = r.ok ? checkNew({ ...files, roster: r.roster }) : r.errors;
    report.roster = { url, entrants: list.entrants.length, withdrawn: list.withdrawn.length, changes: r.changes, warnings: r.warnings, errors: problems };
    if (problems.length) {
      report.ok = false;
      log(`Musher list rejected, keeping the current roster:\n  - ${problems.join('\n  - ')}`);
    } else if (r.roster !== files.roster) {
      files.roster = r.roster;
      writes['roster.json'] = r.roster;
      log(`Musher list: ${r.changes.length} change(s).\n  - ${r.changes.join('\n  - ')}`);
    } else {
      log(`Musher list: ${list.entrants.length} entrants, no changes.`);
    }
    for (const w of r.warnings) log(`  note: ${w}`);
  }

  if (plan.standings) {
    const url = standingsUrl(year);
    const html = await getPage(url, opts.standingsFile);
    fs.writeFileSync(path.join(outDir, 'standings.html'), html);
    const page = readStandingsPage(html);
    const b = buildStandings({ roster: files.roster, rows: page.rows, previous: files.standings, at: nowIso, asOf: page.asOf, source: url });
    let problems = b.errors;
    if (b.ok && !b.empty) problems = checkNew({ ...files, roster: b.roster, standings: b.standings });
    report.standings = { url, asOf: page.asOf, rows: page.rows.length, changes: b.changes, warnings: b.warnings, errors: problems };
    if (problems.length) {
      report.ok = false;
      log(`Standings rejected, keeping the last good standings:\n  - ${problems.join('\n  - ')}`);
    } else if (b.empty) {
      log('Standings page has no mushers yet.');
    } else {
      if (b.roster !== files.roster) writes['roster.json'] = b.roster;
      if (!sameStandings(b.standings, files.standings)) {
        writes['standings.json'] = b.standings;
        // The race history gets a frame whenever the standings change.
        const history = readJson(path.join(dir, 'history.json'));
        const next = appendHistory(history, b.standings);
        if (next !== history) writes['history.json'] = next;
      }
      log(writes['standings.json'] || writes['roster.json']
        ? `Standings: ${b.standings.standings.length} mushers (as of ${page.asOf ?? 'unknown'}).${b.changes.length ? `\n  - ${b.changes.join('\n  - ')}` : ''}`
        : 'Standings: no changes.');
    }
    for (const w of b.warnings) log(`  note: ${w}`);
  }

  // Route: never fails the run (the scoreboard doesn't depend on it). When
  // reading saved pages (tests), it only runs if route pages are given too.
  const offline = opts.rosterFile || opts.standingsFile;
  if ((plan.roster || plan.standings) && (!offline || opts.routeDir)) {
    try {
      report.route = await updateRoute({ year, root, dir, opts, nowIso, writes, log });
    } catch (err) {
      report.route = { error: err.message };
      log(`Route not updated: ${err.message}`);
    }
  }

  report.wrote = Object.keys(writes);
  if (!opts.dryRun) for (const [name, value] of Object.entries(writes)) fs.writeFileSync(path.join(dir, name), toJson(value));
  fs.writeFileSync(path.join(outDir, 'report.json'), toJson(report));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(report));
  return report;
}

// Read the year's checkpoint list. If it's up and differs from route.json,
// build the route: coordinates come from the current route.json or the
// standard routes when the checkpoint is already known (so only new
// checkpoints' pages are read), and trail miles from the race map page.
async function updateRoute({ year, root, dir, opts, nowIso, writes, log }) {
  const fromDir = (name) => (opts.routeDir ? path.join(opts.routeDir, name) : null);
  const listUrl = checkpointListUrl(year);
  const list = readCheckpointList(await getPage(listUrl, fromDir('list.html')), year);
  if (list.length < 2) {
    log('Route: the checkpoint list isn’t posted yet; the site shows the usual route for the year.');
    return { posted: false };
  }
  const current = readJson(path.join(dir, 'route.json'));
  const known = new Map();
  for (const file of ['northern.json', 'southern.json']) {
    for (const c of readJson(path.join(root, 'seasons/routes', file))?.checkpoints ?? []) known.set(checkpointKey(c.name), c);
  }
  for (const c of current?.checkpoints ?? []) known.set(checkpointKey(c.name), c);
  const sameNames = current && JSON.stringify(current.checkpoints.map((c) => checkpointKey(c.name)))
    === JSON.stringify(list.filter((c) => !isCeremonial(c.name)).map((c) => checkpointKey(c.name)));
  if (sameNames) {
    log('Route: no changes.');
    return { posted: true, changed: false };
  }
  const withCoords = [];
  for (const c of list) {
    const k = known.get(checkpointKey(c.name)) ?? known.get(checkpointKey(c.name).replace(/ \d+$/, ''));
    if (k) { withCoords.push({ ...c, lat: k.lat, lon: k.lon }); continue; }
    const file = fromDir(`page-${c.n}.html`);
    const html = opts.routeDir && !fs.existsSync(file) ? '' : await getPage(c.url, file);
    withCoords.push({ ...c, ...(readCheckpointPage(html) ?? {}) });
  }
  const raceMap = readRaceMap(await getPage(RACE_MAP_URL, fromDir('race-map.html')));
  const route = buildRoute(withCoords, raceMap, { source: listUrl, updated: nowIso });
  if (sameRoute(route, current)) {
    log('Route: no changes.');
    return { posted: true, changed: false };
  }
  writes['route.json'] = route;
  log(`Route: ${route.checkpoints.length} checkpoints, ${route.checkpoints.at(-1).mile} miles${route.milesApprox ? ' (some legs estimated)' : ''}.`);
  return { posted: true, changed: true, checkpoints: route.checkpoints.length };
}

function summary(r) {
  const lines = [`### Scrape ${r.year}: ${r.ok ? 'OK' : 'REJECTED (nothing saved)'}`, '', r.plan.reason, ''];
  for (const [label, part] of [['Musher list', r.roster], ['Standings', r.standings]]) {
    if (!part) continue;
    lines.push(`**${label}** (${part.url})`);
    for (const e of part.errors) lines.push(`- ❌ ${e}`);
    for (const c of part.changes) lines.push(`- ${c}`);
    for (const w of part.warnings) lines.push(`- note: ${w}`);
    if (!part.errors.length && !part.changes.length) lines.push('- no changes');
    lines.push('');
  }
  if (r.route?.error) lines.push(`**Route**: not updated (${r.route.error})`, '');
  else if (r.route?.changed) lines.push(`**Route**: updated, ${r.route.checkpoints} checkpoints`, '');
  lines.push(`Files written: ${r.wrote.length ? r.wrote.join(', ') : 'none'}`, '');
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().then((r) => { process.exitCode = r.ok ? 0 : 1; }).catch((err) => { console.error(err.message); process.exitCode = 1; });
}
