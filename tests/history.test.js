// Race history: frames of standings for the replay and the score charts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendHistory, frameStandings, seasonAtFrame, scoreHistory, checkHistory, emptyHistory } from '../lib/history.js';
import { scoreSeason } from '../lib/scoring.js';
import { fixtureSeason } from './helpers/fixture.js';

const file = (at, standings) => ({ updated: at, standings });
const A = [
  { id: 'a', pos: 1, status: 'Racing', checkpoint: 'Nikolai' },
  { id: 'b', pos: 2, status: 'Racing', checkpoint: 'Rohn' },
];

test('appending: a frame per change; the same standings again add nothing', () => {
  let h = appendHistory(null, file('2027-03-08T10:00:00Z', A));
  assert.equal(h.frames.length, 1);
  assert.deepEqual(h.mushers, ['a', 'b']);
  assert.deepEqual(h.checkpoints, ['Nikolai', 'Rohn']);
  const same = appendHistory(h, file('2027-03-08T10:15:00Z', A));
  assert.equal(same, h);
  h = appendHistory(h, file('2027-03-08T11:00:00Z', [{ ...A[0], checkpoint: 'McGrath' }, A[1]]));
  assert.equal(h.frames.length, 2);
  assert.deepEqual(h.checkpoints, ['Nikolai', 'Rohn', 'McGrath']);
});

test('a frame decodes back to the standings it came from', () => {
  const B = [...A, { id: 'c', pos: null, status: 'Scratched', checkpoint: null }];
  const h = appendHistory(appendHistory(null, file('t1', A)), file('t2', B));
  assert.deepEqual(frameStandings(h, 0), A);
  assert.deepEqual(frameStandings(h, 1), B);
  assert.equal(frameStandings(h, 2), null);
});

test('a musher who first shows up later is missing from earlier frames, not scratched there', () => {
  const h = appendHistory(appendHistory(null, file('t1', A)), file('t2', [...A, { id: 'c', pos: 3, status: 'Racing', checkpoint: 'Rohn' }]));
  assert.deepEqual(frameStandings(h, 0).map((s) => s.id), ['a', 'b']);
  assert.equal(h.frames[0].r.length, 2);
});

test('frames must go forward in time', () => {
  const h = appendHistory(null, file('2027-03-09T00:00:00Z', A));
  assert.throws(() => appendHistory(h, file('2027-03-08T00:00:00Z', [{ ...A[0], checkpoint: 'Takotna' }, A[1]])), /older/);
});

test('no standings yet: nothing to append', () => {
  assert.deepEqual(appendHistory(null, file('t', [])), emptyHistory());
});

test('scores over the race: each frame is scored exactly like live standings would be', () => {
  const season = fixtureSeason();
  const ids = season.roster.mushers.map((m) => m.id);
  const early = ids.map((id, i) => ({ id, pos: i + 1, status: 'Racing', checkpoint: 'Rohn' }));
  const late = [...early].reverse().map((s, i) => ({ ...s, pos: i + 1, checkpoint: 'Nome', status: 'Finished' }));
  const h = appendHistory(appendHistory(null, file('t1', early)), file('t2', late));
  const series = scoreHistory(season, h);
  assert.deepEqual(series.at, ['t1', 't2']);
  for (const [i, standings] of [early, late].entries()) {
    const direct = scoreSeason({ ...season, standings });
    for (const key of ['total', 'best', 'rookie']) {
      for (const row of direct[key]) {
        assert.deepEqual(series.brackets[key][row.player][i], { score: row.score ?? null, rank: row.rank ?? null }, `${key} ${row.player} frame ${i}`);
      }
    }
  }
  // The order flips between frames, so the Total Score leader changes.
  const leader = (i) => Object.entries(series.brackets.total).find(([, pts]) => pts[i].rank === 1)[0];
  assert.notEqual(leader(0), leader(1));
});

test('seasonAtFrame applies hand fixes on top of the frame', () => {
  const season = fixtureSeason();
  const id = season.roster.mushers[0].id;
  const h = appendHistory(null, file('t', [{ id, pos: 1, status: 'Racing', checkpoint: 'Rohn' }]));
  const s = seasonAtFrame(season, h, 0, { mushers: { [id]: { checkpoint: 'Takotna' } } });
  assert.equal(s.standings[0].checkpoint, 'Takotna');
  assert.equal(s.frozen, false);
});

test('checkHistory: unknown mushers, frames out of order and bad rows are errors', () => {
  const roster = { mushers: [{ id: 'a' }, { id: 'b' }] };
  const h = appendHistory(appendHistory(null, file('2027-03-08', A)), file('2027-03-09', [A[1], { ...A[0], pos: 3 }]));
  assert.deepEqual(checkHistory(h, roster), []);
  assert.match(checkHistory({ ...h, mushers: ['a', 'zed'] }, roster).join(), /zed/);
  assert.match(checkHistory({ ...h, frames: [...h.frames].reverse() }, roster).join(), /older/);
  assert.match(checkHistory({ ...h, frames: [{ at: 'x', r: [[1, 'Q', 0]] }] }, roster).join(), /bad row/);
});

// ---- The 2026 replay -----------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadSeason } from '../scripts/load-seasons.js';
import { backfillHistory } from '../scripts/backfill-history.js';
import { scoreSeason as score } from '../lib/scoring.js';

const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

test('2026: the saved history is exactly what the backfill makes from the old scraper’s snapshots', () => {
  const out = backfillHistory({
    roster: read('seasons/2026/roster.json'),
    final: read('seasons/2026/final.json'),
    snapshots: read('tests/fixtures/iditarod/standings-2026-snapshots.json').snapshots,
  });
  assert.equal(out.used, 41);
  assert.deepEqual(out.history, read('seasons/2026/history.json'));
});

test('2026: the replay ends on the official result, and Jaye Foucher is scratched throughout', () => {
  const h = read('seasons/2026/history.json');
  const season = loadSeason(2026);
  const last = h.frames.length - 1;
  assert.deepEqual(scoreHistory(season, h).brackets.total.ryan.at(-1), (() => {
    const row = score(season).total.find((r) => r.player === 'ryan');
    return { score: row.score, rank: row.rank };
  })());
  const end = seasonAtFrame(season, h, last);
  // History keeps place, status and checkpoint (not times), in its own order.
  const key = (list) => list.map(({ id, pos, status, checkpoint }) => ({ id, pos, status, checkpoint })).sort((x, y) => x.id.localeCompare(y.id));
  assert.deepEqual(key(end.standings), key(season.standings));
  for (let i = 0; i <= last; i += 1) {
    const jaye = frameStandings(h, i).find((s) => s.id === 'jaye-foucher');
    assert.equal(jaye?.status, 'Scratched', `frame ${i}`);
  }
  // Mushers who reached Nome are finished in the replay, not "racing at Nome".
  for (let i = 0; i <= last; i += 1) {
    assert.ok(frameStandings(h, i).every((s) => s.checkpoint !== 'Nome' || s.status === 'Finished'), `frame ${i}`);
  }
  // Where the old scraper lost a checkpoint, the replay keeps the last known one.
  for (let i = 1; i <= last; i += 1) {
    const lost = frameStandings(h, i).filter((s) => s.status === 'Racing' && !s.checkpoint).map((s) => s.id);
    assert.deepEqual(lost, [], `frame ${i}`);
  }
  assert.deepEqual(checkHistory(h, season.roster), []);
});
