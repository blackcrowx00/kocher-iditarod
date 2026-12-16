// One-time: save pages for the scraper tests (run by fetch-fixtures-once.yml).
const { chromium } = require('playwright');
const fs = require('fs');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const OUT = 'tests/fixtures/raw';
const live = {
  'standings-2026': 'https://iditarod.com/race/2026/standings/',
  'standings-2025': 'https://iditarod.com/race/2025/standings/',
  'standings-2024': 'https://iditarod.com/race/2024/standings/',
  'mushers-list-2026': 'https://iditarod.com/race/2026/mushers/list/',
};
// Mid-race copies of the 2026 standings (closest Internet Archive snapshot).
const archiveDates = ['20260308', '20260310', '20260312', '20260314', '20260316', '20260318'];

async function raw(name, url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    const text = await res.text();
    fs.writeFileSync(`${OUT}/${name}.raw.html`, text);
    console.log(name, 'raw', res.status, text.length);
  } catch (e) { console.log(name, 'raw failed', e.message); }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ userAgent: UA });
  for (const [name, url] of Object.entries(live)) {
    await raw(name, url);
    const page = await ctx.newPage();
    try {
      const res = await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
      await page.waitForTimeout(3000);
      fs.writeFileSync(`${OUT}/${name}.rendered.html`, await page.content());
      fs.writeFileSync(`${OUT}/${name}.txt`, `${url}\nHTTP ${res && res.status()}\n\n` + await page.evaluate(() => document.body.innerText));
      console.log(name, 'rendered', res && res.status());
    } catch (e) { console.log(name, 'rendered failed', e.message); }
    await page.close();
  }
  await browser.close();

  const seen = new Set();
  for (const day of archiveDates) {
    try {
      const q = `https://archive.org/wayback/available?url=iditarod.com/race/2026/standings/&timestamp=${day}12`;
      const info = await (await fetch(q)).json();
      const snap = info?.archived_snapshots?.closest;
      if (!snap?.available || seen.has(snap.timestamp)) { console.log('archive', day, 'none or repeat', snap?.timestamp); continue; }
      seen.add(snap.timestamp);
      await raw(`archive-standings-2026-${snap.timestamp}`, `https://web.archive.org/web/${snap.timestamp}id_/https://iditarod.com/race/2026/standings/`);
    } catch (e) { console.log('archive', day, 'failed', e.message); }
  }
})();
