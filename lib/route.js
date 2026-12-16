// The race route: checkpoints in order, with coordinates and trail miles, and
// where each musher is on it. Pure.
//
// route.json (per season, written by the scraper; see seasons/routes/ for the
// standard northern and southern routes used until a year's list is posted):
//   { source, updated, kind?, milesApprox?, checkpoints: [{ name, lat, lon, mile }] }
// mile = trail miles from the start of the timed race (the Willow restart).

// The ceremonial start isn't part of the timed race or the standings.
const CEREMONIAL = new Set(['anchorage', 'campbell airstrip']);

// "Yentna Station" -> "yentna", "White-Mountain" -> "white mountain", "Kaltag 1" -> "kaltag 1".
export function checkpointKey(name) {
  return String(name ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(station|checkpoint|roadhouse)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const isCeremonial = (name) => CEREMONIAL.has(checkpointKey(name));

// Odd years usually run the southern route, even years the northern.
export const usualRouteKind = (year) => (year % 2 === 1 ? 'southern' : 'northern');

export function haversineMiles(a, b) {
  const R = 3958.8;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Trail miles from a to b using one race-map table: follow its legs from a
// until reaching b (legs may pass a non-checkpoint like Golovin). Null if the
// table doesn't connect them.
function legMiles(legs, a, b) {
  const ka = checkpointKey(a);
  const kb = checkpointKey(b);
  const start = legs.findIndex((l) => checkpointKey(l.from) === ka);
  if (start < 0) return null;
  let miles = 0;
  for (let i = start; i < legs.length && i < start + 4; i += 1) {
    if (i > start && checkpointKey(legs[i].from) !== checkpointKey(legs[i - 1].to)) return null;
    miles += legs[i].miles;
    if (checkpointKey(legs[i].to) === kb) return miles;
  }
  return null;
}

// Build a route from the year's checkpoint list (with coordinates) and the
// race map's distance tables. Ceremonial checkpoints are dropped. Miles come
// from the race-map table that covers the most legs; any leg it doesn't
// cover is estimated from the straight-line distance (and the route is
// marked milesApprox).
export function buildRoute(list, raceMap = [], { source = null, updated = null } = {}) {
  const cps = list.filter((c) => !isCeremonial(c.name)).map((c) => ({ name: c.name, lat: c.lat, lon: c.lon }));
  if (cps.length < 2) throw new Error('A route needs at least two checkpoints.');
  const missing = cps.filter((c) => !Number.isFinite(c.lat) || !Number.isFinite(c.lon));
  if (missing.length) throw new Error(`No coordinates for ${missing.map((c) => c.name).join(', ')}.`);
  let best = null;
  for (const table of raceMap) {
    const legs = cps.slice(1).map((c, i) => legMiles(table.legs, cps[i].name, c.name));
    const covered = legs.filter((m) => m != null).length;
    if (!best || covered > best.covered) best = { legs, covered };
  }
  let mile = 0;
  let approx = false;
  const out = cps.map((c, i) => {
    if (i > 0) {
      const known = best?.legs[i - 1];
      if (known == null) approx = true;
      // Trails wander: straight-line distance runs about 20% short.
      mile += known ?? Math.round(haversineMiles(cps[i - 1], c) * 1.2);
    }
    return { ...c, mile };
  });
  return { source, updated, ...(approx ? { milesApprox: true } : {}), checkpoints: out };
}

export function sameRoute(a, b) {
  return JSON.stringify(a?.checkpoints ?? null) === JSON.stringify(b?.checkpoints ?? null);
}

// Which checkpoint (index) a standings checkpoint name is. "Kaltag" also
// matches "Kaltag 1" on a route that visits it twice (the first visit).
export function checkpointIndex(route, name) {
  const k = checkpointKey(name);
  if (!k) return -1;
  const cps = route.checkpoints;
  const exact = cps.findIndex((c) => checkpointKey(c.name) === k);
  if (exact >= 0) return exact;
  return cps.findIndex((c) => checkpointKey(c.name).replace(/ \d+$/, '') === k.replace(/ \d+$/, ''));
}

// Where a musher is on the route, from their scored result
// ({ status, checkpoint, pos }). Finished: Nome. Not started: the start.
// Returns { index, mile, at: 'checkpoint'|'finish'|'start', known } where
// known is false if the checkpoint name isn't on the route.
export function placeOnRoute(route, result) {
  const last = route.checkpoints.length - 1;
  if (result.status === 'Finished') return { index: last, mile: route.checkpoints[last].mile, at: 'finish', known: true };
  if (result.status === 'Not started' || !result.checkpoint) return { index: 0, mile: 0, at: 'start', known: result.status === 'Not started' };
  const i = checkpointIndex(route, result.checkpoint);
  if (i < 0) return { index: 0, mile: 0, at: 'start', known: false };
  return { index: i, mile: route.checkpoints[i].mile, at: i === last ? 'finish' : 'checkpoint', known: true };
}

// Problems with a route file (for CI).
export function checkRoute(route) {
  const errors = [];
  const cps = route?.checkpoints;
  if (!Array.isArray(cps) || cps.length < 2) return ['route: needs at least two checkpoints'];
  cps.forEach((c, i) => {
    if (!c.name) errors.push(`route: checkpoint ${i + 1} has no name`);
    if (!(Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180)) errors.push(`route: ${c.name} has bad coordinates`);
    if (!Number.isFinite(c.mile) || (i > 0 && c.mile < cps[i - 1].mile)) errors.push(`route: ${c.name}'s mile should be a number that only goes up`);
  });
  return errors;
}
