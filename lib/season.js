// Assemble a season from its files, and work out where it stands. Pure.
// Used by both the browser (app/data.js) and Node (scripts/load-seasons.js).
import { scoreSeason } from './scoring.js';

export const PHASE = Object.freeze({
  PREDRAFT: 'predraft', // no picks yet
  DRAFTING: 'drafting', // picks started, not locked
  PRERACE: 'prerace',   // picks locked, no standings yet
  LIVE: 'live',         // standings coming in
  FINAL: 'final',       // frozen
});

// files: { config, roster, picks?, final?, live? } as parsed JSON (missing = null).
// final.json wins over standings.json once a season is frozen.
export function assembleSeason({ config, roster, picks = null, final = null, live = null }) {
  const source = final ?? live;
  return {
    config,
    roster,
    picks,
    standings: source?.standings ?? null,
    winnerElapsedSeconds: source?.winnerElapsedSeconds ?? null,
    frozen: !!final,
    updated: final?.frozenAt ?? live?.updated ?? null,
  };
}

export function seasonPhase(season) {
  if (season.frozen) return PHASE.FINAL;
  if (season.standings && season.standings.length > 0) return PHASE.LIVE;
  if (season.picks?.locked) return PHASE.PRERACE;
  if (season.picks?.picks?.length) return PHASE.DRAFTING;
  return PHASE.PREDRAFT;
}

// Winners of each bracket as player ids (more than one on a tie).
// Empty until the bracket can be decided: all brackets need a frozen season,
// and Finish Time also needs the winner's time.
export function seasonWinners(season) {
  const empty = { total: [], best: [], rookie: [], finishTime: [] };
  if (!season.frozen) return empty;
  const scores = scoreSeason(season);
  const top = (rows) => rows.filter((r) => r.rank === 1).map((r) => r.player);
  return {
    total: top(scores.total),
    best: top(scores.best),
    rookie: top(scores.rookie),
    finishTime: top(scores.finishTime),
  };
}

// Who picked each musher, and in which slot. Map of musher id -> [{ player, slot }].
// slot: 'main' | 'rookiePrimary' | 'rookieBackup'
export function pickedBy(season) {
  const map = new Map();
  const add = (id, player, slot) => {
    if (!id) return;
    if (!map.has(id)) map.set(id, []);
    map.get(id).push({ player, slot });
  };
  for (const p of season.picks?.picks ?? []) {
    for (const id of p.main ?? []) add(id, p.player, 'main');
    add(p.rookiePrimary, p.player, 'rookiePrimary');
    add(p.rookieBackup, p.player, 'rookieBackup');
  }
  return map;
}
