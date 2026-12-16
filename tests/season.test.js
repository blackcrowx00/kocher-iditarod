import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleSeason, seasonPhase, seasonWinners, pickedBy, PHASE } from '../lib/season.js';
import { loadSeason } from '../scripts/load-seasons.js';
import { fixtureSeason } from './helpers/fixture.js';

const files = () => {
  const s = fixtureSeason();
  return { config: s.config, roster: s.roster };
};

test('season phase: no picks yet', () => {
  assert.equal(seasonPhase(assembleSeason(files())), PHASE.PREDRAFT);
});

test('season phase: draft in progress', () => {
  const picks = { locked: false, picks: [fixtureSeason().picks.picks[0]] };
  assert.equal(seasonPhase(assembleSeason({ ...files(), picks })), PHASE.DRAFTING);
});

test('season phase: picks locked, race not started', () => {
  const picks = fixtureSeason().picks;
  assert.equal(seasonPhase(assembleSeason({ ...files(), picks })), PHASE.PRERACE);
});

test('season phase: live standings', () => {
  const s = fixtureSeason();
  const live = { updated: '2027-03-08T12:00:00Z', standings: s.standings };
  const season = assembleSeason({ ...files(), picks: s.picks, live });
  assert.equal(seasonPhase(season), PHASE.LIVE);
  assert.equal(season.updated, live.updated);
});

test('season phase: final.json wins over standings.json', () => {
  const s = fixtureSeason();
  const final = { frozenAt: 'x', standings: s.standings.slice(0, 3), winnerElapsedSeconds: 10 };
  const live = { updated: 'y', standings: s.standings };
  const season = assembleSeason({ ...files(), picks: s.picks, final, live });
  assert.equal(seasonPhase(season), PHASE.FINAL);
  assert.equal(season.standings.length, 3);
  assert.equal(season.winnerElapsedSeconds, 10);
});

test('no bracket winners until the season is frozen', () => {
  const w = seasonWinners(fixtureSeason());
  assert.deepEqual(w, { total: [], best: [], rookie: [], redLantern: [], finishTime: [] });
});

test('2026 winners: Ryan (Total, Best), Makayla (Rookie), Kit (Finish Time)', () => {
  assert.deepEqual(seasonWinners(loadSeason(2026)), {
    total: ['ryan'], best: ['ryan'], rookie: ['makayla'], redLantern: [], finishTime: ['kit'],
  });
});

test('pickedBy lists every pick with its slot', () => {
  const map = pickedBy(fixtureSeason());
  assert.deepEqual(map.get('ann'), [{ player: 'p1', slot: 'main' }]);
  assert.deepEqual(map.get('rook4'), [{ player: 'p2', slot: 'rookieBackup' }]);
  assert.equal(map.has('gus'), false);
});
