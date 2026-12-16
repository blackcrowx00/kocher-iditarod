// Draft Room (#/draft, or #/<year>/draft). Built to be screen-shared over Zoom.
//
// On an organizer's device (a GitHub token saved by Organizer tools) it runs
// the draft: the order draw, each pick (saved as its own commit the moment it
// is confirmed, so a crash or reload resumes where it stopped), undo, the
// finish-time guesses, and locking. Anywhere else it is a read-only board that
// follows the public files, about a minute behind.
import { h } from '../dom.js';
import { createSession } from '../admin/session.js';
import * as D from '../../lib/draft.js';
import { setLocked, slotLabel, slotsFor } from '../../lib/admin.js';
import { formatGuess, ordinal } from '../../lib/format.js';

const VIEWER_REFRESH_MS = 20 * 1000;
const now = () => new Date().toISOString();

// 1..ROLL_MAX from the browser's cryptographic random source.
function cryptoRoll() {
  const a = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / D.ROLL_MAX) * D.ROLL_MAX; // no modulo bias
  do crypto.getRandomValues(a); while (a[0] >= limit);
  return (a[0] % D.ROLL_MAX) + 1;
}

const button = (text, onclick, { kind = '', disabled = false } = {}) =>
  h('button', { type: 'button', class: `btn ${kind}`.trim(), onclick, disabled }, text);

// "Round 2 · Top mushers", "Round 4 · Rookies: primary", "Round 6 · Red Lantern".
function roundName(turn) {
  const k = D.ROUND_KINDS[turn.kind];
  const extra = turn.slot === 'rookiePrimary' ? ': primary' : turn.slot === 'rookieBackup' ? ': backup' : '';
  return `Round ${turn.round} · ${k.title}${extra}`;
}
const pastLabel = (r) => `${r.year}: ${r.status === 'Scratched' ? 'scratched' : r.pos ? ordinal(r.pos) : r.status.toLowerCase()}`;

export function renderDraft({ year, index, getSeason, onSaved }) {
  const root = h('div', { class: 'draft-room' });
  const st = {
    session: null, // set when this device can save
    data: null, // { config, roster, picks }
    past: new Map(),
    flash: null,
    selected: null, // musher id waiting for confirmation
    search: '',
    filter: 'all',
    reveal: false, // play the roll reveal after a fresh draw
    saving: false,
    timer: null,
  };
  const organizer = () => !!st.session;

  // ---- Data --------------------------------------------------------------------

  async function loadPast() {
    const years = index.seasons.filter((y) => y < year);
    const seasons = await Promise.all(years.map((y) => getSeason(y).then((s) => ({ year: y, roster: s.roster, standings: s.standings })).catch(() => null)));
    st.past = D.pastResults(seasons.filter(Boolean));
  }

  function fromSession() {
    const s = st.session;
    st.data = { config: s.val('config'), roster: s.val('roster') ?? { mushers: [] }, picks: s.val('picks') ?? { locked: false, picks: [] } };
  }

  async function loadPublic() {
    const season = await getSeason(year, { fresh: true });
    st.data = { config: season.config, roster: season.roster, picks: season.picks ?? { locked: false, picks: [] } };
  }

  async function start() {
    const session = createSession();
    if (session.settings?.token) {
      try {
        await session.connect(session.settings);
        if (session.year !== year) await session.load(year);
        st.session = session;
        fromSession();
      } catch (err) {
        st.flash = { kind: 'error', text: `Couldn’t connect to GitHub (${err.message}), so this is the read-only board. Open Organizer tools to fix the connection.` };
      }
    }
    if (!st.data) await loadPublic();
    await loadPast();
    draw();
    if (!organizer()) {
      st.timer = setInterval(async () => {
        if (document.visibilityState !== 'visible' || st.data?.picks?.locked) return;
        try { await loadPublic(); draw(); } catch { /* try again next time */ }
      }, VIEWER_REFRESH_MS);
    }
  }

  // Save a new picks.json. Every action re-reads GitHub first, so a stale
  // screen can never overwrite a pick made elsewhere.
  async function act(label, change) {
    if (st.saving) return;
    st.saving = true;
    st.flash = { kind: 'info', text: 'Saving…' };
    draw();
    try {
      await st.session.load(year);
      fromSession();
      const next = change(st.data.picks);
      await st.session.save(label, { picks: next });
      onSaved?.(year);
      fromSession();
      st.flash = null;
      st.selected = null;
    } catch (err) {
      console.warn(err);
      try { await st.session.load(year); fromSession(); } catch { /* keep what we have */ }
      st.flash = { kind: 'error', text: err.message, list: err.problems };
    } finally {
      st.saving = false;
      draw();
    }
  }

  // ---- Pieces ------------------------------------------------------------------

  const players = () => new Map(st.data.config.players.map((p) => [p.id, p]));
  const mushers = () => new Map(st.data.roster.mushers.map((m) => [m.id, m]));

  function nameTag(player, cls = 'draft-player') {
    return h('span', { class: cls, style: { '--c': player?.color ?? '#94a3b8' } }, player?.name ?? '?');
  }

  function flashBox() {
    if (!st.flash) return null;
    const f = st.flash;
    return h('div', { class: `flash ${f.kind}`, role: f.kind === 'error' ? 'alert' : 'status' },
      h('p', null, f.text),
      f.list?.length ? h('ul', null, f.list.map((t) => h('li', null, t))) : null,
      f.kind === 'error' ? button('Dismiss', () => { st.flash = null; draw(); }, { kind: 'small' }) : null);
  }

  function head(status) {
    const lockedByHand = status.stage === 'draw' && st.data.picks.locked;
    const stageText = lockedByHand ? 'Draft complete' : {
      draw: 'Order draw',
      picking: `Pick ${status.made.length + 1} of ${status.turns.length}`,
      guesses: 'Finish-time guesses',
      locked: 'Draft complete',
    }[status.stage];
    return h('div', { class: 'draft-head' },
      h('h1', null, `${year} Draft`),
      h('span', { class: 'draft-stage' }, stageText),
      h('div', { class: 'draft-head-actions' },
        button(document.body.classList.contains('presenting') ? 'Exit full screen' : 'Full screen', togglePresent, { kind: 'small' })));
  }

  function togglePresent() {
    const on = !document.body.classList.contains('presenting');
    document.body.classList.toggle('presenting', on);
    if (on) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen?.();
    draw();
  }

  function orderPanel(status) {
    const draw = status.lastDraw;
    const P = players();
    if (!draw) return null;
    const finalRolls = new Map();
    for (const round of draw.rounds) for (const r of round) finalRolls.set(r.player, [...(finalRolls.get(r.player) ?? []), r.roll]);
    return h('section', { class: `card draft-order${st.reveal ? ' revealing' : ''}` },
      h('h2', null, 'Draft order'),
      h('ol', { class: 'order-list' }, status.order.map((id, i) => h('li', { class: 'order-item', style: { '--c': P.get(id)?.color, '--i': status.order.length - 1 - i } },
        h('span', { class: 'order-place' }, ordinal(i + 1)),
        nameTag(P.get(id)),
        h('span', { class: 'order-roll', 'aria-label': `rolled ${finalRolls.get(id).join(', then ')}` }, finalRolls.get(id).join(' → '))))),
      draw.rounds.length > 1 ? h('p', { class: 'muted' }, 'Tied rolls were rolled again.') : null,
      h('p', { class: 'muted' }, `Highest roll picks first, out of ${D.ROLL_MAX}. ${D.draftSettings(st.data.config).snake ? 'The order reverses every round (snake).' : ''}`));
  }

  function drawStage() {
    const blocked = (st.data.picks.picks ?? []).some((p) => p.main?.length || p.rookiePrimary || p.rookieBackup || p.redLantern);
    const ready = st.data.roster.mushers.length > 0;
    return h('section', { class: 'card draft-draw' },
      h('h2', null, 'Who picks first?'),
      h('p', null, `Each player gets a random number from 1 to ${D.ROLL_MAX}. Highest picks first. Ties roll again.`),
      h('h3', null, 'What we’re drafting'),
      planStrip({ stage: 'draw', next: null }),
      h('div', { class: 'draw-players' }, st.data.config.players.map((p) => nameTag(p, 'draft-player big'))),
      organizer()
        ? h('div', { class: 'actions' },
          button('Draw the order', () => { st.reveal = true; act('Draft order draw', (picks) => D.startDraft(picks, st.data.config, cryptoRoll, { at: now() })); },
            { kind: 'primary big', disabled: blocked || !ready || st.saving }))
        : h('p', { class: 'muted' }, 'Waiting for the organizer to draw the order.'),
      blocked ? h('p', { class: 'warn' }, 'Some picks were already entered in Organizer tools. Clear them there before drawing.') : null,
      !ready ? h('p', { class: 'warn' }, 'The musher list is empty. Add mushers in Organizer tools first.') : null);
  }

  // What every round is for, with the current one lit: the callout for the room.
  function planStrip(status) {
    const set = D.draftSettings(st.data.config);
    const slots = slotsFor(set.mainPicks, set.rookiePicks, set.redLanternPicks);
    const groups = [];
    slots.forEach((slot, i) => {
      const kind = D.kindOf(slot);
      const last = groups.at(-1);
      if (last?.kind === kind) last.rounds.push(i + 1);
      else groups.push({ kind, rounds: [i + 1] });
    });
    groups.push({ kind: 'guess', rounds: [] });
    const current = status.next?.round ?? null;
    const done = (g) => (g.kind === 'guess' ? status.stage === 'locked' : status.stage !== 'draw' && (current == null || g.rounds.at(-1) < current));
    const label = (g) => (g.kind === 'guess' ? 'Finish-time guesses' : D.ROUND_KINDS[g.kind].title);
    const sub = (g) => (g.kind === 'guess' ? 'Closest to the winner’s time'
      : `${g.rounds.length > 1 ? `Rounds ${g.rounds[0]}–${g.rounds.at(-1)}` : `Round ${g.rounds[0]}`}${g.kind === 'main' ? ' · no rookies' : g.kind === 'rookie' ? ' · primary, then backup' : ' · anyone left'}`);
    return h('ol', { class: 'draft-plan', 'aria-label': 'What we’re drafting' }, groups.map((g) => {
      const now = g.kind === 'guess' ? status.stage === 'guesses' : current != null && g.rounds.includes(current);
      return h('li', { class: `plan-step${now ? ' now' : ''}${done(g) && !now ? ' done' : ''}`, 'aria-current': now ? 'step' : null },
        h('span', { class: 'plan-title' }, label(g)), h('span', { class: 'plan-sub' }, sub(g)));
    }));
  }

  function clock(status) {
    const P = players();
    const t = status.next;
    const upcoming = status.turns.slice(t.n, t.n + Math.max(3, status.order.length));
    return h('section', { class: 'card on-clock', style: { '--c': P.get(t.player)?.color } },
      h('p', { class: 'clock-label' }, 'On the clock'),
      h('p', { class: 'clock-name' }, P.get(t.player)?.name),
      h('p', { class: 'clock-sub' }, `${roundName(t)} · pick ${t.n} of ${status.turns.length}`),
      h('p', { class: 'clock-what' }, D.ROUND_KINDS[t.kind].pool),
      upcoming.length ? h('div', { class: 'up-next' }, h('span', { class: 'muted' }, 'Up next:'),
        upcoming.map((u) => h('span', { class: `chip${u.round !== t.round ? ' next-round' : ''}`, style: { '--c': P.get(u.player)?.color } },
          h('span', { class: 'dot', 'aria-hidden': 'true' }), P.get(u.player)?.name))) : null);
  }

  function confirmBar(status) {
    if (!st.selected) return null;
    const m = mushers().get(st.selected);
    const p = players().get(status.next.player);
    return h('div', { class: 'confirm-bar', role: 'dialog', 'aria-label': 'Confirm pick', style: { '--c': p.color } },
      h('p', null, h('strong', null, p.name), ' picks ', h('strong', null, m.name), '?'),
      h('div', { class: 'actions' },
        button(`Confirm ${m.name}`, () => act(`${p.name} picks ${m.name}`, (picks) => {
          // Re-read from GitHub just now: if a pick was made elsewhere in the
          // meantime, don't give this musher to the wrong player.
          if (D.draftStatus(picks, st.data.config, st.data.roster).next?.n !== status.next.n) {
            throw new Error('The board changed on GitHub since this screen last loaded. Check who is on the clock and pick again.');
          }
          return D.makePick(picks, st.data.config, st.data.roster, m.id, { at: now() });
        }), { kind: 'primary big', disabled: st.saving }),
        button('Cancel', () => { st.selected = null; draw(); }, { disabled: st.saving })));
  }

  function available(status) {
    const t = status.next;
    const pool = status.available;
    const q = st.search.trim().toLowerCase();
    // Main and rookie rounds already list only the right mushers; the Red
    // Lantern round takes anyone, so it gets the filters.
    const filtered = t.kind === 'redLantern';
    const filter = filtered ? st.filter : 'all';
    const list = pool
      .filter((m) => filter === 'all' || (filter === 'rookies' ? m.rookie : !m.rookie))
      .filter((m) => !q || m.name.toLowerCase().includes(q) || String(m.bib ?? '') === q)
      .sort((a, b) => a.name.localeCompare(b.name));
    const search = h('input', {
      type: 'search', class: 'draft-search', placeholder: 'Search name or bib', value: st.search, 'aria-label': 'Search mushers',
      oninput: (e) => { st.search = e.target.value; const pos = e.target.selectionStart; draw(); const el = root.querySelector('.draft-search'); el?.focus(); el?.setSelectionRange(pos, pos); },
    });
    const filterBtn = (key, label) => h('button', {
      type: 'button', class: `filter${filter === key ? ' active' : ''}`, 'aria-pressed': String(filter === key),
      onclick: () => { st.filter = key; draw(); },
    }, label);
    return h('section', { class: 'card draft-pool' },
      h('h2', null, { main: 'Available veterans', rookie: 'Available rookies', redLantern: 'Anyone left' }[t.kind]),
      h('div', { class: 'filters' }, search,
        filtered ? [filterBtn('all', 'All'), filterBtn('vets', 'Veterans'), filterBtn('rookies', 'Rookies')] : null,
        h('span', { class: 'count muted' }, `${list.length} of ${pool.length}`)),
      list.length ? h('ul', { class: 'pool-list' }, list.map((m) => {
        const past = D.pastFor(st.past, m);
        const inner = [
          h('span', { class: 'pool-name' }, m.name, m.rookie ? h('span', { class: 'tag rookie' }, 'Rookie') : null),
          h('span', { class: 'pool-sub' }, [m.bib ? `Bib ${m.bib}` : null, past.length ? past.slice(0, 2).map(pastLabel).join(' · ') : (m.rookie ? 'First Iditarod' : null)].filter(Boolean).join(' · ') || ' '),
        ];
        return h('li', null, organizer()
          ? h('button', { type: 'button', class: `pool-item${st.selected === m.id ? ' selected' : ''}`, disabled: st.saving, onclick: () => { st.selected = m.id; draw(); root.querySelector('.confirm-bar')?.scrollIntoView({ block: 'nearest' }); } }, inner)
          : h('div', { class: 'pool-item' }, inner));
      })) : h('p', { class: 'muted' }, 'No one matches.'));
  }

  // Picks typed in by hand (or a draft from before the Draft Room): show them
  // on the same board, with no draft controls.
  function handPicksStatus() {
    const set = D.draftSettings(st.data.config);
    const slots = slotsFor(set.mainPicks, set.rookiePicks, set.redLanternPicks);
    const order = st.data.config.players.map((p) => p.id);
    const made = [];
    for (const e of st.data.picks.picks ?? []) {
      slots.forEach((slot, i) => {
        const id = slot.startsWith('main') ? e.main?.[i] : e[slot];
        if (id) made.push({ round: i + 1, player: e.player, slot, musher: id });
      });
    }
    const turns = slots.map((slot, i) => ({ round: i + 1, slot, kind: D.kindOf(slot) }));
    const guesses = Object.fromEntries(order.map((id) => [id, (st.data.picks.picks ?? []).find((p) => p.player === id)?.finishGuess ?? null]));
    return { stage: 'locked', order, made, turns, next: null, rounds: slots.length, guesses, legacy: true };
  }

  function boardPanel(status) {
    const P = players();
    const M = mushers();
    const order = status.order;
    const cell = new Map(status.made.map((p) => [`${p.round}:${p.player}`, p]));
    const rounds = Array.from({ length: status.rounds }, (_, i) => i + 1);
    const slotOf = (r) => status.turns.find((t) => t.round === r);
    return h('section', { class: 'card draft-board' },
      h('h2', null, 'Draft board'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'board-table' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Round'), order.map((id) => h('th', { scope: 'col', style: { '--c': P.get(id)?.color } }, nameTag(P.get(id)))))),
        h('tbody', null, rounds.map((r) => h('tr', null,
          h('th', { scope: 'row' }, slotOf(r)?.kind === 'main' ? `Top musher ${r}` : slotLabel(slotOf(r)?.slot ?? '')),
          order.map((id) => {
            const p = cell.get(`${r}:${id}`);
            const onClock = status.next && status.next.round === r && status.next.player === id;
            return h('td', { class: onClock ? 'now' : null, style: { '--c': P.get(id)?.color } },
              p ? M.get(p.musher)?.name ?? p.musher : onClock ? 'On the clock' : '');
          })))))),
      organizer() && !status.legacy && status.made.length && !st.data.picks.locked
        ? h('div', { class: 'actions' }, button(`Undo the last pick (${M.get(status.made.at(-1).musher)?.name})`, () => {
          if (!confirm('Take back the last pick? It stays in the draft log as undone.')) return;
          act('Undo the last pick', (picks) => D.undoLastPick(picks, { at: now() }));
        }, { kind: 'quiet', disabled: st.saving }))
        : null,
      organizer() && !status.legacy && !status.made.length && status.order
        ? h('div', { class: 'actions' }, button('Draw the order again', () => {
          if (!confirm('Draw the order again? Both draws are kept in the draft log.')) return;
          st.reveal = true;
          act('Draft order redraw', (picks) => D.startDraft(picks, st.data.config, cryptoRoll, { at: now() }));
        }, { kind: 'quiet', disabled: st.saving }))
        : null);
  }

  function guessPanel(status) {
    const P = players();
    const locked = status.stage === 'locked' || status.legacy;
    return h('section', { class: 'card draft-guesses' },
      h('h2', null, 'Finish-time guesses'),
      h('p', { class: 'muted' }, 'How long will the winner’s race take? Closest guess wins.'),
      h('ul', { class: 'guess-list' }, st.data.config.players.map((p) => {
        const g = status.guesses[p.id];
        if (!organizer() || locked) {
          return h('li', { class: 'guess-row', style: { '--c': p.color } }, nameTag(p), h('span', { class: 'guess-value' }, g ? formatGuess(g) : 'not yet'));
        }
        const days = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 30, value: g?.days ?? '', 'aria-label': `${p.name}: days` });
        const hours = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 23, value: g?.hours ?? '', 'aria-label': `${p.name}: hours` });
        return h('li', { class: 'guess-row', style: { '--c': P.get(p.id).color } }, nameTag(p),
          h('span', { class: 'guess-inputs' }, days, h('span', null, 'days'), hours, h('span', null, 'hours')),
          button(g ? 'Update' : 'Save', () => act(`${p.name}’s finish guess`, (picks) => D.setFinishGuess(picks, p.id, { days: Number(days.value === '' ? NaN : days.value), hours: Number(hours.value === '' ? NaN : hours.value) })), { kind: g ? '' : 'primary', disabled: st.saving }));
      })),
      organizer() && !locked
        ? h('div', { class: 'actions' }, button('Lock the draft', () => {
          if (!confirm('Lock the draft? The picks go on the leaderboard, and later changes need a reason in Organizer tools.')) return;
          act('Lock the draft', (picks) => setLocked(picks, true));
        }, { kind: 'primary big', disabled: !status.guessesDone || st.saving }))
        : null,
      organizer() && !locked && !status.guessesDone ? h('p', { class: 'muted' }, 'Lock the draft once everyone has a guess.') : null,
      locked && st.data.picks.locked ? h('p', null, h('strong', null, 'Locked. '), 'The picks are on the ', h('a', { href: `#/${year}` }, 'leaderboard'), '.') : null);
  }

  // Clear everything after a mock draft (organizer, unlocked only).
  function startOverPanel() {
    if (!organizer() || st.data.picks.locked) return null;
    const p = st.data.picks;
    if (!p.draftLog && !(p.picks ?? []).length) return null;
    return h('div', { class: 'actions start-over' }, button('Start the draft over', () => {
      if (!confirm('Clear the whole draft: the order, every pick and every guess? Use this after a mock draft. The old picks stay in the repository’s history.')) return;
      act('Start the draft over', (picks) => D.resetDraft(picks, { at: now() }));
    }, { kind: 'quiet', disabled: st.saving }));
  }

  // ---- Page --------------------------------------------------------------------

  function draw() {
    if (!st.data?.config) { root.replaceChildren(h('p', { class: 'loading' }, 'Loading…')); return; }
    const status = D.draftStatus(st.data.picks, st.data.config, st.data.roster);
    const parts = [head(status), flashBox()];
    if (!organizer() && !st.data.picks.locked) {
      parts.push(h('p', { class: 'muted viewer-note' }, 'Following along: this board refreshes itself and runs about a minute behind the organizer’s screen.'));
    }
    const handPicked = (st.data.picks.picks ?? []).some((p) => p.main?.length || p.rookiePrimary || p.rookieBackup || p.redLantern);
    if (status.stage === 'draw' && handPicked) {
      const hs = handPicksStatus();
      parts.push(h('p', { class: 'muted' }, st.data.picks.locked
        ? 'This draft was entered by hand, so there is no order draw or pick-by-pick log.'
        : 'Picks were entered by hand in Organizer tools. To run the draft here, clear them there first.'));
      parts.push(boardPanel(hs), guessPanel(hs));
    } else if (status.stage === 'draw') parts.push(drawStage());
    else {
      if (status.stage === 'picking') {
        parts.push(clock(status), planStrip(status));
        if (organizer()) parts.push(confirmBar(status));
        if (!status.made.length) parts.push(orderPanel(status));
        parts.push(h('div', { class: 'draft-cols' }, available(status), boardPanel(status)));
      } else {
        parts.push(planStrip(status), boardPanel(status), guessPanel(status), orderPanel(status));
      }
    }
    parts.push(startOverPanel());
    root.replaceChildren(...parts.filter(Boolean));
    if (st.reveal) setTimeout(() => { st.reveal = false; }, 4000);
  }

  // Leaving full screen with Esc also leaves presenting mode.
  const onFs = () => { if (!document.fullscreenElement && document.body.classList.contains('presenting')) { document.body.classList.remove('presenting'); draw(); } };
  document.addEventListener('fullscreenchange', onFs);

  draw();
  start().catch((err) => {
    console.error(err);
    root.replaceChildren(h('section', { class: 'notice' }, h('h2', null, 'Couldn’t open the Draft Room'), h('p', null, `${err.message}. Try reloading the page.`)));
  });

  root.cleanup = () => {
    clearInterval(st.timer);
    document.removeEventListener('fullscreenchange', onFs);
    document.body.classList.remove('presenting');
  };
  return root;
}

