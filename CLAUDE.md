# CLAUDE.md

Family Iditarod draft and scoreboard for 4 family members in different cities. The draft is run live over Zoom from the site's admin page; the site then scores everyone from live race standings. Reused every year with no code changes. Private family project; the site is public on GitHub Pages.

**Before any task: read `docs/RULES.md`, `docs/DECISIONS.md`, and `docs/ROADMAP.md`.** `docs/REBUILD_PLAN.md` has the original review and the reasons behind the rebuild.

## Stack
- Static site on GitHub Pages. GitHub Actions does the scraping and deploys. No server and no database: JSON files in the repo are the data.
- Client: vanilla JS with ES modules, SVG for graphics. No frameworks and no build step (files must stay editable as they are).
- Admin saves go through the GitHub REST API with a fine-grained token held only in the admin's browser.
- Scraper: Node.js LTS with plain `fetch` (the pages are server-rendered; no Playwright), run only inside GitHub Actions.
- Tests: `node:test`. Any new dependency needs a DECISIONS entry first.

## Layout (target)
- `index.html`, `app/`   site shell and UI modules: `main.js` (router), `views/` (leaderboard, bracket, standings, trail, race-chart, champions, admin, draft), `styles.css`, `fonts/`, `icons/`, `map/alaska.json` (outline), `links.js` (the only links out to iditarod.com)
- `app/admin/`           the only code that may use the GitHub API or browser storage: `github.js` (REST client, conflict-safe commits), `settings.js` (token storage), `session.js` (loads a season and saves validated commits). One exception: `app/visits.js` stores the time of the reader's last visit per season, and nothing else (a test checks this)
- `manifest.webmanifest` Add to Home Screen
- `lib/`                 pure logic: scoring, matching, draft (`draft.js`: draw, snake turns, picks), validation, `route.js` (route, miles, where a musher is), `history.js` (race replay frames, scores over time), `changes.js` (since your last visit), `map.js` (map geometry) (no DOM, no fetch)
- `seasons/<year>/`      `config.json`, `roster.json`, `picks.json`, `standings.json`, `history.json` and `route.json` (scraper), `overrides.json` (hand fixes, admin only), `final.json` (frozen)
- `seasons/index.json`   list of seasons and which one is current
- `seasons/routes/`      the usual northern and southern routes, shown until a year's checkpoints are posted
- `scripts/`             Node-only tools: local preview server, season loader, CI season check, `backfill-history.js` (rebuild a past race's history from saved snapshots)
- `scraper/`             Node-only: `html.js` (table reader), `iditarod.js` (page parsers), `run.js` (CLI the workflow runs; `--check --year <y>` to test pages). The validation rules live in `lib/scrape.js`; page fixtures in `tests/fixtures/iditarod/`
- `tests/`               unit tests and scraper fixture tests
- `docs/`                rules, decisions, roadmap, plan

## Commands (keep these working)
- `npm ci`
- `npm test`
- `npm start`   (local static server for previewing the site; `PORT`, default 3000)
- `npm run validate`   (every season's picks are on its roster; CI runs this before deploying)

## Hard rules
1. **Zero code changes per season.** The year, race dates, players, colors, scoring values, and penalties all come from `seasons/<year>/config.json`. A test fails if a year is hard-coded outside `seasons/`.
2. **No manual uploads.** Anything an organizer needs to do (new season, draft, fix a pick, override a result, freeze a season) is done from the admin pages.
3. **Scoring is pure and tested.** `lib/` has no DOM, fetch, `Date.now`, or randomness passed in implicitly. Every rule in `docs/RULES.md` has a test. Rules marked (assumed) sit behind a config flag, and their test names say "(assumed)".
4. **Picks point to roster entries, not typed names.** CI fails if any pick is not in that season's roster.
5. **The scraper never makes data worse.** It validates every scrape, keeps the last good file if a scrape looks wrong, saves the raw HTML for debugging, marks vanished mushers as Scratched, runs only between the race dates, and commits only when musher data changed.
6. **No Iditarod Insider data or credentials.** Score only from the public standings. Linking out to Insider is fine.
7. **Secrets stay out of the repo.** The GitHub token lives only in the admin's browser storage. Render scraped text with `textContent`, never `innerHTML`.
8. **Phone-first** (tap targets of at least 44px, no hover-only controls). The Draft Room is also designed to read well over a Zoom screen share: large type, high contrast.
9. Do not change rules in `docs/RULES.md` or config defaults without asking. Put anything unclear in "Open items" there instead of guessing.
10. Stay inside the current roadmap phase. If it is finished or blocked, stop and ask.
11. Never delete, skip, or weaken a test to get to green.

## End of every session
- Update `docs/ROADMAP.md` (check off done items, note what's next).
- Add new decisions to `docs/DECISIONS.md` with the date and the reason.
- Commit with a clear message.
