# Movement vocabulary: patterns, laterality, axis, counting mode

What the registry's classification fields mean, how they differ, and what
the code does with them. Written 2026-12-06 after an audit found the docs
and the data disagreeing. Owns the *meaning* of these fields; the format
itself is [spec §4](../../../spec/spec-0.1.md) and the design reasoning is
[movement_registry_design.md](../../movement_registry_design.md) §6.

**The editor's tooltips are a copy of this page.** The "?" text beside each
field in the movement editor lives in
[apps/shared/movement-help.js](../../../apps/shared/movement-help.js), keyed by
field. This page is the source: change it here first, then update that file.

## Movement patterns (`pattern`, a list)

The vocabulary is [registry/patterns.json](../../../registry/patterns.json):
`squat`, `hinge`, `horizontal-push`, `horizontal-pull`, `vertical-push`,
`vertical-pull`, `elbow-flexion`, `elbow-extension`, `core`, `carry`,
`locomotion`. It is advisory and exists for balance analysis (push against
pull), not for reading a file.

**Frame of reference: the torso, not the floor.** Direction is the line the
load travels relative to the athlete's trunk.

| Pattern | The load moves | Examples |
|---|---|---|
| horizontal-push | away from the torso, perpendicular to the trunk | bench press, DB bench press, push-up (lying down does not change it) |
| vertical-push | along the trunk line, overhead (or the body pressed along its own axis) | shoulder press, push press, handstand push-up, ring dip |
| horizontal-pull | toward the torso, perpendicular to the trunk | any row, sled pull |
| vertical-pull | down along the trunk line | pull-up, chin-up, SkiErg, rope climb |

Floor-relative would call a bench press vertical and make the push/pull
balance analysis meaningless.

Conventions that are choices, not facts:
- **Lunges, step-ups, split squats are `squat`.** There is no separate
  `lunge` pattern.
- **Olympic lifts carry several patterns**, in order of the movement
  (`clean` = `hinge`, `squat`).
- **Fly and pec-deck movements are `horizontal-push`** (chest-dominant
  adduction), even though nothing is pushed away from the torso.
- **An incline press is a judgment call:** mostly chest is horizontal,
  mostly shoulders is vertical.
- **Muscle-ups:** the pull is `vertical-pull`; the transition and dip is a
  press along the trunk line, so `vertical-push` (corrected 2026-12-06; it
  was `horizontal-push`).

## Laterality, axis, counting mode: four separate things

These get confused because they all live near each other on a movement.

| Name | Where it lives | Answers |
|---|---|---|
| **Counting mode** | the step (`(both)`, `(split)`, `(each arm)`) | what does *this number* mean? |
| `laterality` | registry entry, a list | which counting modes does this movement admit? |
| `defaultLaterality` | registry entry, one value | which mode applies when the step says nothing? |
| `lateralityAxis` | registry entry, one value | when the mode is per-side, *each what*: `arm`, `leg`, `side`, `hand`, `direction`? |
| `implements` and `load` | registry entry | how many implements, and is a bare load per implement or total? |

**The three counting modes** (what `14 DB Curl` means):
- `both`: both limbs work together, one rep is one count. 14 reps.
- `split`: the 14 is divided across sides, 7 per arm. 14 reps performed.
- `per-side`: 14 on each side, written `(each arm)`. 28 performed.

`alternating` is not a mode. It reads as `split`. `total` also maps to
`split`.

**`laterality` is the admitted set, `defaultLaterality` is the default.**
Nothing else decides the default. Older docs say "the first listed mode is
the default"; that is not true of the data (14 entries list a different mode
first) and the code never reads the order. Only `defaultLaterality` counts.

**What the code does with them today** (checked 2026-12-06):
- `validate.ts` asks "can be counted more than one way — say which" only
  when the entry admits more than one mode, has no `defaultLaterality`, and
  the step is silent. A default only suppresses the question.
- **The default is not written into the formatted text.** `10 Walking Lunge`
  formats back as `10 Walking Lunges`, not `(split)`. The design doc says
  canonical output should state the mode; for defaults that is not built.
- **Nothing computes effective reps** (per-side times 2). The design doc's
  "Effective reps" section is a plan, not a feature. Timeline labels just
  print `each arm`.
- **`lateralityAxis` is read only by the builder** (it words the per-side
  option `(each leg)` instead of `(each side)`) and the movement editor.
  Absent, the fallback is `(each side)`.
- **A movement with no `laterality` at all** (most of the registry, and every
  canonical-only movement such as Renegade Row) gets no question and no
  default. `10 Renegade Rows` passes `check` silently. Write the mode.
- **`implements`/`load` are a different axis from laterality.** `2x24kg` is
  the pair; a bare `24kg` is never doubled by `(both)`.

**Editor rules** ([movement-editor.js](../../../apps/shared/movement-editor.js)):
the default must be one of the admitted modes, and an axis needs `per-side`
admitted. The data should satisfy the same rules.

## Audit of registry/movements.json (2026-12-06)

Fixed in the file:
- 15 per-side movements lacked an axis. Added: leg (Bulgarian Split Squat,
  Walking Lunge, Overhead Walking Lunge, Pistol, Step-up); arm (DB Curl, DB
  Row, DB Snatch, DB Hang Clean to Overhead, KB Clean, KB Press, KB Snatch);
  side (Side Plank, Sledgehammer Strike, Turkish Get-Up).
- Muscle-Up and Bar Muscle-Up: `horizontal-push` became `vertical-push`.

Left alone, needs a decision:
- **Dumbbell Curl** admits all three modes and has no default, so it asks
  every time.
- **Dumbbell Thruster** admits only `both` and has no default (a harmless
  asymmetry, but the editor would flag it).
- **`implements` without `load`** on Plank Pull-Through, Sandbag Bear Hug
  Squat, Side KB Swing, Reverse Lunge With Twist (they set `load` only).
- **Pattern coverage:** 115 of 979 movements carry a pattern. Goblet Squat,
  Dumbbell Bench Press, Dumbbell Shoulder Press and the DB variants have
  none, so balance analysis ignores them.
- **Not in this dump at all:** Renegade Row and DB Walking Lunge exist only
  in the canonical corpus, so they have no laterality, axis or pattern.

**This file is a dump of the live PocketBase `movements` collection** (DEC-020).
The edits above change the repo file only. They reach the app when Chris
loads them, and the next `make movements:dump` overwrites them if the live
DB was not updated first.
