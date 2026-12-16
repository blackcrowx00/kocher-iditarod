// What the scraper reads from iditarod.com's public pages. Pure: page HTML in,
// plain rows out. Tables are found by their column headers, not by position,
// so a reordered or extra column doesn't break anything.
import { readPage, findText } from './html.js';
import { parseListedName } from '../lib/matching.js';

export const BASE = 'https://iditarod.com';
export const standingsUrl = (year) => `${BASE}/race/${year}/standings/`;
export const musherListUrl = (year) => `${BASE}/race/${year}/mushers/list/`;

// Iditarod's own number for a musher, from links like /mushers/1052-Jessie-Holmes/.
// It stays the same from year to year.
export function iditarodIdFrom(links) {
  for (const href of links ?? []) {
    const m = /\/mushers\/(\d+)-/.exec(href);
    if (m) return m[1];
  }
  return null;
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function column(headers, ...names) {
  const wanted = names.map(norm);
  const i = headers.findIndex((h) => wanted.includes(norm(h)));
  return i >= 0 ? i : null;
}
// The page appends "•" to a value it corrected ("6 •", "Ruby •"); drop it.
const unmark = (text) => text.replace(/\s*•\s*/g, ' ').trim();
const cellText = (row, i) => (i == null ? '' : unmark(row[i]?.text ?? ''));

// "9d 7h 32m 51s" -> seconds.
export function parseElapsed(text) {
  const m = /^\s*(?:(\d+)d)?\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?\s*$/.exec(text ?? '');
  if (!m || !m.slice(1).some(Boolean)) return null;
  const [d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  return ((d * 24 + h) * 60 + mi) * 60 + s;
}

const intOrNull = (text) => (/^\d+$/.test(text.trim()) ? Number(text) : null);

// The standings page. Sections: Finished, still racing, Out of Race, and the
// Expedition Class (everything after an "Expedition" heading, or in a table
// whose class says exhibition/expedition).
// Returns { asOf, rows: [{ name, rookie, iditarodId, bib, pos, status, statusText,
//   checkpoint, elapsedSeconds, expedition, section }] }.
export function readStandingsPage(html) {
  const { blocks } = readPage(html);
  const rows = [];
  let section = '';
  let expeditionSection = false;
  for (const b of blocks) {
    if (b.type === 'heading') {
      if (b.level <= 3) section = b.text;
      if (/expedition/i.test(b.text)) expeditionSection = true;
      continue;
    }
    const musherCol = column(b.headers, 'Musher', 'Musher Name');
    if (musherCol == null) continue;
    const cls = b.classes.join(' ');
    const outOfRace = /out_of_race/.test(cls) || /out of race/i.test(section);
    const finishedTable = column(b.headers, 'Total Race Time') != null;
    const expedition = expeditionSection || /exhibition|expedition/i.test(cls);
    const cols = {
      pos: column(b.headers, 'Pos', 'Position'),
      bib: column(b.headers, 'Bib'),
      checkpoint: column(b.headers, 'Checkpoint'),
      status: column(b.headers, 'Status'),
      elapsed: column(b.headers, 'Total Race Time'),
    };
    for (const r of b.rows) {
      const listed = cellText(r, musherCol);
      if (!listed) continue;
      const { name, rookie } = parseListedName(listed);
      const statusText = cellText(r, cols.status);
      let status = 'Racing';
      if (outOfRace) status = 'Scratched';
      else if (finishedTable) status = 'Finished';
      if (/scratch|withdr|disqual|dnf/i.test(statusText)) status = 'Scratched';
      rows.push({
        name,
        rookie,
        iditarodId: iditarodIdFrom(r[musherCol].links),
        bib: intOrNull(cellText(r, cols.bib)),
        pos: status === 'Scratched' ? null : intOrNull(cellText(r, cols.pos)),
        status,
        statusText: statusText || null,
        checkpoint: cellText(r, cols.checkpoint) || null,
        elapsedSeconds: status === 'Finished' ? parseElapsed(cellText(r, cols.elapsed)) : null,
        expedition,
        section: section || null,
      });
    }
  }
  const asOf = findText(html, /As of [A-Z][a-z]+ \d{1,2}, \d{4} \d{1,2}:\d\d(:\d\d)?/);
  return { asOf: asOf ? asOf.replace(/^As of /, '') : null, rows };
}

// The musher list page: a table of entrants and a "Mushers Withdrawn" table.
// Returns { entrants: [...], withdrawn: [...] }, each { name, rookie, iditarodId, bib }.
export function readMusherListPage(html) {
  const { blocks } = readPage(html);
  const entrants = [];
  const withdrawn = [];
  let section = '';
  for (const b of blocks) {
    if (b.type === 'heading') { section = b.text; continue; }
    const nameCol = column(b.headers, 'Musher Name', 'Musher', 'Name');
    if (nameCol == null) continue;
    const statusCol = column(b.headers, 'Status');
    const bibCol = column(b.headers, 'Entrant #', 'Bib', 'Bib #');
    const into = /withdr/i.test(section) ? withdrawn : entrants;
    for (const r of b.rows) {
      const listed = cellText(r, nameCol);
      if (!listed) continue;
      const parsed = parseListedName(listed);
      const statusText = cellText(r, statusCol);
      const bib = intOrNull(cellText(r, bibCol));
      into.push({
        name: parsed.name,
        rookie: /rookie/i.test(statusText) || parsed.rookie,
        iditarodId: iditarodIdFrom(r[nameCol].links),
        bib: bib && bib > 0 ? bib : null,
      });
    }
  }
  return { entrants, withdrawn };
}

// ---- Route: checkpoints, coordinates and mileage ------------------------------

export const checkpointListUrl = (year) => `${BASE}/race/${year}/checkpoints/`;
export const RACE_MAP_URL = `${BASE}/race-map/`;

// The year's checkpoint list: links like /race/<year>/checkpoints/17-Kaltag/.
// Returns [{ n, name, url }] in race order (empty until the year's list is up).
export function readCheckpointList(html, year) {
  const seen = new Map();
  const re = new RegExp(`<a\\b[^>]*href="([^"]*/race/${year}/checkpoints/(\\d+)-([^"/]+)/?)"[^>]*>([\\s\\S]*?)</a>`, 'gi');
  for (const m of html.matchAll(re)) {
    const n = Number(m[2]);
    if (seen.has(n)) continue;
    const label = m[4].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const name = (label && !/^\d/.test(label) ? label : decodeURIComponent(m[3]).replace(/-/g, ' ')).trim();
    seen.set(n, { n, name: unmark(name), url: new URL(m[1], BASE).href });
  }
  return [...seen.values()].sort((a, b) => a.n - b.n);
}

// One checkpoint's page: "Location: 64.3138, -158.7257". Null if the page has none.
export function readCheckpointPage(html) {
  const m = /Location:\s*(?:<\/strong>)?\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i.exec(html);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return lat >= 50 && lat <= 72 && lon >= -180 && lon <= -130 ? { lat, lon } : null;
}

// The race map page's distance tables. Each table is one route: rows like
// "Willow to Yentna Station | 42 | 53 | 922" (between, from Anchorage, to Nome)
// or "Fairbanks – Nenana | 52 | 52" (between, running total).
// Returns [{ legs: [{ from, to, miles }] }].
export function readRaceMap(html) {
  const out = [];
  for (const b of readPage(html).blocks) {
    if (b.type !== 'table') continue;
    const legs = [];
    for (const row of b.rows) {
      const first = unmark(row[0]?.text ?? '');
      const m = /^(.+?)\s+(?:to|–|—|-)\s+(.+)$/i.exec(first);
      const miles = intOrNull(unmark(row[1]?.text ?? ''));
      if (m && miles != null) legs.push({ from: m[1].trim(), to: m[2].trim(), miles });
    }
    if (legs.length >= 3) out.push({ legs });
  }
  return out;
}
