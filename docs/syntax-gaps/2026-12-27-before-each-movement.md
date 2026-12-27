# The same work before each movement in a list

- **Date:** 2026-12-27
- **Classification:** verbose
- **Status:** open
- **Related:** [2026-12-27-cumulative-rounds.md](2026-12-27-cumulative-rounds.md); spec §5.8 (the interrupt overlay repeats on a clock, not on a movement)

## The workout as intended

"200m run before each", written once above a chipper. A real board states it in one
line for up to ten movements. The examples here are made up: the boards belong to a
library that is not kept in this repo (DEC-047).

## The closest WDL today

```text
for time:
  - 200m Run
  - 50 Air Squats
  - 200m Run
  - 40 Sit-Ups
  - 200m Run
  - 30 Push-Ups
```

`wdl check` says `ok`.

## What that loses

Nothing is wrong, and nobody would write it: the list doubles in length and the one fact
(before each) has to be read out of the repetition. At ten movements it no longer fits a
card or a whiteboard. When the repeated work is itself a choice ("250m run, row or bike,
or 10 burpees") the long line is repeated ten times.

## Candidate notations

1. **A line of its own**
   ```
   for time:
     before each: 200m Run
     - 50 Air Squats
     - 40 Sit-Ups
     - 30 Push-Ups
   ```
   What the boards say, word for word. It sits where `every 1min: 5 Burpee` sits (§5.8).
2. **On the header:** `for time, 200m Run before each:`. Shorter, and it collides with
   nothing, but a header already carries a lot.

## Questions for the syntax session

- `after each` and `between each` as well? They differ only at the two ends.
- Each step, or each step and nested block? A board may mean each group of a grouped list.

## Evidence

- 2026-12-27: four boards from one training group, seen while converting an album of theirs. Two say
  "before each", one says "each movement", one draws an arrow.
