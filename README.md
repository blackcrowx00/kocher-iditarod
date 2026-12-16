# Kocher Iditarod

The Kocher family's Iditarod draft and scoreboard. Each year the family drafts mushers over Zoom, then the site scores everyone from the live race standings.

**Live site:** https://blackcrowx00.github.io/kocher-iditarod/

## The brackets
| Bracket | How it's scored |
|---|---|
| Total Score | Add up your 3 mushers' race positions. Lowest total wins. |
| Best Musher | Only your best-placed musher counts. Lowest position wins. |
| Rookie | Your primary rookie counts; your backup steps in if the primary scratches. Lowest wins. |
| Red Lantern (from 2027) | Pick who'll finish last. Whoever's musher is furthest back wins; a scratch ranks below everyone still racing. |
| Finish Time | Closest guess to the winner's time, over or under. |

The draft goes: 3 rounds of top mushers (no rookies), 2 rookie rounds (primary, then backup), 1 Red Lantern round (anyone left), then everyone's finish-time guess. A scratched musher scores the number of starters + 10. Full rules: [`docs/RULES.md`](docs/RULES.md).

## During the race
- **Leaderboard:** "Since your last visit" (what changed since you last looked: lead changes, finishes, scratches), every bracket, and "The race so far", a chart of each person's place over the race (tap a name to follow one person). The site remembers only when you last visited, in your own browser.
- **Trail:** a map of the route with everyone's mushers as dots in their colors, or the same on a straight Willow-to-Nome line. Drag the slider or tap Replay to watch the race again. 2026 can be replayed from March 13 to the finish.
- **Standings:** every musher, who picked them, and links to the official standings and Insider's live GPS (which needs your own subscription).

## How it works
- The site is plain HTML, CSS, and JavaScript on GitHub Pages. There's no server and nothing to pay for.
- Each season lives in `seasons/<year>/`: settings, the musher roster, picks, and standings, all as JSON files.
- A GitHub Action reads iditarod.com: the musher list once a day before the race (new entrants, rookie status, bibs, withdrawals), then the public standings every 30 minutes between the race dates set in Organizer tools. It checks every scrape, keeps the last good data if a page looks wrong, and saves only real changes. To test that the pages still read correctly, run the workflow with "Test reading iditarod.com" set to a year, or `node scraper/run.js --check --year <year>` locally.
- Every push runs the tests and checks that every pick is a real musher. The site deploys only if both pass.

Nothing changes in the code from year to year. A new season is a new folder, created from the organizer tools (**Organizer tools** in the site's footer, `#/admin`).

## Organizer tools

**Draft night** runs in the Draft Room (the Draft tab). The organizer opens it on a laptop that's connected in Organizer tools, shares the screen on Zoom, and taps Full screen. The page draws the order, shows who's on the clock, and saves each pick the moment it's confirmed, so a reload picks up where it stopped. Everyone else can open the Draft tab on their phone to follow along. After a practice draft, "Start the draft over" clears it.

Everything an organizer does happens on that page: start a season, add the mushers, edit players and colors, fix a pick, lock the draft, fix a result, run the scraper, and freeze the season. Each change is saved as a commit to this repository, and the public site updates about a minute later.

It needs a GitHub fine-grained token, made once per organizer device by someone who can push to this repository:
1. GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token.
2. Repository access: only this repository.
3. Permissions: Contents read and write, Actions read and write.
4. Expiration: 90 days.

The token stays in that browser. It is never saved to the repository.

## For development
```
npm ci            # nothing to download; there are no dependencies
npm test          # all tests
npm run validate  # check every season's picks against its roster
npm start         # preview at http://localhost:3000
```

Project notes for future work: [`CLAUDE.md`](CLAUDE.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/ROADMAP.md`](docs/ROADMAP.md). The original review of the old site: [`docs/REBUILD_PLAN.md`](docs/REBUILD_PLAN.md).
