# ROADMAP

Ceremonial start: **Sat 2027-03-06** (Anchorage). Restart: Sun 2027-03-07 (Willow).
Status key: [ ] not started, [~] in progress, [x] done, [!] blocked.

**How to read the estimates:** each phase is about **one Claude Code session**, with roughly 30-90 minutes of build time plus your time to try it out. The whole rebuild is about 6-7 sessions and can be done by early January. Most of the calendar time goes to things code can't speed up:
- **Family decisions** (open items in `docs/RULES.md`)
- **Trying it on your phones**
- **A mock draft on Zoom**
- **The 2027 standings page only gets data on race day.** The scraper is built and tested against the 2026 pages. The admin "override a result" tool is the backup if iditarod.com changes its layout.

**Status (2026-12-15):** Phases 1 and 2 done (67 tests green) and live: `main` was fast-forwarded to the branch, the test-gated deploy succeeded, and the live site was checked in an emulated iPhone. Pages source was switched to "GitHub Actions" by Ryan; GitHub's built-in branch build also ran once on that push, so confirm on the next push that only "Test and deploy" runs. **Next:** a look on a real phone, then Phase 3 (admin and saving).

## Phase 1: Foundation and 2026 archive  [x] done 2026-12-15 (1 session)
- [x] `package.json` (no dependencies), `npm test` on `node:test`, `npm start` static preview server, `npm run validate`
- [x] `seasons/` structure; `seasons/2026/` built from `picks.js`, the final `standings.json` and git history, with picks tied to roster entries and three misspellings fixed (Paperman, Jesse Terry, Kjell Røkke)
- [x] `lib/scoring.js`: all four brackets, scratch penalty, backup rookie, ties; a test for every scoring rule in RULES.md (draft-order rules get their tests in Phase 5)
- [x] 2026 results match DECISIONS.md (Ryan wins Total Score and Best Musher; Makayla wins Rookie; Kit wins Finish Time)
- [x] CI workflow: tests, plus "every pick is in the roster"; deploy only from `main` after both pass
- [x] Test that fails if a year is hard-coded outside `seasons/` (old-site files exempt until Phases 2 and 4 replace them)

Done when: `npm test` is green and the 2026 archive shows the corrected results.

Result: 43 tests green; `npm run validate` passes with one expected warning (Chuck's 2026 backup rookie raced in the Expedition Class). The legacy scraper was renamed `scrape-standings.cjs` so it still runs with `"type": "module"`.

## Phase 2: New site UI  [x] done 2026-12-15 (1 session)
- [x] Leaderboard home showing all four brackets at once; bracket detail pages; standings table with filters (everyone, our picks, rookies)
- [x] Season picker (2026 archive works); Hall of Champions page with title counts (2026 only for now)
- [x] Phone-first layout; aurora look kept; Teko heading font self-hosted, nothing loaded from other servers (tested)
- [x] Add to Home Screen support (manifest and icons)

Done when: the 2026 season looks right on an iPhone and a laptop.

Result: 67 tests green. Checked in an emulated iPhone 13 and a 1280px laptop: every page, every link and button, no console errors, every control at least 44px tall. Pre-draft, pre-race and mid-race states checked with a throwaway 2027 season built from the real 36-musher list. Merged and live 2026-12-15. **Still to do:** a look on a real iPhone.

## Phase 3: Admin and saving without uploads  [ ] (1 session)
- [ ] Admin page: token setup (masked, stored only in that browser), "test connection"
- [ ] Saves commit JSON through the GitHub API; clear error if the token is missing or expired
- [ ] Start a new season (creates `seasons/<year>/`), edit players and colors, fix a pick with a reason, override a result, run the scraper now, freeze a season

Done when: a test season is created, edited and frozen from the browser with no uploads.

## Phase 4: Scraper rebuild  [ ] (1 session)
- [ ] Fixtures: 2026 snapshots from git history plus saved HTML of the 2026 standings page (fetched by an Action)
- [ ] Parse by column header; capture bib, status, checkpoint, finish time where shown
- [ ] Validation: reject duplicate positions, junk names, sudden count drops; keep last good data; save raw HTML
- [ ] Vanished starters become Scratched; the winner's time fills the Finish Time bracket
- [ ] Roster scrape from the musher list (`/race/<year>/mushers/list/`; confirmed reachable from Actions on 2026-12-15, with saved pages in `tests/fixtures/iditarod/`); re-run until draft night; standings scrape scheduled only between race dates in config; commits only on real changes
- [ ] Check that the scheduled workflow is enabled before race week

Done when: replaying every 2026 snapshot gives sane standings, and the 2027 roster scrapes.

## Phase 5: Draft Room  [ ] (1-2 sessions)
- [ ] Order draw with on-screen reveal; rolls saved in the draft log
- [ ] Snake board: on the clock, round, order, available mushers (search, bib, rookie, past finishes), exclusive picks
- [ ] Each pick saves immediately; resume after a crash; undo last pick
- [ ] Finish-time guesses; lock the draft and write `picks.json`
- [ ] Large-type layout for Zoom screen share
- [ ] Mock draft with the family

Done when: a full mock draft runs over Zoom and the locked picks show on the site.

## Phase 6: Race-time extras  [ ] (1 session)
- [ ] Trail progress view (SVG, checkpoints with mileage, family picks as colored dots)
- [ ] Leaderboard-over-time chart (2026 backfilled from git history)
- [ ] "Since your last visit" summary
- [ ] "Watch on Insider" links

Done when: a replay of the 2026 race looks right in all views.

## Race window
- [ ] Real draft night (before 03-06)
- [ ] Code freeze after the draft; bug fixes only
- [ ] Watch the scraper from 03-07 to the last finisher; freeze the season afterwards
