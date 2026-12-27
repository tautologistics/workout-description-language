# One partner works a list while the other does something else

- **Date:** 2026-12-27
- **Classification:** inexpressible
- **Status:** open
- **Related:** spec §5.11 (team), §5.11.1 (partner rotation holds exactly two steps)

## The workout as intended

Two people share a list. Whoever is not working rows, hangs from the bar or holds a plank,
and they swap when they like. The example is made up (DEC-047).

## The closest WDL today

```text
// whoever is resting rows, then swap
team of 2 for time:
  - 100 KB Swings shared
  - 100 Wall Balls shared
```

`wdl check` says `ok`.

## What that loses

The other partner's work is in a comment, so nothing counts it: no muscles, no metres, no
timeline. `partner rotation:` is the right idea, but it holds one step against one step and
says both people do both, where here one side is a whole list and the total is shared.

## Candidate notations

1. **A line of its own**
   ```
   team of 2 for time:
     while: Row
     - 100 KB Swings shared
     - 100 Wall Balls shared
   ```
2. **A slash on one step**, as some boards have it: `- 1000m Row / Plank`. Short, but a slash
   already means "or" to many readers.

## Questions for the syntax session

- When the swap happens is not prescribed (§5.11). Is that still true when one side is a hold
  that ends on failure?

## Evidence

- 2026-12-27: three boards. One rests on the rower or the bike through a whole list, one
  hangs from a bar with a penalty for dropping, one pairs a row with a plank.
