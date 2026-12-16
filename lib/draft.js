// Draft Room logic. Pure: every function takes the current picks.json (and
// config/roster) and returns a new one. Randomness and timestamps are passed
// in explicitly, so draws can be tested and replayed.
//
// picks.draftLog (written by the Draft Room):
//   draws:  [{ at, rounds: [[{ player, roll }], ...], order: [ids] }]  every draw; the last one counts
//   order:  [ids]                                                    the draft order (from the last draw)
//   picks:  [{ n, round, player, slot, musher, at }]                 in pick order
//   undone: [{ ...pick, undoneAt }]                                  picks taken back, kept for the record
//   finishedAt                                                       when the last pick was made
import { slotsFor } from './admin.js';

// What each kind of round is for, shown on the Draft Room screen.
export const ROUND_KINDS = Object.freeze({
  main: { title: 'Top mushers', short: 'Top musher', pool: 'Veterans only. They count for Total Score and Best Musher.' },
  rookie: { title: 'Rookies', short: 'Rookie', pool: 'Rookies only. Your primary counts for the Rookie bracket; the backup steps in if the primary scratches.' },
  redLantern: { title: 'Red Lantern', short: 'Red Lantern', pool: 'Anyone left, rookies too. Whoever’s pick finishes furthest back wins.' },
});
export const kindOf = (slot) => (slot.startsWith('main') ? 'main' : slot === 'redLantern' ? 'redLantern' : 'rookie');

const clone = (o) => JSON.parse(JSON.stringify(o));
export const ROLL_MAX = 100;

// Draft settings with defaults. Rules marked (assumed) in docs/RULES.md:
//   rerollTies (assumed): tied rolls are rolled again among the tied players.
export function draftSettings(config) {
  const d = config.draft ?? {};
  return {
    mainPicks: d.mainPicks ?? 3,
    rookiePicks: d.rookiePicks ?? 2,
    redLanternPicks: d.redLanternPicks ?? 0,
    exclusive: d.exclusive !== false,
    snake: d.snake !== false,
    rerollTies: d.rerollTies !== false,
  };
}

// Roll for the order: highest roll picks first. roll() returns 1..ROLL_MAX.
// Players who tie are rolled again among themselves (assumed), and every
// round of rolling is kept so the reveal can show it.
export function drawOrder(playerIds, roll, { rerollTies = true } = {}) {
  if (!playerIds.length) throw new Error('There are no players to draw for.');
  const rounds = [];
  const rollFor = (ids) => {
    const r = ids.map((player) => ({ player, roll: roll() }));
    for (const x of r) if (!Number.isInteger(x.roll) || x.roll < 1) throw new Error('A roll must be a whole number of 1 or more.');
    rounds.push(r);
    return r;
  };
  // Sort a group by roll, highest first; ties stay grouped and are re-rolled.
  const rank = (ids, depth = 0) => {
    if (ids.length === 1) return ids;
    if (depth > 50) throw new Error('Too many tied rolls in a row.');
    const rolled = [...rollFor(ids)].sort((a, b) => b.roll - a.roll);
    const out = [];
    for (let i = 0; i < rolled.length;) {
      let j = i;
      while (j < rolled.length && rolled[j].roll === rolled[i].roll) j += 1;
      const group = rolled.slice(i, j).map((x) => x.player);
      out.push(...(group.length > 1 && rerollTies ? rank(group, depth + 1) : group));
      i = j;
    }
    return out;
  };
  const order = rank([...playerIds]);
  return { rounds, order };
}

// Every turn of the draft in order. Rounds: the main rounds (veterans), then
// the rookie rounds (primary, then backup), then the Red Lantern round. With a
// snake, the order reverses each round and keeps snaking from the one draw (assumed).
export function draftTurns(config, order) {
  const s = draftSettings(config);
  const slots = slotsFor(s.mainPicks, s.rookiePicks, s.redLanternPicks);
  const turns = [];
  slots.forEach((slot, r) => {
    const roundOrder = s.snake && r % 2 === 1 ? [...order].reverse() : order;
    for (const player of roundOrder) {
      const kind = kindOf(slot);
      turns.push({ n: turns.length + 1, round: r + 1, player, slot, kind, rookie: kind === 'rookie' });
    }
  });
  return turns;
}

// Every musher already picked, with who has them (from the picks themselves,
// so a fix made in Organizer tools counts too).
export function takenMushers(picks) {
  const taken = new Map();
  for (const p of picks?.picks ?? []) {
    for (const id of [...(p.main ?? []), p.rookiePrimary, p.rookieBackup, p.redLantern]) if (id) taken.set(id, p.player);
  }
  return taken;
}

// Why a musher can't be picked on this turn, or null if they can.
export function whyNotEligible(musher, turn, picks, config) {
  if (!musher) return 'not on the musher list';
  if (musher.class === 'expedition') return 'Expedition Class';
  if (musher.withdrawn) return 'withdrew';
  const holder = takenMushers(picks).get(musher.id);
  if (holder && draftSettings(config).exclusive) return 'already picked';
  if (turn?.kind === 'rookie' && !musher.rookie) return 'not a rookie';
  if (turn?.kind === 'main' && musher.rookie) return 'a rookie (rookies go in the rookie rounds)';
  return null;
}

// Where the draft stands.
export function draftStatus(picks, config, roster) {
  const log = picks?.draftLog ?? null;
  const order = log?.order ?? null;
  const turns = order ? draftTurns(config, order) : [];
  const made = log?.picks ?? [];
  const next = order ? turns[made.length] ?? null : null;
  const players = config.players.map((p) => p.id);
  const guesses = Object.fromEntries(players.map((id) => [id, (picks?.picks ?? []).find((p) => p.player === id)?.finishGuess ?? null]));
  const stage = !order ? 'draw'
    : next ? 'picking'
    : picks?.locked ? 'locked'
    : 'guesses';
  const available = next
    ? roster.mushers.filter((m) => !whyNotEligible(m, next, picks, config))
    : [];
  return {
    stage, order, turns, made, next, available, guesses,
    lastDraw: log?.draws?.at(-1) ?? null,
    rounds: turns.length && order ? turns.length / order.length : 0,
    guessesDone: players.every((id) => guesses[id]),
  };
}

function setSlot(entry, slot, id) {
  if (slot.startsWith('main')) {
    const i = Number(slot.slice(4)) - 1;
    entry.main ??= [];
    if (id) entry.main[i] = id;
    else entry.main.splice(i, 1);
  } else if (id) entry[slot] = id;
  else delete entry[slot];
}

// Start the draft with a fresh draw (or redo the draw before the first pick).
export function startDraft(picks, config, roll, { at }) {
  const out = clone(picks ?? { locked: false, picks: [] });
  if (out.locked) throw new Error('The draft is locked.');
  if (out.draftLog?.picks?.length) throw new Error('Picks have been made, so the order can’t be drawn again. Undo them first.');
  if ((out.picks ?? []).some((p) => (p.main?.length || p.rookiePrimary || p.rookieBackup || p.redLantern))) {
    throw new Error('Some picks were already entered in Organizer tools. Clear them before drawing the order.');
  }
  const s = draftSettings(config);
  const ids = config.players.map((p) => p.id);
  const draw = drawOrder(ids, roll, { rerollTies: s.rerollTies });
  out.draftLog = {
    draws: [...(out.draftLog?.draws ?? []), { at, rounds: draw.rounds, order: draw.order }],
    order: draw.order,
    picks: [],
    ...(out.draftLog?.undone?.length ? { undone: out.draftLog.undone } : {}),
  };
  return out;
}

// The player on the clock picks a musher.
export function makePick(picks, config, roster, musherId, { at }) {
  const status = draftStatus(picks, config, roster);
  if (status.stage === 'draw') throw new Error('Draw the order first.');
  if (!status.next) throw new Error('Every pick has been made.');
  if (picks.locked) throw new Error('The draft is locked.');
  const musher = roster.mushers.find((m) => m.id === musherId);
  const why = whyNotEligible(musher, status.next, picks, config);
  if (why) throw new Error(`${musher?.name ?? musherId} can’t be picked: ${why}.`);
  const out = clone(picks);
  const t = status.next;
  let entry = out.picks.find((p) => p.player === t.player);
  if (!entry) { entry = { player: t.player, main: [] }; out.picks.push(entry); }
  setSlot(entry, t.slot, musherId);
  out.draftLog.picks.push({ n: t.n, round: t.round, player: t.player, slot: t.slot, musher: musherId, at });
  if (t.n === status.turns.length) out.draftLog.finishedAt = at;
  return out;
}

// Take back the last pick. It stays in the log under "undone".
export function undoLastPick(picks, { at }) {
  if (picks?.locked) throw new Error('The draft is locked. Unlock it first.');
  const last = picks?.draftLog?.picks?.at(-1);
  if (!last) throw new Error('There’s no pick to undo.');
  const out = clone(picks);
  out.draftLog.picks.pop();
  delete out.draftLog.finishedAt;
  const entry = out.picks.find((p) => p.player === last.player);
  if (entry && readSlot(entry, last.slot) === last.musher) setSlot(entry, last.slot, null);
  out.draftLog.undone = [...(out.draftLog.undone ?? []), { ...last, undoneAt: at }];
  return out;
}

function readSlot(entry, slot) {
  return slot.startsWith('main') ? entry.main?.[Number(slot.slice(4)) - 1] ?? null : entry[slot] ?? null;
}

// A player's finish-time guess: whole days, and hours from 0 to 23.
export function setFinishGuess(picks, player, guess) {
  if (picks?.locked) throw new Error('The draft is locked.');
  const { days, hours } = guess ?? {};
  if (!Number.isInteger(days) || days < 0 || days > 30) throw new Error('Days must be a whole number from 0 to 30.');
  if (!Number.isInteger(hours) || hours < 0 || hours > 23) throw new Error('Hours must be a whole number from 0 to 23.');
  const out = clone(picks);
  let entry = out.picks.find((p) => p.player === player);
  if (!entry) { entry = { player, main: [] }; out.picks.push(entry); }
  entry.finishGuess = { days, hours };
  return out;
}

// Earlier finishes for draft-night scouting: { musherKey -> [{ year, pos, status }] }.
// seasons: [{ year, roster, standings }]. Mushers are matched by Iditarod's musher
// number when both seasons have it, otherwise by our id.
export function pastResults(seasons) {
  const out = new Map();
  for (const s of seasons) {
    const byId = new Map((s.roster?.mushers ?? []).map((m) => [m.id, m]));
    for (const row of s.standings ?? []) {
      const m = byId.get(row.id);
      if (!m || m.class === 'expedition') continue;
      const keys = [`id:${row.id}`, ...(m.iditarodId ? [`n:${m.iditarodId}`] : [])];
      const result = { year: s.year, pos: row.pos ?? null, status: row.status };
      for (const k of keys) {
        if (!out.has(k)) out.set(k, []);
        out.get(k).push(result);
      }
    }
  }
  for (const list of out.values()) list.sort((a, b) => b.year - a.year);
  return out;
}

export function pastFor(results, musher) {
  return (musher.iditarodId && results.get(`n:${musher.iditarodId}`)) || results.get(`id:${musher.id}`) || [];
}

// Clear the whole draft (e.g. after a mock draft): every pick, guess and the
// order. Only while unlocked. The old picks stay in the repository's history.
export function resetDraft(picks, { at }) {
  if (picks?.locked) throw new Error('The draft is locked. Unlock it in Organizer tools first.');
  const made = picks?.draftLog?.picks?.length ?? 0;
  return { locked: false, picks: [], resets: [...(picks?.resets ?? []), { at, picksCleared: made }] };
}
