// Merging scrapes into season files, and the "never make the data worse" checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../scripts/load-seasons.js';
import { scrapePlan, mergeMusherList, buildStandings, sameStandings, looksLikeName } from '../lib/scrape.js';
import { parseListedName } from '../lib/matching.js';
import { readStandingsPage, readMusherListPage } from '../scraper/iditarod.js';

const AT = '2027-03-10T12:00:00.000Z';
const fixture = (name) => fs.readFileSync(path.join(ROOT, 'tests/fixtures/iditarod', name), 'utf8');
const json = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const roster = (...mushers) => ({ mushers: mushers.map((m) => (typeof m === 'string' ? { id: m, name: m.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' '), rookie: false } : m)) });
const row = (name, pos, status = 'Racing', extra = {}) => ({ name, rookie: false, iditarodId: null, bib: null, pos, status, checkpoint: 'Ruby', elapsedSeconds: null, expedition: false, ...extra });

// ---- When to scrape

test('before the race only the musher list is checked; during it only the standings; then nothing', () => {
  const config = { race: { start: '2027-03-06', end: '2027-03-24' } };
  assert.deepEqual([scrapePlan(config, { today: '2027-01-10' }).roster, scrapePlan(config, { today: '2027-01-10' }).standings], [true, false]);
  assert.deepEqual([scrapePlan(config, { today: '2027-03-06' }).roster, scrapePlan(config, { today: '2027-03-06' }).standings], [false, true]);
  assert.equal(scrapePlan(config, { today: '2027-03-24' }).standings, true);
  const after = scrapePlan(config, { today: '2027-03-25' });
  assert.deepEqual([after.roster, after.standings], [false, false]);
  assert.match(after.reason, /Freeze the season/);
});

test('a frozen season is never scraped; with no race dates only the musher list is', () => {
  assert.deepEqual(Object.values(scrapePlan({ race: { start: '2027-03-06', end: '2027-03-24' } }, { today: '2027-03-10', frozen: true })).slice(0, 2), [false, false]);
  const noDates = scrapePlan({}, { today: '2027-03-10' });
  assert.deepEqual([noDates.roster, noDates.standings], [true, false]);
});

test('names must look like names (letters, spaces, hyphens, periods, commas, apostrophes, parentheses)', () => {
  for (const ok of ['Jessie Holmes', 'Eddie Burke, Jr.', 'Jody Potts-Joseph', 'Josi (Thyr) Shelley', 'Virág Rácz', "Ryan O'Neil"]) assert.ok(looksLikeName(ok), ok);
  for (const bad of ['', 'Nome', '9d 7h 32m', '12', 'Jessie Holmes 7', '<a href', 'Musher Name: x?']) assert.ok(!looksLikeName(bad), bad);
});

// ---- Musher list -> roster

test('the musher list adds new entrants, links Iditarod numbers and follows the official rookie status', () => {
  const r = roster({ id: 'adam-lindenmuth', name: 'Adam Lindenmuth', rookie: false }, 'jessie-holmes');
  const out = mergeMusherList(r, { entrants: [
    { name: 'Adam Lindenmuth', rookie: true, iditarodId: '1100', bib: null },
    { name: 'Jessie Holmes', rookie: false, iditarodId: '1052', bib: 7 },
    { name: 'Virág Rácz', rookie: true, iditarodId: '1178', bib: null },
  ], withdrawn: [] });
  assert.ok(out.ok);
  const by = Object.fromEntries(out.roster.mushers.map((m) => [m.id, m]));
  assert.equal(by['adam-lindenmuth'].rookie, true);
  assert.equal(by['adam-lindenmuth'].iditarodId, '1100');
  assert.equal(by['jessie-holmes'].bib, 7);
  assert.deepEqual(by['virag-racz'], { id: 'virag-racz', name: 'Virág Rácz', rookie: true, iditarodId: '1178' });
  assert.ok(out.changes.some((c) => /Added Virág Rácz \(rookie\)/.test(c)));
});

test('a musher in the "Mushers Withdrawn" table is marked withdrawn, and cleared if they re-enter', () => {
  const r = roster('lev-shvarts', 'matt-hall');
  const out = mergeMusherList(r, { entrants: [{ name: 'Matt Hall', iditarodId: '1', rookie: false }], withdrawn: [{ name: 'Lev Shvarts', iditarodId: '2', rookie: false }] });
  assert.equal(out.roster.mushers.find((m) => m.id === 'lev-shvarts').withdrawn, true);
  assert.ok(out.changes.includes('Lev Shvarts withdrew.'));
  const back = mergeMusherList(out.roster, { entrants: [{ name: 'Matt Hall', iditarodId: '1' }, { name: 'Lev Shvarts', iditarodId: '2' }], withdrawn: [] });
  assert.equal(back.roster.mushers.find((m) => m.id === 'lev-shvarts').withdrawn, undefined);
});

test('the musher list never renames or removes anyone (picks point at them)', () => {
  const r = roster({ id: 'kjell-rokke', name: 'Kjell Røkke', rookie: true, iditarodId: '1170' }, { id: 'gone-person', name: 'Gone Person', rookie: false, iditarodId: '5' });
  const out = mergeMusherList(r, { entrants: [{ name: 'Kjell Rokke', iditarodId: '1170', rookie: true }], withdrawn: [] });
  assert.equal(out.roster, r, 'nothing changed, so the same object comes back');
  assert.equal(out.roster.mushers.length, 2);
  assert.equal(out.roster.mushers[0].name, 'Kjell Røkke');
  assert.ok(out.warnings.some((w) => /Gone Person is no longer/.test(w)));
});

test('a musher list with junk names, no entrants, or half the entrants missing is rejected', () => {
  const r = roster(...Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, name: `M ${i}`, iditarodId: String(i), rookie: false })));
  assert.equal(mergeMusherList(r, { entrants: [], withdrawn: [] }).ok, false);
  assert.equal(mergeMusherList(r, { entrants: [{ name: '9d 7h' }], withdrawn: [] }).ok, false);
  const shrunk = mergeMusherList(r, { entrants: [{ name: 'Only One', iditarodId: '1' }], withdrawn: [] });
  assert.equal(shrunk.ok, false);
  assert.match(shrunk.errors.join(), /shrank from 10 to 1/);
});

test('the real 2027 list builds a 36-musher roster from scratch, and a second run changes nothing', () => {
  const list = readMusherListPage(fixture('mushers-list-2027-2026-12-15.html'));
  const first = mergeMusherList({ mushers: [] }, list);
  assert.ok(first.ok);
  assert.equal(first.roster.mushers.length, 36);
  assert.equal(first.roster.mushers.filter((m) => m.rookie).length, 14);
  assert.ok(first.roster.mushers.every((m) => m.iditarodId));
  assert.ok(first.roster.mushers.some((m) => m.id === 'eddie-burke-jr' && m.name === 'Eddie Burke, Jr.'));
  const second = mergeMusherList(first.roster, list);
  assert.equal(second.roster, first.roster);
  assert.deepEqual(second.changes, []);
});

// ---- Standings page -> standings

test('standings: matched by Iditarod number first, then by name; someone new is added to the roster', () => {
  const r = roster({ id: 'kjell-rokke', name: 'Kjell Røkke', rookie: true, iditarodId: '1170' }, 'jessie-holmes');
  const out = buildStandings({ roster: r, rows: [row('Kjell Rokke', 1, 'Racing', { iditarodId: '1170' }), row('Jessie Holmes', 2), row('New Person', 3, 'Racing', { rookie: true, iditarodId: '99' })], at: AT });
  assert.ok(out.ok);
  assert.deepEqual(out.standings.standings.map((s) => s.id), ['kjell-rokke', 'jessie-holmes', 'new-person']);
  assert.deepEqual(out.roster.mushers.at(-1), { id: 'new-person', name: 'New Person', rookie: true, iditarodId: '99' });
});

test('standings: Expedition Class mushers are flagged on the roster and left out of the race standings', () => {
  const r = roster('jessie-holmes', 'thomas-waerner');
  const out = buildStandings({ roster: r, rows: [row('Jessie Holmes', 1), row('Thomas Wærner', 1, 'Racing', { expedition: true }), row('Steve Curtis', 2, 'Racing', { expedition: true })], at: AT });
  assert.ok(out.ok);
  assert.deepEqual(out.standings.standings.map((s) => s.id), ['jessie-holmes']);
  assert.equal(out.roster.mushers.find((m) => m.id === 'thomas-waerner').class, 'expedition');
  assert.equal(out.roster.mushers.find((m) => m.id === 'steve-curtis').class, 'expedition');
});

test('standings: two mushers with one position, a musher listed twice, or a racer with no position is rejected', () => {
  const r = roster('a-a', 'b-b');
  assert.match(buildStandings({ roster: r, rows: [row('A A', 1), row('B B', 1)], at: AT }).errors.join(), /Position 1 is given to two/);
  assert.match(buildStandings({ roster: r, rows: [row('A A', 1), row('A A', 2)], at: AT }).errors.join(), /A A appears twice/);
  assert.match(buildStandings({ roster: r, rows: [row('A A', null)], at: AT }).errors.join(), /A A has no position/);
  assert.equal(buildStandings({ roster: r, rows: [row('A A', 1), row('7', 2)], at: AT }).ok, false, 'junk name');
});

test('standings: a musher who drops off the page is counted as scratched, once', () => {
  const r = roster('a-a', 'b-b', 'c-c');
  const one = buildStandings({ roster: r, rows: [row('A A', 1), row('B B', 2), row('C C', 3)], at: AT });
  const two = buildStandings({ roster: r, rows: [row('A A', 1), row('B B', 2)], previous: one.standings, at: AT });
  assert.ok(two.ok);
  assert.deepEqual(two.standings.standings.at(-1), { id: 'c-c', pos: null, status: 'Scratched', checkpoint: 'Ruby', vanished: true });
  assert.equal(two.changes.length, 1);
  const three = buildStandings({ roster: r, rows: [row('A A', 1), row('B B', 2)], previous: two.standings, at: AT });
  assert.deepEqual(three.changes, [], 'not reported again');
  assert.ok(sameStandings(two.standings, three.standings));
});

test('standings: many mushers vanishing at once, or a finisher who stops being finished, is rejected', () => {
  const r = roster(...'abcdefghij'.split('').map((l) => `${l}-${l}`));
  const all = buildStandings({ roster: r, rows: r.mushers.map((m, i) => row(m.name, i + 1, i === 0 ? 'Finished' : 'Racing')), at: AT });
  const cut = buildStandings({ roster: r, rows: r.mushers.slice(0, 5).map((m, i) => row(m.name, i + 1, i === 0 ? 'Finished' : 'Racing')), previous: all.standings, at: AT });
  assert.equal(cut.ok, false);
  assert.match(cut.errors.join(), /5 mushers disappeared/);
  assert.equal(cut.standings, all.standings, 'the last good standings are kept');
  const unfinished = buildStandings({ roster: r, rows: r.mushers.map((m, i) => row(m.name, i + 1)), previous: all.standings, at: AT });
  assert.match(unfinished.errors.join(), /A A had finished but now shows as Racing/);
});

test('standings: an empty page is fine before the race, but rejected once there are standings', () => {
  const r = roster('a-a');
  const before = buildStandings({ roster: r, rows: [], at: AT });
  assert.deepEqual([before.ok, before.empty], [true, true]);
  const had = buildStandings({ roster: r, rows: [row('A A', 1)], at: AT }).standings;
  assert.equal(buildStandings({ roster: r, rows: [], previous: had, at: AT }).ok, false);
});

test("standings: the winner's time comes from the first finisher's total race time, and is kept after", () => {
  const r = roster('a-a', 'b-b');
  const out = buildStandings({ roster: r, rows: [row('A A', 1, 'Finished', { elapsedSeconds: 804771 }), row('B B', 2)], at: AT });
  assert.equal(out.standings.winnerElapsedSeconds, 804771);
  assert.equal(out.standings.standings[0].elapsedSeconds, 804771);
  const later = buildStandings({ roster: r, rows: [row('A A', 1, 'Finished'), row('B B', 2, 'Finished', { elapsedSeconds: 810000 })], previous: out.standings, at: AT });
  assert.equal(later.standings.winnerElapsedSeconds, 804771);
});

test('only musher data counts as a change, not the time of the scrape', () => {
  const a = { updated: '1', asOf: 'x', winnerElapsedSeconds: null, standings: [{ id: 'a', pos: 1, status: 'Racing', checkpoint: 'Ruby' }] };
  assert.ok(sameStandings(a, { ...a, updated: '2', asOf: 'y' }));
  assert.ok(!sameStandings(a, { ...a, standings: [{ ...a.standings[0], checkpoint: 'Galena' }] }));
});

// ---- Real pages end to end

test('scraping the real 2026 final page reproduces the 2026 archive (every position and status, and the winner’s time)', () => {
  const page = readStandingsPage(fixture('standings-2026-final.html'));
  const out = buildStandings({ roster: json('seasons/2026/roster.json'), rows: page.rows, at: AT });
  assert.ok(out.ok, out.errors.join());
  const final = json('seasons/2026/final.json');
  const key = (s) => s.standings.map((x) => `${x.id}:${x.pos}:${x.status}`).sort();
  assert.deepEqual(key(out.standings), key(final));
  assert.equal(out.standings.winnerElapsedSeconds, final.winnerElapsedSeconds);
  assert.deepEqual(out.roster.mushers.filter((m) => m.class === 'expedition').map((m) => m.id).sort(), ['kjell-rokke', 'steve-curtis', 'thomas-waerner']);
});

test('replaying every 2026 snapshot: all real mid-race standings pass, and every broken scrape is refused', () => {
  // These are what the old scraper saved. It read a corrected position ("6 •")
  // as the checkpoint and took the bib as the position; the new reader drops
  // the "•", so the rows are repaired the same way here. Near the end it also
  // read only the first table on the page (the finishers), losing everyone
  // still racing: those snapshots must be refused.
  const { snapshots } = json('tests/fixtures/iditarod/standings-2026-snapshots.json');
  let r = json('seasons/2026/roster.json');
  let previous = null;
  const accepted = [];
  const refused = [];
  for (const [i, snap] of snapshots.entries()) {
    const rows = snap.rows.map(([pos, listed, status, checkpoint]) => {
      const marked = /^(\d+)\s*•$/.exec(checkpoint);
      return { ...parseListedName(listed), pos: marked ? Number(marked[1]) : pos, status, checkpoint: marked ? null : checkpoint.replace(/\s*•$/, ''), expedition: false };
    });
    const out = buildStandings({ roster: r, rows, previous, at: snap.updated ?? AT });
    if (!out.ok) { refused.push({ i, rows: rows.length, why: out.errors[0] }); continue; }
    if (out.empty) continue;
    accepted.push(i);
    const s = out.standings.standings;
    const positions = s.filter((x) => x.pos != null).map((x) => x.pos);
    assert.equal(new Set(positions).size, positions.length, `snapshot ${i}: unique positions`);
    assert.ok(s.every((x) => r.mushers.some((m) => m.id === x.id)), `snapshot ${i}: everyone is on the roster`);
    previous = out.standings;
    r = out.roster;
  }
  assert.equal(accepted.length, 41);
  assert.deepEqual(refused.map((x) => x.rows), [6, 10, 12, 13, 14, 17, 20, 21]);
  assert.ok(refused.every((x) => /disappeared from the standings at once/.test(x.why)));
  assert.equal(r.mushers.length, json('seasons/2026/roster.json').mushers.length, 'no one unknown appeared');
  const finalScratched = previous.standings.filter((x) => x.status === 'Scratched').map((x) => x.id).sort();
  assert.deepEqual(finalScratched, ['adam-lindenmuth', 'grayson-bruton', 'jody-potts-joseph', 'mille-porsild']);
  assert.equal(previous.standings.filter((x) => x.status !== 'Scratched').length, 29);
});
