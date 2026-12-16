// Organizer tools (#/admin). Every change is saved as one commit to the
// repository through GitHub's API, using a token kept only in this browser.
// Nothing here uploads files by hand: the page reads the season's JSON from
// GitHub, changes it with the pure edits in lib/admin.js, checks the result
// with lib/validate.js, and commits it.
import { h } from '../dom.js';
import { createGitHub } from '../admin/github.js';
import { loadSettings, saveSettings, clearSettings, guessRepo, TOKEN_PAGE } from '../admin/settings.js';
import * as A from '../../lib/admin.js';
import { assembleSeason, seasonPhase, PHASE } from '../../lib/season.js';
import { validateSeason } from '../../lib/validate.js';
import { formatDuration, formatGuess, timeAgo } from '../../lib/format.js';
import { scrapePlan } from '../../lib/scrape.js';

const KEYS = ['config', 'roster', 'picks', 'standings', 'overrides', 'final'];
const SCRAPER_WORKFLOW = 'scrape-standings.yml';
const PHASE_TEXT = {
  [PHASE.PREDRAFT]: 'Before the draft: no picks yet.',
  [PHASE.DRAFTING]: 'Draft open: picks can change freely.',
  [PHASE.PRERACE]: 'Draft locked: waiting for the race.',
  [PHASE.LIVE]: 'Race on: standings are coming in.',
  [PHASE.FINAL]: 'Final: results are frozen.',
};
// A pick of a musher who withdrew is expected while the replacement is being
// made, so that error never blocks a save (the page lists it instead).
const NOT_BLOCKING = /needs a replacement pick/;

const now = () => new Date().toISOString();
// A labelled input, linked by id (so a dropdown's current choice isn't read
// as part of its name). The hint is linked with aria-describedby.
let fieldCount = 0;
const field = (label, input, hint) => {
  fieldCount += 1;
  if (!input.id) input.id = `f-${fieldCount}`;
  const hintEl = hint ? h('span', { class: 'field-hint', id: `${input.id}-hint` }, hint) : null;
  if (hintEl) input.setAttribute('aria-describedby', hintEl.id);
  return h('div', { class: 'field' }, h('label', { class: 'field-label', for: input.id }, label), input, hintEl);
};
const button = (text, onclick, { kind = '', disabled = false, type = 'button' } = {}) =>
  h('button', { type, class: `btn ${kind}`.trim(), onclick, disabled }, text);
const numberInput = (value, attrs = {}) => h('input', { type: 'number', inputmode: 'numeric', min: 0, value: value ?? '', ...attrs });

class SaveBlocked extends Error {
  constructor(problems) {
    super('Not saved. Fix this first:');
    this.problems = problems;
  }
}

export function renderAdmin({ onSaved } = {}) {
  const root = h('div', { class: 'admin' });
  const st = {
    settings: loadSettings(),
    gh: null,
    user: null,
    head: null,
    index: null, // { sha, value }
    year: null,
    files: {}, // key -> { sha, value }
    flash: null, // { kind: ok|error, text, list? }
    drafts: {},
    open: new Set(), // which fold-out panels are open, kept across redraws
  };
  // A fold-out panel that stays open or shut when the page redraws.
  const fold = (key, summary, children) =>
    h('details', { class: 'sub', open: st.open.has(key), ontoggle: (e) => { if (e.target.open) st.open.add(key); else st.open.delete(key); } },
      h('summary', null, summary), children);

  const val = (k) => st.files[k]?.value ?? null;
  const seasonOf = (v) => assembleSeason({ config: v.config, roster: v.roster ?? { mushers: [] }, picks: v.picks, final: v.final, live: v.standings, overrides: v.overrides });
  const currentValues = () => Object.fromEntries(KEYS.map((k) => [k, val(k)]));

  // ---- Talking to GitHub -----------------------------------------------------

  // Run an action with the page locked. On success the page is redrawn from
  // the saved files; on failure only the message changes, so nothing typed is lost.
  async function busy(fn) {
    root.inert = true;
    root.setAttribute('aria-busy', 'true');
    let ok = false;
    try {
      await fn();
      ok = true;
    } catch (err) {
      console.warn(err);
      st.flash = { kind: 'error', text: err.message, list: err.problems };
    } finally {
      root.inert = false;
      root.removeAttribute('aria-busy');
      if (ok) draw(); else drawFlash();
    }
  }

  async function load(year) {
    st.head = await st.gh.head();
    const index = await st.gh.readJson('seasons/index.json', st.head);
    if (!index) throw new Error('seasons/index.json is missing from the repository.');
    st.index = index;
    const y = year && index.value.seasons.includes(year) ? year : index.value.current;
    const paths = A.seasonPaths(y);
    const got = await Promise.all(KEYS.map((k) => st.gh.readJson(paths[k], st.head)));
    st.year = y;
    st.files = Object.fromEntries(KEYS.map((k, i) => [k, got[i] ?? { sha: null, value: null }]));
    st.drafts = {};
    // The scraper's state is nice to have; a failure here doesn't stop the page.
    st.scraper = await st.gh.workflowStatus(SCRAPER_WORKFLOW).catch((err) => ({ error: err.message }));
  }

  // changes: { index?, config?, roster?, ... } new values (null deletes the file).
  async function save(label, changes, { year = st.year, fresh = false } = {}) {
    const seasonKeys = Object.keys(changes).filter((k) => k !== 'index');
    if (seasonKeys.length) {
      const before = fresh ? [] : validateSeason(seasonOf(currentValues())).errors;
      const next = { ...(fresh ? {} : currentValues()), ...changes };
      const after = validateSeason(seasonOf(next)).errors;
      const blocking = after.filter((e) => !before.includes(e) && !NOT_BLOCKING.test(e));
      if (blocking.length) throw new SaveBlocked(blocking);
    }
    const paths = A.seasonPaths(year);
    const files = {};
    const expected = {};
    for (const [k, value] of Object.entries(changes)) {
      const old = k === 'index' ? st.index : (fresh ? null : st.files[k]);
      if (value == null && !old?.sha) continue; // deleting a file that isn't there
      files[paths[k]] = value == null ? null : A.toJson(value);
      expected[paths[k]] = old?.sha ?? null;
    }
    if (!Object.keys(files).length) return;
    await st.gh.commit({ baseSha: st.head, files, expected, message: `Admin (${year}): ${label}` });
    await load(year);
    st.flash = { kind: 'ok', text: `Saved: ${label}. The public site updates in about a minute.` };
    onSaved?.(year);
  }

  // ---- Sections --------------------------------------------------------------

  function flashBox() {
    if (!st.flash) return null;
    const f = st.flash;
    return h('div', { class: `flash ${f.kind}`, role: f.kind === 'error' ? 'alert' : 'status' },
      h('p', null, f.text),
      f.list?.length ? h('ul', null, f.list.map((t) => h('li', null, t))) : null,
      button('Dismiss', () => { st.flash = null; drawFlash(); }, { kind: 'small' }));
  }

  // The message sits in a slot that sticks to the top of the screen, so it's
  // seen even when the button pressed was far down the page.
  const flashSlot = h('div', { class: 'flash-slot', 'aria-live': 'polite' });
  function drawFlash() {
    flashSlot.replaceChildren(...[flashBox()].filter(Boolean));
  }

  function connectionSection() {
    if (st.gh && st.user) {
      return h('section', { class: 'card admin-card' },
        h('h2', null, 'Connected'),
        h('p', null, `Signed in to GitHub as ${st.user.login}. Saving to ${st.gh.owner}/${st.gh.repo} (${st.gh.branch}).`),
        h('div', { class: 'actions' },
          button('Reload from GitHub', () => busy(async () => { await load(st.year); st.flash = { kind: 'ok', text: 'Reloaded.' }; })),
          button('Forget the token on this device', () => {
            if (!confirm('Disconnect and forget the token on this device?')) return;
            clearSettings();
            Object.assign(st, { settings: null, gh: null, user: null, index: null, files: {}, flash: { kind: 'ok', text: 'Token forgotten on this device.' } });
            draw();
          }, { kind: 'quiet' })));
    }
    const guess = guessRepo();
    // What was typed last (kept in memory after a failed try), else what's saved.
    const s = st.typed ?? st.settings ?? {};
    const token = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', value: s.token ?? '', placeholder: 'github_pat_…', required: true });
    const owner = h('input', { type: 'text', autocapitalize: 'none', spellcheck: 'false', value: s.owner ?? guess.owner, required: true });
    const repo = h('input', { type: 'text', autocapitalize: 'none', spellcheck: 'false', value: s.repo ?? guess.repo, required: true });
    const branch = h('input', { type: 'text', autocapitalize: 'none', spellcheck: 'false', value: s.branch ?? 'main', required: true });
    const remember = h('input', { type: 'checkbox', checked: s.remember ?? true });
    const form = h('form', {
      class: 'admin-form',
      onsubmit: (e) => {
        e.preventDefault();
        const settings = { token: token.value.trim(), owner: owner.value.trim(), repo: repo.value.trim(), branch: branch.value.trim() || 'main' };
        st.typed = { ...settings, remember: remember.checked };
        busy(async () => {
          await connect(settings);
          saveSettings(settings, remember.checked);
          st.settings = { ...settings, remember: remember.checked };
          st.typed = null;
          st.flash = { kind: 'ok', text: `Connected as ${st.user.login}.` };
        });
      },
    },
    field('GitHub token', token, 'Stays in this browser only. It is never saved to the repository.'),
    h('div', { class: 'row-2' }, field('Owner', owner), field('Repository', repo)),
    field('Branch', branch),
    h('label', { class: 'check' }, remember, ' Remember on this device'),
    h('div', { class: 'actions' }, button('Connect', null, { kind: 'primary', type: 'submit' })));

    return h('section', { class: 'card admin-card' },
      h('h2', null, 'Connect to GitHub'),
      h('p', null, 'Saving changes needs a GitHub token for this repository. Make one once per organizer device:'),
      h('ol', { class: 'steps' },
        h('li', null, 'Open ', h('a', { href: TOKEN_PAGE, target: '_blank', rel: 'noopener' }, 'GitHub’s new fine-grained token page'), '.'),
        h('li', null, 'Repository access: Only select repositories, and pick this one.'),
        h('li', null, 'Permissions: Contents read and write, and Actions read and write.'),
        h('li', null, 'Expiration: 90 days is plenty for draft night and the race.'),
        h('li', null, 'Generate it, copy it, and paste it below.')),
      form);
  }

  async function connect(settings) {
    if (!settings.token) throw new Error('Paste a GitHub token first.');
    const gh = createGitHub(settings);
    const user = await gh.whoami();
    await gh.repoInfo();
    st.gh = gh;
    st.user = user;
    await load(null);
  }

  function seasonSection() {
    const index = st.index.value;
    const config = val('config');
    const season = seasonOf(currentValues());
    const phase = seasonPhase(season);
    const check = validateSeason(season);
    const latest = Math.max(...index.seasons);

    const picker = h('select', {
      onchange: (e) => busy(() => load(Number(e.target.value))),
    }, [...index.seasons].sort((a, b) => b - a).map((y) =>
      h('option', { value: y, selected: y === st.year }, `${y}${y === index.current ? ' (current)' : ''}`)));

    const newYear = numberInput(latest + 1, { min: 1000, max: 9999 });
    const makeCurrent = h('input', { type: 'checkbox', checked: true });
    const createForm = h('form', {
      class: 'admin-form',
      onsubmit: (e) => {
        e.preventDefault();
        busy(async () => {
          const year = Number(newYear.value);
          const made = A.newSeason(index, config, year, { makeCurrent: makeCurrent.checked });
          await save(`Start the ${year} season`, { index: made.index, config: made.config, roster: made.roster }, { year, fresh: true });
        });
      },
    },
    h('p', { class: 'muted' }, `Copies the players, colors and scoring settings from ${st.year}. The musher list starts empty.`),
    h('div', { class: 'row-2' }, field('Year', newYear), h('label', { class: 'check' }, makeCurrent, ' Make it the current season')),
    h('div', { class: 'actions' }, button('Start the season', null, { kind: 'primary', type: 'submit' })));

    const hasLive = !!val('standings')?.standings?.length;
    const actions = [];
    if (st.year !== index.current) {
      actions.push(button(`Make ${st.year} the current season`, () => busy(() => save(`Make ${st.year} the current season`, { index: A.setCurrentSeason(index, st.year) }))));
    }
    if (phase === PHASE.LIVE) {
      actions.push(button('Freeze final results', () => {
        if (!confirm(`Freeze the ${st.year} results? The scoreboard stops changing and the winners go into the Hall of Champions. You can reopen it later.`)) return;
        busy(() => save('Freeze final results', {
          final: A.freezeSeason({ roster: val('roster'), standings: val('standings'), overrides: val('overrides') }, { at: now() }),
          config: { ...config, status: 'final' },
        }));
      }, { kind: 'primary' }));
    }
    if (phase === PHASE.FINAL) {
      actions.push(button('Reopen the season', () => {
        if (!confirm(`Reopen ${st.year}? The frozen results are removed and the scoreboard goes back to the live standings.`)) return;
        busy(() => save('Reopen the season', { final: null, config: { ...config, status: 'live' } }));
      }, { disabled: !hasLive }));
    }

    return h('section', { class: 'card admin-card' },
      h('h2', null, 'Season'),
      field('Season to edit', picker),
      h('p', null, h('strong', null, PHASE_TEXT[phase])),
      phase === PHASE.FINAL && !hasLive ? h('p', { class: 'muted' }, 'This season has no live standings file, so it can’t be reopened.') : null,
      check.errors.length || check.warnings.length
        ? h('div', { class: 'attention' }, h('h3', null, 'Needs attention'),
          h('ul', null, [...check.errors, ...check.warnings].map((t) => h('li', null, t.replace(/^\d{4}: /, '')))))
        : null,
      h('div', { class: 'actions' }, actions),
      fold('new-season', 'Start a new season', createForm));
  }

  function scraperSection() {
    const config = val('config');
    const race = config.race ?? {};
    const start = h('input', { type: 'date', value: race.start ?? '' });
    const end = h('input', { type: 'date', value: race.end ?? '' });
    const plan = scrapePlan(config, { today: now().slice(0, 10), frozen: !!val('final') });
    const s = st.scraper ?? {};
    const run = s.lastRun;
    const result = !run ? 'No runs yet.'
      : run.status !== 'completed' ? `Running now (started ${timeAgo(run.at, Date.now())}).`
        : `${run.conclusion === 'success' ? 'Worked' : 'Failed, nothing was saved'} · ${timeAgo(run.at, Date.now())}.`;
    const off = s.state && s.state !== 'active';
    const isCurrent = st.year === st.index.value.current;

    return h('section', { class: 'card admin-card' },
      h('h2', null, 'Scraper'),
      h('p', { class: 'muted' }, 'It reads the public musher list and standings on iditarod.com. Before the race it checks the musher list once a day (new entrants, withdrawals, rookies, bibs). From the race start through the last day it checks the standings every 30 minutes. It only ever saves data that passes every check.'),
      isCurrent ? h('p', null, h('strong', null, 'Right now: '), plan.reason) : h('p', { class: 'muted' }, `The scraper works on the current season (${st.index.value.current}).`),
      s.error ? h('p', { class: 'warn' }, `Couldn’t check the scraper: ${s.error}`) : null,
      s.state ? h('p', null, h('strong', null, 'Automatic runs: '), off ? 'off.' : 'on.',
        off ? ' GitHub turns scheduled jobs off after 60 days without activity in the repository.' : null) : null,
      s.state ? h('p', null, h('strong', null, 'Last run: '), result, ' ',
        run?.url ? h('a', { class: 'tap-link', href: run.url, target: '_blank', rel: 'noopener' }, 'Details on GitHub') : null) : null,
      h('div', { class: 'actions' },
        off ? button('Turn automatic runs back on', () => busy(async () => {
          await st.gh.enableWorkflow(SCRAPER_WORKFLOW);
          st.scraper = await st.gh.workflowStatus(SCRAPER_WORKFLOW);
          st.flash = { kind: 'ok', text: 'Automatic scraping is on again.' };
        }), { kind: 'primary' }) : null,
        button('Run the scraper now', () => busy(async () => {
          await st.gh.runWorkflow(SCRAPER_WORKFLOW);
          st.scraper = await st.gh.workflowStatus(SCRAPER_WORKFLOW).catch(() => st.scraper);
          st.flash = { kind: 'ok', text: 'The scraper has started. Anything new shows up in a few minutes; tap Reload from GitHub to see it here.' };
        }))),
      h('h3', null, 'Race dates'),
      field('Race start', start, 'The ceremonial start day.'),
      field('Last day to check standings', end, 'A few days after the expected last finisher.'),
      h('div', { class: 'actions' },
        button('Save race dates', () => busy(() => save('Race dates', { config: A.setRaceDates(config, { start: start.value, end: end.value }) })), { kind: 'primary' })));
  }

  function playersSection() {
    const config = val('config');
    st.drafts.players ??= config.players.map((p) => ({ ...p }));
    const rows = st.drafts.players;
    return h('section', { class: 'card admin-card' },
      h('h2', null, 'Players and colors'),
      h('div', { class: 'player-rows' }, rows.map((p, i) => h('div', { class: 'player-row', style: { '--c': p.color } },
        h('input', { type: 'color', value: p.color, 'aria-label': `${p.name || 'New player'}'s color`, oninput: (e) => { p.color = e.target.value; e.target.parentElement.style.setProperty('--c', p.color); } }),
        h('input', { type: 'text', value: p.name, 'aria-label': 'Name', placeholder: 'Name', oninput: (e) => { p.name = e.target.value; } }),
        button('Remove', () => { rows.splice(i, 1); draw(); }, { kind: 'quiet small' })))),
      h('div', { class: 'actions' },
        button('Add a player', () => { rows.push({ name: '', color: '#94a3b8' }); draw(); }),
        button('Save players', () => busy(() => save('Players and colors', { config: A.setPlayers(config, val('picks'), rows) })), { kind: 'primary' })));
  }

  function rosterSection() {
    const roster = val('roster') ?? { mushers: [] };
    const picks = val('picks');
    const names = new Map(val('config').players.map((p) => [p.id, p.name]));
    st.drafts.roster ??= Object.fromEntries(roster.mushers.map((m) => [m.id, { name: m.name, rookie: !!m.rookie, withdrawn: !!m.withdrawn, expedition: m.class === 'expedition', remove: false }]));
    const draft = st.drafts.roster;
    const counts = {
      all: roster.mushers.length,
      rookies: roster.mushers.filter((m) => m.rookie).length,
      withdrawn: roster.mushers.filter((m) => m.withdrawn).length,
      expedition: roster.mushers.filter((m) => m.class === 'expedition').length,
    };

    const paste = h('textarea', { rows: 6, placeholder: 'Jessie Holmes\nAdam Lindenmuth (r)', 'aria-label': 'Mushers to add' });
    const addForm = h('form', {
      class: 'admin-form',
      onsubmit: (e) => {
        e.preventDefault();
        busy(async () => {
          const r = A.addMushers(roster, paste.value);
          if (!r.added.length) throw new Error(r.skipped.length ? `Already on the list: ${r.skipped.join(', ')}.` : 'Type at least one name.');
          await save(`Add ${r.added.length} musher${r.added.length === 1 ? '' : 's'}`, { roster: r.roster });
          if (r.skipped.length) st.flash.text += ` Skipped (already on the list): ${r.skipped.join(', ')}.`;
        });
      },
    },
    field('Add mushers', paste, 'One per line, spelled as iditarod.com spells them. Add (r) after a rookie’s name.'),
    h('div', { class: 'actions' }, button('Add to the list', null, { kind: 'primary', type: 'submit' })));

    const toggle = (d, key, label) => h('label', { class: 'check small' },
      h('input', { type: 'checkbox', checked: d[key], onchange: (e) => { d[key] = e.target.checked; } }), ` ${label}`);

    const list = h('ul', { class: 'roster-list' }, [...roster.mushers].sort((a, b) => a.name.localeCompare(b.name)).map((m) => {
      const d = draft[m.id];
      const holders = A.pickHolders(picks, m.id);
      return h('li', { class: `roster-row${d.remove ? ' removing' : ''}` },
        h('input', { type: 'text', value: d.name, 'aria-label': `Name for ${m.name}`, oninput: (e) => { d.name = e.target.value; } }),
        h('div', { class: 'roster-flags' },
          toggle(d, 'rookie', 'Rookie'),
          toggle(d, 'withdrawn', 'Withdrew before the start'),
          toggle(d, 'expedition', 'Expedition Class'),
          holders.length
            ? h('span', { class: 'muted small' }, `Picked by ${holders.map((x) => names.get(x.player) ?? x.player).join(', ')}`)
            : button(d.remove ? 'Keep' : 'Remove', () => { d.remove = !d.remove; draw(); }, { kind: 'quiet small' })));
    }));

    const saveRoster = () => busy(async () => {
      let next = roster;
      const notes = [];
      for (const m of roster.mushers) {
        const d = draft[m.id];
        if (d.remove) { next = A.removeMusher(next, picks, m.id); continue; }
        const patch = {};
        if (d.name.trim() !== m.name) patch.name = d.name;
        if (d.rookie !== !!m.rookie) patch.rookie = d.rookie;
        if (d.withdrawn !== !!m.withdrawn) patch.withdrawn = d.withdrawn;
        if (d.expedition !== (m.class === 'expedition')) patch.expedition = d.expedition;
        if (Object.keys(patch).length) next = A.updateMusher(next, m.id, patch);
        if (patch.withdrawn && A.pickHolders(picks, m.id).length) notes.push(`${m.name} was drafted: make a replacement pick in Picks below.`);
      }
      if (next === roster) throw new Error('Nothing changed.');
      await save('Update the musher list', { roster: next });
      if (notes.length) st.flash.list = notes;
    });

    return h('section', { class: 'card admin-card' },
      h('h2', null, 'Mushers'),
      h('p', { class: 'muted' }, `${counts.all} on the list · ${counts.rookies} rookies · ${counts.withdrawn} withdrew · ${counts.expedition} Expedition Class (not draftable)`),
      addForm,
      roster.mushers.length ? fold('roster', 'Edit the list', [
        h('p', { class: 'muted' }, 'Fix a spelling, mark a rookie, or mark someone who withdrew. Picks follow the musher, so a spelling fix never breaks a pick.'),
        list,
        h('div', { class: 'actions' }, button('Save changes to the list', saveRoster, { kind: 'primary' }))]) : null);
  }

  function picksSection() {
    const config = val('config');
    const roster = val('roster') ?? { mushers: [] };
    const picks = val('picks') ?? A.emptyPicks();
    const draft = config.draft ?? {};
    const mainCount = draft.mainPicks ?? 3;
    const rookieCount = draft.rookiePicks ?? 2;
    const names = new Map(config.players.map((p) => [p.id, p.name]));
    const byId = new Map(roster.mushers.map((m) => [m.id, m]));
    const sorted = [...roster.mushers].sort((a, b) => a.name.localeCompare(b.name));
    const locked = !!picks.locked;

    const takenBy = new Map(); // musher -> player
    for (const p of picks.picks) {
      for (const id of [...(p.main ?? []), p.rookiePrimary, p.rookieBackup]) if (id) takenBy.set(id, p.player);
    }

    const select = (player, current, { rookiesOnly }) => h('select', null,
      h('option', { value: '' }, '— none —'),
      sorted.filter((m) => !rookiesOnly || m.rookie || m.id === current).map((m) => {
        const other = takenBy.get(m.id);
        const notes = [];
        if (m.class === 'expedition') notes.push('Expedition Class');
        if (m.withdrawn) notes.push('withdrew');
        if (rookiesOnly && !m.rookie) notes.push('not a rookie');
        if (other && other !== player && draft.exclusive) notes.push(`taken by ${names.get(other) ?? other}`);
        const blocked = m.id !== current && (notes.length > 0);
        return h('option', { value: m.id, selected: m.id === current, disabled: blocked }, notes.length ? `${m.name} (${notes.join(', ')})` : m.name);
      }));

    const cards = config.players.map((player) => {
      const mine = picks.picks.find((p) => p.player === player.id) ?? { main: [] };
      const mains = Array.from({ length: mainCount }, (_, i) => select(player.id, mine.main?.[i] ?? null, { rookiesOnly: false }));
      const rookies = rookieCount > 0 ? [select(player.id, mine.rookiePrimary ?? null, { rookiesOnly: true })] : [];
      if (rookieCount > 1) rookies.push(select(player.id, mine.rookieBackup ?? null, { rookiesOnly: true }));
      const days = numberInput(mine.finishGuess?.days, { max: 30 });
      const hours = numberInput(mine.finishGuess?.hours, { max: 23 });
      const reason = h('input', { type: 'text', placeholder: locked ? 'Required: why the change?' : 'Optional' });
      const needsReplacement = [...(mine.main ?? []), mine.rookiePrimary, mine.rookieBackup].filter((id) => byId.get(id)?.withdrawn);
      return h('div', { class: 'pick-card', style: { '--c': player.color } },
        h('h3', null, player.name),
        needsReplacement.length ? h('p', { class: 'warn' }, `Needs a replacement for ${needsReplacement.map((id) => byId.get(id).name).join(', ')} (withdrew before the start).`) : null,
        h('div', { class: 'pick-grid' },
          mains.map((s, i) => field(A.slotLabel(`main${i + 1}`), s)),
          rookies.map((s, i) => field(A.slotLabel(i === 0 ? 'rookiePrimary' : 'rookieBackup'), s))),
        h('div', { class: 'row-2' }, field('Finish guess: days', days), field('Hours', hours)),
        field(locked ? 'Reason (the draft is locked)' : 'Reason', reason),
        h('div', { class: 'actions' }, button(`Save ${player.name}’s picks`, () => busy(async () => {
          const d = days.value === '' ? null : Number(days.value);
          const hr = hours.value === '' ? null : Number(hours.value);
          const next = {
            main: mains.map((s) => s.value || null),
            rookiePrimary: rookies[0]?.value || null,
            rookieBackup: rookies[1]?.value || null,
            finishGuess: d == null && hr == null ? null : { days: d ?? 0, hours: hr ?? 0 },
          };
          const r = A.setPlayerPicks(picks, roster, player.id, next, { reason: reason.value, at: now() });
          if (r.picks === picks) throw new Error(`Nothing changed in ${player.name}’s picks.`);
          await save(`${player.name}’s picks${reason.value.trim() ? ` (${reason.value.trim()})` : ''}`, { picks: r.picks });
        }), { kind: 'primary' })));
    });

    const log = (picks.changes ?? []).slice(-12).reverse();
    return h('section', { class: 'card admin-card' },
      h('h2', null, 'Picks'),
      h('p', null, locked
        ? h('strong', null, 'The draft is locked. Every change needs a reason and is logged.')
        : 'The draft is open. Draft night runs in the Draft Room; use this to fix a pick.'),
      roster.mushers.length ? null : h('p', { class: 'warn' }, 'Add the mushers first.'),
      h('div', { class: 'pick-cards' }, cards),
      h('div', { class: 'actions' }, locked
        ? button('Unlock the draft', () => {
          if (!confirm('Unlock the draft? Picks can then change without a reason.')) return;
          busy(() => save('Unlock the draft', { picks: A.setLocked(picks, false) }));
        })
        : button('Lock the draft', () => {
          if (!confirm('Lock the draft? Every pick must be complete. After this, changes need a reason.')) return;
          busy(() => save('Lock the draft', { picks: A.setLocked(picks, true) }));
        }, { kind: 'primary' })),
      log.length ? fold('pick-log', 'Recent pick changes',
        h('ul', { class: 'log' }, log.map((c) => h('li', null,
          `${c.at.slice(0, 16).replace('T', ' ')} · ${names.get(c.player) ?? c.player} · ${c.slot === 'finishGuess' ? 'Finish guess' : A.slotLabel(c.slot)}: `,
          c.slot === 'finishGuess' ? `${c.from ? formatGuess(c.from) : 'none'} → ${c.to ? formatGuess(c.to) : 'none'}` : `${byId.get(c.from)?.name ?? c.from ?? 'none'} → ${byId.get(c.to)?.name ?? c.to ?? 'none'}`,
          c.reason ? ` (${c.reason})` : '')))) : null);
  }

  function resultsSection() {
    const roster = val('roster') ?? { mushers: [] };
    const overrides = val('overrides');
    const source = val('final') ?? val('standings');
    const byId = new Map(roster.mushers.map((m) => [m.id, m]));
    const handTime = overrides?.winnerElapsedSeconds ?? null;
    const shown = handTime ?? source?.winnerElapsedSeconds ?? null;
    const parts = shown == null ? {} : { d: Math.floor(shown / 86400), h: Math.floor((shown % 86400) / 3600), m: Math.floor((shown % 3600) / 60), s: shown % 60 };
    const [d, hh, mm, ss] = [numberInput(parts.d), numberInput(parts.h, { max: 23 }), numberInput(parts.m, { max: 59 }), numberInput(parts.s, { max: 59 })];
    const timeReason = h('input', { type: 'text', placeholder: 'e.g. Official time from iditarod.com' });

    const competitive = [...roster.mushers].filter((m) => m.class !== 'expedition').sort((a, b) => a.name.localeCompare(b.name));
    const who = h('select', null, h('option', { value: '' }, '— pick a musher —'), competitive.map((m) => h('option', { value: m.id }, m.name)));
    const status = h('select', null, ['Racing', 'Finished', 'Scratched'].map((s) => h('option', { value: s }, s)));
    const pos = numberInput('', { min: 1 });
    const checkpoint = h('input', { type: 'text', placeholder: 'e.g. Nome' });
    const fixReason = h('input', { type: 'text', placeholder: 'Why? e.g. the standings page was wrong' });
    const fixes = Object.entries(overrides?.mushers ?? {});
    const fixLog = (overrides?.log ?? []).slice(-12).reverse();

    return h('section', { class: 'card admin-card' },
      h('h2', null, 'Results'),
      h('p', { class: 'muted' }, 'Hand fixes are kept apart from the scraped standings, so the next scrape never undoes them.'),
      h('h3', null, 'Winner’s time'),
      h('p', null, shown == null ? 'Not known yet.' : `${formatDuration(shown)} · ${handTime != null ? 'entered by hand' : 'from the standings'}`),
      h('div', { class: 'row-4' }, field('Days', d), field('Hours', hh), field('Minutes', mm), field('Seconds', ss)),
      field('Reason', timeReason),
      h('div', { class: 'actions' },
        button('Save the winner’s time', () => busy(async () => {
          const secs = ((Number(d.value) || 0) * 86400) + ((Number(hh.value) || 0) * 3600) + ((Number(mm.value) || 0) * 60) + (Number(ss.value) || 0);
          await save('Winner’s time', { overrides: A.setWinnerTime(overrides, secs, { at: now(), reason: timeReason.value }) });
        }), { kind: 'primary' }),
        handTime != null ? button('Use the scraped time instead', () => busy(() => save('Clear the hand-entered winner’s time', { overrides: A.setWinnerTime(overrides, null, { at: now(), reason: timeReason.value }) }))) : null),

      h('h3', null, 'Fix a musher’s result'),
      h('div', { class: 'row-2' }, field('Musher', who), field('Status', status)),
      h('div', { class: 'row-2' }, field('Position', pos, 'Leave empty for Scratched.'), field('Checkpoint', checkpoint)),
      field('Reason', fixReason),
      h('div', { class: 'actions' }, button('Save the fix', () => busy(async () => {
        if (!who.value) throw new Error('Pick a musher.');
        const fix = { status: status.value, pos: pos.value === '' ? null : Number(pos.value), checkpoint: checkpoint.value };
        const next = A.setMusherOverride(overrides, roster, who.value, fix, { at: now(), reason: fixReason.value });
        await save(`Fix ${byId.get(who.value).name}: ${fix.status}${fix.pos ? ` #${fix.pos}` : ''}`, { overrides: next });
      }), { kind: 'primary' })),
      fixes.length ? h('ul', { class: 'fix-list' }, fixes.map(([id, f]) => h('li', null,
        h('span', null, `${byId.get(id)?.name ?? id}: ${f.status}${f.pos ? ` #${f.pos}` : ''}${f.checkpoint ? ` · ${f.checkpoint}` : ''}`),
        button('Remove fix', () => busy(() => save(`Remove the fix for ${byId.get(id)?.name ?? id}`, { overrides: A.setMusherOverride(overrides, roster, id, null, { at: now() }) })), { kind: 'quiet small' })))) : null,
      fixLog.length ? fold('fix-log', 'Recent result fixes',
        h('ul', { class: 'log' }, fixLog.map((l) => h('li', null, `${l.at.slice(0, 16).replace('T', ' ')} · ${l.what}${l.reason ? ` (${l.reason})` : ''}`)))) : null);
  }

  function draw() {
    const parts = [
      h('div', { class: 'page-head' }, h('h1', null, 'Organizer tools'),
        h('p', { class: 'rule' }, 'Changes save straight to the family site. Everyone sees them about a minute later.')),
      flashSlot,
      connectionSection(),
    ];
    if (st.gh && st.index && val('config')) {
      parts.push(seasonSection(), scraperSection(), playersSection(), rosterSection(), picksSection(), resultsSection());
    } else if (st.gh && st.index) {
      parts.push(h('p', { class: 'warn' }, `The ${st.year} season has no config.json.`));
    }
    root.replaceChildren(...parts.filter(Boolean));
    drawFlash();
  }

  draw();
  if (st.settings?.token) {
    busy(async () => {
      try {
        await connect(st.settings);
      } catch (err) {
        st.gh = null;
        st.user = null;
        throw err;
      }
    });
  }
  return root;
}
