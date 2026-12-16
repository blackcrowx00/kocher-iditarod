// The race route: reading iditarod.com's checkpoint pages, building a route
// with trail miles, and placing mushers on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../scripts/load-seasons.js';
import { readCheckpointList, readCheckpointPage, readRaceMap } from '../scraper/iditarod.js';
import {
  checkpointKey, isCeremonial, usualRouteKind, buildRoute, sameRoute, checkpointIndex, placeOnRoute,
} from '../lib/route.js';

const CP = path.join(ROOT, 'tests/fixtures/iditarod/checkpoints');
const page = (name) => fs.readFileSync(path.join(CP, name), 'utf8');
const json = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const routes = json('tests/fixtures/iditarod/checkpoints/routes.json');

test('the checkpoint list: every checkpoint in order with its page link; an unposted year gives none', () => {
  const list = readCheckpointList(page('list-2026.html'), 2026);
  assert.equal(list.length, 24);
  assert.deepEqual(list.map((c) => c.n), list.map((_, i) => i + 1));
  assert.equal(list[0].name, 'Anchorage');
  assert.equal(list.at(-1).name, 'Nome');
  assert.match(list.find((c) => c.name === 'Kaltag').url, /\/checkpoints\/\d+-Kaltag\/?$/);
  assert.equal(readCheckpointList(page('list-2023.html'), 2023).length, 25);
  assert.deepEqual(readCheckpointList(page('list-2027.html'), 2027), []);
  // Links for another year on the same page don't count.
  assert.deepEqual(readCheckpointList(page('list-2026.html'), 2025), []);
});

test('a checkpoint page: its Location line gives the coordinates; a page without one gives null', () => {
  assert.deepEqual(readCheckpointPage(page('page-2026-kaltag.html')), { lat: 64.3138, lon: -158.7257 });
  assert.equal(readCheckpointPage(page('page-2023-willow.html')), null);
  assert.equal(readCheckpointPage('<p><strong>Location:</strong> 164.3, -158.7</p>'), null, 'out of range');
  assert.equal(readCheckpointPage(''), null);
});

test('the race map: one distance table per route, legs in order', () => {
  const tables = readRaceMap(page('race-map.html'));
  assert.ok(tables.length >= 3);
  for (const t of tables) for (const l of t.legs) assert.ok(Number.isInteger(l.miles) && l.miles > 0, JSON.stringify(l));
  // The northern and southern tables both reach Nome.
  const total = (t) => t.legs.reduce((s, l) => s + l.miles, 0);
  const toNome = tables.filter((t) => t.legs.some((l) => /nome/i.test(l.to)));
  assert.ok(toNome.length >= 3, "northern, southern and the 2025 Fairbanks route");
  assert.deepEqual(toNome.slice(0, 2).map(total), [975, 998], "the published route lengths");
  assert.ok(toNome.every((t) => total(t) > 800 && total(t) < 1200), toNome.map(total).join(','));
});

test('checkpoint names compare loosely: accents, case, "Station" and punctuation are ignored', () => {
  assert.equal(checkpointKey('Yentna Station'), 'yentna');
  assert.equal(checkpointKey('White-Mountain'), 'white mountain');
  assert.equal(checkpointKey('  Kaltag 1 '), 'kaltag 1');
  assert.ok(isCeremonial('Anchorage') && isCeremonial('Campbell Airstrip') && !isCeremonial('Willow'));
});

test('the usual route alternates: odd years southern, even years northern', () => {
  assert.equal(usualRouteKind(2023), 'southern');
  assert.equal(usualRouteKind(2024), 'northern');
  assert.equal(usualRouteKind(2027), 'southern');
});

test('buildRoute: drops the ceremonial start, starts at mile 0 at Willow, and uses race-map miles', () => {
  const raceMap = readRaceMap(page('race-map.html'));
  const north = buildRoute(routes.years['2026'], raceMap);
  assert.equal(north.checkpoints[0].name, 'Willow');
  assert.equal(north.checkpoints[0].mile, 0);
  assert.equal(north.checkpoints.at(-1).name, 'Nome');
  assert.ok(!north.milesApprox, 'every northern leg is on the race map');
  assert.ok(north.checkpoints.some((c) => c.name === 'Ruby'));
  const miles = north.checkpoints.map((c) => c.mile);
  assert.deepEqual(miles, [...miles].sort((a, b) => a - b), 'miles only go up');
  const south = buildRoute(routes.years['2023'], raceMap);
  assert.ok(!south.milesApprox);
  assert.ok(south.checkpoints.some((c) => c.name === 'Shageluk'));
  assert.ok(south.checkpoints.at(-1).mile > north.checkpoints.at(-1).mile, 'the southern route is longer');
});

test('buildRoute: legs not on the race map are estimated, and the route says so', () => {
  const r = buildRoute(routes.years['2026'], []);
  assert.equal(r.milesApprox, true);
  assert.ok(r.checkpoints.at(-1).mile > 800 && r.checkpoints.at(-1).mile < 1200);
});

test('buildRoute refuses a checkpoint without coordinates', () => {
  const list = [{ name: 'Willow', lat: 61.7, lon: -150 }, { name: 'Yentna', lat: null, lon: null }];
  assert.throws(() => buildRoute(list), /No coordinates for Yentna/);
});

test('the saved standard routes match what buildRoute makes from the fixtures', () => {
  const raceMap = readRaceMap(page('race-map.html'));
  assert.ok(sameRoute(json('seasons/routes/northern.json'), buildRoute(routes.years['2026'], raceMap)));
  assert.ok(sameRoute(json('seasons/routes/southern.json'), buildRoute(routes.years['2023'], raceMap)));
  assert.ok(sameRoute(json('seasons/2026/route.json'), json('seasons/routes/northern.json')));
});

test('placing a musher: their checkpoint, Nome when finished, the start when not started', () => {
  const route = json('seasons/routes/northern.json');
  const kaltag = checkpointIndex(route, 'Kaltag');
  assert.ok(kaltag > 0);
  assert.deepEqual(placeOnRoute(route, { status: 'Racing', checkpoint: 'Kaltag' }),
    { index: kaltag, mile: route.checkpoints[kaltag].mile, at: 'checkpoint', known: true });
  assert.equal(placeOnRoute(route, { status: 'Finished', checkpoint: 'Nome' }).at, 'finish');
  assert.equal(placeOnRoute(route, { status: 'Not started' }).at, 'start');
  assert.equal(placeOnRoute(route, { status: 'Scratched', checkpoint: 'Ruby' }).index, checkpointIndex(route, 'Ruby'));
  assert.equal(placeOnRoute(route, { status: 'Racing', checkpoint: 'Atlantis' }).known, false);
});

test('a route that visits a checkpoint twice: "Kaltag" finds the first visit', () => {
  const route = { checkpoints: [{ name: 'Willow' }, { name: 'Kaltag 1' }, { name: 'Eagle Island' }, { name: 'Kaltag 2' }].map((c, i) => ({ ...c, mile: i })) };
  assert.equal(checkpointIndex(route, 'Kaltag'), 1);
  assert.equal(checkpointIndex(route, 'Kaltag 2'), 3);
  assert.equal(checkpointIndex(route, ''), -1);
});

test('every 2026 standings checkpoint is on the 2026 route', () => {
  const route = json('seasons/2026/route.json');
  const final = json('seasons/2026/final.json');
  for (const s of final.standings) {
    if (!s.checkpoint) continue;
    assert.ok(checkpointIndex(route, s.checkpoint) >= 0, `${s.name}: ${s.checkpoint}`);
  }
});

test('checkRoute: the saved routes are fine; bad coordinates or miles going backwards are errors', async () => {
  const { checkRoute } = await import('../lib/route.js');
  for (const p of ['seasons/routes/northern.json', 'seasons/routes/southern.json', 'seasons/2026/route.json']) assert.deepEqual(checkRoute(json(p)), [], p);
  const r = json('seasons/routes/northern.json');
  assert.match(checkRoute({ checkpoints: [r.checkpoints[0]] }).join(), /two checkpoints/);
  assert.match(checkRoute({ checkpoints: [r.checkpoints[0], { ...r.checkpoints[1], lat: 99 }] }).join(), /coordinates/);
  assert.match(checkRoute({ checkpoints: [{ ...r.checkpoints[0], mile: 50 }, r.checkpoints[1]] }).join(), /only goes up/);
});
