// The Trail tab: where everyone's mushers are, on a map of Alaska or on a
// straight trail line, with a replay of the race from history.json.
// Dots are drafted mushers in their owner's color (with the owner's initial,
// so color is never the only clue). Everything on the map is also in the
// lists below it.
import { h } from '../dom.js';
import { musherResult, STATUS } from '../../lib/scoring.js';
import { pickedBy, seasonPhase, PHASE } from '../../lib/season.js';
import { placeOnRoute } from '../../lib/route.js';
import { seasonAtFrame } from '../../lib/history.js';
import { routeBounds, makeProjection, pathData, clusterOffsets, placeLabels, clampView, fitView, zoomView, inkOn, mergeSpots } from '../../lib/map.js';
import { scoreSeason } from '../../lib/scoring.js';
import { ordinal } from '../../lib/format.js';
import { phaseBanner, playerChip, playersById } from '../ui.js';
import { posLabel } from '../brackets.js';
import { LINKS } from '../links.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const SLOT = { main: null, rookiePrimary: 'Rookie', rookieBackup: 'Backup rookie', redLantern: 'Red Lantern' };
const DOT_PX = 10;      // dot radius on screen
const HIT_PX = 22;      // tap area radius on screen (44px across)
const LABEL_PX = 12;    // checkpoint label size on screen
const PLAY_MS = 650;

let outline = null; // app/map/alaska.json, loaded once
function loadOutline() {
  outline ??= fetch('app/map/alaska.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return outline;
}

function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v);
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

const timeFmt = (iso) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function raceDay(season, iso) {
  const start = season.config.race?.start;
  if (!start || !iso) return null;
  const days = Math.floor((Date.parse(iso) - Date.parse(`${start}T00:00:00`)) / 86400000) + 1;
  return days >= 1 ? days : null;
}

function placeText(m, place, route) {
  if (m.status === STATUS.NOT_STARTED) return 'Not started';
  if (m.status === STATUS.FINISHED) return `Finished · ${posLabel(m)}`;
  const cp = route.checkpoints[place.index];
  const where = place.known ? `${cp.name} · mile ${cp.mile}` : (m.checkpoint ?? 'Unknown checkpoint');
  if (m.status === STATUS.SCRATCHED) return `Scratched at ${where}`;
  return `${posLabel(m)} · ${where}`;
}

export function renderTrail(season) {
  const route = season.route;
  if (!route) {
    return { nodes: h('section', { class: 'notice' }, h('h2', null, 'No route yet'), h('p', null, 'The trail map appears once the route is known.')) };
  }
  const players = playersById(season);
  const order = season.config.players.map((p) => p.id);
  const picks = pickedBy(season);
  const history = season.history?.frames?.length >= 2 ? season.history : null;
  const lastFrame = history ? history.frames.length - 1 : 0;
  const started = [PHASE.LIVE, PHASE.FINAL].includes(seasonPhase(season));

  const state = {
    view: 'map',
    frame: null,           // null = now; otherwise a history frame index
    hidden: new Set(),     // player ids not shown
    others: false,         // show undrafted mushers too
    selected: null,        // musher id
    playing: null,         // interval id
  };

  // ---- What's where -------------------------------------------------------
  function snapshot() {
    const at = state.frame == null ? season : seasonAtFrame(season, history, state.frame, season.overrides);
    const list = season.roster.mushers.filter((m) => m.class !== 'expedition').map((m) => {
      const r = musherResult(at, m.id);
      const owners = picks.get(m.id) ?? [];
      return { ...r, owners, place: placeOnRoute(route, r) };
    });
    return { at, list };
  }

  // ---- Controls -------------------------------------------------------------
  const viewButtons = [['map', 'Map'], ['line', 'Trail line']].map(([key, label]) =>
    h('button', { type: 'button', class: 'filter', 'aria-pressed': 'false', onclick: () => { state.view = key; update(); } }, label));
  const playerButtons = order.map((id) => {
    const p = players.get(id);
    return h('button', {
      type: 'button', class: 'filter player-filter', 'aria-pressed': 'true', style: { '--c': p.color },
      onclick: () => { if (state.hidden.has(id)) state.hidden.delete(id); else state.hidden.add(id); update(); },
    }, h('span', { class: 'dot', 'aria-hidden': 'true' }), p.name);
  });
  const othersButton = h('button', { type: 'button', class: 'filter', 'aria-pressed': 'false', onclick: () => { state.others = !state.others; update(); } }, 'Everyone else');

  // Replay
  const slider = history ? h('input', {
    type: 'range', min: 0, max: lastFrame, step: 1, value: lastFrame, class: 'replay-slider', 'aria-label': 'Race replay',
    oninput: (e) => { stop(); const v = Number(e.target.value); state.frame = v === lastFrame ? null : v; update(); },
  }) : null;
  const playButton = history ? h('button', { type: 'button', class: 'btn replay-play', onclick: () => (state.playing ? stop() : play()) }, '▶ Replay') : null;
  const replayLabel = h('span', { class: 'replay-label', 'aria-live': 'polite' });
  function play() {
    if (state.frame == null || state.frame >= lastFrame) state.frame = 0;
    state.playing = setInterval(() => {
      state.frame += 1;
      if (state.frame >= lastFrame) { state.frame = null; stop(); }
      update();
    }, PLAY_MS);
    update();
  }
  function stop() {
    clearInterval(state.playing);
    state.playing = null;
    if (playButton) playButton.textContent = '▶ Replay';
  }

  // ---- Map --------------------------------------------------------------------
  const proj = makeProjection(routeBounds(route, { padLon: 2.4, padLat: 0.8 }));
  const full = { width: proj.width, height: proj.height };
  let vb = { x: 0, y: 0, w: full.width, h: full.height };
  const land = s('g', { class: 'map-land' });
  const rivers = s('g', { class: 'map-rivers' });
  const trailPath = pathData([route.checkpoints.map((c) => [c.lon, c.lat])], proj.project);
  const cpPts = route.checkpoints.map((c) => proj.project([c.lon, c.lat]));
  const labelLayer = s('g', { class: 'map-labels' });
  const cpLayer = s('g', { class: 'map-cps' });
  const dotLayer = s('g', { class: 'map-dots' });
  const svg = s('svg', { class: 'trail-map', viewBox: `0 0 ${full.width} ${full.height}`, role: 'group', 'aria-label': 'Map of the trail. The lists below show the same places.' },
    s('rect', { class: 'map-water', x: -5000, y: -5000, width: 10000 + full.width, height: 10000 + full.height }),
    land, rivers,
    s('path', { class: 'map-trail-casing', d: trailPath }),
    s('path', { class: 'map-trail', d: trailPath }),
    cpLayer, labelLayer, dotLayer);
  loadOutline().then((o) => {
    if (!o) return;
    land.append(s('path', { d: pathData(o.land, proj.project, { closed: true }) }));
    rivers.append(s('path', { d: pathData(o.rivers.map((r) => r.line), proj.project) }));
  });

  const unitsPerPx = () => vb.w / Math.max(1, svg.getBoundingClientRect().width || 340);
  // The view box takes the shape of the map's box on screen (tall on phones).
  const aspect = () => {
    const b = svg.getBoundingClientRect();
    return b.width > 0 && b.height > 0 ? b.width / b.height : full.width / full.height;
  };
  function setView(next) {
    vb = clampView(next, full, full.width / 12, aspect());
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    drawMapMarks();
  }

  let current = null; // last snapshot
  // Where to draw dots. One dot per musher at their checkpoint when there's
  // room; when clusters would run into each other at this zoom, one dot per
  // person (with a count), and checkpoints close together share one spot.
  function spotsFor(u) {
    const byCp = new Map();
    for (const m of current.shown) {
      if (!m.place.known && m.status !== STATUS.NOT_STARTED) continue; // listed below the map instead
      if (!byCp.has(m.place.index)) byCp.set(m.place.index, []);
      byCp.get(m.place.index).push(m);
    }
    const reachOf = (n) => {
      if (!n) return 0;
      const rings = n === 1 ? 0 : Math.ceil((-3 + Math.sqrt(9 + 12 * (n - 1))) / 6);
      return (rings * DOT_PX * 2.15 + DOT_PX + 3) * u;
    };
    const ownerOf = (m) => (m.owners.length ? m.owners[0].player : null);
    const group = (list) => {
      const groups = new Map();
      for (const m of list) {
        const key = `${ownerOf(m)}|${m.status === STATUS.SCRATCHED}`;
        if (!groups.has(key)) groups.set(key, { mushers: [], owner: ownerOf(m), out: m.status === STATUS.SCRATCHED });
        groups.get(key).mushers.push(m);
      }
      return [...groups.values()];
    };
    const base = [...byCp].map(([i, list]) => ({ x: cpPts[i][0], y: cpPts[i][1], cps: [i], list }));
    const singles = base.map((sp) => ({ ...sp, items: sp.list.map((m) => ({ mushers: [m], owner: ownerOf(m), out: m.status === STATUS.SCRATCHED })) }));
    let spots = singles;
    if (mergeSpots(singles, reachOf).length < singles.length) {
      const grouped = base.map((sp) => ({ ...sp, items: group(sp.list) }));
      spots = mergeSpots(grouped, reachOf).map((sp) => {
        const parts = sp.from.map((k) => grouped[k]);
        const list = parts.flatMap((p) => p.list);
        return { x: sp.x, y: sp.y, cps: parts.flatMap((p) => p.cps), list, items: parts.length > 1 ? group(list) : sp.items };
      });
    }
    for (const sp of spots) {
      sp.items.sort((a, b) => (a.owner ? 0 : 1) - (b.owner ? 0 : 1) || (a.out ? 1 : 0) - (b.out ? 1 : 0)
        || order.indexOf(a.owner) - order.indexOf(b.owner) || (a.mushers[0].pos ?? 999) - (b.mushers[0].pos ?? 999));
      sp.reach = reachOf(sp.items.length);
    }
    return { spots, grouped: spots !== singles };
  }

  function drawMapMarks() {
    if (!current || !svg.isConnected) return;
    const u = unitsPerPx();
    const { spots, grouped } = spotsFor(u);
    svg.classList.toggle('grouped', grouped);
    zoomHint.hidden = !grouped;
    const spotOf = new Map(spots.flatMap((sp) => sp.cps.map((i) => [i, sp])));

    // Checkpoints and their labels: start, finish and occupied checkpoints first.
    cpLayer.replaceChildren(...cpPts.map(([x, y], i) => s('circle', { cx: x, cy: y, r: 3.5 * u, class: spotOf.has(i) ? 'cp on' : 'cp' })));
    const fs = LABEL_PX * u;
    const prio = route.checkpoints.map((c, i) => ({ i, p: i === 0 || i === cpPts.length - 1 ? 0 : spotOf.has(i) ? 1 : 2 }))
      .sort((a, b) => a.p - b.p || a.i - b.i);
    const boxes = prio.map(({ i }) => {
      const [x, y] = cpPts[i];
      const w = route.checkpoints[i].name.length * fs * 0.56;
      const sp = spotOf.get(i);
      // Under its dots when it has some; otherwise alternate above and below.
      if (sp) return { i, x, y: Math.max(y, sp.y + sp.reach) + 2 * u, w, h: fs };
      return { i, x, y: i % 2 === 1 ? y + 6 * u : y - 6 * u - fs, w, h: fs };
    });
    const dotBoxes = spots.map((sp) => ({ x: sp.x, y: sp.y - sp.reach, w: sp.reach * 2, h: sp.reach * 2, dot: true }));
    const kept = placeLabels([...dotBoxes, ...boxes]).filter((b) => !b.dot);
    labelLayer.replaceChildren(...kept.map((b) => s('text', {
      x: b.x, y: b.y + fs * 0.85, 'font-size': fs, 'text-anchor': 'middle', class: b.i === 0 || b.i === cpPts.length - 1 ? 'end' : null,
    }, route.checkpoints[b.i].name)));

    // The dots.
    const dots = [];
    for (const sp of spots) {
      const offs = clusterOffsets(sp.items.length, DOT_PX * 2.15 * u);
      const where = [...new Set(sp.cps)].sort((a, b) => a - b).map((i) => route.checkpoints[i].name).join(' to ');
      sp.items.forEach((mark, k) => {
        const [x, y] = [sp.x + offs[k][0], sp.y + offs[k][1]];
        const owner = mark.owner ? players.get(mark.owner) : null;
        const n = mark.mushers.length;
        const r = (owner || n > 1 ? DOT_PX : DOT_PX * 0.55) * u;
        const color = owner?.color ?? '#9fb0c6';
        const selected = mark.mushers.some((m) => m.id === state.selected);
        const label = n === 1
          ? `${mark.mushers[0].name}${owner ? `, ${owner.name}’s` : ''}: ${placeText(mark.mushers[0], mark.mushers[0].place, route)}`
          : `${owner ? `${owner.name}’s` : 'Undrafted'} ${n} mushers${mark.out ? ' (scratched)' : ''} around ${where}: ${mark.mushers.map((m) => m.name).join(', ')}. Tap to zoom in.`;
        const g = s('g', {
          class: `mdot${mark.out ? ' out' : ''}${selected ? ' sel' : ''}${owner ? '' : ' other'}`,
          tabindex: owner || n > 1 ? 0 : null, role: 'button', 'aria-label': label,
        },
        s('title', {}, label),
        // A lone dot gets a full 44px tap area; in a cluster each dot's area stops
        // halfway to its neighbors so a tap lands on the dot it's aimed at.
        s('circle', { class: 'hit', cx: x, cy: y, r: (sp.items.length > 1 ? DOT_PX * 1.07 : HIT_PX) * u }),
        s('circle', { class: 'ring', cx: x, cy: y, r: r + 2 * u }),
        s('circle', { class: 'fill', cx: x, cy: y, r, fill: mark.out ? 'var(--bg)' : color, stroke: mark.out ? color : 'none', 'stroke-width': 2.5 * u }),
        owner && !mark.out ? s('text', { x, y: y + r * 0.38, 'font-size': r * 1.05, 'text-anchor': 'middle', fill: inkOn(color) }, owner.name[0]) : null,
        mark.out ? s('path', { d: `M${x - r * 0.5} ${y - r * 0.5}L${x + r * 0.5} ${y + r * 0.5}M${x + r * 0.5} ${y - r * 0.5}L${x - r * 0.5} ${y + r * 0.5}`, stroke: color, 'stroke-width': 2.2 * u, class: 'x' }) : null,
        n > 1 ? s('g', { class: 'count' },
          s('circle', { cx: x + r * 0.85, cy: y - r * 0.85, r: 7 * u }),
          s('text', { x: x + r * 0.85, y: y - r * 0.85 + 3.4 * u, 'font-size': 9.5 * u, 'text-anchor': 'middle' }, String(n))) : null);
        const act = () => {
          if (n === 1) select(mark.mushers[0].id);
          else setView(zoomView(vb, 2.5, sp.x, sp.y));
        };
        g.addEventListener('click', act);
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
        dots.push([selected ? 2 : owner ? 1 : 0, g]);
      });
    }
    dotLayer.replaceChildren(...dots.sort((a, b) => a[0] - b[0]).map(([, g]) => g));
  }

  // Pan and zoom: drag, pinch, wheel, and the buttons.
  const pointers = new Map();
  let gesture = null;
  const toMap = (clientX, clientY) => {
    const b = svg.getBoundingClientRect();
    return [vb.x + ((clientX - b.left) / b.width) * vb.w, vb.y + ((clientY - b.top) / b.height) * vb.h];
  };
  svg.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) gesture = { moved: 0 };
  });
  svg.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const pts = [...pointers.values()];
    if (pointers.size === 1) {
      const dx = e.clientX - prev[0];
      const dy = e.clientY - prev[1];
      gesture.moved += Math.abs(dx) + Math.abs(dy);
      if (gesture.moved > 4) {
        // Only a real drag captures the pointer, so a tap still reaches the dot.
        if (!svg.hasPointerCapture?.(e.pointerId)) svg.setPointerCapture?.(e.pointerId);
        const u = unitsPerPx();
        setView({ ...vb, x: vb.x - dx * u, y: vb.y - dy * u });
      }
    } else if (pointers.size === 2) {
      const other = pts.find((p) => p !== prev);
      const before = Math.hypot(prev[0] - other[0], prev[1] - other[1]);
      const after = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
      if (before > 0) {
        const [mx, my] = toMap((e.clientX + other[0]) / 2, (e.clientY + other[1]) / 2);
        setView(zoomView(vb, after / before, mx, my));
      }
      gesture.moved = 99;
    }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
  });
  const end = (e) => { pointers.delete(e.pointerId); };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  // A drag shouldn't also select the dot it ended on.
  svg.addEventListener('click', (e) => { if (gesture?.moved > 4) { e.stopPropagation(); e.preventDefault(); } }, true);
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [mx, my] = toMap(e.clientX, e.clientY);
    setView(zoomView(vb, e.deltaY < 0 ? 1.25 : 0.8, mx, my));
  }, { passive: false });
  const zoomBy = (f) => setView(zoomView(vb, f, vb.x + vb.w / 2, vb.y + vb.h / 2));
  const mapControls = h('div', { class: 'map-controls' },
    h('button', { type: 'button', class: 'btn map-btn', 'aria-label': 'Zoom in', onclick: () => zoomBy(1.5) }, '+'),
    h('button', { type: 'button', class: 'btn map-btn', 'aria-label': 'Zoom out', onclick: () => zoomBy(1 / 1.5) }, '−'),
    h('button', { type: 'button', class: 'btn map-btn', 'aria-label': 'Show the whole trail', onclick: () => setView(fitView(full, aspect())) }, '⤢'));
  const zoomHint = h('p', { class: 'map-hint', hidden: true }, 'Each dot is one person’s mushers there (with a count). Tap one or zoom in to see each musher.');
  const mapBox = h('div', { class: 'map-box' }, svg, mapControls, zoomHint);

  // ---- Lists ------------------------------------------------------------------
  const detail = h('div', { class: 'trail-detail', 'aria-live': 'polite' });
  const lineBox = h('ol', { class: 'trail-line' });
  const teams = h('div', { class: 'trail-teams' });
  const scoresNow = h('div', { class: 'trail-scores' });
  const routeNote = h('p', { class: 'muted route-note' });
  const startNote = h('p', { class: 'muted' });

  function select(id) {
    state.selected = state.selected === id ? null : id;
    update();
  }

  function mushersChip(m) {
    const owner = m.owners.length ? players.get(m.owners[0].player) : null;
    return h('button', {
      type: 'button',
      class: `mchip${m.status === STATUS.SCRATCHED ? ' out' : ''}${m.id === state.selected ? ' sel' : ''}${owner ? '' : ' other'}`,
      style: owner ? { '--c': owner.color } : null,
      onclick: () => select(m.id),
    }, owner ? h('span', { class: 'dot', 'aria-hidden': 'true' }) : null, m.name,
    owner ? h('span', { class: 'chip-extra' }, owner.name) : null);
  }

  function update() {
    const snap = snapshot();
    const visible = (m) => (m.owners.length ? m.owners.some((o) => !state.hidden.has(o.player)) : state.others);
    current = { ...snap, shown: snap.list.filter(visible) };

    viewButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(['map', 'line'][i] === state.view)));
    playerButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(!state.hidden.has(order[i]))));
    othersButton.setAttribute('aria-pressed', String(state.others));
    mapBox.hidden = state.view !== 'map';
    lineBox.hidden = state.view !== 'line';

    if (history) {
      const i = state.frame ?? lastFrame;
      slider.value = String(i);
      const at = state.frame == null ? (season.updated ?? history.frames[lastFrame].at) : history.frames[i].at;
      const day = raceDay(season, at);
      replayLabel.textContent = state.frame == null && season.frozen
        ? 'Final results · drag the slider or tap Replay to watch the race again'
        : `${state.frame == null ? 'Latest' : 'Replay'} · ${timeFmt(at)}${day ? ` · Day ${day}` : ''}`;
      if (state.playing) playButton.textContent = '❚❚ Pause';
    }
    routeNote.textContent = `${route.kind ? `${route.kind[0].toUpperCase()}${route.kind.slice(1)} route` : 'Route'}: Willow to Nome, ${route.checkpoints.at(-1).mile} miles${route.milesApprox ? ' (some distances estimated)' : ''}.${season.routeUsual ? ` This is the usual route for ${season.config.year}; it updates when iditarod.com posts this year’s checkpoints.` : ''}`;
    startNote.textContent = started ? '' : 'Everyone is at the start until the race begins.';

    // Scores at this moment (during a replay).
    if (state.frame != null && started) {
      const rows = scoreSeason(snap.at).total;
      scoresNow.replaceChildren(h('span', { class: 'muted' }, 'Total Score at this point: '),
        ...rows.map((r) => playerChip(players.get(r.player), r.rank ? `${ordinal(r.rank)} · ${r.score}` : '—')));
      scoresNow.hidden = false;
    } else {
      scoresNow.hidden = true;
    }

    // Trail line: checkpoints top to bottom, with who's there.
    const byCp = new Map();
    for (const m of current.shown) {
      if (!byCp.has(m.place.index)) byCp.set(m.place.index, []);
      byCp.get(m.place.index).push(m);
    }
    lineBox.replaceChildren(...route.checkpoints.map((c, i) => {
      const here = (byCp.get(i) ?? []).sort((a, b) => (a.pos ?? 999) - (b.pos ?? 999));
      return h('li', { class: here.length ? 'cp-row on' : 'cp-row' },
        h('span', { class: 'cp-mile' }, String(c.mile)),
        h('span', { class: 'cp-node', 'aria-hidden': 'true' }),
        h('span', { class: 'cp-body' }, h('span', { class: 'cp-name' }, c.name),
          here.length ? h('span', { class: 'cp-here' }, here.map(mushersChip)) : null));
    }));

    // Each person's team.
    teams.replaceChildren(...order.filter((id) => !state.hidden.has(id)).map((pid) => {
      const p = players.get(pid);
      const mine = snap.list.filter((m) => m.owners.some((o) => o.player === pid));
      const slotOf = (m) => SLOT[m.owners.find((o) => o.player === pid).slot];
      return h('section', { class: 'team', style: { '--c': p.color } },
        h('h3', null, playerChip(p)),
        mine.length ? h('ul', null, mine.map((m) => h('li', null,
          h('button', { type: 'button', class: `team-row${m.id === state.selected ? ' sel' : ''}${m.status === STATUS.SCRATCHED ? ' out' : ''}`, onclick: () => select(m.id) },
            h('span', { class: 'musher-name' }, m.name, slotOf(m) ? h('span', { class: 'tag' }, slotOf(m)) : null),
            h('span', { class: 'musher-sub' }, placeText(m, m.place, route)))))) : h('p', { class: 'muted' }, 'No picks yet.'));
    }));

    // The selected musher.
    const sel = snap.list.find((m) => m.id === state.selected);
    if (sel) {
      const owner = sel.owners.length ? players.get(sel.owners[0].player) : null;
      detail.replaceChildren(h('div', { class: 'card detail-card', style: owner ? { '--c': owner.color } : null },
        h('strong', { class: 'musher-name' }, sel.name, sel.rookie ? h('span', { class: 'tag rookie' }, 'Rookie') : null),
        h('span', null, placeText(sel, sel.place, route)),
        owner ? h('span', null, playerChip(owner, SLOT[sel.owners[0].slot] ?? 'Top musher')) : h('span', { class: 'muted' }, 'Not drafted'),
        h('button', { type: 'button', class: 'btn quiet', onclick: () => select(sel.id) }, 'Close')));
    } else {
      detail.replaceChildren();
    }
    drawMapMarks();
  }

  // Redraw the map marks when the page width changes (dot sizes are in screen pixels).
  const onResize = () => setView(vb);
  window.addEventListener('resize', onResize);
  requestAnimationFrame(() => { setView(fitView(full, aspect())); update(); });
  update();

  const nodes = [
    h('div', { class: 'page-head' }, h('h1', null, 'Trail'), phaseBanner(season)),
    h('div', { class: 'filters', role: 'group', 'aria-label': 'View' }, viewButtons),
    history ? h('div', { class: 'replay' }, playButton, slider, replayLabel) : null,
    scoresNow,
    startNote,
    mapBox,
    lineBox,
    detail,
    h('div', { class: 'filters trail-who', role: 'group', 'aria-label': 'Whose mushers' }, playerButtons, othersButton),
    routeNote,
    h('h2', { class: 'section-title' }, 'Where everyone’s mushers are'),
    teams,
    h('p', { class: 'muted small links-out' }, 'Map: Natural Earth (public domain). Checkpoints and distances: iditarod.com. ',
      h('a', { href: LINKS.gps, target: '_blank', rel: 'noopener' }, 'Watch live GPS on Iditarod Insider'), ' (needs your own subscription).'),
  ];
  return { nodes, cleanup: () => { stop(); window.removeEventListener('resize', onResize); } };
}
