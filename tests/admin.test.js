import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newSeason, setCurrentSeason, addMushers, updateMusher, removeMusher, setPlayers,
  setPlayerPicks, setLocked, setWinnerTime, setMusherOverride, freezeSeason, seasonPaths, toJson, emptyPicks, slotsFor, setRaceDates,
} from '../lib/admin.js';
import { assembleSeason, applyOverrides, seasonPhase, PHASE } from '../lib/season.js';
import { validateSeason } from '../lib/validate.js';
import { scoreSeason } from '../lib/scoring.js';
import { fixtureSeason } from './helpers/fixture.js';

const AT = '2027-01-10T20:00:00.000Z';
const index = { current: 1999, seasons: [1999] };

// --- Seasons -------------------------------------------------------------------

test('a new season copies players and settings, starts with an empty roster', () => {
  const s = fixtureSeason();
  s.config.scoring.starters = 33;
  const out = newSeason(index, s.config, 2000);
  assert.deepEqual(out.index, { current: 2000, seasons: [1999, 2000] });
  assert.equal(out.config.year, 2000);
  assert.deepEqual(out.config.players, s.config.players);
  assert.deepEqual(out.config.draft, s.config.draft);
  assert.equal(out.config.scoring.starters, undefined, 'starters is per season, not copied');
  assert.equal(out.config.scoring.scratchPenaltyOverStarters, 10);
  assert.deepEqual(out.roster.mushers, []);
  assert.deepEqual(validateSeason({ config: out.config, roster: out.roster }).errors, []);
});

test('a new season can be added without making it current', () => {
  assert.equal(newSeason(index, fixtureSeason().config, 2000, { makeCurrent: false }).index.current, 1999);
});

test('a season year must be new and four digits', () => {
  assert.throws(() => newSeason(index, fixtureSeason().config, 1999), /already exists/);
  assert.throws(() => newSeason(index, fixtureSeason().config, 27), /four-digit/);
});

test('switching the current season', () => {
  assert.equal(setCurrentSeason({ current: 1999, seasons: [1999, 2000] }, 2000).current, 2000);
  assert.throws(() => setCurrentSeason(index, 2005), /no 2005 season/);
});

test('season file paths', () => {
  assert.equal(seasonPaths(2000).picks, 'seasons/2000/picks.json');
  assert.equal(toJson({ a: 1 }), '{\n  "a": 1\n}\n');
});

// --- Roster --------------------------------------------------------------------

test('mushers are added one per line; "(r)" marks a rookie; duplicates are skipped', () => {
  const { roster, added, skipped } = addMushers({ mushers: [{ id: 'ann', name: 'ANN', rookie: false }] },
    'Virág Rácz (r)\n\n  Eddie Burke, Jr.  \nann\n');
  assert.deepEqual(added, ['Virág Rácz', 'Eddie Burke, Jr.']);
  assert.deepEqual(skipped, ['ann']);
  assert.deepEqual(roster.mushers.slice(1), [
    { id: 'virag-racz', name: 'Virág Rácz', rookie: true },
    { id: 'eddie-burke-jr', name: 'Eddie Burke, Jr.', rookie: false },
  ]);
});

test('fixing a musher keeps their id so picks still point at them', () => {
  const r = updateMusher(fixtureSeason().roster, 'ann', { name: 'Ann Smith', rookie: true, withdrawn: true, expedition: true });
  const ann = r.mushers.find((m) => m.id === 'ann');
  assert.deepEqual(ann, { id: 'ann', name: 'Ann Smith', rookie: true, withdrawn: true, class: 'expedition' });
  const back = updateMusher(r, 'ann', { withdrawn: false, expedition: false });
  assert.equal(back.mushers.find((m) => m.id === 'ann').withdrawn, undefined);
  assert.equal(back.mushers.find((m) => m.id === 'ann').class, undefined);
});

test('a picked musher cannot be removed from the roster', () => {
  const s = fixtureSeason();
  assert.throws(() => removeMusher(s.roster, s.picks, 'ann'), /Someone picked/);
  assert.equal(removeMusher(s.roster, s.picks, 'gus').mushers.some((m) => m.id === 'gus'), false);
});

// --- Players -------------------------------------------------------------------

test('players: rename and recolor keep the id; new players get one from their name', () => {
  const s = fixtureSeason();
  const c = setPlayers(s.config, s.picks, [
    { id: 'p1', name: 'Pat', color: '#ABCDEF' },
    { id: 'p2', name: 'P2', color: '#222222' },
    { name: 'Aunt Jo', color: '#123456' },
  ]);
  assert.deepEqual(c.players.map((p) => p.id), ['p1', 'p2', 'aunt-jo']);
  assert.equal(c.players[0].color, '#abcdef');
});

test('players: someone with picks cannot be removed; colors and names are required', () => {
  const s = fixtureSeason();
  assert.throws(() => setPlayers(s.config, s.picks, [{ id: 'p1', name: 'P1', color: '#111111' }]), /P2 has picks/);
  assert.throws(() => setPlayers(s.config, null, [{ name: '', color: '#111111' }]), /needs a name/);
  assert.throws(() => setPlayers(s.config, null, [{ name: 'X', color: 'red' }]), /Pick a color/);
  assert.throws(() => setPlayers(s.config, null, [{ name: 'Jo', color: '#111111' }, { name: 'jo', color: '#222222' }]), /share the id/);
});

// --- Picks ---------------------------------------------------------------------

const full = (main, rp, rb, days = 9, hours = 0) => ({ main, rookiePrimary: rp, rookieBackup: rb, finishGuess: { days, hours } });

test('an open draft can be filled in one player at a time, and partly', () => {
  const s = fixtureSeason();
  let { picks } = setPlayerPicks(null, s.roster, 'p1', { main: ['ann', null, null] }, { at: AT });
  assert.equal(picks.locked, false);
  assert.deepEqual(picks.picks, [{ player: 'p1', main: ['ann'] }]);
  const season = { ...s, picks, standings: null };
  assert.deepEqual(validateSeason(season).errors, []);
  assert.equal(seasonPhase(assembleSeason({ config: s.config, roster: s.roster, picks })), PHASE.DRAFTING);
  // (Red Lantern is null: this season has no Red Lantern round.)
  for (const rows of Object.values(scoreSeason(season)).filter(Boolean)) assert.ok(rows.every((r) => r.score == null));
});

test('every pick change is logged with who, which pick, from and to', () => {
  const s = fixtureSeason();
  const { picks, changed } = setPlayerPicks(setLocked(s.picks, false), s.roster, 'p1', full(['gus', 'cy', 'ed'], 'rook1', 'rook3'), { at: AT });
  assert.deepEqual(changed, [{ slot: 'main1', from: 'ann', to: 'gus' }]);
  assert.deepEqual(picks.changes, [{ at: AT, player: 'p1', slot: 'main1', from: 'ann', to: 'gus' }]);
});

test('changing a locked draft needs a reason', () => {
  const s = fixtureSeason();
  assert.throws(() => setPlayerPicks(s.picks, s.roster, 'p1', full(['gus', 'cy', 'ed'], 'rook1', 'rook3'), { at: AT }), /say why/);
  const { picks } = setPlayerPicks(s.picks, s.roster, 'p1', full(['gus', 'cy', 'ed'], 'rook1', 'rook3'), { at: AT, reason: 'Typo' });
  assert.equal(picks.changes[0].reason, 'Typo');
  assert.equal(picks.locked, true);
});

test('no change means no log entry and the same picks back', () => {
  const s = fixtureSeason();
  const { picks, changed } = setPlayerPicks(s.picks, s.roster, 'p1', full(['ann', 'cy', 'ed'], 'rook1', 'rook3'), { at: AT });
  assert.equal(changed.length, 0);
  assert.equal(picks, s.picks);
});

test('replacing a musher who withdrew before the start is logged as a replacement and passes validation', () => {
  const s = fixtureSeason();
  s.roster.mushers.find((m) => m.id === 'ann').withdrawn = true;
  assert.ok(validateSeason(s).errors.length > 0);
  const { picks } = setPlayerPicks(s.picks, s.roster, 'p1', full(['gus', 'cy', 'ed'], 'rook1', 'rook3'), { at: AT, reason: 'Ann withdrew' });
  assert.deepEqual(picks.replacements, [{ player: 'p1', slot: 'main1', from: 'ann', to: 'gus', reason: 'Ann withdrew' }]);
  assert.deepEqual(validateSeason({ ...s, picks }).errors, []);
});

test('finish-time guess changes are logged too', () => {
  const s = fixtureSeason();
  const { picks } = setPlayerPicks(s.picks, s.roster, 'p1', full(['ann', 'cy', 'ed'], 'rook1', 'rook3', 9, 5), { at: AT, reason: 'Misheard' });
  assert.deepEqual(picks.changes.at(-1), { at: AT, player: 'p1', slot: 'finishGuess', from: { days: 9, hours: 0 }, to: { days: 9, hours: 5 }, reason: 'Misheard' });
});

// --- Overrides -------------------------------------------------------------------

test('a hand-entered winner time wins over the scraped one', () => {
  const s = fixtureSeason();
  const overrides = setWinnerTime(null, 800000, { at: AT, reason: 'From the official results' });
  assert.equal(overrides.log[0].reason, 'From the official results');
  const season = assembleSeason({ config: s.config, roster: s.roster, picks: s.picks, live: { standings: s.standings, winnerElapsedSeconds: 1 }, overrides });
  assert.equal(season.winnerElapsedSeconds, 800000);
  assert.equal(setWinnerTime(overrides, null, { at: AT }).winnerElapsedSeconds, undefined);
});

test('a musher fix is laid over the scraped standings', () => {
  const s = fixtureSeason();
  let o = setMusherOverride(null, s.roster, 'ann', { status: 'Scratched' }, { at: AT });
  o = setMusherOverride(o, s.roster, 'gus', { status: 'Finished', pos: 1, checkpoint: 'Nome' }, { at: AT });
  o = setMusherOverride(o, s.roster, 'gus', { status: 'Finished', pos: 7 }, { at: AT });
  const list = applyOverrides(s.standings, o);
  assert.equal(list.find((x) => x.id === 'ann').status, 'Scratched');
  assert.equal(list.find((x) => x.id === 'gus').pos, 7);
  assert.equal(list.length, s.standings.length);
  assert.equal(setMusherOverride(o, s.roster, 'ann', null, { at: AT }).mushers.ann, undefined);
  assert.throws(() => setMusherOverride(o, s.roster, 'ghost', { status: 'Racing', pos: 1 }, { at: AT }), /from the roster/);
  assert.throws(() => setMusherOverride(o, s.roster, 'ann', { status: 'Racing' }, { at: AT }), /position/);
});

test('overrides do nothing before there are standings', () => {
  const s = fixtureSeason();
  const o = setMusherOverride(null, s.roster, 'ann', { status: 'Racing', pos: 1 }, { at: AT });
  const season = assembleSeason({ config: s.config, roster: s.roster, picks: s.picks, overrides: o });
  assert.equal(season.standings, null);
  assert.equal(seasonPhase(season), PHASE.PRERACE);
});

// --- Freezing --------------------------------------------------------------------

test('freezing writes every starter, with fixes applied and vanished mushers as Scratched', () => {
  const s = fixtureSeason();
  const standings = { updated: AT, source: 'test', standings: s.standings.filter((x) => x.id !== 'lu') };
  const overrides = setWinnerTime(setMusherOverride(null, s.roster, 'ann', { status: 'Finished', pos: 1 }, { at: AT }), 777, { at: AT });
  const final = freezeSeason({ roster: s.roster, standings, overrides }, { at: AT });
  assert.equal(final.frozenAt, AT);
  assert.equal(final.winnerElapsedSeconds, 777);
  assert.equal(final.standings.length, s.roster.mushers.length);
  assert.deepEqual(final.standings.find((x) => x.id === 'lu'), { id: 'lu', pos: null, status: 'Scratched', checkpoint: null });
  assert.equal(final.standings.find((x) => x.id === 'ann').status, 'Finished');
  const season = assembleSeason({ config: s.config, roster: s.roster, picks: s.picks, final });
  assert.equal(seasonPhase(season), PHASE.FINAL);
  assert.deepEqual(validateSeason(season).errors, []);
});

test('freezing needs standings', () => {
  const s = fixtureSeason();
  assert.throws(() => freezeSeason({ roster: s.roster, standings: null, overrides: null }, { at: AT }), /no standings/);
});

test('pick slots follow the configured number of main picks', () => {
  assert.deepEqual(slotsFor(3, 2), ['main1', 'main2', 'main3', 'rookiePrimary', 'rookieBackup']);
  assert.deepEqual(slotsFor(4, 1), ['main1', 'main2', 'main3', 'main4', 'rookiePrimary']);
  assert.deepEqual(slotsFor(2, 0), ['main1', 'main2']);
});

test('a fourth main pick is saved and logged when the config allows four', () => {
  const s = fixtureSeason();
  const { picks, changed } = setPlayerPicks(emptyPicks(), s.roster, 'p1', { main: ['ann', 'bob', 'cy', 'ed'], rookiePrimary: null, rookieBackup: null }, { at: AT });
  assert.deepEqual(picks.picks[0].main, ['ann', 'bob', 'cy', 'ed']);
  assert.deepEqual(changed.map((c) => c.slot), ['main1', 'main2', 'main3', 'main4']);
});

test('race dates: both needed, in order, in the season’s year; clearing removes them', () => {
  const config = { year: 2027, players: [] };
  assert.deepEqual(setRaceDates(config, { start: '2027-03-06', end: '2027-03-24' }).race, { start: '2027-03-06', end: '2027-03-24' });
  assert.throws(() => setRaceDates(config, { start: '2027-03-06', end: '' }), /both dates/);
  assert.throws(() => setRaceDates(config, { start: '2027-03-24', end: '2027-03-06' }), /on or after/);
  assert.throws(() => setRaceDates(config, { start: '2026-03-06', end: '2027-03-24' }), /has to start in 2027/);
  assert.equal(setRaceDates({ ...config, race: { start: '2027-03-06', end: '2027-03-24' } }, null).race, undefined);
});

test('validation catches broken race dates in a season file', () => {
  const s = fixtureSeason();
  s.config.race = { start: '2027-03-24', end: '2027-03-06' };
  assert.match(validateSeason(s).errors.join(), /ends before it starts/);
  s.config.race = { start: 'March 6' };
  assert.match(validateSeason(s).errors.join(), /needs start and end dates/);
});
