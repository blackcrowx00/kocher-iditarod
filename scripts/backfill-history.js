// Rebuild a past season's history.json (the race replay) from the standings
// the old scraper saved during the race. Node-only; run once per old season:
//   node scripts/backfill-history.js --year <year> --snapshots <file.json>
// <file.json>: { snapshots: [{ updated, rows: [[pos, listedName, status, checkpoint]] }] }
// as in tests/fixtures/iditarod/. Each snapshot goes through the same checks
// as a live scrape (broken ones are skipped), with the old scraper's known
// mistakes repaired:
//   - a corrected position ("6 •") was read as the checkpoint;
//   - it never marked anyone Finished (a musher in Nome has finished);
//   - a lost checkpoint is filled in with where the musher was last seen.
// A musher who scratched before the first snapshot is shown scratched from
// the start, and the last frame is replaced by the frozen final standings
// (same time), so the replay ends exactly on the official result.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './load-seasons.js';
import { buildStandings } from '../lib/scrape.js';
import { parseListedName } from '../lib/matching.js';
import { appendHistory, checkHistory } from '../lib/history.js';
import { checkpointKey } from '../lib/route.js';

export function backfillHistory({ roster, final, snapshots, finish = 'Nome' }) {
  let r = roster;
  let previous = null;
  const accepted = [];
  for (const snap of snapshots) {
    if (!snap.updated) continue;
    const rows = snap.rows.map(([pos, listed, status, checkpoint]) => {
      const marked = /^(\d+)\s*•$/.exec(checkpoint);
      const cp = marked ? null : String(checkpoint ?? '').replace(/\s*•$/, '') || null;
      const done = status === 'Racing' && cp && checkpointKey(cp) === checkpointKey(finish);
      return { ...parseListedName(listed), pos: marked ? Number(marked[1]) : pos, status: done ? 'Finished' : status, checkpoint: cp, expedition: false };
    });
    const out = buildStandings({ roster: r, rows, previous, at: snap.updated });
    if (!out.ok || out.empty) continue;
    // Where the old scraper lost a checkpoint, the musher is still where they were last seen.
    const before = new Map((previous?.standings ?? []).map((x) => [x.id, x]));
    for (const e of out.standings.standings) {
      if (!e.checkpoint && before.get(e.id)?.checkpoint) e.checkpoint = before.get(e.id).checkpoint;
    }
    previous = out.standings;
    r = out.roster;
    accepted.push(out.standings);
  }
  if (!accepted.length) throw new Error('No usable snapshots.');
  const seen = new Set(accepted.flatMap((s) => s.standings.map((x) => x.id)));
  const early = (final?.standings ?? []).filter((x) => x.status === 'Scratched' && !seen.has(x.id));
  let history = null;
  const last = accepted.length - 1;
  accepted.forEach((s, i) => {
    const standings = i === last && final ? final.standings : [...s.standings, ...early];
    history = appendHistory(history, { updated: s.updated, standings: standings.map(({ vanished, ...x }) => x) });
  });
  return { history, frames: history.frames.length, used: accepted.length, of: snapshots.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
  const year = arg('--year');
  const file = arg('--snapshots');
  if (!year || !file) { console.error('Usage: node scripts/backfill-history.js --year <year> --snapshots <file.json>'); process.exit(2); }
  const dir = path.join(ROOT, 'seasons', year);
  const read = (n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
  const roster = read('roster.json');
  const out = backfillHistory({ roster, final: read('final.json'), snapshots: JSON.parse(fs.readFileSync(file, 'utf8')).snapshots });
  const errors = checkHistory(out.history, roster);
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  fs.writeFileSync(path.join(dir, 'history.json'), JSON.stringify(out.history) + '\n');
  console.log(`${year}: ${out.frames} frames from ${out.used} of ${out.of} snapshots.`);
}
