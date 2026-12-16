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
  if (config?.race != null) {
    const { start, end } = config.race;
    const date = /^\d{4}-\d{2}-\d{2}$/;
    if (!date.test(start ?? '') || !date.test(end ?? '')) errors.push(`${y}: config.race needs start and end dates like YYYY-MM-DD`);
    else if (end < start) errors.push(`${y}: config.race ends before it starts`);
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
    const checkMusher = (player, id, what, kind) => {
      const m = byId.get(id);
      if (!m) return note(errors, `${player}'s ${what} "${id}" is not on the roster`);
      if (kind === 'rookie' && !m.rookie) note(errors, `${player}'s ${what} ${m.name} is not a rookie`);
      // Rookies go in the rookie rounds. A locked draft from before this rule is history.
      if (kind === 'main' && m.rookie) note(picks.locked ? warnings : errors, `${player}'s ${what} ${m.name} is a rookie; main picks are veterans only`);
      if (m.class === 'expedition') {
        // Expedition Class can't be drafted. A locked draft from before this
        // rule is history, so there it's only a warning.
        note(picks.locked ? warnings : errors, `${player}'s ${what} ${m.name} is Expedition Class and can't be drafted`);
      }
      if (m.withdrawn) {
        note(errors, `${player}'s ${what} ${m.name} withdrew before the start and needs a replacement pick`);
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
      // A locked draft must be complete; an open one may be partly filled.
      const strict = !!picks.locked;
      const main = p.main ?? [];
      if (strict ? main.length !== draft.mainPicks : main.length > draft.mainPicks) {
        note(errors, `${p.player} has ${main.length} main picks; the draft has ${draft.mainPicks}`);
      }
      main.forEach((id, i) => checkMusher(p.player, id, `pick ${i + 1}`, 'main'));
      if (draft.rookiePicks >= 1 && (strict || p.rookiePrimary)) checkMusher(p.player, p.rookiePrimary, 'primary rookie', 'rookie');
      if (draft.rookiePicks >= 2 && (strict || p.rookieBackup)) checkMusher(p.player, p.rookieBackup, 'backup rookie', 'rookie');
      if ((draft.redLanternPicks ?? 0) >= 1 && (strict || p.redLantern)) checkMusher(p.player, p.redLantern, 'Red Lantern pick', 'any');
      else if (p.redLantern) note(errors, `${p.player} has a Red Lantern pick, but this season has no Red Lantern round`);
      const g = p.finishGuess;
      if ((strict || g) && (!g || !Number.isInteger(g.days) || g.days < 0 || !Number.isInteger(g.hours) || g.hours < 0 || g.hours > 23)) {
        note(errors, `${p.player}'s finish-time guess needs whole days and hours from 0 to 23`);
      }
    }
    if (picks.locked) {
      for (const id of playerIds) if (!pickPlayers.has(id)) note(errors, `player "${id}" has no picks`);
    }

    // Draft Room order: every player exactly once.
    const order = picks.draftLog?.order;
    if (order && (order.length !== playerIds.size || new Set(order).size !== order.length || order.some((id) => !playerIds.has(id)))) {
      note(errors, 'the draft order doesn’t list every player exactly once');
    }

    // Replacement log: each entry must describe the pick as it stands now.
    const current = new Map((picks.picks ?? []).map((p) => [p.player, p]));
    for (const r of picks.replacements ?? []) {
      const p = current.get(r.player);
      const slotValue = !p ? undefined
        : r.slot === 'rookiePrimary' || r.slot === 'rookieBackup' || r.slot === 'redLantern' ? p[r.slot]
        : /^main[1-9]$/.test(r.slot ?? '') ? p.main?.[Number(r.slot.slice(4)) - 1]
        : undefined;
      if (slotValue === undefined) { note(errors, `replacement for "${r.player}" names an unknown pick "${r.slot}"`); continue; }
      if (slotValue !== r.to) note(errors, `replacement says ${r.player}'s ${r.slot} is "${r.to}", but the pick is "${slotValue}"`);
      if (!byId.get(r.from)?.withdrawn) note(errors, `replacement for ${r.player}'s ${r.slot}: "${r.from}" is not marked as withdrawn`);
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
