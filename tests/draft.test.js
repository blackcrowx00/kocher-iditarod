import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureSeason } from './helpers/fixture.js';
import * as D from '../lib/draft.js';
import { validateSeason } from '../lib/validate.js';
import { assembleSeason } from '../lib/season.js';

const AT = '2027-02-20T01:00:00Z';
const seq = (...rolls) => { let i = 0; return () => rolls[i++]; };

function fourPlayers() {
  const s = fixtureSeason();
  s.config.players = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase(), color: '#123456' }));
  s.roster.mushers.push(...['rook5', 'rook6', 'rook7', 'rook8'].map((id) => ({ id, name: id.toUpperCase(), rookie: true })));
  return { config: s.config, roster: s.roster, picks: { locked: false, picks: [] } };
}

test('order draw: highest roll picks first, and every roll is kept', () => {
  const d = D.drawOrder(['a', 'b', 'c', 'd'], seq(40, 90, 12, 77));
  assert.deepEqual(d.order, ['b', 'd', 'a', 'c']);
  assert.deepEqual(d.rounds, [[{ player: 'a', roll: 40 }, { player: 'b', roll: 90 }, { player: 'c', roll: 12 }, { player: 'd', roll: 77 }]]);
});

test('order draw: tied players roll again among themselves (assumed)', () => {
  // a and c tie on 50; the re-roll puts c ahead.
  const d = D.drawOrder(['a', 'b', 'c', 'd'], seq(50, 90, 50, 10, 3, 60));
  assert.deepEqual(d.order, ['b', 'c', 'a', 'd']);
  assert.equal(d.rounds.length, 2);
  assert.deepEqual(d.rounds[1].map((r) => r.player), ['a', 'c']);
});

test('order draw: with rerollTies off, tied players keep their listed order (assumed)', () => {
  const d = D.drawOrder(['a', 'b', 'c'], seq(50, 90, 50), { rerollTies: false });
  assert.deepEqual(d.order, ['b', 'a', 'c']);
  assert.equal(d.rounds.length, 1);
});

test('snake order reverses each round and keeps snaking through the rookie rounds (assumed)', () => {
  const { config } = fourPlayers();
  const turns = D.draftTurns(config, ['a', 'b', 'c', 'd']);
  assert.equal(turns.length, 20);
  const byRound = (r) => turns.filter((t) => t.round === r).map((t) => t.player).join('');
  assert.deepEqual([1, 2, 3, 4, 5].map(byRound), ['abcd', 'dcba', 'abcd', 'dcba', 'abcd']);
  assert.deepEqual([...new Set(turns.map((t) => t.slot))], ['main1', 'main2', 'main3', 'rookiePrimary', 'rookieBackup']);
  assert.ok(turns.filter((t) => t.round >= 4).every((t) => t.rookie));
  assert.ok(turns.filter((t) => t.round <= 3).every((t) => !t.rookie));
});

test('without snake, every round uses the drawn order', () => {
  const { config } = fourPlayers();
  config.draft.snake = false;
  const turns = D.draftTurns(config, ['a', 'b', 'c', 'd']);
  assert.ok([1, 2, 3, 4, 5].every((r) => turns.filter((t) => t.round === r).map((t) => t.player).join('') === 'abcd'));
});

test('a draft starts with a draw, and the player on the clock picks', () => {
  const { config, roster } = fourPlayers();
  let picks = D.startDraft({ locked: false, picks: [] }, config, seq(10, 20, 30, 40), { at: AT });
  assert.deepEqual(picks.draftLog.order, ['d', 'c', 'b', 'a']);
  let st = D.draftStatus(picks, config, roster);
  assert.equal(st.stage, 'picking');
  assert.deepEqual([st.next.player, st.next.slot], ['d', 'main1']);
  picks = D.makePick(picks, config, roster, 'ann', { at: AT });
  st = D.draftStatus(picks, config, roster);
  assert.deepEqual([st.next.player, st.made.length], ['c', 1]);
  assert.deepEqual(picks.picks, [{ player: 'd', main: ['ann'] }]);
  assert.ok(!st.available.some((m) => m.id === 'ann'));
});

test('picks are exclusive: a musher already picked can’t be picked again', () => {
  const { config, roster } = fourPlayers();
  let picks = D.startDraft(undefined, config, seq(4, 3, 2, 1), { at: AT });
  picks = D.makePick(picks, config, roster, 'ann', { at: AT });
  assert.throws(() => D.makePick(picks, config, roster, 'ann', { at: AT }), /already picked/);
});

test('Expedition Class and withdrawn mushers can’t be drafted', () => {
  const { config, roster } = fourPlayers();
  roster.mushers.find((m) => m.id === 'bo').class = 'expedition';
  roster.mushers.find((m) => m.id === 'cy').withdrawn = true;
  const picks = D.startDraft(undefined, config, seq(4, 3, 2, 1), { at: AT });
  assert.throws(() => D.makePick(picks, config, roster, 'bo', { at: AT }), /Expedition Class/);
  assert.throws(() => D.makePick(picks, config, roster, 'cy', { at: AT }), /withdrew/);
  const st = D.draftStatus(picks, config, roster);
  assert.ok(!st.available.some((m) => m.id === 'bo' || m.id === 'cy'));
});

test('main rounds are veterans only; rookie rounds are rookies only', () => {
  const { config, roster } = fourPlayers();
  let picks = D.startDraft(undefined, config, seq(4, 3, 2, 1), { at: AT });
  assert.throws(() => D.makePick(picks, config, roster, 'rook1', { at: AT }), /a rookie/);
  assert.ok(D.draftStatus(picks, config, roster).available.every((m) => !m.rookie));
  const vets = ['ann', 'bo', 'cy', 'di', 'ed', 'flo', 'gus', 'hal', 'ivy', 'jo', 'kai', 'lu'];
  for (const id of vets) picks = D.makePick(picks, config, roster, id, { at: AT });
  const st = D.draftStatus(picks, config, roster);
  assert.equal(st.next.slot, 'rookiePrimary');
  assert.ok(st.available.every((m) => m.rookie));
  roster.mushers.push({ id: 'mo', name: 'MO', rookie: false });
  assert.throws(() => D.makePick(picks, config, roster, 'mo', { at: AT }), /not a rookie/);
});

test('the Red Lantern round comes last, takes anyone left (rookies too), and the snake keeps going', () => {
  const { config, roster } = fourPlayers();
  config.draft.redLanternPicks = 1;
  const turns = D.draftTurns(config, ['a', 'b', 'c', 'd']);
  assert.equal(turns.length, 24);
  assert.deepEqual(turns.slice(20).map((t) => [t.player, t.slot, t.kind]), [['d', 'redLantern', 'redLantern'], ['c', 'redLantern', 'redLantern'], ['b', 'redLantern', 'redLantern'], ['a', 'redLantern', 'redLantern']]);
  roster.mushers.push(...['v1', 'v2', 'v3', 'v4'].map((id) => ({ id, name: id.toUpperCase(), rookie: false })), { id: 'rook9', name: 'ROOK9', rookie: true });
  let picks = D.startDraft(undefined, config, seq(4, 3, 2, 1), { at: AT });
  const vets = ['ann', 'bo', 'cy', 'di', 'ed', 'flo', 'gus', 'hal', 'ivy', 'jo', 'kai', 'lu'];
  const rookies = ['rook1', 'rook2', 'rook3', 'rook4', 'rook5', 'rook6', 'rook7', 'rook8'];
  for (const id of [...vets, ...rookies]) picks = D.makePick(picks, config, roster, id, { at: AT });
  const st = D.draftStatus(picks, config, roster);
  assert.equal(st.next.kind, 'redLantern');
  assert.deepEqual(st.available.map((m) => m.id).sort(), ['rook9', 'v1', 'v2', 'v3', 'v4']);
  picks = D.makePick(picks, config, roster, 'rook9', { at: AT });
  for (const id of ['v1', 'v2', 'v3']) picks = D.makePick(picks, config, roster, id, { at: AT });
  assert.equal(D.draftStatus(picks, config, roster).stage, 'guesses');
  assert.equal(picks.picks.find((p) => p.player === 'd').redLantern, 'rook9');
  for (const p of ['a', 'b', 'c', 'd']) picks = D.setFinishGuess(picks, p, { days: 9, hours: 0 });
  const check = validateSeason(assembleSeason({ config, roster, picks: { ...picks, locked: true } }));
  assert.deepEqual(check.errors, []);
});

test('a full draft fills every pick, then guesses, then the locked picks validate', () => {
  const { config, roster } = fourPlayers();
  let picks = D.startDraft(undefined, config, seq(1, 2, 3, 4), { at: AT });
  const vets = ['ann', 'bo', 'cy', 'di', 'ed', 'flo', 'gus', 'hal', 'ivy', 'jo', 'kai', 'lu'];
  const rookies = ['rook1', 'rook2', 'rook3', 'rook4', 'rook5', 'rook6', 'rook7', 'rook8'];
  for (const id of [...vets, ...rookies]) picks = D.makePick(picks, config, roster, id, { at: AT });
  let st = D.draftStatus(picks, config, roster);
  // No Red Lantern round in this config: the draft ends after the rookie rounds.
  assert.equal(st.stage, 'guesses');
  assert.equal(picks.draftLog.finishedAt, AT);
  assert.throws(() => D.makePick(picks, config, roster, 'rook1', { at: AT }), /Every pick/);
  // Order d c b a: d picks 1st, 8th and 9th; round 4 snakes back to a first, round 5 ends with a.
  assert.deepEqual(picks.picks.find((p) => p.player === 'd').main, ['ann', 'hal', 'ivy']);
  assert.equal(picks.picks.find((p) => p.player === 'a').rookiePrimary, 'rook1');
  assert.equal(picks.picks.find((p) => p.player === 'a').rookieBackup, 'rook8');
  for (const [i, p] of ['a', 'b', 'c', 'd'].entries()) picks = D.setFinishGuess(picks, p, { days: 8 + i, hours: 5 });
  st = D.draftStatus(picks, config, roster);
  assert.ok(st.guessesDone);
  const locked = { ...picks, locked: true };
  assert.equal(D.draftStatus(locked, config, roster).stage, 'locked');
  const check = validateSeason(assembleSeason({ config, roster, picks: locked }));
  assert.deepEqual(check.errors, []);
});

test('undo takes back the last pick and keeps it in the log', () => {
  const { config, roster } = fourPlayers();
  let picks = D.startDraft(undefined, config, seq(4, 3, 2, 1), { at: AT });
  picks = D.makePick(picks, config, roster, 'ann', { at: AT });
  picks = D.makePick(picks, config, roster, 'bo', { at: AT });
  picks = D.undoLastPick(picks, { at: 'later' });
  const st = D.draftStatus(picks, config, roster);
  assert.deepEqual([st.next.player, st.made.length], ['b', 1]);
  assert.deepEqual(picks.picks.find((p) => p.player === 'b').main, []);
  assert.equal(picks.draftLog.undone[0].musher, 'bo');
  assert.equal(picks.draftLog.undone[0].undoneAt, 'later');
  assert.ok(st.available.some((m) => m.id === 'bo'));
  picks = D.undoLastPick(picks, { at: 'later' });
  assert.throws(() => D.undoLastPick(picks, { at: 'later' }), /no pick to undo/);
});

test('the order can be drawn again only before the first pick, and every draw is kept', () => {
  const { config, roster } = fourPlayers();
  let picks = D.startDraft(undefined, config, seq(4, 3, 2, 1), { at: AT });
  picks = D.startDraft(picks, config, seq(1, 2, 3, 4), { at: 'again' });
  assert.equal(picks.draftLog.draws.length, 2);
  assert.deepEqual(picks.draftLog.order, ['d', 'c', 'b', 'a']);
  picks = D.makePick(picks, config, roster, 'ann', { at: AT });
  assert.throws(() => D.startDraft(picks, config, seq(1, 2, 3, 4), { at: AT }), /can’t be drawn again/);
});

test('a draw is refused if picks were already typed in by hand, or the draft is locked', () => {
  const { config } = fourPlayers();
  assert.throws(() => D.startDraft({ locked: false, picks: [{ player: 'a', main: ['ann'] }] }, config, seq(1, 2, 3, 4), { at: AT }), /already entered/);
  assert.throws(() => D.startDraft({ locked: true, picks: [] }, config, seq(1, 2, 3, 4), { at: AT }), /locked/);
});

test('finish guesses must be whole days and hours from 0 to 23', () => {
  const picks = { locked: false, picks: [] };
  assert.throws(() => D.setFinishGuess(picks, 'a', { days: 9, hours: 24 }), /Hours/);
  assert.throws(() => D.setFinishGuess(picks, 'a', { days: 9.5, hours: 1 }), /Days/);
  assert.deepEqual(D.setFinishGuess(picks, 'a', { days: 9, hours: 4 }).picks, [{ player: 'a', main: [], finishGuess: { days: 9, hours: 4 } }]);
});

test('past results match by Iditarod musher number, then by id, newest first', () => {
  const results = D.pastResults([
    { year: 2025, roster: { mushers: [{ id: 'jess', name: 'Jess', iditarodId: '7' }] }, standings: [{ id: 'jess', pos: 1, status: 'Finished' }] },
    { year: 2026, roster: { mushers: [{ id: 'jessie', name: 'Jessie', iditarodId: '7' }, { id: 'x', name: 'X', class: 'expedition' }] }, standings: [{ id: 'jessie', pos: null, status: 'Scratched' }, { id: 'x', pos: null, status: 'Finished' }] },
  ]);
  assert.deepEqual(D.pastFor(results, { id: 'jessie-new', iditarodId: '7' }).map((r) => r.year), [2026, 2025]);
  assert.deepEqual(D.pastFor(results, { id: 'jess' }), [{ year: 2025, pos: 1, status: 'Finished' }]);
  assert.deepEqual(D.pastFor(results, { id: 'x' }), []);
});

test('validation: the draft order must list every player exactly once', () => {
  const { config, roster } = fourPlayers();
  const picks = { locked: false, picks: [], draftLog: { order: ['a', 'b', 'c'], picks: [] } };
  assert.match(validateSeason(assembleSeason({ config, roster, picks })).errors.join('\n'), /draft order/);
  picks.draftLog.order = ['a', 'b', 'c', 'd'];
  assert.deepEqual(validateSeason(assembleSeason({ config, roster, picks })).errors, []);
});

test('starting over clears every pick, guess and the order, but only while unlocked', () => {
  const { config, roster } = fourPlayers();
  let picks = D.startDraft(undefined, config, seq(4, 3, 2, 1), { at: AT });
  picks = D.makePick(picks, config, roster, 'ann', { at: AT });
  picks = D.setFinishGuess(picks, 'a', { days: 9, hours: 1 });
  assert.throws(() => D.resetDraft({ ...picks, locked: true }, { at: AT }), /locked/);
  const fresh = D.resetDraft(picks, { at: 'reset' });
  assert.deepEqual(fresh, { locked: false, picks: [], resets: [{ at: 'reset', picksCleared: 1 }] });
  assert.equal(D.draftStatus(fresh, config, roster).stage, 'draw');
  assert.equal(D.startDraft(fresh, config, seq(1, 2, 3, 4), { at: AT }).draftLog.order[0], 'd');
});
