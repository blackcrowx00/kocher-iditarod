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

// Hand-entered fixes (overrides.json) laid over the scraped standings.
// overrides.mushers: { id: { status, pos, checkpoint } }
export function applyOverrides(standings, overrides) {
  const list = (standings ?? []).map((s) => ({ ...s }));
  for (const [id, fix] of Object.entries(overrides?.mushers ?? {})) {
    const i = list.findIndex((s) => s.id === id);
    if (i >= 0) list[i] = { ...list[i], ...fix, id };
    else list.push({ id, pos: null, status: 'Racing', checkpoint: null, ...fix });
  }
  return list;
}

// files: { config, roster, picks?, final?, live?, overrides?, route?, history? } as parsed JSON (missing = null).
// final.json wins over standings.json once a season is frozen; overrides apply on top of either.
// route: the season's route.json, or the usual route for the year (routeUsual: true) until
// iditarod.com posts the year's checkpoints. history: history.json (the race replay).
export function assembleSeason({ config, roster, picks = null, final = null, live = null, overrides = null, route = null, routeUsual = false, history = null }) {
  const source = final ?? live;
  return {
    config,
    roster,
    picks,
    standings: source ? applyOverrides(source.standings, overrides) : null,
    winnerElapsedSeconds: overrides?.winnerElapsedSeconds ?? source?.winnerElapsedSeconds ?? null,
    frozen: !!final,
    updated: final?.frozenAt ?? live?.updated ?? null,
    overrides,
    route,
    routeUsual: !!route && routeUsual,
    history,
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
  const empty = { total: [], best: [], rookie: [], redLantern: [], finishTime: [] };
  if (!season.frozen) return empty;
  const scores = scoreSeason(season);
  const top = (rows) => rows.filter((r) => r.rank === 1).map((r) => r.player);
  return {
    total: top(scores.total),
    best: top(scores.best),
    rookie: top(scores.rookie),
    redLantern: scores.redLantern ? top(scores.redLantern) : [],
    finishTime: top(scores.finishTime),
  };
}

// Who picked each musher, and in which slot. Map of musher id -> [{ player, slot }].
// slot: 'main' | 'rookiePrimary' | 'rookieBackup' | 'redLantern'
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
    add(p.redLantern, p.player, 'redLantern');
  }
  return map;
}
