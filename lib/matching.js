// Name handling shared by the scraper, validation and the UI.
// Pure: no DOM, no fetch, no Node built-ins.

// "Sam Paperman (r)" -> { name: "Sam Paperman", rookie: true }
export function parseListedName(raw) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const rookie = /\(r\)\s*$/i.test(text);
  const name = text.replace(/\s*\(r\)\s*$/i, '').trim();
  return { name, rookie };
}

// Stable id for a musher: lowercase ASCII words joined by hyphens.
// "Josi (Thyr) Shelley" -> "josi-thyr-shelley", "Kjell Røkke" -> "kjell-rokke"
export function musherId(name) {
  return parseListedName(name).name
    .replace(/ø/gi, 'o').replace(/æ/gi, 'ae').replace(/å/gi, 'a')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
