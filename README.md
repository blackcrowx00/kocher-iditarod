# Kocher Iditarod

The Kocher family's Iditarod draft and scoreboard. Each year the family drafts mushers over Zoom, then the site scores everyone from the live race standings.

**Live site:** https://blackcrowx00.github.io/kocher-iditarod/

## The brackets
| Bracket | How it's scored |
|---|---|
| Total Score | Add up your 3 mushers' race positions. Lowest total wins. |
| Best Musher | Only your best-placed musher counts. Lowest position wins. |
| Rookie | Your primary rookie counts; your backup steps in if the primary scratches. Lowest wins. |
| Finish Time | Closest guess to the winner's time, over or under. |

A scratched musher scores the number of starters + 10. Full rules: [`docs/RULES.md`](docs/RULES.md).

## How it works
- The site is plain HTML, CSS, and JavaScript on GitHub Pages. There's no server and nothing to pay for.
- Each season lives in `seasons/<year>/`: settings, the musher roster, picks, and standings, all as JSON files.
- During the race, a GitHub Action reads the public standings on iditarod.com and saves them to the season's folder.
- Every push runs the tests and checks that every pick is a real musher. The site deploys only if both pass.

Nothing changes in the code from year to year. A new season is a new folder, created from the admin page (coming in the next phase; see [`docs/ROADMAP.md`](docs/ROADMAP.md)).

## For development
```
npm ci            # nothing to download; there are no dependencies
npm test          # all tests
npm run validate  # check every season's picks against its roster
npm start         # preview at http://localhost:3000
```

Project notes for future work: [`CLAUDE.md`](CLAUDE.md), [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/ROADMAP.md`](docs/ROADMAP.md). The original review of the old site: [`docs/REBUILD_PLAN.md`](docs/REBUILD_PLAN.md).
