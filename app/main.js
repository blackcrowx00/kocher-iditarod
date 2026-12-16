// Router and page frame. Routes (hash-based, so GitHub Pages needs no setup):
//   #/<year>             leaderboard
//   #/<year>/<bracket>   total | best | rookie | time
//   #/<year>/standings   race standings
//   #/<year>/trail       map and trail line, with the race replay
//   #/<year>/draft       Draft Room (#/draft for the current season)
//   #/champions          Hall of Champions
//   #/admin              Organizer tools (saves through GitHub)
import { h, append } from './dom.js';
import { loadIndex, loadSeason } from './data.js';
import { seasonPhase, PHASE } from '../lib/season.js';
import { BRACKETS, bracketByRoute, bracketOn } from './brackets.js';
import { renderHome } from './views/home.js';
import { renderBracket } from './views/bracket.js';
import { renderStandings } from './views/standings.js';
import { renderChampions } from './views/champions.js';
import { renderAdmin } from './views/admin.js';
import { renderDraft } from './views/draft.js';
import { renderTrail } from './views/trail.js';

const REFRESH_MS = 5 * 60 * 1000;
const app = document.getElementById('app');
const seasonCache = new Map(); // year -> { promise, loadedAt }
let index = null;
let refreshTimer = null;
let cleanup = null; // a view's own timers and listeners, stopped when the page changes

export function getSeason(year, { fresh = false } = {}) {
  const hit = seasonCache.get(year);
  if (hit && !fresh) return hit.promise;
  const promise = loadSeason(year);
  seasonCache.set(year, { promise, loadedAt: Date.now() });
  promise.catch(() => seasonCache.delete(year));
  return promise;
}

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'champions') return { view: 'champions', year: index.current };
  if (parts[0] === 'admin') return { view: 'admin', year: index.current };
  if (parts[0] === 'draft') return { view: 'draft', year: index.current };
  const year = index.seasons.includes(Number(parts[0])) ? Number(parts[0]) : index.current;
  const view = parts[1] ?? 'home';
  return { year, view };
}

// The tabs. Once the season is loaded, brackets it doesn't have are left out.
function nav(route, season = null) {
  const items = [
    { href: `#/${route.year}`, label: 'Leaderboard', active: route.view === 'home' },
    ...BRACKETS.filter((b) => !season || bracketOn(b, season)).map((b) => ({ href: `#/${route.year}/${b.route}`, label: b.title, active: route.view === b.route })),
    { href: `#/${route.year}/standings`, label: 'Standings', active: route.view === 'standings' },
    { href: `#/${route.year}/trail`, label: 'Trail', active: route.view === 'trail' },
    { href: `#/${route.year}/draft`, label: 'Draft', active: route.view === 'draft' },
    { href: '#/champions', label: 'Champions', active: route.view === 'champions' },
  ];
  return h('nav', { class: 'tabs', 'aria-label': 'Sections' },
    h('div', { class: 'tabs-inner' }, items.map((i) =>
      h('a', { href: i.href, class: i.active ? 'tab active' : 'tab', 'aria-current': i.active ? 'page' : null }, i.label))));
}

function header(route) {
  const select = h('select', {
    class: 'season-select',
    'aria-label': 'Season',
    onchange: (e) => {
      const view = route.view === 'home' || route.view === 'champions' ? '' : `/${route.view}`;
      location.hash = `#/${e.target.value}${view}`;
    },
  }, [...index.seasons].sort((a, b) => b - a).map((y) =>
    h('option', { value: y, selected: y === route.year && route.view !== 'champions' }, `${y} season`)));
  return h('header', { class: 'site-header' },
    h('a', { class: 'brand', href: `#/${index.current}` },
      h('img', { src: 'app/icons/icon.svg', alt: '', width: 40, height: 40 }),
      h('span', { class: 'brand-text' }, h('span', { class: 'brand-title' }, 'Kocher Iditarod'), h('span', { class: 'brand-sub' }, 'Family draft & scoreboard'))),
    select);
}

function message(title, text) {
  return h('section', { class: 'notice' }, h('h2', null, title), h('p', null, text));
}

async function render() {
  clearTimeout(refreshTimer);
  cleanup?.();
  cleanup = null;
  const route = parseRoute();
  const main = h('main', { id: 'main', 'aria-busy': 'true' }, h('p', { class: 'loading' }, 'Loading…'));
  const footer = h('footer', { class: 'site-footer' },
    h('p', null, 'Race data comes from the public standings on iditarod.com. An unofficial family site, not affiliated with the Iditarod Trail Committee.'),
    h('p', null, h('a', { class: 'footer-link', href: '#/admin' }, 'Organizer tools')));
  let tabs = nav(route);
  app.replaceChildren(header(route), tabs, main, footer);
  getSeason(route.year).then((season) => {
    if (!tabs.isConnected) return;
    const next = nav(route, season);
    tabs.replaceWith(next);
    tabs = next;
    next.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }).catch(() => {});
  document.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });

  try {
    let content;
    let title;
    if (route.view === 'admin') {
      // Saved changes reach the public files after the next deploy; drop the
      // cached copy so the scoreboard picks them up once they're there.
      content = renderAdmin({ onSaved: (year) => seasonCache.delete(year) });
      title = 'Organizer tools';
    } else if (route.view === 'draft') {
      content = renderDraft({ year: route.year, index, getSeason, onSaved: (year) => seasonCache.delete(year) });
      cleanup = content.cleanup;
      title = `Draft Room · ${route.year}`;
    } else if (route.view === 'champions') {
      content = await renderChampions(index, getSeason);
      title = 'Hall of Champions';
    } else {
      const season = await getSeason(route.year);
      const bracket = bracketByRoute(route.view);
      if (route.view === 'home') {
        const home = renderHome(season, { ...route, current: index.current });
        content = home.nodes;
        cleanup = home.cleanup;
        title = `${season.config.year} Leaderboard`;
      } else if (bracket && !bracketOn(bracket, season)) {
        content = message(`No ${bracket.title} in ${season.config.year}`, `The ${season.config.year} draft didn’t have a ${bracket.title} round.`);
        title = bracket.title;
      } else if (bracket) {
        content = renderBracket(season, bracket);
        title = `${bracket.title} · ${season.config.year}`;
      } else if (route.view === 'standings') {
        content = renderStandings(season);
        title = `Standings · ${season.config.year}`;
      } else if (route.view === 'trail') {
        const trail = renderTrail(season);
        content = trail.nodes;
        cleanup = trail.cleanup ?? null;
        title = `Trail · ${season.config.year}`;
      } else {
        content = message('Page not found', 'That page doesn’t exist. Use the tabs above.');
        title = 'Not found';
      }
      if (seasonPhase(season) === PHASE.LIVE) {
        refreshTimer = setTimeout(() => { getSeason(route.year, { fresh: true }); render(); }, REFRESH_MS);
      }
    }
    document.title = `${title} · Kocher Iditarod`;
    main.replaceChildren();
    append(main, content);
  } catch (err) {
    console.error(err);
    main.replaceChildren(message('Something went wrong', `${err.message}. Try reloading the page.`));
  } finally {
    main.removeAttribute('aria-busy');
  }
}

// Coming back to the tab after a while: refresh live data.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !index) return;
  const { year } = parseRoute();
  const hit = seasonCache.get(year);
  if (hit && Date.now() - hit.loadedAt > REFRESH_MS) {
    hit.promise.then((s) => {
      if (seasonPhase(s) === PHASE.LIVE) { getSeason(year, { fresh: true }); render(); }
    });
  }
});

async function start() {
  try {
    index = await loadIndex();
  } catch (err) {
    console.error(err);
    app.replaceChildren(message('Couldn’t load the seasons', `${err.message}. Try reloading the page.`));
    return;
  }
  let lastView = null;
  window.addEventListener('hashchange', () => {
    const view = location.hash;
    render().then(() => { if (view !== lastView) window.scrollTo(0, 0); lastView = view; });
  });
  if (!location.hash) history.replaceState(null, '', `#/${index.current}`);
  lastView = location.hash;
  render();
}

start();
