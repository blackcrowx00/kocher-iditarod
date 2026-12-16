// A small, dependency-free reader for the parts of an HTML page the scraper
// needs: headings and tables, in page order. Not a general HTML parser: it
// reads tags with a regular expression, which is enough for iditarod.com's
// server-rendered pages. Pure: takes a string, returns plain objects.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', raquo: '»', laquo: '«', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•', hellip: '…' };

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? SPECIAL[code] ?? accented(code) ?? m;
  });
}

// Accented letters written as entities: &aacute; &Ouml; &ccedil; ...
const SPECIAL = { aelig: 'æ', AElig: 'Æ', oslash: 'ø', Oslash: 'Ø', szlig: 'ß', eth: 'ð', ETH: 'Ð', thorn: 'þ', THORN: 'Þ' };
const MARKS = { acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', ring: '\u030A', cedil: '\u0327', caron: '\u030C' };
function accented(code) {
  const m = /^([A-Za-z])(acute|grave|circ|uml|tilde|ring|cedil|caron)$/.exec(code);
  return m ? (m[1] + MARKS[m[2]]).normalize('NFC') : null;
}

const clean = (s) => decodeEntities(s).replace(/\s+/g, ' ').trim();
const attr = (attrs, name) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs ?? '');
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? '') : null;
};

// Strip comments, scripts and styles, which can contain anything.
function strip(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ');
}

// Turn a table's header rows (with rowspan/colspan) into one label per
// column: "In" over "Time" becomes "In Time".
function flattenHeader(headerRows) {
  const grid = [];
  headerRows.forEach((cells, r) => {
    grid[r] ??= [];
    let c = 0;
    for (const cell of cells) {
      while (grid[r][c] !== undefined) c += 1;
      for (let dr = 0; dr < cell.rowspan; dr += 1) {
        grid[r + dr] ??= [];
        for (let dc = 0; dc < cell.colspan; dc += 1) grid[r + dr][c + dc] = { text: cell.text, top: dr === 0 };
      }
      c += cell.colspan;
    }
  });
  const width = Math.max(0, ...grid.map((row) => row.length));
  const labels = [];
  for (let c = 0; c < width; c += 1) {
    const parts = [];
    for (const row of grid) {
      const cell = row[c];
      if (cell && cell.top && cell.text && parts.at(-1) !== cell.text) parts.push(cell.text);
    }
    labels.push(parts.join(' '));
  }
  return labels;
}

// Returns { blocks }: headings ({ type: 'heading', level, text }) and tables
// ({ type: 'table', classes, id, headers, rows }), in page order. A row is a
// list of cells { text, links: [href, ...] }.
export function readPage(html) {
  const src = strip(String(html));
  const blocks = [];
  const tag = /<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/gi;
  let heading = null; // { level, start }
  let table = null; // { classes, id, headerRows, rows, row, cell, inHead, depth }
  let m;
  while ((m = tag.exec(src))) {
    const [, closing, nameRaw, attrs] = m;
    const name = nameRaw.toLowerCase();
    if (/^h[1-6]$/.test(name)) {
      if (!closing && !table) heading = { level: Number(name[1]), start: tag.lastIndex };
      else if (closing && heading) {
        const text = clean(src.slice(heading.start, m.index).replace(/<[^>]*>/g, ' '));
        if (text) blocks.push({ type: 'heading', level: heading.level, text });
        heading = null;
      }
      continue;
    }
    if (name === 'table') {
      if (!closing) {
        if (table) { table.depth += 1; continue; } // nested table: read as text
        table = { classes: (attr(attrs, 'class') ?? '').split(/\s+/).filter(Boolean), id: attr(attrs, 'id'), headerRows: [], rows: [], row: null, cell: null, inHead: false, depth: 0 };
      } else if (table) {
        if (table.depth > 0) { table.depth -= 1; continue; }
        blocks.push({ type: 'table', classes: table.classes, id: table.id, headers: flattenHeader(table.headerRows), rows: table.rows });
        table = null;
      }
      continue;
    }
    if (!table || table.depth > 0) continue;
    if (name === 'thead') { table.inHead = !closing; continue; }
    if (name === 'tr') {
      if (!closing) table.row = { cells: [], head: table.inHead };
      else if (table.row) {
        finishCell(table, src, m.index);
        const { cells, head } = table.row;
        const allTh = cells.length && cells.every((c) => c.th);
        if (head || (allTh && table.rows.length === 0)) table.headerRows.push(cells);
        else if (cells.length) table.rows.push(cells.map(({ text, links }) => ({ text, links })));
        table.row = null;
      }
      continue;
    }
    if (name === 'td' || name === 'th') {
      if (!table.row) continue;
      finishCell(table, src, m.index);
      if (!closing) {
        table.cell = {
          th: name === 'th',
          start: tag.lastIndex,
          rowspan: Math.max(1, Number(attr(attrs, 'rowspan')) || 1),
          colspan: Math.max(1, Number(attr(attrs, 'colspan')) || 1),
        };
      }
      continue;
    }
  }
  return { blocks };
}

function finishCell(table, src, end) {
  const cell = table.cell;
  if (!cell || !table.row) return;
  const inner = src.slice(cell.start, end);
  const links = [...inner.matchAll(/<a\b([^>]*)>/gi)].map((a) => attr(a[1], 'href')).filter(Boolean);
  table.row.cells.push({ ...cell, text: clean(inner.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ')), links });
  table.cell = null;
}

// The text of the first element matching a simple test, e.g. the "As of" line.
export function findText(html, pattern) {
  const text = clean(strip(String(html)).replace(/<[^>]*>/g, '\n'));
  return pattern.exec(text)?.[0] ?? null;
}
