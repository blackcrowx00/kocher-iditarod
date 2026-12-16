// Leaderboard: every bracket at a glance.
import { h } from '../dom.js';
import { bracketsFor } from '../brackets.js';
import { seasonWinners, seasonPhase, PHASE } from '../../lib/season.js';
import { phaseBanner, playerChip, playersById, rankBadge } from '../ui.js';
import { renderRaceChart } from './race-chart.js';

function championsStrip(season, route) {
  const winners = seasonWinners(season);
  const players = playersById(season);
  return h('section', { class: 'champs', 'aria-label': `${season.config.year} champions` },
    bracketsFor(season).map((b) => h('a', { class: 'champ', href: `#/${route.year}/${b.route}` },
      h('span', { class: 'champ-label' }, h('span', { 'aria-hidden': 'true' }, b.icon), ' ', b.title),
      h('span', { class: 'champ-names' }, winners[b.key].length
        ? winners[b.key].map((id) => playerChip(players.get(id)))
        : h('span', { class: 'muted' }, 'Not decided')))));
}

function bracketCard(season, route, bracket) {
  const rows = bracket.score(season);
  const anyPicks = rows.some((r) => r.hasPicks);
  return h('article', { class: 'card bracket-card' },
    h('header', { class: 'card-head' },
      h('h2', null, h('span', { 'aria-hidden': 'true' }, bracket.icon), ' ', bracket.title),
      h('p', { class: 'rule' }, bracket.rule(season))),
    anyPicks
      ? h('ol', { class: 'board' }, rows.map((row) => {
        const s = row.hasPicks ? bracket.summary(row) : { score: '—', detail: 'No picks yet' };
        return h('li', { class: `board-row${row.rank === 1 ? ' leader' : ''}`, style: { '--c': row.color } },
          rankBadge(row, rows),
          h('span', { class: 'board-name' }, h('span', { class: 'board-player' }, row.name), h('span', { class: 'board-detail' }, s.detail)),
          h('span', { class: 'board-score' }, s.score));
      }))
      : h('p', { class: 'muted empty' }, 'No picks yet.'),
    h('a', { class: 'card-link', href: `#/${route.year}/${bracket.route}` }, `${bracket.title} details →`));
}

export function renderHome(season, route) {
  const final = seasonPhase(season) === PHASE.FINAL;
  const chart = renderRaceChart(season);
  const nodes = [
    h('div', { class: 'page-head' },
      h('h1', null, season.config.title ?? `${season.config.year} Iditarod`),
      phaseBanner(season)),
    final ? championsStrip(season, route) : null,
    h('div', { class: 'grid brackets' }, bracketsFor(season).map((b) => bracketCard(season, route, b))),
    chart?.node ?? null,
    chart ? h('a', { class: 'card-link trail-link', href: `#/${route.year}/trail` }, 'See where everyone’s mushers are on the Trail map →') : null,
  ];
  return { nodes, cleanup: chart?.cleanup ?? null };
}
