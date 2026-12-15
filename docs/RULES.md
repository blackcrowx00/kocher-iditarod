# RULES

Family rules for the Kocher Iditarod draft. Values in **bold** are config defaults in `seasons/<year>/config.json`. Items marked **(assumed)** are still to be confirmed: each goes behind a config flag, and its test name says "(assumed)".

## Players
- **4 players** in 2027: Makayla, Ryan, Kit, Chuck. The player list comes from config.

## The draft
- **Exclusive:** each musher can be drafted by only one player, across every round.
- **Snake order:** order reverses each round (1-2-3-4, 4-3-2-1, …).
- **Order draw:** at the start of the draft, each player gets a random number on screen; the order runs from highest to lowest. The numbers are saved in the draft log. Ties are re-rolled among the tied players (assumed).
- **Rounds (assumed until confirmed):** 3 main rounds (any musher), then 2 rookie rounds (rookies only: primary, then backup). The snake continues through all 5 rounds from one draw.
- **Finish-time guess:** each player enters a guess of days + hours after the last round.

## Withdrawals before the start
- If a drafted musher withdraws **before the start**, that player makes a **replacement pick** from the mushers nobody has drafted. A replacement for a rookie pick must be a rookie. The replacement is logged (who, which pick, from whom, to whom).
- A musher who withdrew before the start is not a starter.

## Expedition Class
- Expedition Class (non-competitive) mushers **cannot be drafted** and **don't count** as starters.

## Scratches
- A scratched musher scores **number of starters + 10** for the whole race. "Starters" means the field that left the restart. In 2026 that was 34, so a scratch scored 44.
- A musher who was on the starting list but no longer appears in the standings counts as scratched.

## Bracket 1: Total Score (golf)
- Add up the race positions of a player's 3 main picks. **Lowest total wins.**
- Positions update from the latest standings during the race; final positions decide the winner.

## Bracket 2: Best Musher
- A player's score is the best (lowest) position among their 3 main picks. **Lowest wins.**

## Bracket 3: Rookie
- A player's primary rookie counts. **If the primary scratches, the backup counts instead.** (A misspelled or unmatched name never triggers the backup: picks are tied to the roster.)
- The rookie's overall race position is the score. **Lowest wins.**

## Bracket 4: Finish Time
- Closest guess to the race winner's official elapsed time wins (absolute difference, over or under).
- The winner's time comes from the standings when the winner reaches Nome; an admin can override it.

## Ties
- Tied players share the rank (assumed). No tie-breaker yet; see Open items.

## Open items
1. Order draw: one draw for the whole draft, or a new draw per bracket?
2. Rookie rounds: are they as described above? Can a rookie be taken in a main round?
3. Finish-time guesses: must they differ? What breaks a tie?
4. Tie-breakers for brackets 1-3 (e.g. Total Score ties broken by Best Musher).
5. Pick timer: yes or no, and how long?
6. Exact definition of the winner's elapsed time (Iditarod's official run time from the Willow restart is the likely source). 2026 used Iditarod's official 9d 7h 32m 51s.
7. Replacement picks: is there a deadline (e.g. the ceremonial start)? What if a musher withdraws after the deadline but before the restart?
