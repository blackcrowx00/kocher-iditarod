// Season checks used by CI and (later) the admin pages. Pure.
// Returns { errors: string[], warnings: string[] }.

const HEX = /^#[0-9a-f]{6}$/i;
const STATUSES = new Set(['Racing', 'Finished', 'Scratched']);

export function validateSeason(season) {
  const errors = [];
  const warnings = [];
  const { config, roster, picks, standings } = season;
  const y = config?.year;

  // Config
  if (!Number.isInteger(y)) errors.push('config.year must be a whole number');
  const players = config?.players ?? [];
  if (players.length === 0) errors.push(`${y}: config has no players`);
  const playerIds = new Set();
  for (const p of players) {
    if (!p.id || !p.name) errors.push(`${y}: every player needs an id and a name`);
    if (playerIds.has(p.id)) errors.push(`${y}: player id "${p.id}" is used twice`);
    playerIds.add(p.id);
    if (!HEX.test(p.color ?? '')) errors.push(`${y}: player "${p.id}" needs a color like #38bdf8`);
  }
  const scoring = config?.scoring ?? {};
  if (!Number.isInteger(scoring.scratchPenaltyOverStarters)) {
    errors.push(`${y}: config.scoring.scratchPenaltyOverStarters must be a whole number`);
  }

  // Roster
  const mushers = roster?.mushers ?? [];
  const byId = new Map();
  for (const m of mushers) {
    if (!m.id || !m.name) errors.push(`${y}: every roster entry needs an id and a name`);
    if (byId.has(m.id)) errors.push(`${y}: roster id "${m.id}" is listed twice`);
    byId.set(m.id, m);
  }

  // Picks
  if (picks) {
    const draft = config.draft ?? {};
    const seen = new Map();
    const pickPlayers = new Set();
    const note = (list, msg) => list.push(`${y}: ${msg}`);
    const checkMusher = (player, id, what, mustBeRookie) => {
      const m = byId.get(id);
      if (!m) return note(errors, `${player}'s ${what} "${id}" is not on the roster`);
      if (mustBeRookie && !m.rookie) note(errors, `${player}'s ${what} ${m.name} is not a rookie`);
      if (m.class === 'expedition') {
        // A locked (finished) draft is history; an open one must be fixed.
        note(picks.locked ? warnings : errors, `${player}'s ${what} ${m.name} is not in the competitive race`);
      }
      if (draft.exclusive && seen.has(id)) {
        note(errors, `${m.name} was picked by both ${seen.get(id)} and ${player}`);
      }
      seen.set(id, player);
    };

    for (const p of picks.picks ?? []) {
      if (!playerIds.has(p.player)) note(errors, `picks list unknown player "${p.player}"`);
      if (pickPlayers.has(p.player)) note(errors, `player "${p.player}" has two pick entries`);
      pickPlayers.add(p.player);
      const main = p.main ?? [];
      if (main.length !== draft.mainPicks) {
        note(errors, `${p.player} has ${main.length} main picks; the draft has ${draft.mainPicks}`);
      }
      main.forEach((id, i) => checkMusher(p.player, id, `pick ${i + 1}`, false));
      if (draft.rookiePicks >= 1) checkMusher(p.player, p.rookiePrimary, 'primary rookie', true);
      if (draft.rookiePicks >= 2) checkMusher(p.player, p.rookieBackup, 'backup rookie', true);
      const g = p.finishGuess;
      if (!g || !Number.isInteger(g.days) || g.days < 0 || !Number.isInteger(g.hours) || g.hours < 0 || g.hours > 23) {
        note(errors, `${p.player}'s finish-time guess needs whole days and hours from 0 to 23`);
      }
    }
    if (picks.locked) {
      for (const id of playerIds) if (!pickPlayers.has(id)) note(errors, `player "${id}" has no picks`);
    }
  }

  // Standings
  if (standings) {
    const positions = new Set();
    for (const s of standings) {
      if (!byId.has(s.id)) errors.push(`${y}: standings list "${s.id}", who is not on the roster`);
      if (!STATUSES.has(s.status)) errors.push(`${y}: standings status "${s.status}" for "${s.id}" is not valid`);
      if (s.status === 'Scratched') continue;
      if (!Number.isInteger(s.pos) || s.pos < 1) errors.push(`${y}: "${s.id}" needs a position`);
      else if (positions.has(s.pos)) errors.push(`${y}: position ${s.pos} appears twice in standings`);
      positions.add(s.pos);
    }
  }

  return { errors, warnings };
}
