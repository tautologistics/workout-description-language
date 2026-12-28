# Known gaps (as observed 2026-11-19)

These shortfalls were already seen when the skill was written. Check here and in
`docs/syntax-gaps/` before you open a new gap report. If a request hits one of
these, still mention it in the reply's **Fidelity** section. If it gives a new
real-world case, add the case to the matching report in `docs/syntax-gaps/` (or
create that report if none exists yet). Each entry says what the parser does
today, so you can describe the loss precisely.

Status key: **open** means nobody has decided anything. **declined** means it
was settled against on purpose, so cite the reason rather than re-proposing
it. **deferred** means spec §15 parks it for 0.2+.

| # | Shortfall | Today's behavior | Status |
|---|---|---|---|
| 1 | **A load change per round:** `5 Back Squat @ 135lb, +10lb each round` | **Read** since 2026-12-01 (G2, DEC-037). The unit picks the field; a header load (`5 sets @ 135lb:`) is the base. `+5% each round` is still held text. A step with no load to change gets a `per-round-no-base` warning. | closed |
| 2 | **A distance or duration change per round:** `200m Run, +100m each round`, `30s Plank, +10s each round` | **Read** since 2026-12-01, same change as #1. | closed |
| 3 | **A rest range:** `rest 2-3min`, `rest 60-90s` | `check` reports an **error** (`unreadable rest duration`). `wdl fmt` now writes the text back unchanged (fixed 2026-12-01, W1), so nothing is lost. Whether ranges should read is still a separate, open syntax question. | open (syntax); fmt loss fixed |
| 4 | **A distance or duration range on a step:** `100-150ft Farmers Carry` | Held, reported as a note, and fmt moves it after a comma. Declined for now: distance and duration ranges are a different shape from rep ranges (`docs/context/tasks/completed.md` in the WDL repo, "`100-150ft`"). | declined (for now) |
| 5 | **Set techniques:** drop sets, rest-pause, cluster sets (`cluster 1.1.1.1.1`), myo-reps | Held as unread text. Nothing models the intra-set structure, so volume and timeline see one plain set. | open |
| 6 | **An intensity word on an open step:** `- Bike easy` | `easy` is folded into the **movement name** (`Bike easy`), which resolves to nothing in the registry and silently drops out of analysis. Write `- Bike @ easy pace`. (`- Bike, note: "easy"` with no count is misread as a block header and errors.) | closed as a spec example fix (W2, 2026-12-01): §4 now shows `- Bike @ easy pace`; the parser deliberately does not read a trailing intensity word |
| 7 | **Independent ladders on two movements** (not an exact reversal) | Reads where each moves by one step size a round: `8..1 Toes-to-Bar` over `3..10 Push-Up`, or `±N each round` (§8.1, DEC-049). An uneven list on a step (`21-12-9 Thruster`) is held; spec §5.3 says to write two blocks, which loses the "same round" pairing. | partly closed (2026-12-27) |
| 8 | **The load or movement changing per tier of a ladder** (Open 25.2 shape) | Spec §5.3 says a rep scheme is sugar, so you write an explicit sequence instead. Correct, but verbose. | open (accepted by the spec) |
| 9 | **Leading `5x5` comes out as trailing `x5`** in canonical output | It reads correctly. Which spelling should be canonical is an open known debt. | open (see known-debts.md) |
| 10 | Partner relay ordering beyond `shared`/`each`/`synchronized`, structured movement standards (depth, ROM), gym dialect files, extension attributes | Not expressible. | deferred (spec §15) |
| 11 | Execution strategy for a team: who goes when, strict alternation | Deliberately not represented. Use a `//` comment. | declined (spec §5.11) |
| 12 | **A tonnage score** (reps × load), and steps excluded from the score | **Closed (G1, DEC-036, 2026-12-01).** `score: tonnage`, and `- 8 Pull-Ups, unscored` on a step that paces the round and adds nothing. Loads are read as written (`2x24kg` is the pair; `(both)` does not double a bare load). **Still a quoted comment by decision:** tonnage ÷ bodyweight, and a load dropped at round N. See spec §9.7 and `docs/syntax-gaps/2026-11-21-tonnage-score.md`. | closed |

A movement that's **missing from the registry** is not a syntax gap. Flag it
under Assumptions and suggest adding it to `registry/movements.json`.
