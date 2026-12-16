// One-time: save iditarod.com checkpoint lists and each checkpoint's page text
// (name, mileage, coordinates) for 2023-2026, plus the BLM trail line, as data
// for the Phase 6 trail map. Removed after use.
const fs = require('node:fs');
const path = require('node:path');

const OUT = 'tests/fixtures/iditarod/checkpoints';
const UA = 'Mozilla/5.0 (compatible; family Iditarod scoreboard; GitHub Actions)';
fs.mkdirSync(OUT, { recursive: true });

async function get(url) {
  for (let i = 0; i < 3; i += 1) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60000) });
      const text = await res.text();
      console.log(res.status, text.length, url);
      if (res.ok) return text;
    } catch (err) { console.log('error', url, err.message); }
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
  }
  return null;
}

const strip = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, '')
  .replace(/<style[\s\S]*?<\/style>/gi, '')
  .replace(/<!--[\s\S]*?-->/g, '');
const text = (html) => strip(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

(async () => {
  for (const year of [2023, 2024, 2025, 2026]) {
    const listUrl = `https://iditarod.com/race/${year}/checkpoints/`;
    const list = await get(listUrl);
    if (!list) continue;
    const body = strip(list);
    const main = body.slice(Math.max(0, body.indexOf('<main')), body.lastIndexOf('</main>') + 7 || undefined);
    fs.writeFileSync(path.join(OUT, `list-${year}.html`), main.length > 200 ? main : body);
    const links = [...new Set([...list.matchAll(/href="([^"]*\/race\/\d{4}\/checkpoints\/\d+-[^"\/]+\/?)"/g)].map((m) => new URL(m[1], listUrl).href))];
    console.log(year, links.length, 'checkpoint links');
    const pages = [];
    for (const url of links) {
      const html = await get(url);
      if (!html) { pages.push({ url, error: true }); continue; }
      const t = text(html);
      const at = t.search(/Location:/i);
      pages.push({ url, title: (html.match(/<title>([^<]*)<\/title>/i) ?? [])[1] ?? null, location: at >= 0 ? t.slice(at, at + 60) : null, text: t.slice(Math.max(0, at - 1500), at + 1500) });
    }
    fs.writeFileSync(path.join(OUT, `pages-${year}.json`), JSON.stringify(pages, null, 1));
  }
  const blm = 'https://gis.blm.gov/akarcgis/rest/services/Recreation/BLM_AK_Iditarod/MapServer';
  const layers = await get(`${blm}?f=json`);
  if (layers) fs.writeFileSync(path.join(OUT, 'blm-layers.json'), layers);
  const trail = await get(`${blm}/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&maxAllowableOffset=0.005&f=geojson`);
  if (trail) fs.writeFileSync(path.join(OUT, 'blm-trail.geojson'), trail);
})();
