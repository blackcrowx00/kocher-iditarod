// Links out to iditarod.com, opened in the reader's own browser. The site
// never loads anything from these (a test checks this file is only links).
// Iditarod Insider (GPS and video) needs the reader's own subscription;
// the family site never logs in to it.
export const LINKS = Object.freeze({
  gps: 'https://iditarod.com/gps/',
  insider: 'https://iditarod.com/insider/',
  standings: (year) => `https://iditarod.com/race/${year}/standings/`,
});
