import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSeason } from '../lib/validate.js';
import { fixtureSeason } from './helpers/fixture.js';

const errorsOf = (s) => validateSeason(s).errors;

test('the fixture season is valid', () => {
  assert.deepEqual(validateSeason(fixtureSeason()), { errors: [], warnings: [] });
});

test('players come from config: picks for an unknown player are rejected', () => {
  const s = fixtureSeason();
  s.picks.picks[0].player = 'stranger';
  assert.match(errorsOf(s).join('\n'), /unknown player "stranger"/);
});

test('every pick must be on the roster', () => {
  const s = fixtureSeason();
  s.picks.picks[0].main[0] = 'sam-peperman';
  assert.match(errorsOf(s).join('\n'), /"sam-peperman" is not on the roster/);
});

test('exclusive draft: a musher can be picked by only one player', () => {
  const s = fixtureSeason();
  s.picks.picks[1].main[0] = 'ann';
  assert.match(errorsOf(s).join('\n'), /ANN was picked by both p1 and p2/);
});

test('exclusive draft covers rookie picks too', () => {
  const s = fixtureSeason();
  s.picks.picks[1].rookieBackup = 'rook1';
  assert.match(errorsOf(s).join('\n'), /ROOK1 was picked by both/);
});

test('rookie picks must be rookies', () => {
  const s = fixtureSeason();
  s.picks.picks[0].rookiePrimary = 'gus';
  assert.match(errorsOf(s).join('\n'), /GUS is not a rookie/);
});

test('each player has the configured number of main picks', () => {
  const s = fixtureSeason();
  s.picks.picks[0].main.pop();
  assert.match(errorsOf(s).join('\n'), /2 main picks; the draft has 3/);
});

test('finish-time guesses need whole days and hours 0-23', () => {
  const s = fixtureSeason();
  s.picks.picks[0].finishGuess = { days: 9, hours: 24 };
  assert.match(errorsOf(s).join('\n'), /finish-time guess/);
});

test('a locked draft needs picks for every player', () => {
  const s = fixtureSeason();
  s.picks.picks.pop();
  assert.match(errorsOf(s).join('\n'), /"p2" has no picks/);
});

test('Expedition Class mushers cannot be drafted (only a warning in a locked older draft)', () => {
  const s = fixtureSeason();
  s.roster.mushers.push({ id: 'exp', name: 'EXP', rookie: true, class: 'expedition' });
  s.picks.picks[0].rookieBackup = 'exp';
  assert.equal(validateSeason(s).errors.length, 0);
  assert.equal(validateSeason(s).warnings.length, 1);
  s.picks.locked = false;
  assert.match(errorsOf(s).join('\n'), /Expedition Class and can't be drafted/);
});

test('a drafted musher who withdraws before the start must be replaced', () => {
  const s = fixtureSeason();
  s.roster.mushers.find((m) => m.id === 'ann').withdrawn = true;
  assert.match(errorsOf(s).join('\n'), /ANN withdrew before the start and needs a replacement pick/);
});

test('a replacement pick clears the error and is logged', () => {
  const s = fixtureSeason();
  s.roster.mushers.find((m) => m.id === 'ann').withdrawn = true;
  s.picks.picks[0].main[0] = 'gus';
  s.picks.replacements = [{ player: 'p1', slot: 'main1', from: 'ann', to: 'gus', reason: 'withdrew' }];
  assert.deepEqual(errorsOf(s), []);
});

test('a replacement must come from mushers nobody has drafted', () => {
  const s = fixtureSeason();
  s.roster.mushers.find((m) => m.id === 'ann').withdrawn = true;
  s.picks.picks[0].main[0] = 'bo'; // already p2's pick
  s.picks.replacements = [{ player: 'p1', slot: 'main1', from: 'ann', to: 'bo' }];
  assert.match(errorsOf(s).join('\n'), /BO was picked by both/);
});

test('a replacement for a rookie pick must be a rookie', () => {
  const s = fixtureSeason();
  s.roster.mushers.find((m) => m.id === 'rook1').withdrawn = true;
  s.picks.picks[0].rookiePrimary = 'gus';
  s.picks.replacements = [{ player: 'p1', slot: 'rookiePrimary', from: 'rook1', to: 'gus' }];
  assert.match(errorsOf(s).join('\n'), /GUS is not a rookie/);
});

test('the replacement log must match the current picks', () => {
  const s = fixtureSeason();
  s.roster.mushers.find((m) => m.id === 'ann').withdrawn = true;
  s.picks.picks[0].main[0] = 'gus';
  s.picks.replacements = [{ player: 'p1', slot: 'main1', from: 'ann', to: 'hal' }];
  assert.match(errorsOf(s).join('\n'), /the pick is "gus"/);
});

test('standings must not repeat a position or list unknown mushers', () => {
  const s = fixtureSeason();
  s.standings[1].pos = 1;
  s.standings.push({ id: 'ghost', pos: 99, status: 'Racing' });
  const errors = errorsOf(s).join('\n');
  assert.match(errors, /position 1 appears twice/);
  assert.match(errors, /"ghost", who is not on the roster/);
});

test('player colors must be hex colors', () => {
  const s = fixtureSeason();
  s.config.players[0].color = 'blue';
  assert.match(errorsOf(s).join('\n'), /needs a color/);
});

test('a rookie in a main pick is an error in an open draft and a warning in a locked one', () => {
  const s = fixtureSeason();
  s.picks.picks[0].main[2] = 'rook3'; // also p1's backup rookie, so other errors appear too
  s.picks.locked = false;
  assert.match(errorsOf(s).join('\n'), /ROOK3 is a rookie; main picks are veterans only/);
  s.picks.locked = true;
  const r = validateSeason(s);
  assert.match(r.warnings.join('\n'), /ROOK3 is a rookie; main picks are veterans only/);
  assert.doesNotMatch(r.errors.join('\n'), /main picks are veterans only/);
});

test('the Red Lantern pick is checked like any other pick', () => {
  const s = fixtureSeason();
  s.picks.picks[0].redLantern = 'kai';
  assert.match(validateSeason(s).errors.join('\n'), /no Red Lantern round/);
  s.config.draft.redLanternPicks = 1;
  assert.match(validateSeason(s).errors.join('\n'), /p2's Red Lantern pick "undefined" is not on the roster/);
  s.picks.picks[1].redLantern = 'kai';
  assert.match(validateSeason(s).errors.join('\n'), /KAI was picked by both p1 and p2/);
  s.picks.picks[1].redLantern = 'lu';
  assert.deepEqual(validateSeason(s).errors, []);
});
