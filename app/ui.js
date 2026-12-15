// Small shared pieces of UI.
import { h } from './dom.js';
import { seasonPhase, PHASE } from '../lib/season.js';
import { medal, rankLabel, timeAgo } from '../lib/format.js';
import { posClass, posLabel, statusLine } from './brackets.js';

export function playerChip(player, extra) {
  return h('span', { class: 'chip', style: { '--c': player.color } },
    h('span', { class: 'dot', 'aria-hidden': 'true' }), player.name, extra ? h('span', { class: 'chip-extra' }, extra) : null);
}

export function rankBadge(row, rows) {
  if (row.rank == null) return h('span', { class: 'rank none' }, '—');
  const m = medal(row.rank);
  return h('span', { class: `rank r${row.rank}`, title: `Rank ${rankLabel(row, rows)}` }, m || rankLabel(row, rows));
}

const dateFmt = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

export function phaseBanner(season) {
  const phase = seasonPhase(season);
  const text = {
    [PHASE.PREDRAFT]: ['Draft night is coming', 'Picks show up here once the draft is done.'],
    [PHASE.DRAFTING]: ['The draft is under way', 'Picks so far are shown below.'],
    [PHASE.PRERACE]: ['Picks are locked', 'Scoring starts when the race does.'],
    [PHASE.LIVE]: ['Live', season.updated ? `Standings updated ${timeAgo(season.updated, Date.now())}.` : 'Standings are coming in.'],
    [PHASE.FINAL]: ['Final results', season.updated ? `The race is over. Results frozen ${dateFmt(season.updated)}.` : 'The race is over.'],
  }[phase];
  return h('div', { class: `banner phase-${phase}` },
    h('span', { class: 'pulse', 'aria-hidden': 'true' }),
    h('strong', null, text[0]), ' ', h('span', null, text[1]));
}

export function musherLine(m, { right, badge, dim } = {}) {
  return h('div', { class: `musher${dim ? ' dim' : ''}` },
    h('span', { class: `pos ${posClass(m)}` }, posLabel(m)),
    h('span', { class: 'musher-main' },
      h('span', { class: 'musher-name' }, m.name, m.rookie ? h('span', { class: 'tag rookie' }, 'Rookie') : null, badge ?? null),
      h('span', { class: 'musher-sub' }, statusLine(m))),
    right != null ? h('span', { class: 'musher-right' }, right) : null);
}

export function playersById(season) {
  return new Map(season.config.players.map((p) => [p.id, p]));
}
