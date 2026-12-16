// "Since your last visit": what changed between a past moment and now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changesSince, frameAtOrBefore } from '../lib/changes.js';
import { appendHistory } from '../lib/history.js';
import { loadSeason } from '../scripts/load-seasons.js';
import { fixtureSeason } from './helpers/fixture.js';

const BRACKETS = [{ key: 'total', title: 'Total Score' }, { key: 'best', title: 'Best Musher' }, { key: 'rookie', title: 'Rookie' }];

// The fixture season with a two-frame history: p1 leads at first, then p2.
function twoFrames() {
  const season = fixtureSeason();
  const ids = season.roster.mushers.map((m) => m.id);
  const early = ids.map((id, i) => ({ id, pos: i + 1, status: 'Racing', checkpoint: 'Ruby' }));
  const late = [...ids].reverse().map((id, i) => ({ id, pos: i + 1, status: i < 3 ? 'Finished' : 'Racing', checkpoint: i < 3 ? 'Nome' : 'Kaltag' }));
  late.find((s) => s.id === 'ann').status = 'Scratched';
  late.find((s) => s.id === 'ann').pos = null;
  const history = appendHistory(appendHistory(null, { updated: '2027-03-10T00:00:00Z', standings: early }), { updated: '2027-03-12T00:00:00Z', standings: late });
  return { ...season, standings: late, history };
}

test('the frame for a time: the last one at or before it, or -1 before the race', () => {
  const s = twoFrames();
  assert.equal(frameAtOrBefore(s.history, '2027-03-09T00:00:00Z'), -1);
  assert.equal(frameAtOrBefore(s.history, '2027-03-11T00:00:00Z'), 0);
  assert.equal(frameAtOrBefore(s.history, '2027-03-13T00:00:00Z'), 1);
});

test('no last visit, or nothing new since then: nothing to say', () => {
  const s = twoFrames();
  assert.equal(changesSince(s, null, BRACKETS), null);
  assert.equal(changesSince(s, '2027-03-12T00:00:00Z', BRACKETS), null);
  assert.equal(changesSince(s, '2027-03-14T00:00:00Z', BRACKETS), null);
  assert.equal(changesSince({ ...s, history: null }, '2027-03-11T00:00:00Z', BRACKETS), null);
});

test('since mid-race: lead changes, places, finishes, scratches and moves', () => {
  const c = changesSince(twoFrames(), '2027-03-11T00:00:00Z', BRACKETS);
  assert.equal(c.started, false);
  const text = c.places.map((p) => p.text);
  assert.ok(text.includes('P2 took the lead in Total Score (was P1).'), text.join(' | '));
  assert.ok(text.some((t) => /^P1 dropped to 2nd in Total Score \(was 1st\)\.$/.test(t)), text.join(' | '));
  const m = c.mushers.map((x) => x.text);
  assert.equal(m[0], 'P2’s ROOK4 finished 1st.', 'finishers first, best place first');
  assert.ok(m.includes('P1’s ANN scratched at Kaltag.'), m.join(' | '));
  assert.ok(c.moved > 0);
  assert.equal(c.places.find((p) => p.text.startsWith('P2 took')).player, 'p2');
});

test('a visit before the race had standings: "the race has started" and the current leaders', () => {
  const c = changesSince(twoFrames(), '2027-03-01T00:00:00Z', BRACKETS);
  assert.equal(c.started, true);
  assert.ok(c.places.some((p) => p.text === 'P2 took the lead in Total Score.'), c.places.map((p) => p.text).join(' | '));
});

test('a long list of finishes is cut short, with the rest counted', () => {
  const s = twoFrames();
  s.standings = s.standings.map((x) => (x.status === 'Scratched' ? x : { ...x, status: 'Finished', checkpoint: 'Nome' }));
  s.history = appendHistory(s.history, { updated: '2027-03-13T00:00:00Z', standings: s.standings });
  const c = changesSince(s, '2027-03-11T00:00:00Z', BRACKETS);
  assert.equal(c.mushers.length, 6);
  assert.ok(c.more > 0);
});

test('2026: someone who last looked on March 15 sees how the race ended', () => {
  const season = loadSeason(2026);
  const c = changesSince(season, '2026-03-15T12:00:00Z', BRACKETS);
  assert.ok(c);
  assert.ok(c.mushers.some((m) => m.text === 'Ryan’s Jessie Holmes finished 1st.'), c.mushers.map((m) => m.text).join(' | '));
  assert.ok(c.mushers.some((m) => /Mille Porsild scratched at Elim/.test(m.text)));
});
