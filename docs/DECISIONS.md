# DECISIONS

Newest at the bottom. Each entry: date, decision, reason.

- 2026-12-15: **Rebuild the code, keep the platform.** Static GitHub Pages site plus GitHub Actions plus JSON in git. Reason: free, nothing to keep running, and git history doubles as a race log; the 2026 problems were in the code and data handling, not the hosting. Full review: `docs/REBUILD_PLAN.md`.
- 2026-12-15: **Golf scoring for Total Score** (sum of positions, lowest wins). Reason: it's what the family played in 2026; the README's points table was out of date.
- 2026-12-15: **Scratch penalty = starters + 10, fixed for the race.** Reason: the old "current list length + 10" moved as mushers scratched.
- 2026-12-15: **2026 Rookie Bracket winner is Makayla.** Reason: the site scored Ryan with his backup because his primary ("Sam Peperman", actually Sam Paperman) was misspelled; corrected scores were Makayla 22, Chuck 23, Ryan 24, Kit 29.
- 2026-12-15: **Exclusive snake draft, run over Zoom from an admin page.** One organizer shares their screen; a random-number draw on the page sets the order. Reason: the family lives in different cities and already drafts this way.
- 2026-12-15: **No manual uploads; admin saves commit through the GitHub API** with a fine-grained token (this repo only, Contents read/write, with an expiry) kept in the organizer's browser. Every pick saves immediately so a draft can resume after a crash. Reason: hand uploads broke the 2026 picks, and one screen-sharing organizer doesn't need a real backend.
- 2026-12-15: **Zero code changes per season.** Everything year-specific lives in `seasons/<year>/`. Reason: the site should be reusable every year.
- 2026-12-15: **No Iditarod Insider scraping.** Score from the free public standings and link out to Insider. Reason: Insider's terms give a personal, non-transferable license limited to 2 logged-in devices; an automated login would break that and could log the subscriber out mid-race.
- 2026-12-15: **Project set up like Koch-Catan:** `CLAUDE.md` plus `docs/` in the repo are the source of truth; a Claude Project can hold planning chats. Estimates are in work sessions, not weeks. Reason: Claude Code builds a phase in one session; the real calendar limits are family decisions, testing on phones, and race data that only exists once the race starts.
