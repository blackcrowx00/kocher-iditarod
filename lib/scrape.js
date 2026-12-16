// Turning scraped rows into season files, and deciding whether a scrape is
// safe to save. Pure: rows and current files in, new files plus a verdict out.
// The rule behind all of it: a scrape may never make the data worse. When
// something looks wrong, the verdict is "rejected" and the old files stay.
import { musherId } from './matching.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

// A real name: letters, with spaces, hyphens, apostrophes, periods and commas
// and parentheses between ("Eddie Burke, Jr.", "Jody Potts-Joseph", "Josi (Thyr)
// Shelley"). Anything else means the
// page was read wrong.
const NAME = /^\p{L}[\p{L}\p{M}'’.,()\- ]*[\p{L}\p{M}.)]$/u;
export const looksLikeName = (name) => typeof name === 'string' && name.length >= 3 && name.length <= 60 && NAME.test(name) && /\s/.test(name);

// ---- When to scrape ------------------------------------------------------------

// config.race: { start: "YYYY-MM-DD", end: "YYYY-MM-DD" } (UTC dates; end is the
// last day standings are scraped). today: "YYYY-MM-DD".
// Before the race: keep the roster current. During the race: standings.
export function scrapePlan(config, { today, frozen = false }) {
  if (frozen) return { roster: false, standings: false, reason: 'The season is frozen.' };
  const race = config?.race;
  if (!race?.start || !race?.end) {
    return { roster: true, standings: false, reason: 'No race dates in the season settings yet, so only the musher list is checked.' };
  }
  if (today < race.start) return { roster: true, standings: false, reason: `The race starts ${race.start}; checking the musher list.` };
  if (today <= race.end) return { roster: false, standings: true, reason: `Race window ${race.start} to ${race.end}; checking standings.` };
  return { roster: false, standings: false, reason: `The race window ended ${race.end}. Freeze the season from the organizer tools.` };
}

// ---- Matching ------------------------------------------------------------------

function matcher(roster) {
  const byIditarod = new Map();
  const byId = new Map();
  for (const m of roster.mushers) {
    if (m.iditarodId) byIditarod.set(String(m.iditarodId), m);
    byId.set(m.id, m);
  }
  return (row) => (row.iditarodId && byIditarod.get(String(row.iditarodId))) || byId.get(musherId(row.name)) || null;
}

// A new roster entry. The id is the name's slug; if another musher already
// has it, Iditarod's number is added so ids stay unique.
function newEntry(roster, row, extra = {}) {
  let id = musherId(row.name);
  if (roster.mushers.some((m) => m.id === id)) id = `${id}-${row.iditarodId ?? roster.mushers.length + 1}`;
  const entry = { id, name: row.name, rookie: !!row.rookie };
  if (row.iditarodId) entry.iditarodId = String(row.iditarodId);
  if (row.bib) entry.bib = row.bib;
  Object.assign(entry, extra);
  roster.mushers.push(entry);
  return entry;
}

// ---- Musher list -> roster ----------------------------------------------------------

// list: { entrants, withdrawn } from the musher list page.
// Adds new entrants, links Iditarod's numbers, follows the official rookie
// status and bib, and marks withdrawals. Never renames or removes anyone:
// picks point at these entries, and an organizer may have fixed a spelling.
// Returns { ok, errors, warnings, changes, roster }.
export function mergeMusherList(roster, list) {
  const errors = [];
  const warnings = [];
  const changes = [];
  const all = [...list.entrants, ...list.withdrawn];
  const junk = all.filter((r) => !looksLikeName(r.name)).map((r) => r.name);
  if (junk.length) errors.push(`Names that don't look like names: ${junk.slice(0, 5).map((n) => JSON.stringify(n)).join(', ')}`);
  if (list.entrants.length === 0) errors.push('The musher list has no entrants.');
  const listedBefore = roster.mushers.filter((m) => m.iditarodId && !m.withdrawn && m.class !== 'expedition').length;
  if (listedBefore >= 6 && list.entrants.length < listedBefore / 2) {
    errors.push(`The musher list shrank from ${listedBefore} to ${list.entrants.length} entrants.`);
  }
  if (errors.length) return { ok: false, errors, warnings, changes, roster };

  const next = clone(roster);
  const find = matcher(next);
  const seen = new Set();
  const apply = (row, withdrawn) => {
    let m = find(row);
    if (!m) {
      m = newEntry(next, row, withdrawn ? { withdrawn: true } : {});
      changes.push(`Added ${m.name}${m.rookie ? ' (rookie)' : ''}${withdrawn ? ', listed as withdrawn' : ''}.`);
      seen.add(m.id);
      return;
    }
    if (seen.has(m.id)) { warnings.push(`${row.name} is listed twice.`); return; }
    seen.add(m.id);
    if (row.iditarodId && m.iditarodId !== String(row.iditarodId)) {
      if (m.iditarodId) warnings.push(`${m.name}'s Iditarod number changed from ${m.iditarodId} to ${row.iditarodId}.`);
      m.iditarodId = String(row.iditarodId);
      changes.push(`Linked ${m.name} to Iditarod musher #${row.iditarodId}.`);
    }
    if (!!m.rookie !== !!row.rookie) {
      m.rookie = !!row.rookie;
      changes.push(`${m.name} is now listed as a ${row.rookie ? 'rookie' : 'veteran'}.`);
    }
    if (row.bib && m.bib !== row.bib) {
      m.bib = row.bib;
      changes.push(`${m.name} drew bib ${row.bib}.`);
    }
    if (withdrawn && !m.withdrawn) {
      m.withdrawn = true;
      changes.push(`${m.name} withdrew.`);
    } else if (!withdrawn && m.withdrawn) {
      delete m.withdrawn;
      changes.push(`${m.name} is back on the entrant list (no longer withdrawn).`);
    }
  };
  for (const row of list.entrants) apply(row, false);
  for (const row of list.withdrawn) apply(row, true);
  for (const m of next.mushers) {
    if (!seen.has(m.id) && m.iditarodId && m.class !== 'expedition') warnings.push(`${m.name} is no longer on iditarod.com's musher list.`);
  }
  return { ok: true, errors, warnings, changes, roster: JSON.stringify(next) !== JSON.stringify(roster) ? next : roster };
}

// ---- Standings page -> standings ---------------------------------------------------

const ORDER = { Finished: 0, Racing: 1, Scratched: 2 };
const nameOf = (roster, id) => roster.mushers.find((m) => m.id === id)?.name ?? id;

// rows: from the standings page. previous: the current standings.json (or null).
// Returns { ok, errors, warnings, changes, empty, roster, standings }.
//   roster: updated when the page shows someone new or who's Expedition Class.
//   standings: { updated, asOf, source, winnerElapsedSeconds, standings: [...] }.
export function buildStandings({ roster, rows, previous = null, at, asOf = null, source = null }) {
  const errors = [];
  const warnings = [];
  const changes = [];
  const prevList = previous?.standings ?? [];

  if (!rows.length) {
    if (prevList.length) errors.push(`The standings page shows no mushers, but we already have ${prevList.length}.`);
    return { ok: !errors.length, empty: true, errors, warnings, changes, roster, standings: previous };
  }
  const junk = rows.filter((r) => !looksLikeName(r.name)).map((r) => r.name);
  if (junk.length) errors.push(`Names that don't look like names: ${junk.slice(0, 5).map((n) => JSON.stringify(n)).join(', ')}`);
  if (errors.length) return { ok: false, errors, warnings, changes, roster, standings: previous };

  const nextRoster = clone(roster);
  const find = matcher(nextRoster);
  const entries = [];
  const seenIds = new Map();
  let winner = null;
  for (const row of rows) {
    let m = find(row);
    if (!m) {
      m = newEntry(nextRoster, row, row.expedition ? { class: 'expedition' } : {});
      changes.push(`Added ${m.name} to the musher list (seen in the standings${row.expedition ? ', Expedition Class' : ''}).`);
    } else {
      if (row.iditarodId && !m.iditarodId) m.iditarodId = String(row.iditarodId);
      if (row.expedition && m.class !== 'expedition') {
        m.class = 'expedition';
        changes.push(`${m.name} is Expedition Class (from the standings page), so not in the race standings.`);
      } else if (!row.expedition && m.class === 'expedition') {
        delete m.class;
        changes.push(`${m.name} is racing in the main race, not Expedition Class.`);
      }
      if (!row.expedition && m.withdrawn) warnings.push(`${m.name} is marked as withdrawn but appears in the standings.`);
    }
    if (row.expedition) continue;
    if (seenIds.has(m.id)) { errors.push(`${m.name} appears twice in the standings.`); continue; }
    seenIds.set(m.id, row);
    const entry = { id: m.id, pos: row.status === 'Scratched' ? null : row.pos, status: row.status, checkpoint: row.checkpoint ?? null };
    if (row.bib) entry.bib = row.bib;
    if (row.status === 'Finished' && row.elapsedSeconds) entry.elapsedSeconds = row.elapsedSeconds;
    if (row.status !== 'Scratched' && entry.pos == null) errors.push(`${m.name} has no position.`);
    if (row.status === 'Finished' && row.pos === 1 && row.elapsedSeconds) winner = row.elapsedSeconds;
    entries.push(entry);
  }

  // Positions must be unique among mushers still in the race or finished.
  const byPos = new Map();
  for (const e of entries) {
    if (e.pos == null) continue;
    if (byPos.has(e.pos)) errors.push(`Position ${e.pos} is given to two mushers.`);
    byPos.set(e.pos, e.id);
  }

  // Compare with the last good standings.
  // Someone already counted as scratched because they vanished earlier is
  // carried forward quietly; only new disappearances count.
  const now = new Set(entries.map((e) => e.id));
  const carried = prevList.filter((p) => p.vanished && !now.has(p.id));
  const vanished = prevList.filter((p) => !p.vanished && !now.has(p.id));
  const onPageBefore = prevList.filter((p) => !p.vanished).length;
  const allowedDrop = Math.max(2, Math.ceil(onPageBefore * 0.1));
  if (vanished.length > allowedDrop) {
    errors.push(`${vanished.length} mushers disappeared from the standings at once (more than ${allowedDrop}); the page was probably read wrong.`);
  }
  for (const p of prevList) {
    const e = entries.find((x) => x.id === p.id);
    if (p.status === 'Finished' && e && e.status !== 'Finished') errors.push(`${nameOf(roster, p.id)} had finished but now shows as ${e.status}.`);
  }
  if (errors.length) return { ok: false, errors, warnings, changes, roster, standings: previous };

  // Someone in the last standings who's gone from the page has dropped out.
  for (const p of carried) entries.push({ ...p });
  for (const p of vanished) {
    entries.push({ id: p.id, pos: null, status: 'Scratched', checkpoint: p.checkpoint ?? null, vanished: true });
    changes.push(`${nameOf(nextRoster, p.id)} is no longer on the standings page, so they're counted as scratched.`);
  }

  entries.sort((a, b) => (ORDER[a.status] - ORDER[b.status]) || ((a.pos ?? 999) - (b.pos ?? 999)) || a.id.localeCompare(b.id));
  const standings = {
    updated: at,
    asOf,
    source,
    winnerElapsedSeconds: winner ?? previous?.winnerElapsedSeconds ?? null,
    standings: entries,
  };
  const rosterChanged = JSON.stringify(nextRoster) !== JSON.stringify(roster);
  return { ok: true, errors, warnings, changes, roster: rosterChanged ? nextRoster : roster, standings };
}

// Did the musher data change? (The time of the scrape doesn't count.)
export function sameStandings(a, b) {
  const key = (s) => JSON.stringify({ w: s?.winnerElapsedSeconds ?? null, s: s?.standings ?? [] });
  return key(a) === key(b);
}
