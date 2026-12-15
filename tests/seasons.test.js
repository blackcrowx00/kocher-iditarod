// Every season in the repo is valid, and the 2026 archive gives the corrected results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAllSeasons, loadSeason, seasonIndex } from '../scripts/load-seasons.js';
import { validateSeason } from '../lib/validate.js';
import { scoreSeason } from '../lib/scoring.js';

test('every season in seasons/ is valid', () => {
  const index = seasonIndex();
  assert.ok(index.seasons.includes(index.current), 'current season is listed');
  for (const { year, season } of loadAllSeasons()) {
    assert.equal(season.config.year, year);
    assert.deepEqual(validateSeason(season).errors, [], `season ${year}`);
  }
});

const ranking = (rows) => rows.map((r) => [r.player, r.score]);

test('2026: Total Score (golf), Ryan wins', () => {
  const { total } = scoreSeason(loadSeason(2026));
  // Chuck's Mille Porsild scratched: 33 starters + 10 = 43.
  assert.deepEqual(ranking(total), [['ryan', 9], ['kit', 17], ['makayla', 30], ['chuck', 64]]);
});

test('2026: Best Musher, Ryan wins with Jessie Holmes', () => {
  const { best } = scoreSeason(loadSeason(2026));
  assert.deepEqual(ranking(best), [['ryan', 1], ['kit', 2], ['chuck', 4], ['makayla', 7]]);
  assert.equal(best[0].best.id, 'jessie-holmes');
});

test('2026: Rookie, Makayla wins (corrected from the old site)', () => {
  const { rookie } = scoreSeason(loadSeason(2026));
  assert.deepEqual(ranking(rookie), [['makayla', 22], ['chuck', 23], ['ryan', 24], ['kit', 29]]);
  assert.ok(rookie.every((r) => r.active === 'primary'));
});

test('2026: Finish Time, Kit wins (guessed 9d 8h; actual 9d 7h 32m 51s)', () => {
  const { finishTime } = scoreSeason(loadSeason(2026));
  assert.deepEqual(finishTime.map((r) => r.player), ['kit', 'chuck', 'ryan', 'makayla']);
  assert.equal(finishTime[0].diffSeconds, 27 * 60 + 9);
});
