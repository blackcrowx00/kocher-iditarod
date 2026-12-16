// "Since your last visit": what changed between the standings at a past
// moment (from history.json) and now. Pure: the times are passed in.
import { scoreSeason, musherResult, STATUS } from './scoring.js';
import { pickedBy } from './season.js';
import { seasonAtFrame } from './history.js';
import { ordinal } from './format.js';

const MAX_MUSHER_ITEMS = 6;

// The last frame at or before `since`, or -1 if the race had no standings yet.
export function frameAtOrBefore(history, since) {
  let found = -1;
  history?.frames.forEach((f, i) => { if (f.at <= since) found = i; });
  return found;
}

// season: the season now. since: ISO time of the last visit.
// brackets: [{ key, title }] to compare (in order).
// Returns null when there's nothing to say, otherwise
// { since, started, places: [...], mushers: [...], more } where each item is
// { text, player? } (player: whose color to show).
export function changesSince(season, since, brackets) {
  const history = season.history;
  if (!since || !history?.frames?.length || !season.standings?.length) return null;
  const last = history.frames.at(-1).at;
  if (since >= last) return null; // nothing new in the standings since then
  const f = frameAtOrBefore(history, since);
  const then = f >= 0 ? seasonAtFrame(season, history, f, season.overrides) : { ...season, standings: [], frozen: false };
  const name = new Map(season.config.players.map((p) => [p.id, p.name]));

  // Lead changes in each bracket, and other places in the first one.
  const before = scoreSeason(then);
  const now = scoreSeason(season);
  const places = [];
  for (const b of brackets) {
    const rowsNow = now[b.key];
    if (!Array.isArray(rowsNow)) continue;
    const rankThen = new Map((before[b.key] ?? []).map((r) => [r.player, r.rank]));
    const leaders = rowsNow.filter((r) => r.rank === 1);
    const leadersThen = (before[b.key] ?? []).filter((r) => r.rank === 1).map((r) => r.player);
    const newLead = leaders.filter((r) => !leadersThen.includes(r.player));
    if (newLead.length) {
      const who = leaders.map((r) => name.get(r.player)).join(' and ');
      places.push({ text: `${who} ${leaders.length > 1 ? 'are tied for' : 'took'} the lead in ${b.title}${f < 0 ? '' : leadersThen.length ? ` (was ${leadersThen.map((p) => name.get(p)).join(' and ')})` : ''}.`, player: leaders[0].player });
    }
    // Other places only for the first bracket (Total Score), to keep it short.
    if (b !== brackets[0]) continue;
    for (const r of rowsNow) {
      const was = rankThen.get(r.player);
      if (r.rank == null || was == null || r.rank === was || r.rank === 1) continue;
      places.push({ text: `${name.get(r.player)} ${r.rank < was ? 'moved up' : 'dropped'} to ${ordinal(r.rank)} in ${b.title} (was ${ordinal(was)}).`, player: r.player });
    }
  }

  // Drafted mushers who finished, scratched or moved on.
  const picks = pickedBy(season);
  const mushers = [];
  let moved = 0;
  for (const [id, owners] of picks) {
    if (!season.roster.mushers.some((m) => m.id === id)) continue;
    const a = musherResult(then, id);
    const b = musherResult(season, id);
    const player = owners[0].player;
    const whose = `${name.get(player)}’s`;
    if (b.status === STATUS.FINISHED && a.status !== STATUS.FINISHED) {
      // The podium first, then scratches, then other finishers.
      mushers.push({ order: (b.pos ?? 999) <= 3 ? b.pos : 100 + (b.pos ?? 999), text: `${whose} ${b.name} finished ${ordinal(b.pos)}.`, player });
    } else if (b.status === STATUS.SCRATCHED && a.status !== STATUS.SCRATCHED) {
      mushers.push({ order: 50, text: `${whose} ${b.name} scratched${b.checkpoint ? ` at ${b.checkpoint}` : ''}.`, player });
    } else if (b.status === STATUS.RACING && b.checkpoint && b.checkpoint !== a.checkpoint) {
      moved += 1;
    }
  }
  mushers.sort((x, y) => x.order - y.order);
  const shown = mushers.slice(0, MAX_MUSHER_ITEMS).map(({ text, player }) => ({ text, player }));
  if (!places.length && !mushers.length && !moved) return null;
  return {
    since,
    started: f < 0,
    places,
    mushers: shown,
    more: mushers.length - shown.length,
    moved,
  };
}
