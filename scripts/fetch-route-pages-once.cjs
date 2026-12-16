// One-time: save raw iditarod.com checkpoint list and page HTML (scripts and
// styles removed) as scraper test fixtures, plus the race map page and the
// site's Insider/GPS links. Removed after use.
const fs = require('node:fs');
const OUT = 'tests/fixtures/iditarod/checkpoints';
const UA = 'Mozilla/5.0 (compatible; family Iditarod scoreboard; GitHub Actions)';
const strip = (html) => html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<svg[\s\S]*?<\/svg>/gi, '<svg></svg>').replace(/<!--[\s\S]*?-->/g, '').replace(/\n\s*\n+/g, '\n');
async function get(url) {
  for (let i = 0; i < 3; i += 1) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60000) });
      const text = await res.text();
      console.log(res.status, text.length, url);
      return { status: res.status, text };
    } catch (err) { console.log('error', url, err.message); }
  }
  return { status: 0, text: '' };
}
(async () => {
  const pages = {
    'list-2023.html': 'https://iditarod.com/race/2023/checkpoints/',
    'list-2026.html': 'https://iditarod.com/race/2026/checkpoints/',
    'list-2027.html': 'https://iditarod.com/race/2027/checkpoints/',
    'page-2026-kaltag.html': 'https://iditarod.com/race/2026/checkpoints/17-Kaltag/',
    'page-2023-willow.html': 'https://iditarod.com/race/2023/checkpoints/3-Willow/',
    'race-map.html': 'https://iditarod.com/race-map/',
  };
  const links = new Set();
  for (const [file, url] of Object.entries(pages)) {
    const { status, text } = await get(url);
    for (const m of text.matchAll(/href="([^"]+)"/g)) if (/insider|gps|dashboard|tracker/i.test(m[1])) links.add(m[1]);
    fs.writeFileSync(`${OUT}/${file}`, `<!-- ${url} (HTTP ${status}) -->\n${strip(text)}`);
  }
  fs.writeFileSync(`${OUT}/insider-links.txt`, [...links].sort().join('\n') + '\n');
})();
