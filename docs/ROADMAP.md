# ROADMAP

Ceremonial start: **Sat 2027-03-06** (Anchorage). Restart: Sun 2027-03-07 (Willow).
Status key: [ ] not started, [~] in progress, [x] done, [!] blocked.

**How to read the estimates:** each phase is about **one Claude Code session**, with roughly 30-90 minutes of build time plus your time to try it out. The whole rebuild is about 6-7 sessions and can be done by early January. Most of the calendar time goes to things code can't speed up:
- **Family decisions** (open items in `docs/RULES.md`)
- **Trying it on your phones**
- **A mock draft on Zoom**
- **The 2027 standings page only gets data on race day.** The scraper is built and tested against the 2026 pages. The admin "override a result" tool is the backup if iditarod.com changes its layout.

**Status (2026-12-15):** Phases 1-3 are done and live (102 tests green). Ryan made a fine-grained token and saved his first change from a phone ("Admin (2026): Players and colors", Chuck's color), so saving through GitHub is confirmed for real. Pages was still on "Deploy from a branch" until then; Ryan switched it to "GitHub Actions", and a fresh "Test and deploy" run published with no built-in branch build alongside it. **Next:** Phase 4 (scraper rebuild).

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

## Phase 3: Admin and saving without uploads  [x] done 2026-12-15 (1 session)
- [x] Admin page (`#/admin`, "Organizer tools" in the footer): token setup (masked, stored only in that browser; "remember on this device" or this tab only), connecting checks the token and the repository
- [x] Saves commit JSON through the GitHub API, several files in one commit; plain-language errors for a wrong or expired token, missing permissions, wrong repository, no network; a save never overwrites a file someone else changed meanwhile (the scraper's commits to other files are kept)
- [x] Start a new season (creates `seasons/<year>/`, copies players and settings), make a season current, edit players and colors, add mushers from a pasted list, fix spellings, mark rookies, withdrawals and Expedition Class, set or fix picks (a reason is required once the draft is locked; every change is logged), lock and unlock the draft, override the winner's time or a musher's result (`overrides.json`, which the scraper never writes), run the scraper now, freeze and reopen a season
- [x] Every save is checked with the same validation as CI and refused if it would add a problem (a withdrawn musher waiting for a replacement is listed, not blocked)

Done: a 2027 test season was created, filled, drafted, given standings, fixed, frozen and reopened in an emulated iPhone against a fake GitHub (59 browser checks, scratchpad only). Not yet tried with a real token against the real repository.

Notes for later phases:
- "Run the scraper now" starts `scrape-standings.yml`, which is still the old scraper writing the root `standings.json` until Phase 4.
- Only people who can push to the repository can make a working token (repository owner or collaborators).

## Phase 4: Scraper rebuild  [x] (1 session, 2026-12-16)
- [x] Fixtures: 50 distinct 2026 snapshots from git history, plus the official 2024, 2025 and 2026 final standings pages and the 2026 and 2027 musher lists (fetched once by an Action on 2026-12-16, now in `tests/fixtures/iditarod/`)
- [x] Parse by column header (`scraper/html.js`, `scraper/iditarod.js`); capture Iditarod's musher number, bib, status, checkpoint, rookie flag, Expedition section and elapsed time
- [x] Validation (`lib/scrape.js`): reject junk names, duplicate musher or position, a racer with no position, a finisher going backwards, too many mushers vanishing at once, an empty page; keep the last good data; raw pages saved as a 30-day Actions artifact
- [x] Vanished starters become Scratched; the winner's time fills the Finish Time bracket; Expedition mushers are flagged and left out
- [x] Roster scrape from the musher list: adds new entrants, follows official rookie status and bibs, marks withdrawals; never renames or removes anyone. Daily before the race, every 30 minutes from the race start date to the last day set in config (race dates set from Organizer tools); commits only on real changes, then starts a deploy
- [x] Organizer tools show whether automatic runs are on (GitHub turns them off after 60 days without activity) with a button to turn them back on, plus the last run and what the scraper will do today
- [x] `actions/checkout` and `actions/setup-node` moved to v5 (Node 24). The Pages and artifact actions stay on their current majors until a newer one is confirmed
- [x] "Test reading iditarod.com" option on the workflow (and `node scraper/run.js --check --year <y>`) to confirm the pages still parse, without saving anything

Done when: replaying every 2026 snapshot gives sane standings (done: 41 accepted, 8 malformed snapshots refused, final scratches match), and the 2027 roster scrapes. Done 2026-12-16: Ryan created the 2027 season and set the race dates in Organizer tools, and the scraper filled the 2027 roster (36 entrants) on its own.

## Phase 5: Draft Room  [ ] (1 session, built 2026-12-16; waiting on the mock draft)
- [x] Order draw with on-screen reveal: each player rolls 1–100 (the browser's crypto random source), highest picks first, ties roll again; every roll is saved in `picks.json` → `draftLog.draws`
- [x] Snake board (`#/draft`, or the new Draft tab): on the clock, round, up next, the board, and the available mushers with search, bib, rookie tag and past finishes from our archive; exclusive picks; Expedition and withdrawn mushers left out; rookie rounds list rookies only
- [x] Each pick is its own commit the moment it's confirmed; a reload resumes; undo last pick (kept in the log as undone); a stale screen can't pick for the wrong player
- [x] Finish-time guesses after the last round; lock the draft (picks go on the leaderboard)
- [x] Large-type layout and a Full screen button for the Zoom screen share; a read-only board for everyone else that refreshes itself (about a minute behind)
- [x] Drafts entered by hand (2026) show as a board with no draft controls
- [x] Ryan's request (2026-12-16): call out what each round is for. A plan strip shows Top mushers (rounds 1–3, no rookies) → Rookies (4–5) → Red Lantern (6) → Finish-time guesses, with the current step lit, and the clock says what the pick counts for
- [x] New Red Lantern bracket (from 2027): one pick of anyone left; furthest back wins; a scratch ranks below everyone still racing. On the leaderboard, its own page, the tabs and the Hall of Champions; 2026 has none
- [x] "Start the draft over" in the Draft Room clears a mock draft (unlock it in Organizer tools first if it was locked)
- [ ] Mock draft with the family over Zoom, then start the draft over

Done when: a full mock draft runs over Zoom and the locked picks show on the site.

## Phase 6: Race-time extras  [x] (1 session, 2026-12-16)
- [x] Trail tab with a map view and a trail-line view (plan agreed 2026-12-16; built as below, except where noted):
  - Map: hand-drawn SVG (no map library, nothing loaded from other sites): an Alaska outline from Natural Earth (public domain), the route drawn checkpoint to checkpoint at real coordinates, drafted mushers as dots in their owner's color (with the owner's initial) at their last checkpoint, clustered when several share a checkpoint, and grouped per person with a count when clusters would overlap (tap a group to zoom in); tap a dot for musher, owner, place and checkpoint; pinch, drag, wheel and +/− to zoom; filter by person. Not built: "just past it once they've left" and "time in", because the public standings page has no in/out times (see DECISIONS)
  - Trail line: the same dots on one straight Willow-to-Nome line in miles (easier on a phone)
  - Route per season (`seasons/<year>/route.json`), read by the scraper from `/race/<year>/checkpoints/` (names, order, coordinates) plus trail miles from `/race-map/`; until a year's list is up, the site shows `seasons/routes/southern.json` or `northern.json` (odd years southern, even years northern), marked as the usual route
  - Not used yet: each checkpoint page also has every musher's in/out times, a possible source for "time in" and for placing a musher between checkpoints
- [x] Race history: the scraper adds a frame to `history.json` whenever the standings change; the Trail tab has a replay slider and a Replay button, with the Total Score at each moment
- [x] Leaderboard-over-time chart ("The race so far" on the Leaderboard: each person's place per bracket, with scores on touch/hover and a table view). 2026 is rebuilt from the old scraper's snapshots (`scripts/backfill-history.js`)
- [x] "Since your last visit" summary at the top of the Leaderboard (current season only): lead changes in every bracket, Total Score place changes, drafted mushers who finished or scratched (podium and scratches first, up to 6), and how many reached a new checkpoint. Approved by Ryan 2026-12-16
- [x] "Watch on Insider" links (Trail and Standings; all links out live in `app/links.js`)
- [x] Ryan's requests (2026-12-15): a graph for each person over the race (tap a name on the chart to follow one person) and a map in team colors showing where everyone's mushers are

Done when: a replay of the 2026 race looks right in all views. **Checked 2026-12-16** in a simulated iPhone 13 and a desktop browser (38 checks on the Trail tab and chart, plus the Draft Room's 49 and Organizer tools' 67 again). Still to do: try it on a real phone after merging.

**Next:** merge, then try it on a real phone. After that the roadmap moves to the race window below.

## Race window
- [ ] Real draft night (before 03-06)
- [ ] Code freeze after the draft; bug fixes only
- [ ] Watch the scraper from 03-07 to the last finisher; freeze the season afterwards
