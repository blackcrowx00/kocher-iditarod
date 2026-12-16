// Race standings (or the starting field before the race), with who picked whom.
import { h } from '../dom.js';
import { musherResult, STATUS } from '../../lib/scoring.js';
import { pickedBy, seasonPhase, PHASE } from '../../lib/season.js';
import { posClass, posLabel, statusLine } from '../brackets.js';
import { phaseBanner, playerChip, playersById } from '../ui.js';
import { LINKS } from '../links.js';

const FILTERS = [
  { key: 'all', label: 'Everyone', test: () => true },
  { key: 'picked', label: 'Our picks', test: (m, picks) => picks.has(m.id) },
  { key: 'rookies', label: 'Rookies', test: (m) => m.rookie },
];

const SLOT = { main: null, rookiePrimary: 'rookie', rookieBackup: 'backup', redLantern: 'lantern' };

function sortKey(m) {
  if (m.pos != null) return [0, m.pos, m.name];
  if (m.status === STATUS.SCRATCHED) return [1, 0, m.name];
  return [2, 0, m.name];
}

export function renderStandings(season) {
  const racing = [PHASE.LIVE, PHASE.FINAL].includes(seasonPhase(season));
  const players = playersById(season);
  const picks = pickedBy(season);
  const mushers = season.roster.mushers
    .filter((m) => m.class !== 'expedition')
    .map((m) => musherResult(season, m.id))
    .sort((a, b) => {
      const ka = sortKey(a); const kb = sortKey(b);
      return ka[0] - kb[0] || ka[1] - kb[1] || ka[2].localeCompare(kb[2]);
    });

  const tbody = h('tbody');
  const count = h('p', { class: 'muted count', 'aria-live': 'polite' });
  const buttons = [];
  function show(filter) {
    const list = mushers.filter((m) => filter.test(m, picks));
    tbody.replaceChildren(...list.map((m) => h('tr', { class: picks.has(m.id) ? 'picked' : null },
      h('td', { class: `pos ${posClass(m)}` }, racing ? posLabel(m) : '—'),
      h('td', null,
        h('span', { class: 'musher-name' }, m.name, m.rookie ? h('span', { class: 'tag rookie' }, 'Rookie') : null),
        h('span', { class: 'musher-sub' }, statusLine(m))),
      h('td', { class: 'pickers' }, (picks.get(m.id) ?? []).map((p) => playerChip(players.get(p.player), SLOT[p.slot]))))));
    count.textContent = `${list.length} musher${list.length === 1 ? '' : 's'}`;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.key === filter.key));
  }
  for (const f of FILTERS) {
    buttons.push(h('button', { type: 'button', class: 'filter', 'data-key': f.key, 'aria-pressed': 'false', onclick: () => show(f) }, f.label));
  }
  show(FILTERS[0]);

  return [
    h('div', { class: 'page-head' },
      h('h1', null, racing ? 'Race Standings' : 'Starting Field'),
      phaseBanner(season)),
    h('div', { class: 'filters', role: 'group', 'aria-label': 'Show' }, buttons, count),
    h('div', { class: 'table-wrap' },
      h('table', { class: 'standings' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Pos'), h('th', { scope: 'col' }, 'Musher'), h('th', { scope: 'col' }, 'Picked by'))),
        tbody)),
    h('p', { class: 'muted small links-out' },
      h('a', { href: LINKS.standings(season.config.year), target: '_blank', rel: 'noopener' }, 'Official standings on iditarod.com'),
      ' · ',
      h('a', { href: LINKS.gps, target: '_blank', rel: 'noopener' }, 'Live GPS on Iditarod Insider'), ' (needs your own subscription)'),
  ];
}
