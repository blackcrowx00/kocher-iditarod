// Pure edits behind the admin page. Each takes current file contents (plain
// objects) and returns new ones; nothing here talks to GitHub or the page.
// Timestamps ("at") are always passed in.
import { musherId, parseListedName } from './matching.js';
import { applyOverrides } from './season.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

export const toJson = (o) => JSON.stringify(o, null, 2) + '\n';

export function seasonPaths(year) {
  const dir = `seasons/${year}/`;
  return {
    index: 'seasons/index.json',
    config: `${dir}config.json`,
    roster: `${dir}roster.json`,
    picks: `${dir}picks.json`,
    standings: `${dir}standings.json`,
    overrides: `${dir}overrides.json`,
    final: `${dir}final.json`,
  };
}

// Pick slots for a draft, in draft order: main1..mainN (N from config.draft.mainPicks),
// then the rookie pair, then the Red Lantern pick.
export function slotsFor(mainPicks = 3, rookiePicks = 2, redLanternPicks = 0) {
  const main = Array.from({ length: mainPicks }, (_, i) => `main${i + 1}`);
  return [...main, ...['rookiePrimary', 'rookieBackup'].slice(0, rookiePicks), ...(redLanternPicks >= 1 ? ['redLantern'] : [])];
}

// Every slot a season's config has.
export const configSlots = (config) => slotsFor(config.draft?.mainPicks ?? 3, config.draft?.rookiePicks ?? 2, config.draft?.redLanternPicks ?? 0);

export function slotLabel(slot) {
  if (slot.startsWith('main')) return `Pick ${slot.slice(4)}`;
  return { rookiePrimary: 'Primary rookie', rookieBackup: 'Backup rookie', redLantern: 'Red Lantern' }[slot] ?? slot;
}

function readSlot(pick, slot) {
  if (!pick) return null;
  if (slot.startsWith('main')) return pick.main?.[Number(slot.slice(4)) - 1] ?? null;
  return pick[slot] ?? null;
}

// ---- Seasons -----------------------------------------------------------------

// New season copied from a template season's config (players, draft and
// scoring settings). The roster starts empty; the starters count is not copied.
export function newSeason(index, template, year, { makeCurrent = true } = {}) {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new Error('Enter a four-digit year.');
  if (index.seasons.includes(year)) throw new Error(`The ${year} season already exists.`);
  const scoring = clone(template.scoring);
  delete scoring.starters;
  const config = {
    year,
    title: `Iditarod ${year}`,
    status: 'upcoming',
    players: clone(template.players),
    draft: clone(template.draft),
    scoring,
    notes: [],
  };
  return {
    index: { current: makeCurrent ? year : index.current, seasons: [...index.seasons, year].sort((a, b) => a - b) },
    config,
    roster: { source: 'Admin page', mushers: [] },
  };
}

// Race dates drive the scraper: before `start` it checks the musher list
// daily; from `start` through `end` it checks the standings. UTC dates.
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export function setRaceDates(config, race) {
  const out = clone(config);
  if (!race) { delete out.race; return out; }
  if (!DATE.test(race.start ?? '') || !DATE.test(race.end ?? '')) throw new Error('Enter both dates.');
  if (race.end < race.start) throw new Error('The last day must be on or after the start.');
  if (Number(race.start.slice(0, 4)) !== config.year) throw new Error(`The ${config.year} race has to start in ${config.year}.`);
  out.race = { start: race.start, end: race.end };
  return out;
}

export function setCurrentSeason(index, year) {
  if (!index.seasons.includes(year)) throw new Error(`There is no ${year} season.`);
  return { ...index, current: year };
}

// ---- Roster ------------------------------------------------------------------

// One musher per line. "(r)" at the end marks a rookie.
export function addMushers(roster, text) {
  const next = clone(roster);
  const have = new Set(next.mushers.map((m) => m.id));
  const added = [];
  const skipped = [];
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    const { name, rookie } = parseListedName(line);
    const id = musherId(name);
    if (!id) continue;
    if (have.has(id)) { skipped.push(name); continue; }
    have.add(id);
    next.mushers.push({ id, name, rookie });
    added.push(name);
  }
  return { roster: next, added, skipped };
}

// patch: { name?, rookie?, withdrawn?, expedition? }. The id never changes,
// so picks keep pointing at the same musher after a spelling fix.
export function updateMusher(roster, id, patch) {
  const next = clone(roster);
  const m = next.mushers.find((x) => x.id === id);
  if (!m) throw new Error(`No musher "${id}" on the roster.`);
  if (patch.name != null) {
    const name = String(patch.name).trim();
    if (!name) throw new Error('A musher needs a name.');
    m.name = name;
  }
  if (patch.rookie != null) m.rookie = !!patch.rookie;
  if (patch.withdrawn != null) {
    if (patch.withdrawn) m.withdrawn = true; else delete m.withdrawn;
  }
  if (patch.expedition != null) {
    if (patch.expedition) m.class = 'expedition'; else delete m.class;
  }
  return next;
}

export function pickHolders(picks, id) {
  const out = [];
  for (const p of picks?.picks ?? []) {
    for (const slot of slotsFor(p.main?.length ?? 0, 2, 1)) if (readSlot(p, slot) === id) out.push({ player: p.player, slot });
  }
  return out;
}

export function removeMusher(roster, picks, id) {
  if (pickHolders(picks, id).length) throw new Error('Someone picked this musher. Replace the pick first.');
  const next = clone(roster);
  next.mushers = next.mushers.filter((m) => m.id !== id);
  return next;
}

// ---- Players -----------------------------------------------------------------

const HEX = /^#[0-9a-f]{6}$/i;

// players: [{ id?, name, color }]. New rows get an id from their name; existing
// ids never change (picks point at them). A player with picks can't be removed.
export function setPlayers(config, picks, players) {
  const ids = new Set();
  const next = players.map((p) => {
    const name = String(p.name ?? '').trim();
    if (!name) throw new Error('Every player needs a name.');
    if (!HEX.test(p.color ?? '')) throw new Error(`Pick a color for ${name}.`);
    const id = p.id || musherId(name);
    if (!id) throw new Error(`"${name}" needs at least one letter or number.`);
    if (ids.has(id)) throw new Error(`Two players would share the id "${id}". Use different names.`);
    ids.add(id);
    return { id, name, color: p.color.toLowerCase() };
  });
  for (const p of picks?.picks ?? []) {
    if (!ids.has(p.player)) {
      const old = config.players.find((x) => x.id === p.player);
      throw new Error(`${old?.name ?? p.player} has picks, so they can't be removed.`);
    }
  }
  if (next.length === 0) throw new Error('A season needs at least one player.');
  return { ...clone(config), players: next };
}

// ---- Picks -------------------------------------------------------------------

export function emptyPicks() {
  return { locked: false, picks: [] };
}

// Set one player's picks. next: { main: [id|null, ...], rookiePrimary, rookieBackup, redLantern, finishGuess|null }.
// Every changed slot is logged in `changes`. In a locked draft a reason is required.
// Replacing a musher who withdrew before the start is also logged in `replacements`.
export function setPlayerPicks(picks, roster, player, next, { reason = '', at }) {
  const out = clone(picks ?? emptyPicks());
  out.changes ??= [];
  const why = String(reason).trim();
  let entry = out.picks.find((p) => p.player === player);
  const before = entry ? clone(entry) : null;
  if (!entry) { entry = { player, main: [] }; out.picks.push(entry); }

  const after = {
    player,
    main: (next.main ?? []).filter(Boolean),
    rookiePrimary: next.rookiePrimary || null,
    rookieBackup: next.rookieBackup || null,
    redLantern: next.redLantern || null,
    finishGuess: next.finishGuess ?? null,
  };
  const byId = new Map(roster.mushers.map((m) => [m.id, m]));
  const changed = [];
  const mainCount = Math.max(before?.main?.length ?? 0, next.main?.length ?? 0);
  for (const slot of slotsFor(mainCount, 2, 1)) {
    const from = readSlot(before, slot);
    const to = slot.startsWith('main') ? (next.main ?? [])[Number(slot.slice(4)) - 1] || null : after[slot];
    if (from !== to) changed.push({ slot, from, to });
  }
  const guessChanged = JSON.stringify(before?.finishGuess ?? null) !== JSON.stringify(after.finishGuess);
  if (!changed.length && !guessChanged) return { picks: picks ?? emptyPicks(), changed: [] };
  if (out.locked && !why) throw new Error('The draft is locked, so say why you are changing it.');

  Object.assign(entry, after);
  if (!entry.rookiePrimary) delete entry.rookiePrimary;
  if (!entry.rookieBackup) delete entry.rookieBackup;
  if (!entry.redLantern) delete entry.redLantern;
  if (!entry.finishGuess) delete entry.finishGuess;

  for (const c of changed) {
    out.changes.push({ at, player, slot: c.slot, from: c.from, to: c.to, ...(why ? { reason: why } : {}) });
    if (c.from && c.to && byId.get(c.from)?.withdrawn) {
      out.replacements ??= [];
      out.replacements.push({ player, slot: c.slot, from: c.from, to: c.to, reason: why || 'Withdrew before the start' });
    }
  }
  if (guessChanged) {
    out.changes.push({ at, player, slot: 'finishGuess', from: before?.finishGuess ?? null, to: after.finishGuess, ...(why ? { reason: why } : {}) });
  }
  if (!out.changes.length) delete out.changes;
  return { picks: out, changed };
}

export function setLocked(picks, locked) {
  return { ...clone(picks ?? emptyPicks()), locked: !!locked };
}

// ---- Results -----------------------------------------------------------------

// Hand-entered fixes live in overrides.json. The scraper never writes that file,
// so a fix survives the next scrape.
export function setWinnerTime(overrides, seconds, { at, reason = '' } = {}) {
  const out = clone(overrides ?? { mushers: {} });
  if (seconds == null) delete out.winnerElapsedSeconds;
  else {
    if (!Number.isInteger(seconds) || seconds <= 0) throw new Error("Enter the winner's time.");
    out.winnerElapsedSeconds = seconds;
  }
  return logOverride(out, at, seconds == null ? "Cleared the winner's time" : "Set the winner's time", reason);
}

const STATUSES = ['Racing', 'Finished', 'Scratched'];

// fix: { status, pos?, checkpoint? } or null to remove the override.
export function setMusherOverride(overrides, roster, id, fix, { at, reason = '' } = {}) {
  if (!roster.mushers.some((m) => m.id === id)) throw new Error('Pick a musher from the roster.');
  const out = clone(overrides ?? { mushers: {} });
  out.mushers ??= {};
  if (fix == null) {
    delete out.mushers[id];
    return logOverride(out, at, `Removed the fix for ${id}`, reason);
  }
  if (!STATUSES.includes(fix.status)) throw new Error('Pick a status.');
  const entry = { status: fix.status };
  if (fix.status === 'Scratched') entry.pos = null;
  else {
    if (!Number.isInteger(fix.pos) || fix.pos < 1) throw new Error('Enter a position of 1 or more.');
    entry.pos = fix.pos;
  }
  if (fix.checkpoint) entry.checkpoint = String(fix.checkpoint).trim();
  out.mushers[id] = entry;
  return logOverride(out, at, `Set ${id} to ${fix.status}${entry.pos ? ` #${entry.pos}` : ''}`, reason);
}

function logOverride(out, at, what, reason) {
  out.log ??= [];
  out.log.push({ at, what, ...(String(reason).trim() ? { reason: String(reason).trim() } : {}) });
  return out;
}

// ---- Freezing ----------------------------------------------------------------

// Final results from the live standings plus any fixes. Every competitive
// starter is listed: one missing from the standings is written as Scratched.
export function freezeSeason({ roster, standings, overrides }, { at, source = null }) {
  const live = applyOverrides(standings?.standings ?? [], overrides);
  if (!live.length) throw new Error('There are no standings to freeze yet.');
  const have = new Set(live.map((s) => s.id));
  const vanished = roster.mushers
    .filter((m) => m.class !== 'expedition' && !m.withdrawn && !have.has(m.id))
    .map((m) => ({ id: m.id, pos: null, status: 'Scratched', checkpoint: null }));
  const winner = overrides?.winnerElapsedSeconds ?? standings?.winnerElapsedSeconds ?? null;
  return {
    frozenAt: at,
    source: source ?? standings?.source ?? null,
    winnerElapsedSeconds: winner,
    standings: [...live.map((s) => ({ id: s.id, pos: s.pos ?? null, status: s.status, checkpoint: s.checkpoint ?? null })), ...vanished],
  };
}
