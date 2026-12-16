// The scraper command end to end, on a temporary copy of a season, reading
// saved pages instead of iditarod.com.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../scripts/load-seasons.js';
import { run } from '../scraper/run.js';

const FIX = path.join(ROOT, 'tests/fixtures/iditarod');
const quiet = () => {};

function tempSeason({ year = 2027, config = {}, roster = { mushers: [] }, files = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scrape-'));
  const dir = path.join(root, 'seasons', String(year));
  fs.mkdirSync(dir, { recursive: true });
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'seasons/2026/config.json'), 'utf8'));
  const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2) + '\n');
  fs.writeFileSync(path.join(root, 'seasons/index.json'), JSON.stringify({ current: year, seasons: [year] }));
  write('config.json', { ...base, year, status: 'upcoming', ...config });
  write('roster.json', roster);
  for (const [name, value] of Object.entries(files)) write(name, value);
  const read = (name) => (fs.existsSync(path.join(dir, name)) ? JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) : null);
  const stat = (name) => fs.statSync(path.join(dir, name)).mtimeMs;
  return { root, dir, read, stat };
}

test('before the race: the musher list fills the roster, and a second run writes nothing', async () => {
  const s = tempSeason({ config: { race: { start: '2027-03-06', end: '2027-03-24' } } });
  const args = ['--root', s.root, '--today', '2027-01-15', '--roster-file', path.join(FIX, 'mushers-list-2027-2026-12-15.html')];
  const first = await run(args, quiet);
  assert.ok(first.ok);
  assert.deepEqual(first.wrote, ['roster.json']);
  assert.equal(s.read('roster.json').mushers.length, 36);
  const second = await run(args, quiet);
  assert.deepEqual(second.wrote, []);
  assert.ok(fs.existsSync(path.join(s.root, 'scraper/output/musher-list.html')), 'the page is saved for debugging');
  assert.ok(fs.existsSync(path.join(s.root, 'scraper/output/report.json')));
});

test('during the race: standings are written, with the winner’s time; outside the window nothing runs', async () => {
  const roster = JSON.parse(fs.readFileSync(path.join(ROOT, 'seasons/2026/roster.json'), 'utf8'));
  const s = tempSeason({ year: 2026, roster, config: { race: { start: '2026-03-07', end: '2026-03-25' } } });
  const page = ['--standings-file', path.join(FIX, 'standings-2026-final.html')];
  const during = await run(['--root', s.root, '--today', '2026-03-20', '--now', '2026-03-20T21:00:00.000Z', ...page], quiet);
  assert.ok(during.ok);
  assert.deepEqual(during.wrote.sort(), ['history.json', 'roster.json', 'standings.json']);
  const st = s.read('standings.json');
  const hist = s.read('history.json');
  assert.equal(hist.frames.length, 1, 'the race history gets its first frame');
  assert.equal(hist.frames[0].at, '2026-03-20T21:00:00.000Z');
  const again = await run(['--root', s.root, '--today', '2026-03-20', '--now', '2026-03-20T21:15:00.000Z', ...page], quiet);
  assert.deepEqual(again.wrote, [], 'same standings: no new frame');
  assert.equal(st.winnerElapsedSeconds, 804771);
  assert.equal(st.updated, '2026-03-20T21:00:00.000Z');
  assert.equal(st.asOf, 'March 20, 2026 20:11:53');
  const after = await run(['--root', s.root, '--today', '2026-03-26', ...page], quiet);
  assert.deepEqual([after.plan.standings, after.wrote], [false, []]);
});

test('a scrape that looks wrong is refused: nothing is written and the run reports failure', async () => {
  const roster = JSON.parse(fs.readFileSync(path.join(ROOT, 'seasons/2026/roster.json'), 'utf8'));
  const good = { updated: 'x', asOf: null, source: null, winnerElapsedSeconds: null, standings: roster.mushers.filter((m) => m.class !== 'expedition').slice(0, 30).map((m, i) => ({ id: m.id, pos: i + 1, status: 'Racing', checkpoint: 'Ruby' })) };
  const s = tempSeason({ year: 2026, roster, files: { 'standings.json': good }, config: { race: { start: '2026-03-07', end: '2026-03-25' } } });
  const broken = path.join(s.root, 'broken.html');
  fs.writeFileSync(broken, '<h2>Finished</h2><table><tr><th>Pos</th><th>Musher</th></tr><tr><td>1</td><td>Jessie Holmes</td></tr></table>');
  const before = fs.readFileSync(path.join(s.dir, 'standings.json'), 'utf8');
  const out = await run(['--root', s.root, '--today', '2026-03-15', '--standings-file', broken], quiet);
  assert.equal(out.ok, false);
  assert.match(out.standings.errors.join(), /disappeared from the standings at once/);
  assert.deepEqual(out.wrote, []);
  assert.equal(fs.readFileSync(path.join(s.dir, 'standings.json'), 'utf8'), before);
});

test('a frozen season is left alone, and --dry-run writes nothing', async () => {
  const frozen = tempSeason({ files: { 'final.json': { standings: [] } } });
  const r1 = await run(['--root', frozen.root, '--only', 'roster', '--roster-file', path.join(FIX, 'mushers-list-2027-2026-12-15.html')], quiet);
  assert.deepEqual([r1.plan.roster, r1.wrote], [false, []]);
  const dry = tempSeason();
  const r2 = await run(['--root', dry.root, '--dry-run', '--roster-file', path.join(FIX, 'mushers-list-2027-2026-12-15.html')], quiet);
  assert.deepEqual(r2.wrote, ['roster.json'], 'it reports what it would write');
  assert.deepEqual(dry.read('roster.json'), { mushers: [] }, 'but writes nothing');
});

test('a scrape that would add a new problem to the season is refused (the same checks as CI)', async () => {
  // A drafted musher shows up as Expedition Class while the draft is still
  // open, which validation refuses; the scrape must not save that.
  const roster = { mushers: [{ id: 'thomas-waerner', name: 'Thomas Waerner', rookie: false }, { id: 'jessie-holmes', name: 'Jessie Holmes', rookie: false }] };
  const picks = { locked: false, picks: [{ player: 'ryan', main: ['thomas-waerner'] }] };
  const s = tempSeason({ year: 2026, roster, files: { 'picks.json': picks }, config: { race: { start: '2026-03-07', end: '2026-03-25' } } });
  const out = await run(['--root', s.root, '--today', '2026-03-20', '--standings-file', path.join(FIX, 'standings-2026-final.html')], quiet);
  assert.equal(out.ok, false);
  assert.match(out.standings.errors.join(), /Expedition Class and can't be drafted/);
  assert.deepEqual(out.wrote, []);
});

test('--check reads both pages for a year and reports what it found, writing nothing', async () => {
  const lines = [];
  const out = await run(['--check', '--year', '2026', '--roster-file', path.join(FIX, 'mushers-list-2026-final.html'), '--standings-file', path.join(FIX, 'standings-2026-final.html')], (l) => lines.push(l));
  assert.deepEqual([out.ok, out.entrants, out.withdrawn, out.standingsRows], [true, 37, 5, 37]);
  assert.match(lines.join('\n'), /29 finished, 0 racing, 5 scratched, 3 Expedition/);
});

// The route step reads the checkpoint list, the race map, and any
// checkpoint page whose coordinates aren't already known.
// The 2026 list stands in for a posted 2027 list (its links renamed to 2027).
function routeDir(listFile) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'route-'));
  const from = listFile.match(/\d{4}/)[0];
  const html = fs.readFileSync(path.join(FIX, 'checkpoints', listFile), 'utf8');
  fs.writeFileSync(path.join(d, 'list.html'), html.replaceAll(`/race/${from}/`, '/race/2027/'));
  fs.copyFileSync(path.join(FIX, 'checkpoints/race-map.html'), path.join(d, 'race-map.html'));
  return d;
}
function withStandardRoutes(s, kinds = ['northern', 'southern']) {
  fs.mkdirSync(path.join(s.root, 'seasons/routes'), { recursive: true });
  for (const k of kinds) fs.copyFileSync(path.join(ROOT, `seasons/routes/${k}.json`), path.join(s.root, `seasons/routes/${k}.json`));
}
const beforeRace = (s, list) => ['--root', s.root, '--today', '2027-01-15',
  '--roster-file', path.join(FIX, 'mushers-list-2027-2026-12-15.html'), '--route-dir', routeDir(list)];

test('route: no checkpoint list posted yet, so no route.json (the site shows the usual route)', async () => {
  const s = tempSeason({ config: { race: { start: '2027-03-06', end: '2027-03-24' } } });
  withStandardRoutes(s);
  const r = await run(beforeRace(s, 'list-2027.html'), quiet);
  assert.ok(r.ok);
  assert.equal(r.route.posted, false);
  assert.equal(s.read('route.json'), null);
});

test('route: once the list is posted, route.json is written from known coordinates; a second run writes nothing', async () => {
  const s = tempSeason({ config: { race: { start: '2027-03-06', end: '2027-03-24' } } });
  withStandardRoutes(s);
  const first = await run(beforeRace(s, 'list-2026.html'), quiet);
  assert.ok(first.ok);
  assert.ok(first.wrote.includes('route.json'));
  const route = s.read('route.json');
  assert.equal(route.checkpoints[0].name, 'Willow');
  assert.equal(route.checkpoints.at(-1).name, 'Nome');
  assert.equal(route.checkpoints.length, 22);
  assert.deepEqual(route.checkpoints, JSON.parse(fs.readFileSync(path.join(ROOT, 'seasons/routes/northern.json'), 'utf8')).checkpoints);
  const second = await run(beforeRace(s, 'list-2026.html'), quiet);
  assert.ok(!second.wrote.includes('route.json'));
  assert.equal(second.route.changed, false);
});

test('route: a checkpoint with no known coordinates and no page leaves route.json alone without failing the run', async () => {
  const s = tempSeason({ config: { race: { start: '2027-03-06', end: '2027-03-24' } } });
  withStandardRoutes(s, ['southern']); // the northern-only checkpoints are unknown
  const r = await run(beforeRace(s, 'list-2026.html'), quiet);
  assert.ok(r.ok, 'the musher list still saves');
  assert.deepEqual(r.wrote, ['roster.json']);
  assert.match(r.route.error, /No coordinates for .*Ruby/);
  assert.equal(s.read('route.json'), null);
});

test('route: without --route-dir, a run from saved pages doesn’t go to iditarod.com for the route', async () => {
  const s = tempSeason({ config: { race: { start: '2027-03-06', end: '2027-03-24' } } });
  const r = await run(['--root', s.root, '--today', '2027-01-15', '--roster-file', path.join(FIX, 'mushers-list-2027-2026-12-15.html')], quiet);
  assert.ok(r.ok);
  assert.equal(r.route, undefined);
});
