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

test('expedition-class picks: an error in an open draft, a warning in a locked one', () => {
  const s = fixtureSeason();
  s.roster.mushers.push({ id: 'exp', name: 'EXP', rookie: true, class: 'expedition' });
  s.picks.picks[0].rookieBackup = 'exp';
  assert.equal(validateSeason(s).errors.length, 0);
  assert.equal(validateSeason(s).warnings.length, 1);
  s.picks.locked = false;
  assert.match(errorsOf(s).join('\n'), /not in the competitive race/);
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
