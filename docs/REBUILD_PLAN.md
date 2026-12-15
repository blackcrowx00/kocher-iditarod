# Kocher Iditarod: Review and Rebuild Plan

Written December 15, 2026. The 2027 race has its ceremonial start in Anchorage on **Saturday, March 6, 2027** and the competitive restart in Willow on Sunday, March 7. That's about 11 weeks away.

## 0. Decisions so far (December 15, 2026)

| Topic | Decision |
|---|---|
| Total Score | **Golf scoring:** add up the 3 mushers' race positions; lowest total wins. |
| Scratch penalty | **Measured against the starting field:** a scratched pick scores *number of starters + 10*. This stays fixed for the whole race. (2026: 33 starters, so a scratch = 43.) |
| 2026 Rookie Bracket | **Makayla is the winner** in the archive (corrected from the misspelled-pick bug). |
| Draft | **Exclusive snake draft:** each musher can be picked by only one person. |
| How the draft happens | **Virtually, over Zoom.** One person shares their screen and runs the draft from an admin page on the site. A random-number draw on that page sets the order. |
| Manual uploads | **None.** Everything (draft, picks, corrections, results, new season) is managed from the website. |
| Iditarod Insider | Look into it; see §6. |

## 1. What exists today

| Piece | What it does |
|---|---|
| `index.html` (740 lines) | The whole site: CSS, markup and JS in one file. It has 4 brackets, a Race Standings table and a Configure tab. |
| `picks.js` | Each member's 3 picks, primary and backup rookie, and finish-time guess. Also the winner's actual time (still `null`). |
| `scrape-standings.js` | Opens iditarod.com/race/2026/standings in headless Chrome (Playwright) and guesses which table cells are position, name, status and checkpoint. |
| `standings.json` | The last scrape. |
| `.github/workflows/scrape-standings.yml` | Runs the scraper every 3 hours, every day in March, and commits `standings.json`. |
| `.github/workflows/deploy.yml` | Deploys the repo root to GitHub Pages on every push to `main`. |

**These parts are good and should stay:**
- **The four brackets:** Total Score, Best Musher, Rookie with a backup, and Finish Time. They're good game design.
- **Free, serverless hosting:** GitHub Pages plus GitHub Actions costs $0 and has nothing to keep running.
- **Data as a committed JSON file:** git history becomes a free race log. 2026 has 220 snapshots.
- **One file of picks per year.**
- **The aurora / night-sky look.**

## 2. What went wrong in 2026 (from the code and the git history)

### 2.1 The site crowned the wrong Rookie Bracket winner
Two rookie names in `picks.js` don't match iditarod.com:

| In picks.js | On iditarod.com |
|---|---|
| `Sam Peperman (r)` (Ryan, primary) | `Sam Paperman (r)` |
| `Jessie Terry (r)` (Makayla, backup) | `Jesse Terry (r)` |

The site switches to the backup rookie whenever it **can't find** the primary, not only when the primary scratches. So it quietly scored Ryan with his backup, Sam Martin (#15), and he won.

| Rookie Bracket | Site showed | Correct |
|---|---|---|
| Ryan | 15 (Sam Martin, backup) | 24 (Sam Paperman) |
| Makayla | 22 | **22, the winner** |
| Chuck | 23 | 23 |
| Kit | 29 | 29 |

Total Score and Best Musher came out right: Ryan won both.

### 2.2 The Finish Time bracket was never settled
`actualFinishDays` and `actualFinishHours` are still `null` in `picks.js`. The scraper never captures finish times, so this bracket can't settle itself.

### 2.3 The scraper's data was unreliable
- **Status was always "Racing".** No musher was ever marked Finished or Scratched in any of the 220 snapshots.
- **Scratched mushers just disappeared.** The count went 33 → 31 → 30 → 29. A missing musher is treated the same as a misspelled name: last place + 10.
- **The list collapsed for about 2.5 days (March 18 evening to March 21).** When the leaders reached Nome, the page apparently switched to a finishers-only view, and the scrape dropped to 6, then 10, 12, … 29 mushers. During that time every pick that hadn't finished scored "last place + 10" against a 6-person field. The leaderboard was nonsense.
- **Some snapshots were garbled.** Examples: a row whose checkpoint is `"31 •"`, two mushers both at #2, Beals at #4 with checkpoint `"4 •"`, and missing #1 or #3 rows. The cell-guessing parser is fragile.
- **About 80 extra commits after the race ended.** The data stopped changing on March 21, but `updated` changes on every run, so the job committed 8 times a day until March 31. It will start again on March 1 whether the race has started or not.

### 2.4 The design has structural problems
- **Two sources of truth for picks.** The Configure tab saves to *that phone's* `localStorage`, and saved values override `picks.js` afterwards. Fixing a typo in `picks.js` doesn't reach anyone who ever pressed Save. Each family member can also see a different leaderboard.
- **Picks are matched by exact name strings, and nothing checks them.** That's how §2.1 happened.
- **The README describes different scoring from the site.** The README says points: 10/8/6/5/4/3/2/1/1/1, highest wins. The site uses golf scoring: sum of positions, lowest wins. The README also says picks live in `index.html`, but they moved to `picks.js`.
- **"2026" is hard-coded in 5+ places**, including the localStorage key and the scraper URL.
- **There is no history.** Each year overwrites the last, so past winners are lost.
- **No tests**, and ties aren't handled: whoever sorts first gets the medal.
- **The scratch penalty moves.** "Last place + 10" uses the current list length, which shrinks as mushers scratch.
- Scraped names are inserted with `innerHTML`. This is a minor risk.
- **Workflow inactivity risk.** GitHub can disable scheduled workflows on public repos after 60 days with no repository activity. Last activity was March 31. Check the Actions tab before race week.

## 3. Recommendation: rebuild the code, keep the platform

Start the code fresh but keep the shape: a static site on GitHub Pages, GitHub Actions as the "server", and JSON files in git as the database. Nothing about this project needs a real server, a database or a paid service. The problems are all in how the code is organized and how carefully the data is handled.

**Proposed layout** (vanilla JS with ES modules and no build step, so files can still be edited in GitHub's web editor):

```
index.html            app shell
app/                  UI modules (leaderboard, brackets, standings, trail, history)
lib/scoring.js        pure scoring functions with no DOM and no fetch, fully tested
lib/matching.js       name normalization and alias lookup
seasons/
  index.json          list of seasons and which one is current
  2026/
    config.json       race dates, scoring rules, penalties
    picks.json        who picked whom (by bib or musher id, not free text)
    roster.json       starting field: bib, name, rookie flag
    standings.json    latest scrape
    final.json        frozen results once the race ends
  2027/ ...
scraper/
  scrape.js           read table columns by header name, not by guessing
  validate.js         sanity checks; a bad scrape is rejected and the last good one kept
  fixtures/           saved HTML pages for tests
tests/                node:test: scoring, matching, scraper fixtures
.github/workflows/
  ci.yml              tests plus "every pick exists in the roster"; blocks deploy if it fails
  scrape.yml          runs only between the race dates in config; commits only real changes
  deploy.yml
```

**Key design changes:**
1. **One source of truth.** Picks live only in `seasons/<year>/picks.json`. The site's admin pages write this file through the GitHub API (see §5), so nobody uploads files by hand. The old per-phone Configure tab goes away.
2. **Picks point to a roster entry, not typed text.** The roster is scraped from the Iditarod racer list weeks before the race, and CI fails if a pick isn't in it. A typo can't reach the live site.
3. **Scratched mushers stay in the data.** A rostered musher who vanishes from standings is marked `Scratched`, not "not found". The penalty is a fixed rule in config, e.g. starters + 1.
4. **Validate every scrape.** Reject it, and keep the last good file, if there are duplicate positions, junk names like `(r)`, or the count drops sharply without matching finishes or scratches. Save the raw HTML of each scrape as an artifact so failures can be debugged and replayed.
5. **Capture more columns** if the standings table has them: bib, checkpoint times, dogs in and out, time en route, finish time. This settles the Finish Time bracket automatically. Confirm against a saved page first; I couldn't reach iditarod.com from this environment, but GitHub Actions can.
6. **Scrape on the race calendar**, every 30–60 minutes between start and finish dates from config, and commit only when the musher data actually changes.
7. **Tests for every scoring rule**, plus scraper tests against saved HTML from 2026 (from git history and a fresh fetch).
8. **Freeze each season into `final.json`** when it ends. The archive can then grow year over year.

## 4. New features (ranked by value for effort)

**High value, low effort**
- **Correct 2026 and archive it** as the first season. That includes the fixed Rookie result and the Finish Time winner once Jessie Holmes's official time is entered.
- **A single leaderboard home screen.** Show all 4 brackets at a glance with each person's standing, instead of one tab per bracket.
- **"Since your last visit."** For example: "Holmes moved from #3 → #1, Kit passed Makayla in Total Score." Stored per device, with no server.
- **Proper tie handling**, with shared ranks and a stated tie-breaker.
- **Add to Home Screen** (installable web app) so it opens like an app on phones.

**High value, medium effort**
- **Trail progress view.** An SVG of the trail from start to Nome, with each family pick as a colored dot at their checkpoint. It's built from a checkpoint list with mileages and needs no map tiles. It also helps because mid-race "position" is misleading: mushers take mandatory 24h and 8h rests at different points.
- **Leaderboard-over-time chart.** One line per family member, built from the scrape snapshots. 2026 can be backfilled from the 220 commits already in history.
- **Musher scouting cards** for draft day: past Iditarod finishes, rookie or veteran, and bib. Scrape past-race standings once and store them in the repo.
- **Hall of Champions.** Past winners per bracket and all-time records. Older years can be added if picks from earlier seasons still exist.

**Bigger features (pick one or two)**
- **Draft Night mode.** A snake-draft board that runs on one device passed around the room, or cast to a TV. It shows draft order and the available mushers with scouting info, enforces "no duplicates" if that's a family rule, has an optional pick timer, then exports `picks.json`. The 2026 picks have no duplicate musher picks, which suggests the draft is already exclusive.
- **New brackets**, each a small plug-in rule: Red Lantern (pick the last-place finisher), "first to the halfway checkpoint," "first musher to scratch," "most dogs into Nome."
- **Daily recap**, generated by the Action as a short text summary on the site. Push notifications aren't practical on a free static site, but a recap page is.

## 5. Draft Room and admin pages (no manual uploads)

### How the site saves things without a server
The site stays free and static on GitHub Pages. The admin pages save changes by committing JSON files to this repo through the GitHub API. The admin's browser holds a **fine-grained GitHub token** limited to this one repo, with "Contents: read and write" permission and an expiry date.
- Anyone can *open* the admin page, but only a browser with the token can *save*. The token is the password.
- Each save is a commit, so every pick has history and can be undone.
- A save triggers the normal deploy, and the public site updates about a minute later.
- Enter the token **before** the Zoom call, not while sharing your screen. The field is masked, and the token is stored only in that browser.

A real backend (Firebase, Supabase, Cloudflare) would only be needed if everyone picked from their own phone at the same time. With one person sharing their screen on Zoom, it isn't needed.

### Draft night flow
1. **Setup:** pick the season and players (names, colors). The roster loads from the scraped 2027 starting list.
2. **Order draw:** a big on-screen "roll" gives each player a random number (using the browser's secure random generator), with a reveal animation for the Zoom audience. Order is by number. The rolls are saved in the draft log so the result is on record.
3. **Snake draft:** the screen shows who's on the clock, the round, the snake order, and the available mushers. The list is searchable and shows bib, rookie/veteran, and past finishes. A musher disappears once taken (exclusive). There's an optional pick timer.
4. **Every pick saves at once** to `seasons/2027/draft.json`. If the laptop dies or Zoom drops, anyone with a token can open the page and carry on from the same pick. There's also an **Undo last pick** button.
5. **Finish-time guesses** are entered on the same page at the end.
6. **Lock the draft:** writes the final `picks.json`. CI checks that every pick is in the roster, then the site deploys.

### Other admin tasks (all in the browser)
- **Start a new season:** creates `seasons/<year>/` with the config and roster.
- **Fix a pick or name**, with a reason that's kept in the commit message.
- **Override a result** if the scraper gets something wrong, e.g. entering the winner's time by hand.
- **Run the scraper now:** triggers the GitHub Action from the page.
- **Freeze the season:** writes `final.json` and adds it to the Hall of Champions.

## 6. Iditarod Insider (the paid subscription)

What I found:
- **The Terms of Service** give subscribers a *personal, non-transferable* license to view Insider content (GPS tracking, video) on devices where they are the primary user.
- **Device limit:** a subscription can be logged in on **2 devices at once**. A third login logs one of them out.
- **No public API** that I could find.

So I **don't recommend** having the scraper log in with your account and copy Insider data (GPS, video, chat) into the family site:
- It would break the personal-use license.
- An automated login would use one of your 2 device slots and could log you out mid-race.
- Your password would have to be stored as a GitHub secret.
- Login pages tend to break automated scripts (captchas, session timeouts).

What I do recommend:
- **Score from the free public standings page,** as today. It has everything the brackets need.
- **Add "Watch on Insider" links** next to each musher, checkpoint and the livestream. They open in your own logged-in session, so the site points to Insider without copying it.
- **Use the free public data for the trail view:** checkpoint arrivals and the mileage between checkpoints.
- **If live GPS matters a lot to someone,** they can watch it on their own Insider login. Showing your Insider screen on a family Zoom call is a gray area under "personal" use, so I'd keep it casual.

## 7. Timeline

The phase-by-phase plan, sized in work sessions, is in `docs/ROADMAP.md`.

## 8. Open questions

1. **Order draw:** one draw for the whole draft (the snake continues through every round), or a new draw for each bracket?
2. **Rookie rounds:** after the 3 main rounds, are there 2 rookie-only rounds (primary, then backup)? Can a rookie be taken in the main rounds?
3. **Finish-time guesses:** must they be different from each other? Is there a tie-breaker?
4. **Pick timer:** yes or no, and how long?
5. **History:** do you have picks and results from years before 2026 for the Hall of Champions?
6. **Privacy:** the repo and site are public, with first names and picks visible. Is that fine?
