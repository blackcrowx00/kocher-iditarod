// Race history: every distinct set of standings during the race, so the
// site can replay the race and chart scores over time. Pure.
//
// seasons/<year>/history.json (appended by the scraper when standings change):
//   { mushers: [id, ...], checkpoints: [name, ...],
//     frames: [{ at, r: [[pos, status, cp], ...] }] }
// r[i] is mushers[i]'s result: pos (or null), status 'F' | 'R' | 'S', and an
// index into checkpoints (or -1). A frame shorter than mushers, or a null
// entry, means that musher wasn't in the standings yet.
// Positions and statuses are as scraped; hand fixes (overrides.json) are
// applied when a frame is shown, like the live standings.
import { applyOverrides } from './season.js';
import { scoreSeason } from './scoring.js';

const CODE = { Finished: 'F', Racing: 'R', Scratched: 'S' };
const STATUS_OF = { F: 'Finished', R: 'Racing', S: 'Scratched' };

export const emptyHistory = () => ({ mushers: [], checkpoints: [], frames: [] });

// Standings entries -> one frame (adding new mushers and checkpoints to the lists).
function encode(history, at, standings) {
  const h = { mushers: [...history.mushers], checkpoints: [...history.checkpoints], frames: history.frames };
  const r = [];
  for (const s of standings) {
    if (!CODE[s.status]) continue;
    let i = h.mushers.indexOf(s.id);
    if (i < 0) { i = h.mushers.length; h.mushers.push(s.id); }
    let c = -1;
    if (s.checkpoint) {
      c = h.checkpoints.indexOf(s.checkpoint);
      if (c < 0) { c = h.checkpoints.length; h.checkpoints.push(s.checkpoint); }
    }
    r[i] = [s.pos ?? null, CODE[s.status], c];
  }
  for (let i = 0; i < r.length; i += 1) if (r[i] === undefined) r[i] = null;
  return { h, frame: { at, r } };
}

const sameRows = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

// Add the standings (standings.json's shape) as a new frame, unless they're
// the same as the last frame. Returns the new history, or the same object
// when nothing changed.
export function appendHistory(history, standingsFile) {
  const base = history ?? emptyHistory();
  if (!standingsFile?.standings?.length) return base;
  const { h, frame } = encode(base, standingsFile.updated, standingsFile.standings);
  const last = base.frames.at(-1);
  if (last && sameRows(last.r, frame.r)) return base;
  if (last && frame.at && last.at && frame.at < last.at) throw new Error(`History frame at ${frame.at} is older than the last one (${last.at}).`);
  return { ...h, frames: [...base.frames, frame] };
}

// One frame back to standings entries ({ id, pos, status, checkpoint }).
export function frameStandings(history, i) {
  const f = history.frames[i];
  if (!f) return null;
  const out = [];
  f.r.forEach((row, m) => {
    if (!row) return;
    const [pos, code, c] = row;
    out.push({ id: history.mushers[m], pos, status: STATUS_OF[code], checkpoint: c >= 0 ? history.checkpoints[c] : null });
  });
  return out;
}

// The season as it stood at frame i (overrides applied, not frozen).
export function seasonAtFrame(season, history, i, overrides = null) {
  return { ...season, frozen: false, standings: applyOverrides(frameStandings(history, i), overrides) };
}

// Every bracket's score and rank per player at every frame, for charts.
// Returns { at: [iso...], brackets: { total: { [player]: [{ score, rank }...] }, ... } }.
export function scoreHistory(season, history, overrides = null) {
  const out = { at: history.frames.map((f) => f.at), brackets: {} };
  history.frames.forEach((_, i) => {
    const scores = scoreSeason(seasonAtFrame(season, history, i, overrides));
    for (const [key, rows] of Object.entries(scores)) {
      if (!Array.isArray(rows)) continue;
      out.brackets[key] ??= {};
      for (const row of rows) {
        (out.brackets[key][row.player] ??= history.frames.map(() => null))[i] = { score: row.score ?? null, rank: row.rank ?? null };
      }
    }
  });
  return out;
}

// Problems with a history file (for CI): mushers not on the roster, frames
// out of order, bad rows.
export function checkHistory(history, roster) {
  const errors = [];
  const ids = new Set(roster.mushers.map((m) => m.id));
  for (const id of history.mushers) if (!ids.has(id)) errors.push(`history: "${id}" is not on the roster`);
  let prev = null;
  history.frames.forEach((f, i) => {
    if (prev && f.at && f.at < prev) errors.push(`history: frame ${i} is older than the one before`);
    prev = f.at ?? prev;
    if (f.r.length > history.mushers.length) errors.push(`history: frame ${i} has more rows than mushers`);
    for (const row of f.r) {
      if (row === null) continue;
      if (!Array.isArray(row) || row.length !== 3 || !STATUS_OF[row[1]] || row[2] >= history.checkpoints.length) {
        errors.push(`history: frame ${i} has a bad row ${JSON.stringify(row)}`);
        break;
      }
    }
  });
  return errors;
}
