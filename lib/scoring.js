// Scoring for every bracket. Pure: takes a season object, returns plain data.
//
// season = {
//   config:    seasons/<year>/config.json
//   roster:    seasons/<year>/roster.json
//   picks:     seasons/<year>/picks.json   (or null before the draft)
//   standings: the `standings` array from final.json or standings.json (or null before the race)
//   winnerElapsedSeconds: number | null
// }
// Rules: docs/RULES.md.

export const STATUS = Object.freeze({
  RACING: 'Racing',
  FINISHED: 'Finished',
  SCRATCHED: 'Scratched',
  NOT_STARTED: 'Not started',
});

export function rosterIndex(season) {
  return new Map(season.roster.mushers.map((m) => [m.id, m]));
}

function standingsIndex(season) {
  return new Map((season.standings ?? []).map((s) => [s.id, s]));
}

// Number of starters used for the scratch penalty. Config can set it
// explicitly; otherwise it is the roster minus Expedition Class mushers and
// anyone who withdrew before the start.
export function starterCount(season) {
  const fixed = season.config.scoring?.starters;
  if (Number.isInteger(fixed)) return fixed;
  return season.roster.mushers.filter((m) => m.class !== 'expedition' && !m.withdrawn).length;
}

export function scratchPenalty(season) {
  return starterCount(season) + season.config.scoring.scratchPenaltyOverStarters;
}

// One musher's current result and score.
export function musherResult(season, id, idx = {}) {
  const roster = idx.roster ?? rosterIndex(season);
  const standings = idx.standings ?? standingsIndex(season);
  const musher = roster.get(id);
  if (!musher) throw new Error(`Musher "${id}" is not on the ${season.config.year} roster`);
  const base = { id, name: musher.name, rookie: !!musher.rookie, expedition: musher.class === 'expedition' };

  if (!season.standings || season.standings.length === 0) {
    return { ...base, pos: null, status: STATUS.NOT_STARTED, checkpoint: null, score: null };
  }
  const entry = standings.get(id);
  if (!entry || entry.status === STATUS.SCRATCHED) {
    // On the roster but gone from the standings counts as scratched.
    return {
      ...base,
      pos: null,
      status: STATUS.SCRATCHED,
      checkpoint: entry?.checkpoint ?? null,
      score: scratchPenalty(season),
      vanished: !entry,
    };
  }
  return { ...base, pos: entry.pos, status: entry.status, checkpoint: entry.checkpoint ?? null, score: entry.pos };
}

// Sort rows by `score` (lowest first) and give each a rank. Rows with a null
// score go last with a null rank. With tiesShareRank, equal scores share the
// better rank (1, 2, 2, 4); otherwise ties keep player order (1, 2, 3, 4).
export function rankRows(rows, { tiesShareRank = true } = {}) {
  const scored = rows.filter((r) => r.score != null).sort((a, b) => a.score - b.score);
  const unscored = rows.filter((r) => r.score == null);
  scored.forEach((r, i) => {
    r.rank = tiesShareRank && i > 0 && scored[i - 1].score === r.score ? scored[i - 1].rank : i + 1;
  });
  unscored.forEach((r) => { r.rank = null; });
  return [...scored, ...unscored];
}

function playerRows(season, build) {
  const idx = { roster: rosterIndex(season), standings: standingsIndex(season) };
  const byPlayer = new Map((season.picks?.picks ?? []).map((p) => [p.player, p]));
  const rows = season.config.players.map((player) => {
    const pick = byPlayer.get(player.id);
    const row = { player: player.id, name: player.name, color: player.color };
    if (!pick) return { ...row, score: null, hasPicks: false };
    return { ...row, hasPicks: true, ...build(pick, (id) => musherResult(season, id, idx)) };
  });
  return rankRows(rows, { tiesShareRank: season.config.scoring.tiesShareRank !== false });
}

function sumOrNull(scores) {
  return scores.some((s) => s == null) ? null : scores.reduce((a, b) => a + b, 0);
}

// Bracket 1: golf. Sum of the main picks' positions; lowest wins.
export function scoreTotal(season) {
  return playerRows(season, (pick, result) => {
    const mushers = pick.main.map(result);
    const complete = mushers.length === season.config.draft.mainPicks;
    return { mushers, score: complete ? sumOrNull(mushers.map((m) => m.score)) : null };
  });
}

// Bracket 2: best single main pick; lowest wins.
export function scoreBestMusher(season) {
  return playerRows(season, (pick, result) => {
    const mushers = pick.main.map(result).sort((a, b) => (a.score ?? Infinity) - (b.score ?? Infinity));
    const best = mushers[0];
    return { best, others: mushers.slice(1), score: best?.score ?? null };
  });
}

// Bracket 3: primary rookie counts; the backup counts only if the primary scratched.
export function scoreRookie(season) {
  return playerRows(season, (pick, result) => {
    if (!pick.rookiePrimary) return { primary: null, backup: null, active: 'primary', score: null };
    const primary = result(pick.rookiePrimary);
    const backup = pick.rookieBackup ? result(pick.rookieBackup) : null;
    const useBackup = primary.status === STATUS.SCRATCHED && backup != null;
    const active = useBackup ? backup : primary;
    return { primary, backup, active: useBackup ? 'backup' : 'primary', score: active.score };
  });
}

// Bracket 4: Red Lantern, on when config.draft.redLanternPicks is 1. Whoever's
// pick is furthest back wins (the official Red Lantern, the last finisher,
// beats everyone). A scratched pick ranks below every musher still in the race.
export const hasRedLantern = (season) => (season.config.draft?.redLanternPicks ?? 0) >= 1;
const SCRATCHED_LAST = Number.MAX_SAFE_INTEGER;

export function scoreRedLantern(season) {
  return playerRows(season, (pick, result) => {
    if (!pick.redLantern) return { musher: null, score: null };
    const musher = result(pick.redLantern);
    // Ranking sorts the lowest score first, so further back = a lower score.
    const score = musher.status === STATUS.NOT_STARTED ? null
      : musher.status === STATUS.SCRATCHED ? SCRATCHED_LAST
      : -musher.pos;
    return { musher, score };
  });
}

export function guessSeconds(guess) {
  return ((guess.days ?? 0) * 24 + (guess.hours ?? 0)) * 3600;
}

// Bracket 5: closest guess to the winner's elapsed time, over or under.
export function scoreFinishTime(season) {
  const actual = season.winnerElapsedSeconds ?? null;
  return playerRows(season, (pick) => {
    if (!pick.finishGuess) return { guessSeconds: null, actualSeconds: actual, diffSeconds: null, over: null, score: null };
    const guess = guessSeconds(pick.finishGuess);
    const diff = actual == null ? null : Math.abs(guess - actual);
    const over = actual == null ? null : guess > actual;
    return { guessSeconds: guess, actualSeconds: actual, diffSeconds: diff, over, score: diff };
  });
}

export function scoreSeason(season) {
  return {
    total: scoreTotal(season),
    best: scoreBestMusher(season),
    rookie: scoreRookie(season),
    redLantern: hasRedLantern(season) ? scoreRedLantern(season) : null,
    finishTime: scoreFinishTime(season),
  };
}
