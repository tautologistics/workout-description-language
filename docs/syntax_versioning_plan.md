# Syntax versioning: plan

*Written 2026-12-29 against `30f1541`. Status: built, both parts (DEC-071). Asked for by Chris on 2026-12-29, for "at some point": a syntax version "captured everywhere in the library", so it is clear "what things are supported or changed in what versions". Queue entry: SV1 in [context/tasks/completed.md](context/tasks/completed.md).*

**One number for the whole language, kept in one file in core, and a generated record of which version first read each form.** The number goes up in the same pull request that changes the language, and a test fails if a reading changes without it. The first number after 0.1 is **0.2**, and it holds everything since the site first went public on 2026-08-30.

Workouts are not stamped with a version. `@wdl 0.2` stays optional, and starts to mean something.

## What was measured

Every historical parser since the first was run over today's 563 vocabulary forms (`packages/core/test/golden/vocabulary.ts`), and the 2026-08-30 one over 309 real workouts: the corpus, the libraries, the example programs and the 48 Breakfast Club ones.

| Fact | Consequence |
|---|---|
| `@wdl 9.9` and `@wdl banana` both pass `wdl check`. Nothing reads the line. | The number has no owner today. |
| Of the 563 forms, the 2026-08-30 parser reads 398 as today. It reported 33 as unread, put 106 into the movement name without an error, and read 26 cleanly but wrote or read them differently. 17 of those 26 are only the brackets in `(each arm)`. | The language has grown far more than it has changed. "Supported since" is the useful half of this. |
| Of the 309 workouts, 286 read the same. None that 0.1 read cleanly has a different structure now. Three EMOMs have different totals, because of a bug fix. | Stored workouts need no version to stay readable. |
| `+10lb each round` (DEC-037) and what follows an `or` (DEC-053) are in no vocabulary case, though the rule is to add one. | A record kept by hand has already drifted. |
| The vocabulary reaches 137 of the grammar's 145 named alternatives, in 0.6 s. One of the eight it misses is `modifier_perRoundUnit`, which is DEC-037. | A test can find a form that nobody recorded. |
| `(each arm)` is today's canonical spelling, and 0.1 could not read it. | `fmt` on a file that says `@wdl 0.1` makes the line untrue unless it updates it. |
| `wdl:` in a `.wdlr` is an error today. | The reader has to learn the field before anything writes it. |

## What the number means

`@wdl MAJOR.MINOR` names **what text is read, and what it means**. It covers workouts, goals, programs and result records, which share one line grammar, one package and one deploy. It does not cover the movement registry, exporters, the JSON wrappers (`wdl-result/1`, movement sets `version: 2`) or any app.

| Change | Before 1.0 | From 1.0 |
|---|---|---|
| **Added**: text that was refused, held or misread into a name now reads | minor | minor |
| **Respelled**: `fmt` writes it differently, and it means the same | minor | minor |
| **Changed**: text that checked clean now means something else, or is refused | minor, listed as changed | major |
| Better messages, speed, refactoring, registry edits, app work | none | none |

"Checked clean" means no errors, nothing held and every movement known. That line matters in a forgiving language: without it, every new form is a breaking change, because the old parser made a movement name of it.

**It goes up with each language change, not in batches.** A merge to `main` is live within minutes, so a batch would leave the site reading forms that no number names. About a dozen changes since August would have raised it. Several changes in one pull request share a number, and if two branches both claim 0.3 the second to merge renumbers.

## Reading a file

One rule in `validate`, so the command line, the builder and the board all have it:

| The file says | What happens |
|---|---|
| Nothing | Read as the current version. This is the normal case. |
| The current version | Nothing. |
| An older one | Read by the current parser. If anything is listed as *changed* since, one note names it. Otherwise nothing. |
| A newer one | Read as far as possible, with a warning: "written for WDL 0.4, and this reads 0.3". The board shows it too. `fmt -w` refuses, so it can't write back something it misread. |
| Not a version | Warning, then read as if it said nothing. |

There is **one parser, the current one**. Old versions are never run in the apps.

`fmt` and Canonicalise write today's spelling, so they raise an older `@wdl` line to the current version. They never add one.

*As built: Tidy up in the builder is off for a newer file, as `fmt -w` is. The note on an older file lists what changed, and `wdl result` asks the same of a record's `wdl:`.*

## One source of truth

**`packages/core/src/version.ts`** is the only file a person edits:

```ts
export const VERSIONS = [
  { version: '0.1', date: '2026-08-30', changes: [] },
  { version: '0.2', date: '…', changes: [
    { kind: 'added', what: 'A run as a step\'s count: `8..1 Burpee`', spec: '§8.1', decision: 'DEC-049' },
    { kind: 'changed', what: 'A bare load is pounds: `@ 95` is `@ 95lb`', spec: '§7' },
  ] },
];
export const WDL_VERSION = VERSIONS.at(-1).version;
```

Everything else is derived from it or checked against it:

| Place | How it carries the version |
|---|---|
| Parser | It *is* `WDL_VERSION`. The tree keeps the declared line in `directives`, as now. |
| Checker | The table above. |
| Formatter | Raises an older declared line. |
| Command line | `wdl --version`. |
| Builder | Offers `@wdl <WDL_VERSION>` where it now has a typed-in `0.1`. Shows the checker's messages, as now. |
| Board | Shows the newer-version warning. It lists only errors today, so this one is let through. |
| Saved sessions | A new `wdl:` field, written by the board, with the version that read the workout. See below. |
| Stored workouts, movement sets | Nothing. They are text, read by the current parser. |
| Exporters | Nothing. ZWO, ERG, FIT and Garmin files have formats of their own. |
| `package.json` | Its major and minor match, held by a test. |
| Specification | `spec/versions.md`, generated: each version, what it added and changed, and the forms it first read. |

**Sessions are the one record worth stamping.** A `.wdlr` holds the workout's text word for word and is never rewritten, so it can't be brought up to date the way a workout can. So the field arrives with the number, in part 1. **A record without it counts as 0.2**: accounts have only held sessions since 2026-12-27, when nearly all of 0.2 was in the parser. The `date:` can't stand in for it. It says when the workout was done, it can be typed, and every session so far is older than the day 0.2 gets its number. No migration is needed, because the record is stored as text.

**The files in `spec/` lose the number from their names** (`grammar.ohm`, `spec.md`, `goals.md`, `results.md`), once. Otherwise 0.2 lives in `grammar-0.1.ohm`, or every version renames a file that the apps, the deploy list and the tests all fetch by path: 169 mentions in 47 files. Git keeps the old texts.

## What keeps it honest

**The ledger**, `packages/core/test/golden/ledger.json`, is generated. It has one entry for each vocabulary form and each example file, goals, programs and results included:

```json
"modifiers :: 8..1 Jump Squat": { "since": "0.2", "changed": [], "text": "<hash>", "meaning": "<hash>" }
```

- `text` is the canonical output.
- `meaning` is the block structure, amounts, totals, clock and error count, and **what was held unread**. The last is needed: held text is written back word for word, so an unread `-1 each round` and a read one have the same canonical text.
- Nothing in it may move with a registry edit or a rename inside the tree, so not `muscles`, and not the raw tree.

Three tests:

1. **No silent change.** Every reading is computed again and must match. A failure names the forms and says to add a version. `make wdl:ledger` then records them under the new number, and refuses if that number is already on `main` with different readings. *As built: `make versions`, which asks every earlier version's parser, so a form added to the vocabulary late still gets its true version.*
2. **No unrecorded form.** Every named alternative in the grammar is reached by at least one vocabulary case.
3. **The rest agree**: `package.json`, `spec/versions.md` and the newest entry in `VERSIONS`.

**What this can't catch:** a change of meaning made outside the grammar that no case or corpus file exercises. The `or` fix (DEC-053) was one. The build starts by moving the forms from `per-round-units`, `alternatives`, `cycles`, `errors` and `semantics` into the vocabulary, which closes the known gaps. For new ones it is still the rule that whoever changes the language adds the case.

## What 0.2 holds

Built from the measurement and the commits after `973d80a`, which is the parser as it stood on 2026-08-30. Before that day nobody could have kept a workout in it, so 0.1 is that parser and its history isn't numbered.

**Added**

- Everyday lines: a set count before any amount (`3x8-12`, `3 sets of 30s`), units attached any way (`5k`, `30-second`, `AMRAP 20 min:`), `12/leg`, `max cal` (DEC-040)
- The amount after the movement: `Back Squat 5x5 @ 225lb` (DEC-041)
- The rest between sets on the line: `5x5 Back Squat, rest 3min` (DEC-042)
- `10x Curl` as ten reps
- A run: `8..1 Burpee` (DEC-049), and `-1 each round`
- A change each round with a unit: `+10lb each round` (DEC-037), and `±N each round` inside a counted interval (DEC-031)
- `score: tonnage` and `unscored` (DEC-036)
- Any plain label as a section: `Barbell movements:` (DEC-018)
- `(each direction)`, and all side counts in brackets (DEC-019)
- An `or` only separates at the start of a word, so `Floor Press` is one movement
- In results: `times:`, `paused:`, and a weight that changes between rounds (DEC-050)

**Changed**

- A bare load is pounds: `@ 95` is `@ 95lb`
- What follows the last `or` is said of every choice. 0.1 dropped the load from `10 Clean or Jerk @ 50lb` (DEC-053)
- An EMOM counts each `min N:` once per cycle. 0.1 counted each one for every minute of the block
- A line indented under a step is an error. 0.1 dropped it (DEC-038)

**Respelled**

- `(each arm)` for `each arm`, and `count distance` is kept
- `, 5 sets` after a bare number, where `x5` joined it: `@ RPE 8, 5 sets` (DEC-066). `@ RPE 8 x5` reads as it did in 0.1
- `@tiebreak` before the commas (DEC-066)

**Reported where 0.1 said nothing**, which needs no number: a rep scheme on a step (`21-15-9 Thruster`), an unknown score word, a movement the registry doesn't know (DEC-035).

## Build

Two pull requests, neither with a database step.

1. **The number and the record.** Rename the `spec/` files. `version.ts`, the ledger, the three tests, `spec/versions.md`, `wdl --version`, the builder's suggestion, and `wdl:` in result records and their JSON. Fill the vocabulary gaps. No tags: a version's parser is the commit that added it to `version.ts`. To give each form its `since`, run the 0.1 parser over the vocabulary: `git archive 973d80a packages/core spec registry` runs as it is on Node 22.
2. **Acting on it.** The checker's rule, `fmt` raising the line, the board's warning.

Do part 1 before the next change to the language. Each one that lands first has to be sorted by hand later.

**When a version changes a meaning**, run the old and the new parser over a fresh `make workouts:dump` before the merge and read what moved. That finds the affected workouts exactly, which a stored version number would not. It can't see members' private workouts.

## Not worth it while there is one site

| Left out | Why | What would change that |
|---|---|---|
| A version column on `workouts` | One parser reads every row, and comparing two parsers over a dump finds what a change affects. | A second site or app that writes to the same database |
| `@wdl` added to every saved workout | It puts a line of machinery above every whiteboard, to say what is true of all of them. | Workouts traded as files between tools that lag each other |
| Keeping old parsers, or a mode for each version | Only 0.1's few changed forms would ever differ. | 1.0, and somebody who can't update |
| `wdl needs <file>`: the oldest version that reads a file | It could come from the ledger and the grammar with no list by hand, but nobody would ask it yet. | A second reader |
| A separate version for the parsed tree | The builder, the board and core ship in one push. | Core published as a package |
| Separate numbers for goals, programs and results | Three more to keep in step. | One of them getting its own implementation |

**A watch app would be the first reader that lags the site**, because it updates on its own schedule. If it is sent compiled steps rather than WDL text, what needs a version is that message, not the syntax. If it parses text itself, `wdl needs` and the newer-version warning start to earn their place.

## Choices for Chris

Merging this plan accepts both as picked. Either can change until part 1 is built.

1. **Workouts carry no version line unless somebody types one** (pick). The other way is a line in every saved workout, which works against the whiteboard rule.
2. **The number goes up with every language change** (pick). The other way is named releases, say monthly: fewer numbers and tidier notes, but the live site reads things no version names in between.
