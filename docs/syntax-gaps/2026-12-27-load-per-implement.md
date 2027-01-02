# One load per implement, stated once for the workout

- **Date:** 2026-12-27
- **Classification:** verbose
- **Status:** **closed 2027-01-02 (G8, DEC-088).** Candidate 2, WDL 0.8, spec §7.2. By the word in the name and then by the registry; where two fit, no load and `check` asks
- **Related:** spec §5.0 (a header target is inherited by every step)

## The workout as intended

"KB @ 50lb, DB @ 30lb, box @ 24in" in a corner of the board, once, for a list that uses all
three. The example is made up (DEC-047).

## The closest WDL today

```text
5 rounds for time:
  - 12 KB Swings @ 50lb
  - 10 Goblet Squats @ 50lb
  - 8 DB Snatches @ 30lb
  - 12 Box Jumps @ 24in
```

`wdl check` says `ok`.

## What that loses

The load is repeated on every line, and changing a kettlebell means changing each one. It
also forces a decision the board leaves open: a "10 Clean and Press" on a board with a
barbell and a dumbbell weight names neither. Then the weights can only go in a comment,
where volume and tonnage don't see them. A header target doesn't help, because it is one
load for every step.

## Candidate notations

1. **Implement targets on the header**
   ```
   5 rounds for time, KB @ 50lb, DB @ 30lb, box @ 24in:
     - 12 KB Swings
     - 10 Goblet Squats
   ```
2. **A line of its own:** `loads: KB 50lb, DB 30lb, box 24in`. Closer to the board's corner box.

## Questions for the syntax session

- Which steps take which load? By the word in the name (`KB Swing`) or by the registry's
  `implements`? What when a step fits two?

## Evidence

- 2026-12-27: about half of one training group's sixty workouts state their loads this way.
