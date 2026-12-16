// The scraper's page readers, against pages saved from iditarod.com.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../scripts/load-seasons.js';
import { readPage, decodeEntities } from '../scraper/html.js';
import { readStandingsPage, readMusherListPage, parseElapsed, iditarodIdFrom } from '../scraper/iditarod.js';

const page = (name) => fs.readFileSync(path.join(ROOT, 'tests/fixtures/iditarod', name), 'utf8');
const count = (rows, f) => rows.filter(f).length;

test('two-row table headers become one label per column', () => {
  const { blocks } = readPage(`<table><thead>
    <tr><th rowspan="2">Pos</th><th rowspan="2">Musher</th><th colspan="2">In</th><th rowspan="2">Status</th></tr>
    <tr><th>Time</th><th>Dogs</th></tr></thead>
    <tbody><tr><td>1</td><td><a href="/race/x/mushers/12-A-B/">A&nbsp;B</a></td><td>3/1</td><td>12</td><td>Racing</td></tr></tbody></table>`);
  const t = blocks.find((b) => b.type === 'table');
  assert.deepEqual(t.headers, ['Pos', 'Musher', 'In Time', 'In Dogs', 'Status']);
  assert.deepEqual(t.rows[0][1], { text: 'A B', links: ['/race/x/mushers/12-A-B/'] });
});

test('comments, scripts and nested tables are not read as standings', () => {
  const { blocks } = readPage(`<!-- <table><tr><th>Musher</th></tr></table> --><script>'<table><tr><th>Musher</th></tr></table>'</script>
    <table><tr><th>Musher</th></tr><tr><td>Real Name<table><tr><td>inner</td></tr></table></td></tr></table>`);
  const tables = blocks.filter((b) => b.type === 'table');
  assert.equal(tables.length, 1);
  assert.equal(tables[0].rows.length, 1);
});

test('HTML entities, including accented letters, are decoded', () => {
  assert.equal(decodeEntities('Vir&aacute;g R&aacute;cz, Kjell R&oslash;kke &amp; &#10003;'), 'Virág Rácz, Kjell Røkke & ✓');
});

test('race times read as seconds', () => {
  assert.equal(parseElapsed('9d 7h 32m 51s'), 804771);
  assert.equal(parseElapsed('14h 3m'), 50580);
  assert.equal(parseElapsed(''), null);
  assert.equal(parseElapsed('Nome'), null);
});

test("Iditarod's musher number comes from the musher link", () => {
  assert.equal(iditarodIdFrom(['https://iditarod.com/race/2026/mushers/1052-Jessie-Holmes/']), '1052');
  assert.equal(iditarodIdFrom(['https://iditarod.com/race/2026/checkpoints/24-Nome/']), null);
});

test('2026 final standings: 29 finishers, 5 scratched, 3 Expedition, and the winner’s time', () => {
  const s = readStandingsPage(page('standings-2026-final.html'));
  const race = s.rows.filter((r) => !r.expedition);
  assert.equal(s.asOf, 'March 20, 2026 20:11:53');
  assert.equal(count(race, (r) => r.status === 'Finished'), 29);
  assert.deepEqual(race.filter((r) => r.status === 'Scratched').map((r) => r.name).sort(),
    ['Adam Lindenmuth', 'Grayson Bruton', 'Jaye Foucher', 'Jody Potts-Joseph', 'Mille Porsild']);
  assert.deepEqual(s.rows.filter((r) => r.expedition).map((r) => r.name).sort(), ['Kjell Rokke', 'Steve Curtis', 'Thomas Waerner']);
  const winner = race.find((r) => r.pos === 1);
  assert.equal(winner.name, 'Jessie Holmes');
  assert.equal(winner.elapsedSeconds, 804771); // 9d 7h 32m 51s, the official time
  assert.equal(count(s.rows, (r) => !r.iditarodId), 0);
  assert.equal(count(race, (r) => r.rookie), 12); // 14 rookies entered; 2 of them (Røkke, Curtis) ran Expedition Class
  assert.equal(race.find((r) => r.name === 'Adam Lindenmuth').checkpoint, 'White Mountain');
});

test('2025 and 2024 final standings read the same way', () => {
  const s25 = readStandingsPage(page('standings-2025-final.html'));
  const s24 = readStandingsPage(page('standings-2024-final.html'));
  assert.deepEqual([s25.rows[0].name, s25.rows[0].elapsedSeconds], ['Jessie Holmes', 917741]);
  assert.deepEqual([s24.rows[0].name, s24.rows[0].elapsedSeconds], ['Dallas Seavey', 785768]);
  assert.equal(count(s25.rows, (r) => r.status === 'Finished'), 22);
  assert.equal(count(s25.rows, (r) => r.status === 'Scratched'), 11);
  assert.equal(count(s24.rows, (r) => r.status === 'Finished'), 29);
  assert.equal(count(s24.rows, (r) => r.status === 'Scratched'), 9);
});

test('mid-race page (hand-made from the real markup): racing rows, "•" markers, withdrawals, Expedition', () => {
  const s = readStandingsPage(page('standings-midrace-sample.html'));
  const by = Object.fromEntries(s.rows.map((r) => [r.name, r]));
  assert.equal(s.rows.length, 7, 'the commented-out and script tables are ignored');
  assert.deepEqual([by['Travis Beals'].status, by['Travis Beals'].pos, by['Travis Beals'].checkpoint], ['Racing', 2, 'Safety']);
  assert.deepEqual([by['Virág Rácz'].pos, by['Virág Rácz'].checkpoint, by['Virág Rácz'].rookie], [3, 'White Mountain', true]);
  assert.equal(by['Eddie Burke, Jr.'].pos, 4);
  assert.deepEqual([by['Rohn Buser'].status, by['Rohn Buser'].statusText, by['Rohn Buser'].pos], ['Scratched', 'Withdrawn', null]);
  assert.equal(by['Jessie Holmes'].status, 'Finished');
  assert.equal(by['Pat Example'].expedition, true);
  assert.equal(by['Travis Beals'].expedition, false);
});

test('2026 musher list after the race: 37 entrants (Expedition included) and 5 withdrawn', () => {
  const l = readMusherListPage(page('mushers-list-2026-final.html'));
  assert.equal(l.entrants.length, 37);
  assert.equal(count(l.entrants, (e) => e.rookie), 14);
  assert.ok(l.entrants.some((e) => e.name === 'Thomas Waerner'), 'the list does not mark Expedition Class');
  assert.deepEqual(l.withdrawn.map((w) => w.name), ['Joshua Robbins', 'Connor McMahon', 'Deke Naaktgeboren', 'Josh McNeal', 'Nicolas Petit']);
  assert.equal(count(l.entrants, (e) => e.bib), 37);
  assert.equal(count([...l.entrants, ...l.withdrawn], (e) => !e.iditarodId), 0);
});

test('2027 musher list (December): 36 entrants, 14 rookies, no bibs yet', () => {
  const l = readMusherListPage(page('mushers-list-2027-2026-12-15.html'));
  const by = Object.fromEntries(l.entrants.map((e) => [e.name, e]));
  assert.equal(l.entrants.length, 36);
  assert.equal(count(l.entrants, (e) => e.rookie), 14);
  assert.equal(l.withdrawn.length, 0);
  assert.equal(count(l.entrants, (e) => e.bib), 0);
  assert.equal(by['Adam Lindenmuth'].rookie, true, 'still a rookie: he scratched in 2026');
  assert.equal(by['Joseph Sabin'].rookie, false, 'a veteran now: he finished in 2026');
  assert.equal(by['Eddie Burke, Jr.'].iditarodId, '1125');
});
