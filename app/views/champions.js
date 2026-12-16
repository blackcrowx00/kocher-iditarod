// Hall of Champions: bracket winners for every finished season, and title counts.
import { h } from '../dom.js';
import { BRACKETS, bracketOn } from '../brackets.js';
import { seasonWinners, seasonPhase, PHASE } from '../../lib/season.js';
import { playerChip } from '../ui.js';

export async function renderChampions(index, getSeason) {
  const years = [...index.seasons].sort((a, b) => b - a);
  const seasons = await Promise.all(years.map((y) => getSeason(y)));
  // Columns: every bracket any season has (Red Lantern started in a later year).
  const columns = BRACKETS.filter((b) => seasons.some((s) => bracketOn(b, s)));

  const people = new Map(); // id -> { player, titles: [] } using the newest season's name and color
  const rows = seasons.map((season) => {
    const year = season.config.year;
    for (const p of season.config.players) if (!people.has(p.id)) people.set(p.id, { player: p, titles: [] });
    const done = seasonPhase(season) === PHASE.FINAL;
    const winners = seasonWinners(season);
    for (const b of columns) for (const id of winners[b.key] ?? []) people.get(id)?.titles.push(`${year} ${b.title}`);
    return h('tr', null,
      h('th', { scope: 'row' }, h('a', { href: `#/${year}` }, String(year))),
      columns.map((b) => h('td', null, !bracketOn(b, season) ? h('span', { class: 'muted', title: `No ${b.title} bracket in ${year}` }, '·')
        : done
        ? (winners[b.key].length ? winners[b.key].map((id) => playerChip(people.get(id).player)) : h('span', { class: 'muted' }, '—'))
        : h('span', { class: 'muted' }, 'In progress'))));
  });

  const tally = [...people.values()].sort((a, b) => b.titles.length - a.titles.length || a.player.name.localeCompare(b.player.name));

  return [
    h('div', { class: 'page-head' },
      h('h1', null, 'Hall of Champions'),
      h('p', { class: 'rule big' }, 'Every bracket winner, every year.')),
    h('div', { class: 'grid tally' }, tally.map(({ player, titles }) =>
      h('article', { class: 'card tally-card', style: { '--c': player.color } },
        h('h2', null, player.name),
        h('p', { class: 'tally-count' }, String(titles.length), h('span', null, titles.length === 1 ? ' title' : ' titles')),
        titles.length ? h('ul', { class: 'tally-list' }, titles.map((t) => h('li', null, t))) : h('p', { class: 'muted' }, 'Next year!')))),
    h('div', { class: 'table-wrap' },
      h('table', { class: 'champions' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Year'),
          columns.map((b) => h('th', { scope: 'col' }, h('span', { 'aria-hidden': 'true' }, b.icon), ' ', b.title)))),
        h('tbody', null, rows))),
  ];
}
