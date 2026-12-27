# Cumulative rounds: the "twelve days" shape

- **Date:** 2026-12-27
- **Classification:** verbose
- **Status:** open
- **Related:** [2026-12-27-before-each-movement.md](2026-12-27-before-each-movement.md); spec §5.3 (rep schemes)

## The workout as intended

Round 1 is movement 1. Round 2 is movements 2, 1. Round 3 is 3, 2, 1, and so on, as in the
song. The board lists each movement once with its own count. The example is made up (DEC-047).

## The closest WDL today

```text
for time:
  - 1 Wall Walk
  - 2 Burpees
  - 1 Wall Walk
  - 3 Pull-Ups
  - 2 Burpees
  - 1 Wall Walk
```

`wdl check` says `ok`.

## What that loses

A list of n becomes n(n+1)/2 lines: 12 movements are 78 steps. The volume and the timeline
are right, but the text no longer reads on a whiteboard, which is the hard constraint.
Writing the list once with a comment is short and means something else: one pass.

## Candidate notations

1. **A block kind**
   ```
   cumulative for time:
     - 1 Wall Walk
     - 2 Burpees
     - 3 Pull-Ups
   ```
   Rounds are the number of steps. Newest first, back to the first, as in the song.
2. **A modifier on rounds:** `12 rounds, adding one:`. It says what happens in plain words,
   but the count can disagree with the list.

## Questions for the syntax session

- Which direction inside a round is the default, and how is the other one said?

## Evidence

- 2026-12-27: one board, a twelve-movement holiday workout with the order drawn beside it.
