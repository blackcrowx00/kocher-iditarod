// The brackets: titles, one-line rules, scoring, and compact summaries.
// A bracket with `enabled` only shows in seasons where it returns true.
import { scoreTotal, scoreBestMusher, scoreRookie, scoreRedLantern, scoreFinishTime, scratchPenalty, starterCount, hasRedLantern, STATUS } from '../lib/scoring.js';
import { formatDuration, formatGuess } from '../lib/format.js';

export function posLabel(m) {
  if (!m) return '—';
  if (m.expedition) return 'EXP';
  if (m.status === STATUS.SCRATCHED) return 'SCR';
  return m.pos ? `#${m.pos}` : '—';
}

export function posClass(m) {
  if (!m) return '';
  if (m.expedition) return 'exp';
  if (m.status === STATUS.SCRATCHED) return 'scr';
  return { 1: 'gold', 2: 'silver', 3: 'bronze' }[m.pos] ?? '';
}

export function statusLine(m) {
  if (m.expedition) return 'Expedition Class · not in the race standings';
  switch (m.status) {
    case STATUS.NOT_STARTED: return 'Not started';
    case STATUS.SCRATCHED: return m.checkpoint && !m.vanished ? `Scratched · last seen ${m.checkpoint}` : 'Scratched';
    case STATUS.FINISHED: return 'Finished in Nome';
    default: return m.checkpoint ? `On the trail · ${m.checkpoint}` : 'On the trail';
  }
}

const guessFromSeconds = (s) => formatGuess({ days: Math.floor(s / 86400), hours: Math.round((s % 86400) / 3600) });

export const BRACKETS = [
  {
    key: 'total',
    route: 'total',
    icon: '🏆',
    title: 'Total Score',
    rule: (season) => `Add up your 3 mushers' race positions. Lowest total wins. A scratched musher counts ${scratchPenalty(season)} (${starterCount(season)} starters + ${season.config.scoring.scratchPenaltyOverStarters}).`,
    score: scoreTotal,
    summary: (row) => ({
      score: row.score ?? '—',
      detail: row.mushers.map(posLabel).join(' · '),
    }),
  },
  {
    key: 'best',
    route: 'best',
    icon: '⭐',
    title: 'Best Musher',
    rule: () => 'Only your best-placed musher counts. Lowest position wins.',
    score: scoreBestMusher,
    summary: (row) => ({ score: posLabel(row.best), detail: row.best?.name ?? '' }),
  },
  {
    key: 'rookie',
    route: 'rookie',
    icon: '🐾',
    title: 'Rookie',
    rule: () => 'Your primary rookie counts. If your primary scratches, your backup steps in. Lowest position wins.',
    score: scoreRookie,
    summary: (row) => {
      const active = row.active === 'backup' ? row.backup : row.primary;
      if (!active) return { score: '—', detail: 'No rookie picked yet' };
      return { score: posLabel(active), detail: `${active.name}${row.active === 'backup' ? ' (backup)' : ''}` };
    },
  },
  {
    key: 'redLantern',
    route: 'lantern',
    icon: '🏮',
    title: 'Red Lantern',
    enabled: hasRedLantern,
    rule: () => 'Pick who will finish last. Whoever’s musher is furthest back wins; the official Red Lantern beats everyone. A scratch ranks below every musher still in the race.',
    score: scoreRedLantern,
    summary: (row) => ({ score: posLabel(row.musher), detail: row.musher?.name ?? '' }),
  },
  {
    key: 'finishTime',
    route: 'time',
    icon: '⏱️',
    title: 'Finish Time',
    rule: () => "Closest guess to the race winner's time wins, over or under.",
    score: scoreFinishTime,
    summary: (row) => row.diffSeconds == null
      ? { score: guessFromSeconds(row.guessSeconds), detail: 'Guess' }
      : { score: formatDuration(row.diffSeconds), detail: `Guessed ${guessFromSeconds(row.guessSeconds)} · ${row.over ? 'over' : 'under'}` },
  },
];

export const bracketByRoute = (route) => BRACKETS.find((b) => b.route === route);
export const bracketOn = (b, season) => !b.enabled || b.enabled(season);
export const bracketsFor = (season) => BRACKETS.filter((b) => bracketOn(b, season));
export { guessFromSeconds };
