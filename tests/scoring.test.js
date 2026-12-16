import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreTotal, scoreBestMusher, scoreRookie, scoreFinishTime, scoreRedLantern, hasRedLantern, scoreSeason,
  musherResult, scratchPenalty, starterCount, rankRows, STATUS,
} from '../lib/scoring.js';
import { fixtureSeason, scratch, remove, row } from './helpers/fixture.js';

const HOUR = 3600;

// --- Scratches ---------------------------------------------------------------

test('scratch penalty is starters + 10', () => {
  const s = fixtureSeason();
  assert.equal(starterCount(s), 16);
  assert.equal(scratchPenalty(s), 26);
  scratch(s, 'ann');
  assert.equal(musherResult(s, 'ann').score, 26);
  assert.equal(musherResult(s, 'ann').status, STATUS.SCRATCHED);
});

test('scratch penalty uses the configured starters count when set', () => {
  const s = fixtureSeason();
  s.config.scoring.starters = 33;
  assert.equal(scratchPenalty(s), 43);
});

test('scratch penalty stays fixed as more mushers scratch or vanish', () => {
  const s = fixtureSeason();
  scratch(s, 'ann');
  const before = musherResult(s, 'ann').score;
  scratch(s, 'bo'); remove(s, 'cy'); remove(s, 'lu');
  assert.equal(musherResult(s, 'ann').score, before);
});

test('a musher who withdrew before the start is not a starter', () => {
  const s = fixtureSeason();
  s.roster.mushers.find((m) => m.id === 'lu').withdrawn = true;
  assert.equal(starterCount(s), 15);
});

test('an Expedition Class pick is flagged and scores like a scratch', () => {
  const s = fixtureSeason();
  s.roster.mushers.push({ id: 'exp', name: 'EXP', rookie: true, class: 'expedition' });
  const r = musherResult(s, 'exp');
  assert.equal(r.expedition, true);
  assert.equal(r.score, scratchPenalty(s));
});

test('Expedition Class mushers do not count as starters', () => {
  const s = fixtureSeason();
  s.roster.mushers.push({ id: 'exp', name: 'EXP', rookie: true, class: 'expedition' });
  assert.equal(starterCount(s), 16);
});

test('a starter who vanishes from the standings counts as scratched', () => {
  const s = fixtureSeason();
  remove(s, 'cy');
  const r = musherResult(s, 'cy');
  assert.equal(r.status, STATUS.SCRATCHED);
  assert.equal(r.vanished, true);
  assert.equal(r.score, 26);
});

test('a musher who is not on the roster is an error, never a silent penalty', () => {
  assert.throws(() => musherResult(fixtureSeason(), 'sam-peperman'), /not on the/);
});

test('before the race starts nobody has a score', () => {
  const s = fixtureSeason();
  s.standings = null;
  for (const rows of [scoreTotal(s), scoreBestMusher(s), scoreRookie(s)]) {
    for (const r of rows) {
      assert.equal(r.score, null);
      assert.equal(r.rank, null);
    }
  }
});

// --- Bracket 1: Total Score (golf) --------------------------------------------

test('Total Score adds the three main picks\' positions', () => {
  const rows = scoreTotal(fixtureSeason());
  assert.equal(row(rows, 'p1').score, 1 + 3 + 5);
  assert.equal(row(rows, 'p2').score, 2 + 4 + 6);
});

test('Total Score: lowest total wins', () => {
  const rows = scoreTotal(fixtureSeason());
  assert.equal(rows[0].player, 'p1');
  assert.equal(rows[0].rank, 1);
  assert.equal(rows[1].rank, 2);
});

test('Total Score: a scratched pick adds the penalty', () => {
  const s = fixtureSeason();
  scratch(s, 'ann');
  assert.equal(row(scoreTotal(s), 'p1').score, 26 + 3 + 5);
});

// --- Bracket 2: Best Musher ---------------------------------------------------

test('Best Musher uses the best single main pick; lowest wins', () => {
  const s = fixtureSeason();
  const rows = scoreBestMusher(s);
  assert.equal(row(rows, 'p1').score, 1);
  assert.equal(row(rows, 'p1').best.id, 'ann');
  assert.equal(row(rows, 'p2').score, 2);
  assert.equal(rows[0].player, 'p1');
});

test('Best Musher skips past a scratched pick to the next best', () => {
  const s = fixtureSeason();
  scratch(s, 'ann');
  const r = row(scoreBestMusher(s), 'p1');
  assert.equal(r.best.id, 'cy');
  assert.equal(r.score, 3);
});

// --- Bracket 3: Rookie --------------------------------------------------------

test('Rookie: the primary rookie counts while racing', () => {
  const r = row(scoreRookie(fixtureSeason()), 'p1');
  assert.equal(r.active, 'primary');
  assert.equal(r.score, 13);
});

test('Rookie: the backup counts if the primary scratches', () => {
  const s = fixtureSeason();
  scratch(s, 'rook1');
  const r = row(scoreRookie(s), 'p1');
  assert.equal(r.active, 'backup');
  assert.equal(r.score, 15);
});

test('Rookie: the backup counts if the primary vanishes from the standings', () => {
  const s = fixtureSeason();
  remove(s, 'rook1');
  assert.equal(row(scoreRookie(s), 'p1').active, 'backup');
});

test('Rookie: if both scratch, the score is the penalty', () => {
  const s = fixtureSeason();
  scratch(s, 'rook1'); scratch(s, 'rook3');
  assert.equal(row(scoreRookie(s), 'p1').score, 26);
});

test('Rookie: a misspelled primary is an error, not a switch to the backup', () => {
  const s = fixtureSeason();
  s.picks.picks[0].rookiePrimary = 'rook-one';
  assert.throws(() => scoreRookie(s), /not on the/);
});

test('Rookie: lowest position wins', () => {
  const rows = scoreRookie(fixtureSeason());
  assert.equal(rows[0].player, 'p1');
});

// --- Bracket 4: Finish Time ---------------------------------------------------

test('Finish Time: closest guess to the winner\'s time wins, over or under', () => {
  const s = fixtureSeason();
  s.winnerElapsedSeconds = (9 * 24 + 20) * HOUR; // 9d 20h
  const rows = scoreFinishTime(s);
  assert.equal(row(rows, 'p1').diffSeconds, 20 * HOUR); // guessed 9d 0h: under by 20h
  assert.equal(row(rows, 'p2').diffSeconds, 4 * HOUR); // guessed 10d 0h: over by 4h
  assert.equal(rows[0].player, 'p2');
  assert.equal(row(rows, 'p1').over, false);
  assert.equal(row(rows, 'p2').over, true);
});

test('Finish Time: no ranking until the winner\'s time is known', () => {
  const rows = scoreFinishTime(fixtureSeason());
  for (const r of rows) {
    assert.equal(r.rank, null);
    assert.ok(r.guessSeconds > 0);
  }
});

// --- Ties ---------------------------------------------------------------------

test('ties share the better rank (assumed)', () => {
  const rows = rankRows([
    { player: 'a', score: 5 }, { player: 'b', score: 3 }, { player: 'c', score: 5 }, { player: 'd', score: 9 },
  ]);
  assert.deepEqual(rows.map((r) => [r.player, r.rank]), [['b', 1], ['a', 2], ['c', 2], ['d', 4]]);
});

test('ties keep player order when tiesShareRank is off (assumed)', () => {
  const rows = rankRows([{ player: 'a', score: 5 }, { player: 'c', score: 5 }], { tiesShareRank: false });
  assert.deepEqual(rows.map((r) => [r.player, r.rank]), [['a', 1], ['c', 2]]);
});

test('a player with no picks yet is listed last without a rank', () => {
  const s = fixtureSeason();
  s.picks.picks.pop();
  const rows = scoreTotal(s);
  assert.equal(rows[1].player, 'p2');
  assert.equal(rows[1].hasPicks, false);
  assert.equal(rows[1].rank, null);
});

// ---- Red Lantern ----

function lanternSeason() {
  const s = fixtureSeason();
  s.config.draft.redLanternPicks = 1;
  s.picks.picks[0].redLantern = 'kai'; // pos 11
  s.picks.picks[1].redLantern = 'lu'; // pos 12
  return s;
}

test('Red Lantern: the pick furthest back wins', () => {
  const rows = scoreRedLantern(lanternSeason());
  assert.equal(row(rows, 'p2').rank, 1);
  assert.equal(row(rows, 'p1').rank, 2);
  assert.equal(row(rows, 'p2').musher.pos, 12);
});

test('Red Lantern: a scratched pick ranks below every musher still in the race', () => {
  const s = lanternSeason();
  scratch(s, 'lu');
  const rows = scoreRedLantern(s);
  assert.deepEqual([row(rows, 'p1').rank, row(rows, 'p2').rank], [1, 2]);
});

test('Red Lantern: a pick who vanished from the standings counts as scratched', () => {
  const s = lanternSeason();
  remove(s, 'lu');
  assert.equal(row(scoreRedLantern(s), 'p2').rank, 2);
});

test('Red Lantern: two scratched picks share last place', () => {
  const s = lanternSeason();
  scratch(s, 'lu');
  scratch(s, 'kai');
  const rows = scoreRedLantern(s);
  assert.deepEqual([row(rows, 'p1').rank, row(rows, 'p2').rank], [1, 1]);
});

test('Red Lantern: no ranks before the race starts', () => {
  const s = lanternSeason();
  s.standings = null;
  assert.ok(scoreRedLantern(s).every((r) => r.rank == null));
});

test('Red Lantern is only a bracket in seasons that draft it', () => {
  assert.equal(hasRedLantern(fixtureSeason()), false);
  assert.equal(hasRedLantern(lanternSeason()), true);
  assert.equal(scoreSeason(fixtureSeason()).redLantern, null);
});
