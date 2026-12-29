# Movements backlog

Names real workouts used that the registry did not resolve, and the add or
alias each one needs. Kept apart from [current.md](current.md) on purpose:
these are small, frequent and curator work (the builder's `＋ new movement`),
not bugs or features, and they do not need a session each.

## Where "unregistered" comes from

`wdl check` (the `wdl-author` skill uses it) and the builder's
`unregistered` state resolve names against **committed files**, not the live
database: `registry/movements.canonical.json`, which
`scripts/build-canonical.ts` merges from `registry/movements.json` (the curated
layer) and the imported corpora. By [DEC-020](../decisions.md) the curated layer
is *edited in PocketBase*, and `registry/movements.json` is its committed dump,
refreshed only by `make movements:dump` (no hook; cadence left open). So a
movement added in the web app or prod DB is invisible to the skill and to
`wdl check` tooling until someone dumps, rebuilds and commits. **Before filing
an entry, check the live builder or run `make movements:dump ARGS=--dry-run`
against prod.** An entry that is already in the DB closes as "dump needed", not
"add".

## How to use it

- The `wdl-author` skill **suggests** entries here when `wdl check`
  reports `unregistered-movement`. It does not write them. A curator adds the ones they
  want.
- One entry per name. Action is **new** (a movement that does not exist) or
  **alias of `<id>`** (an existing record answering to another name).
- Close an entry when the movement resolves in the committed
  `movements.canonical.json`. Move closed entries to the bottom, with the
  commit.

Entry shape: **Name as written** — action — what it is — raised from — status.

## Open

Tooling to keep this list honest (offline refresh and a live check) is queued
as RD1 and RD2 in [current.md](current.md) under "Syntax gaps raised from real
workouts".

- **Banded Walk** — new. Lateral or forward walk with a resistance band round
  the legs. Possibly an alias of an existing band-walk record; search the
  registry for `monster walk` / `lateral band walk` first. Raised from Janine
  Buxton's Friday workout, 2026-12-03. Open.
- **Med Ball Step-Up** — new, or alias of `step-up` with a med-ball implement.
  Decide which, since the registry models implements separately (`implements`).
  Raised from the same workout. Open.
- **Med Ball Crunch** — new, or alias of an existing crunch with a med-ball
  implement. Same question as above. Raised from the same workout. Open.
- **Table Tap** — new. On hands and feet, back to the floor facing up (reverse
  tabletop); touch opposite hand to opposite foot, alternating. Chris's
  description. Raised from the same workout (first typed "table tops", a
  mistype). Open.
- **DB Curtis P** — new. Dumbbell clean, front squat and push press as one rep.
  **Decided (Chris, 2026-12-03): its own movement.** It is built from simpler
  movements, but it is one named thing, so it is a registry record and not a
  `complex:` written out at each use. Open question for whoever adds it: whether
  the record can say what it is made of (a `related` / `sameAs`-style field, or
  nothing) so analysis can credit the clean, squat and press. Check what the
  schema already allows before adding a field. Raised from the same workout.
  Open.

## Closed

- **Single-Under, Shoulder-to-Overhead** — both **new**; **Bar Hang** — alias of
  `deadhang`. Raised from a workout Chris sent, 2026-12-28 ("Add both").
  **Closed 2026-12-28** in the committed registry; the live DB still needs them
  (`make movements:load:dry`, expect 3 created and 0 updated, then
  `make movements:load`). **Load before the next `make movements:dump`, or the
  dump drops all three.**
  - Muscles come from the relatives. Single-under: calves, with hamstrings and
    glutes, as Garmin's Jump Rope and the merged Double-Under. Shoulder-to-overhead:
    shoulders and triceps, with quads, glutes and traps, the part Push Press and
    Jerk agree on.
  - The id is `shoulder-overhead`, not `shoulder-to-overhead`, to be the same in
    both registries. No longer needed for new ones: since 2026-12-28 the merged
    list takes the curated id ([known-debts.md](../topics/known-debts.md)).
  - `su` was left out: people also write it for sit-ups and step-ups.
  - Deadhang has no muscles in any source, so it is recognised but adds nothing
    to the muscle map.
- **Box Step-Ups** — alias `Box Step-up` of `step-up`. Raised by
  `crossfit:chad` once `wdl check` began noting unregistered names; the file stays
  as written. **Decided (Chris, 2026-12-04).** Add the alias in the web app
  (DEC-020), then dump and rebuild. **Closed 2026-12-06:** alias added in the app, dumped and rebuilt; `chad.wdl` now checks clean.
