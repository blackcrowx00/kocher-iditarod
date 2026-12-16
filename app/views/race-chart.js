// "The race so far": each person's place in a bracket over the race, from
// history.json. One line per person in their color, named at its end;
// a crosshair shows everyone's place and score at any moment; the same
// numbers are in a table under the chart.
import { h } from '../dom.js';
import { scoreHistory } from '../../lib/history.js';
import { ordinal } from '../../lib/format.js';
import { inkOn } from '../../lib/map.js';
import { bracketsFor } from '../brackets.js';
import { playersById } from '../ui.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const CHARTED = ['total', 'best', 'rookie', 'redLantern'];
const PAD = { top: 14, right: 86, bottom: 28, left: 40 };
const ROW = 46; // height per place

// What a score means in each bracket (all are "lower is better").
function scoreText(key, score) {
  if (score == null) return '—';
  if (key === 'total') return `${score} pts`;
  if (key === 'redLantern') return score >= Number.MAX_SAFE_INTEGER ? 'scratched' : `musher ${ordinal(-score)}`;
  return `musher ${ordinal(score)}`;
}

function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v);
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

const dayFmt = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const timeFmt = (ms) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Midnights (local) between two times, for the x-axis ticks.
function dayTicks(t0, t1) {
  const out = [];
  const d = new Date(t0);
  d.setHours(24, 0, 0, 0);
  for (; d.getTime() <= t1; d.setDate(d.getDate() + 1)) out.push(d.getTime());
  return out;
}

export function renderRaceChart(season) {
  const history = season.history;
  if (!history || history.frames.length < 2) return null;
  const series = scoreHistory(season, history, season.overrides);
  const brackets = bracketsFor(season).filter((b) => CHARTED.includes(b.key) && series.brackets[b.key]);
  if (!brackets.length) return null;
  const players = playersById(season);
  const order = season.config.players.map((p) => p.id);
  const times = series.at.map((t) => Date.parse(t));
  const n = order.length;

  const state = { bracket: brackets[0].key, focus: null, at: null };

  const bracketButtons = brackets.map((b) => h('button', {
    type: 'button', class: 'filter', 'aria-pressed': 'false', onclick: () => { state.bracket = b.key; draw(); },
  }, b.title));
  const legend = order.map((id) => {
    const p = players.get(id);
    return h('button', {
      type: 'button', class: 'filter legend-btn', style: { '--c': p.color }, 'aria-pressed': 'false',
      title: `Highlight ${p.name}`,
      onclick: () => { state.focus = state.focus === id ? null : id; draw(); },
    }, h('span', { class: 'line-key', 'aria-hidden': 'true' }), p.name);
  });
  const svg = s('svg', { class: 'race-chart', role: 'img' });
  const tip = h('div', { class: 'chart-tip', hidden: true });
  const plot = h('div', { class: 'chart-plot', tabindex: 0, 'aria-label': 'Chart. Use the left and right arrow keys to step through the race.' }, svg, tip);
  const tableBody = h('tbody');
  const tableHead = h('tr');

  // Place 1..n; ties share a place, so nudge tied lines apart a little.
  function pointsFor(key) {
    const data = series.brackets[key];
    return order.map((id) => ({ id, pts: (data[id] ?? []).map((v, i) => ({ i, t: times[i], rank: v?.rank ?? null, score: v?.score ?? null })) }));
  }

  function draw() {
    const width = Math.max(300, Math.round(plot.getBoundingClientRect().width || 600));
    const height = PAD.top + PAD.bottom + ROW * (n - 1) + 12;
    const t0 = times[0];
    const t1 = times.at(-1);
    const x = (t) => PAD.left + ((t - t0) / Math.max(1, t1 - t0)) * (width - PAD.left - PAD.right);
    const y = (rank) => PAD.top + 6 + (rank - 1) * ROW;
    const lines = pointsFor(state.bracket);
    const bracket = brackets.find((b) => b.key === state.bracket);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    svg.setAttribute('aria-label', `${bracket.title}: each person’s place from ${timeFmt(t0)} to ${timeFmt(t1)}. The table below has every value.`);

    // Nudge for ties at each moment.
    const nudge = new Map();
    times.forEach((_, i) => {
      const byRank = new Map();
      for (const l of lines) {
        const r = l.pts[i]?.rank;
        if (r == null) continue;
        if (!byRank.has(r)) byRank.set(r, []);
        byRank.get(r).push(l.id);
      }
      for (const ids of byRank.values()) ids.forEach((id, k) => nudge.set(`${id}:${i}`, (k - (ids.length - 1) / 2) * 5));
    });
    const yAt = (id, p) => y(p.rank) + (nudge.get(`${id}:${p.i}`) ?? 0);

    const grid = s('g', { class: 'chart-grid' },
      Array.from({ length: n }, (_, k) => [
        s('line', { x1: PAD.left, x2: width - PAD.right, y1: y(k + 1), y2: y(k + 1) }),
        s('text', { x: PAD.left - 8, y: y(k + 1) + 4, 'text-anchor': 'end' }, ordinal(k + 1)),
      ]),
      (() => {
        // Keep the date labels about 64px apart.
        const ticks = dayTicks(t0, t1);
        const every = Math.max(1, Math.ceil(64 / ((width - PAD.left - PAD.right) / Math.max(1, ticks.length))));
        return ticks.filter((_, k) => k % every === 0).map((t) => s('text', { x: x(t), y: height - 8, 'text-anchor': 'middle' }, dayFmt(t)));
      })());
    const drawn = lines.map((l) => {
      const p = players.get(l.id);
      const pts = l.pts.filter((q) => q.rank != null);
      if (!pts.length) return null;
      const d = pts.map((q, k) => `${k ? 'L' : 'M'}${x(q.t).toFixed(1)} ${yAt(l.id, q).toFixed(1)}`).join('');
      const last = pts.at(-1);
      const dim = state.focus && state.focus !== l.id;
      const dark = inkOn(p.color) === '#ffffff';
      return s('g', { class: `chart-line${dim ? ' dim' : ''}${state.focus === l.id ? ' focus' : ''}` },
        dark ? s('path', { class: 'casing', d }) : null,
        s('path', { class: 'stroke', d, stroke: p.color }),
        s('circle', { class: 'end', cx: x(last.t), cy: yAt(l.id, last), r: 4.5, fill: p.color }),
        s('text', { class: 'end-label', x: x(last.t) + 10, y: yAt(l.id, last) + 4 }, p.name));
    });
    const cross = s('g', { class: 'chart-cross' });
    svg.replaceChildren(grid, ...drawn.filter(Boolean), cross);

    // Crosshair and tooltip at a frame.
    function showAt(i) {
      if (i == null) { cross.replaceChildren(); tip.hidden = true; return; }
      state.at = i;
      const cx = x(times[i]);
      const rows = lines.map((l) => ({ l, p: l.pts[i] })).filter((r) => r.p?.rank != null).sort((a, b) => a.p.rank - b.p.rank);
      cross.replaceChildren(s('line', { x1: cx, x2: cx, y1: PAD.top - 6, y2: height - PAD.bottom + 4 }),
        ...rows.map((r) => s('circle', { cx, cy: yAt(r.l.id, r.p), r: 5, fill: players.get(r.l.id).color })));
      tip.replaceChildren(h('div', { class: 'tip-time' }, timeFmt(times[i])),
        ...rows.map((r) => h('div', { class: 'tip-row' },
          h('span', { class: 'line-key', style: { '--c': players.get(r.l.id).color }, 'aria-hidden': 'true' }),
          h('strong', null, `${ordinal(r.p.rank)} · ${scoreText(state.bracket, r.p.score)}`),
          h('span', { class: 'muted' }, players.get(r.l.id).name))));
      tip.hidden = false;
      const left = Math.min(Math.max(cx + 12, 0), width - 170);
      tip.style.left = `${cx > width - 190 ? cx - 182 : left}px`;
    }
    plot.onpointermove = (e) => {
      const b = svg.getBoundingClientRect();
      const px = ((e.clientX - b.left) / b.width) * width;
      let best = 0;
      times.forEach((t, i) => { if (Math.abs(x(t) - px) < Math.abs(x(times[best]) - px)) best = i; });
      showAt(best);
    };
    plot.onpointerleave = (e) => { if (e.pointerType === 'mouse') showAt(null); };
    plot.onkeydown = (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const i = state.at ?? times.length - 1;
      showAt(Math.min(times.length - 1, Math.max(0, i + (e.key === 'ArrowRight' ? 1 : -1))));
    };
    plot.onblur = () => showAt(null);
    if (state.at != null && !tip.hidden) showAt(state.at);

    bracketButtons.forEach((b, k) => b.setAttribute('aria-pressed', String(brackets[k].key === state.bracket)));
    legend.forEach((b, k) => b.setAttribute('aria-pressed', String(state.focus === order[k])));

    // The table view.
    tableHead.replaceChildren(h('th', { scope: 'col' }, 'When'), ...order.map((id) => h('th', { scope: 'col' }, players.get(id).name)));
    tableBody.replaceChildren(...times.map((t, i) => h('tr', null,
      h('th', { scope: 'row' }, timeFmt(t)),
      ...lines.map((l) => h('td', null, l.pts[i]?.rank != null ? `${ordinal(l.pts[i].rank)} · ${scoreText(state.bracket, l.pts[i].score)}` : '—')))));
  }

  const observer = new ResizeObserver(() => draw());
  observer.observe(plot);
  requestAnimationFrame(draw);

  const node = h('section', { class: 'card race-so-far' },
    h('header', { class: 'card-head' }, h('h2', null, 'The race so far'),
      h('p', { class: 'rule' }, 'Each person’s place over the race. Tap a name to follow one person; touch or hover the chart for scores.')),
    h('div', { class: 'filters', role: 'group', 'aria-label': 'Bracket' }, bracketButtons),
    h('div', { class: 'filters', role: 'group', 'aria-label': 'Highlight a person' }, legend),
    plot,
    h('details', { class: 'sub chart-table' }, h('summary', null, 'Show as a table'),
      h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, tableHead), tableBody))));
  return { node, cleanup: () => observer.disconnect() };
}
