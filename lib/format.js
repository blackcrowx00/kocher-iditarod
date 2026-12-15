// Display formatting. Pure: "now" is always passed in.

const MIN = 60;
const HOUR = 3600;
const DAY = 86400;

// 804771 -> "9d 7h 32m"
export function formatDuration(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const s = Math.round(Math.abs(seconds));
  const d = Math.floor(s / DAY);
  const h = Math.floor((s % DAY) / HOUR);
  const m = Math.floor((s % HOUR) / MIN);
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (d || h) parts.push(`${h}h`);
  parts.push(`${m}m`);
  return parts.join(' ');
}

// { days: 9, hours: 8 } -> "9d 8h"
export function formatGuess(guess) {
  if (!guess) return '—';
  return `${guess.days ?? 0}d ${guess.hours ?? 0}h`;
}

// 1 -> "1st", 22 -> "22nd", 13 -> "13th"
export function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
}

// Rank for display; "T-2" when another row shares it.
export function rankLabel(row, rows) {
  if (row.rank == null) return '—';
  const tied = rows.filter((r) => r.rank === row.rank).length > 1;
  return tied ? `T-${row.rank}` : String(row.rank);
}

// Medal for ranks 1-3.
export function medal(rank) {
  return { 1: '🥇', 2: '🥈', 3: '🥉' }[rank] ?? '';
}

// "just now", "5 minutes ago", "3 hours ago", "2 days ago"
export function timeAgo(isoString, nowMs) {
  const then = Date.parse(isoString);
  if (!Number.isFinite(then)) return '';
  const s = Math.max(0, Math.round((nowMs - then) / 1000));
  if (s < 60) return 'just now';
  const plural = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (s < HOUR) return plural(Math.floor(s / MIN), 'minute');
  if (s < DAY) return plural(Math.floor(s / HOUR), 'hour');
  return plural(Math.floor(s / DAY), 'day');
}
