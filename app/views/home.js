// Leaderboard: every bracket at a glance.
import { h } from '../dom.js';
import { bracketsFor } from '../brackets.js';
import { seasonWinners, seasonPhase, PHASE } from '../../lib/season.js';
import { phaseBanner, playerChip, playersById, rankBadge } from '../ui.js';
import { renderRaceChart } from './race-chart.js';
import { changesSince } from '../../lib/changes.js';
import { timeAgo } from '../../lib/format.js';
import { lastVisit, dismissVisit } from '../visits.js';

// What changed since this reader last looked (only for the current season).
function sinceLastVisit(season, route) {
  const since = lastVisit(season.config.year);
  const brackets = bracketsFor(season).filter((b) => b.key !== 'finishTime').map((b) => ({ key: b.key, title: b.title }));
  const c = changesSince(season, since, brackets);
  if (!c) return null;
  const players = playersById(season);
  const item = (i) => h('li', { style: i.player ? { '--c': players.get(i.player).color } : null }, i.text);
  const box = h('section', { class: 'card since', 'aria-label': 'Since your last visit' },
    h('header', { class: 'since-head' },
      h('h2', null, 'Since your last visit'),
      h('span', { class: 'muted small' }, timeAgo(c.since, Date.now()))),
    c.started ? h('p', null, 'The race has started.') : null,
    c.places.length ? h('ul', { class: 'since-list' }, c.places.map(item)) : null,
    c.mushers.length ? h('ul', { class: 'since-list' }, c.mushers.map(item)) : null,
    c.more ? h('p', { class: 'muted small' }, `…and ${c.more} more finished or scratched.`) : null,
    c.moved ? h('p', { class: 'muted small' }, `${c.moved} drafted musher${c.moved === 1 ? '' : 's'} reached a new checkpoint. `,
      h('a', { href: `#/${route.year}/trail` }, 'See them on the Trail map')) : null,
    h('button', { type: 'button', class: 'btn quiet', onclick: () => { dismissVisit(season.config.year); box.remove(); } }, 'Got it'));
  return box;
}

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
  const current = route.year === route.current;
  const nodes = [
    h('div', { class: 'page-head' },
      h('h1', null, season.config.title ?? `${season.config.year} Iditarod`),
      phaseBanner(season)),
    current ? sinceLastVisit(season, route) : null,
    final ? championsStrip(season, route) : null,
    h('div', { class: 'grid brackets' }, bracketsFor(season).map((b) => bracketCard(season, route, b))),
    chart?.node ?? null,
    chart ? h('a', { class: 'card-link trail-link', href: `#/${route.year}/trail` }, 'See where everyone’s mushers are on the Trail map →') : null,
  ];
  return { nodes, cleanup: chart?.cleanup ?? null };
}
