// "Since your last visit": the one thing the public site remembers in the
// reader's browser is when they last looked at each season (a date and
// time, nothing else). The GitHub connection stays in app/admin/.
const KEY = (year) => `kocher-iditarod-last-visit-${year}`;
const previous = new Map(); // year -> the last visit before this page load

// When this reader last looked at the season, before now. The first call per
// season on a page load reads it and records this visit; later calls in the
// same page load return the same answer, so the summary stays put while
// they browse.
export function lastVisit(year) {
  if (previous.has(year)) return previous.get(year);
  let before = null;
  try {
    before = localStorage.getItem(KEY(year));
    localStorage.setItem(KEY(year), new Date().toISOString());
  } catch { /* storage blocked (private browsing): no summary */ }
  const valid = before && Number.isFinite(Date.parse(before)) ? before : null;
  previous.set(year, valid);
  return valid;
}

// "Got it": hide the summary until something new happens.
export function dismissVisit(year) {
  previous.set(year, null);
}
