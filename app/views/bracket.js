// One bracket in detail: a card per player.
import { h } from '../dom.js';
import { formatDuration, ordinal } from '../../lib/format.js';
import { guessFromSeconds } from '../brackets.js';
import { musherLine, phaseBanner, rankBadge } from '../ui.js';

function body(bracket, row) {
  if (!row.hasPicks) return [h('p', { class: 'muted' }, 'No picks yet.')];
  switch (bracket.key) {
    case 'total':
      return row.mushers.map((m) => musherLine(m, { right: m.score == null ? null : `+${m.score}` }));
    case 'best':
      return [
        musherLine(row.best, { badge: h('span', { class: 'tag best' }, 'Best') }),
        ...row.others.map((m) => musherLine(m, { dim: true })),
      ];
    case 'rookie': {
      const label = (text) => h('span', { class: 'tag slot' }, text);
      const active = h('span', { class: 'tag active' }, 'Counts');
      return [
        musherLine(row.primary, { badge: [label('Primary'), row.active === 'primary' ? active : null], dim: row.active !== 'primary' }),
        row.backup ? musherLine(row.backup, { badge: [label('Backup'), row.active === 'backup' ? active : null], dim: row.active !== 'backup' }) : null,
        row.active === 'backup' ? h('p', { class: 'note' }, 'Backup stepped in: the primary scratched.') : null,
      ];
    }
    case 'redLantern':
      return row.musher ? [musherLine(row.musher, { badge: h('span', { class: 'tag slot' }, 'Red Lantern pick') })] : [h('p', { class: 'muted' }, 'No Red Lantern pick.')];
    case 'finishTime':
      return [
        h('dl', { class: 'facts' },
          h('dt', null, 'Guess'), h('dd', null, guessFromSeconds(row.guessSeconds)),
          h('dt', null, "Winner's time"), h('dd', null, row.actualSeconds == null ? 'Not in yet' : formatDuration(row.actualSeconds)),
          h('dt', null, 'Off by'), h('dd', null, row.diffSeconds == null ? '—' : `${formatDuration(row.diffSeconds)} ${row.over ? 'over' : 'under'}`)),
      ];
    default:
      return [];
  }
}

function scoreText(bracket, row) {
  if (!row.hasPicks || row.score == null) return '';
  const s = bracket.summary(row);
  return bracket.key === 'finishTime' ? `${s.score} off` : String(s.score);
}

export function renderBracket(season, bracket) {
  const rows = bracket.score(season);
  return [
    h('div', { class: 'page-head' },
      h('h1', null, h('span', { 'aria-hidden': 'true' }, bracket.icon), ' ', bracket.title),
      h('p', { class: 'rule big' }, bracket.rule(season)),
      phaseBanner(season)),
    h('div', { class: 'grid players' }, rows.map((row) =>
      h('article', { class: `card player-card${row.rank === 1 ? ' leader' : ''}`, style: { '--c': row.color } },
        h('header', { class: 'player-head' },
          rankBadge(row, rows),
          h('h2', null, row.name),
          h('span', { class: 'player-score' }, scoreText(bracket, row))),
        row.rank ? h('p', { class: 'player-place' }, `${ordinal(row.rank)} place`) : null,
        h('div', { class: 'player-body' }, body(bracket, row))))),
  ];
}
