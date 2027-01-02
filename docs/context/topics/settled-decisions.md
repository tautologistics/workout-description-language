# Design decisions that are settled

Closed questions, and what each answer buys. Read this before changing how
something is structured: reopening one of these needs a reason better than "it
would be tidier".

The twenty-nine structurally significant decisions carry a `DEC-NNN` heading and
are indexed with a one-line summary in [../decisions.md](../decisions.md);
every decision below — headed or not — is equally settled, the heading only
marks the ones worth a top-level pointer.

### DEC-001 Intent lives outside the workout
*Status: active.*

- **Intent lives outside the workout.** Goals are a separate artifact. The same
  workout is good against one intent and bad against another, which is unsayable
  if the intent is inside the file.

### DEC-002 Two-phase parse
*Status: active.*

- **Two-phase parse.** `readLines` turns indentation into a tree and knows
  nothing about workouts; phase 2 is an ordinary line grammar over it. This has
  paid for itself three times: workouts, goals and programs are each a grammar
  over the same reader.

### DEC-003 `src/` is portable and is handed its data
*Status: active. Sharpened 2026-08-15.*

- **`src/` is portable and is handed its data.** Enforced by a test. It decays
  the moment one module adds one convenient import, and the Node suite would keep
  passing while the browser broke.

  *Sharpened 2026-08-15, because that is exactly what happened.* The rule is now
  stated as **`src/` imports by relative path and no other way**. The old test
  looked for `node:`, which is one way to be unportable and not the general one:
  `import * as ohm from 'ohm-js'` sat in `src/grammar/` through a green suite and
  reached `build/web/core/` intact, because a browser has no resolver — no
  `node_modules`, no import map unless a page writes one — and `node:fs` and
  `ohm-js` fail there in the same way. `portable.test.ts` and
  `scripts/build-web.mjs` now read every specifier in a file and fail on any that
  does not start with `.`, naming the file and the specifier.
### DEC-004 The dependency rule binds the shipped core, not the repository
*Status: active. Recorded 2026-08-14.*

- **The dependency rule binds the shipped core, not the repository.** The rule
  is: **`packages/core/src/` has no external dependencies**, because it ships
  into a server, a browser and eventually a mobile app, and a dependency there
  is a dependency in all three. That is the whole of the rule. It says nothing
  about the toolchains that *produce* those files — a `package.json` with as
  many dependencies as a job needs is fine for building, generating, testing or
  bundling, and always was. "This repo has no dependencies" is a
  misstatement of it: the repo is more than the library it ships.

  *Recorded 2026-08-14, after the loose phrasing was read as a repo-wide ban and
  nearly bought a hand-written PEG engine that a build-time generator already
  does. See [lessons-learned.md](lessons-learned.md).*
### DEC-005 The text is the document
*Status: active.*

- **The text is the document.** Structural edits splice lines in place rather
  than regenerating from the AST, so comments and spacing survive. Canonicalising
  is a button, never a side effect.
- **The board renders source text, line for line.** Not the parsed structure. If
  the format only works once a program has reformatted it, the format has failed.
- **Movement identity survives spelling.** `fold()` depluralizes, so `Pull-Up`
  and `Pull-Ups` resolve to one record. Pluralization is how a name *reads*.
- **An alias is another spelling of one movement — never a claim that two
  records are the same one.** Settled 2026-08-22, during the alias pass over the
  core. `Back Squat` does not fold into `Squat`: the registry holds both and they
  are different lifts, so a name that is a movement in its own right stays a
  record and never becomes an alias of another. Fourteen candidates in that pass
  were rejected on this rule alone — `Military Press`, `Barbell Row`,
  `Handstand`, `Upright Row`, `Bicycle Crunch` among them — and each would have
  redirected a real movement into a different record's muscles while `wdl check`
  said nothing.

  **The rule holds even when the two records really are the same movement**, and
  that is the part that is easy to get backwards. `shoulder-press` carries the
  alias `overhead press` and the merged corpus also holds `Overhead Press`; the
  alias is *right* about them being one lift and is still the wrong instrument.
  `Registry.lookup()` tries ids before aliases, so the claim is discarded in
  silence rather than honoured. Sameness needs a merge, which is a thing the
  registry cannot yet express — see [known-debts.md](known-debts.md). **The fix
  for such a pair is to merge the records, never to delete the alias**, which is
  the tempting reading of "no collisions" and would throw away a curator's answer
  to keep a checker quiet.

  What *is* an alias: an abbreviation (`t2b`, `rdl`, `hspu`), a regional or
  colloquial spelling (`tyre flip`, `australian pull-up`, `prowler push`), or a
  word order the token matcher does not reach. `node scripts/check-aliases.mjs`
  reports every alias that stops pointing somewhere unique.
### DEC-006 The grammar is written in PEG, notation carries no actions
*Status: active. Settled 2026-08-14.*

- **The grammar is written in PEG, and the notation carries no actions.** Settled
  2026-08-14 by the exploration in
  [../grammar-exploration.md](../../grammar-exploration.md). PEG rather than EBNF
  because WDL's rules are inherently *ordered* — `each arm` before bare `each`,
  `min` before a bare `m` — and EBNF's alternation is unordered, so every such
  rule would need a prose caveat beside it, which is prose beside an
  implementation again. In PEG the ordering *is* the specification. The grammar
  file holds no semantic actions, so it stays readable as a contract and
  portable; what each production contributes to the AST is a separate mapping.
### DEC-007 The grammar is an Ohm grammar, semantics in a separate file
*Status: active.*

- **The grammar is an Ohm grammar, executed by `ohm-js`, with the semantics in
  a separate file.** Ohm's defining property is the one the spec needs: it
  *completely separates grammars from semantic actions*, so the grammar file is
  pure — it is the normative spec and the thing the parser runs, with no
  generation step between them and nothing to drift. What each production means
  is a sibling semantics file, and a second operation over the same grammar is
  how the builder's modifier affordance gets built later without a second
  derivation.

  `ohm-js` is MIT, has **zero dependencies of its own**, and ships as a single
  95K file. It is a runtime import inside `packages/core/src/`, which is a real
  crossing of the boundary above — accepted because it is one self-contained
  file, not a dependency tree, and because the escape hatch is cheap: if the
  no-imports line ever has to be absolute, `ohm.min.js` can be vendored into the
  core outright. That the decision is reversible in both directions is what
  makes it safe.

### DEC-008 ohm-js is vendored, imported by relative path
*Status: active. Settled 2026-08-15.*

- **The escape hatch was taken: `ohm-js` is vendored into
  `packages/core/src/grammar/vendor/` and imported by relative path.** Settled
  2026-08-15. `ohm.min.js` is ohm-js **17.5.0** verbatim (95,683 bytes,
  `sha256 c1422e11…`), with its `LICENSE`, its `index.d.ts` as `ohm.d.ts` for the
  editor, and a twelve-line `ohm.js` beside them turning the UMD bundle into
  named ES exports. It is no longer a dependency in `package.json`, and the repo
  needs no `npm install` again.

  **Why, and it is not tidiness.** A dependency the shipped core is *allowed* is
  not automatically one the browser emit can *resolve*. `build-web.mjs` does no
  module resolution — deliberately, and its header says so — so the bare
  specifier reached `build/web/core/` and a browser answered *"Failed to resolve
  module specifier"*. Vendoring is the only one of the three fixes that needs
  nothing at the other end: a relative path resolves in Node, in a browser, and
  in whatever loads these files next, and it makes *"`src/` has no bare
  specifiers"* literally true, so the rule above is a rule a test can state
  rather than a list of ways to break it.

  The two rejected, with what they cost: an **import map** in each app's HTML is
  two places to maintain and one per future embedder, so the core stops being
  self-contained — the property `src/` exists to have. **Teaching build-web.mjs
  to resolve modules** fights that file's stated design (*"that the emit is this
  trivial is the point"*) and buys a resolver for one specifier.

  The costs, stated: 95K of someone else's minified code is in the source tree,
  and refreshing it is a manual copy (`vendor/README.md` has the recipe and the
  hash). `ohm.js` leaves `ohm` on `globalThis`, which is what the UMD does and
  what a `<script>` tag would do. It was settled while there was **one** import
  site, on purpose: item 0c adds modules under `src/grammar/`, and each would
  have been another one.

  *Settled on evidence: the step-line grammar reproduces the current parser's
  AST on 538/538 lines — every step line in the corpus, every step form in the
  spec, and the exotic forms neither exercises.*

  *Strengthened 2026-08-15. The semantics that produced that number lived
  outside the repo and are now `packages/core/src/grammar/step-semantics.ts`,
  with `test/grammar.test.ts` re-deriving the number on every run rather than
  asserting it: **746/746** over a wider set, plus seven lines listed as
  deliberate disagreements. One thing the decision did not anticipate: a
  dependency the shipped core is allowed is not automatically a dependency the
  browser emit can **resolve** — `build-web.mjs` does no module resolution, so
  a bare specifier survives into `build/` unusable. That is a debt, not a
  reopening; the vendoring escape hatch above is one of its two fixes.*

  *Closed 2026-08-15 by taking that escape hatch — see the entry below. The
  grammar module now loads and parses in a browser, confirmed by loading it.*

  *Corrected twice on 2026-08-14, the day it was settled. It first read "an
  in-repo PEG interpreter, not a generator", reasoning from "the repo has no
  dependencies" — which is not the rule, see the dependency entry above; that
  would have hand-written a PEG engine that libraries already provide. It then
  read "peggy, generated parser checked in", which is a sound option and was
  rejected only on comparison: peggy embeds semantic actions in the grammar, so
  the pure spec would have to be generated from it by stripping them, and it
  checks 128K of generated JS into the source path. Ohm needs neither.*

### DEC-009 The grammar is the parser, reaches the core like data
*Status: active. Settled 2026-08-15 by queue item 0a.*

- **The grammar is the parser, and it reaches the core the way data does.**
  Settled 2026-08-15 by queue item 0a. There is one reading of a WDL line in the
  project: `parse.ts` matches `spec/grammar.ohm` and walks it. The grammar
  *text* is a `CoreData` key beside the movement registry — `node.ts` reads the
  file, a browser fetches it, `required('grammar')` throws by name if nobody
  hands it over — because the rule that `src/` opens no files does not bend for
  the file it needs most. `wdl()` compiles it once and keeps the result, keyed on
  the source text so a host that swaps the grammar gets a parser for the one it
  swapped in.

  **What stays hand-written is the assembly, and that is a boundary rather than
  a gap.** Which score an `on cap:` line qualifies, which variant a field belongs
  to, which block a child belongs to, and the `parseNode` dispatch that decides
  which *kind* of line this is. Those are questions about several lines, and this
  is a grammar over one — the same division that keeps `readLines` free of WDL
  knowledge. The eighteen regex literals left in `parse.ts` are all of that kind.

- **A compound score has two spellings, and a nested block is not one of them.**
  Settled 2026-08-15 by queue item 0e. `score: time` with `on cap:` and
  `tiebreak:` on the lines beside it, or `score: {primary: time, on cap: reps}`
  inline when it has to be one line — a few lines, or one line, which are the two
  cases that exist. Spec §9.5 and §9.6 illustrated a third for a while, a
  key-and-value block indented under a bare `score:`, and **no implementation ever
  read it**: the fields were dropped and `wdl check` said ok.

  **The prose was corrected rather than the parser**, and on the whiteboard
  constraint rather than on cost. An indented block is the same object the brace
  form is, in the notation the format exists to avoid; the project had already
  ruled that a canonical output which grew braces around a compound score was a
  *bug* rather than a formatting choice, and this fails that test identically. It
  buys no expressiveness — the same three fields — and since the formatter emits
  sibling lines it could only ever have been an input form rewritten away on the
  first pass. *Cheapness was not the argument; the expensive answer would have
  been right if the form said anything the other two cannot.*

  What did **not** survive the decision is the silence: a line indented under
  `score:` is now named in an error, at both call sites, and the bare `score:` it
  leaves is reported as `score-without-primary`. Declining a form is not a licence
  to drop what somebody wrote.

### DEC-010 Unknown text is held, inert, and said out loud as a note
*Status: active. Settled 2026-08-15 by queue item 0d.*

- **Unknown text is held, inert, and *said out loud* — as a `note`, a fourth
  diagnostic severity.** Settled 2026-08-15 by queue item 0d. A modifier no rule
  reads is kept verbatim in `Step.unknown` / `Block.unknown`, round-trips, and
  reaches nothing that derives meaning — not the timeline, so not a cue, not an
  export and not the analysis. And it is **reported**: `wdl check` says *note:
  `unbrokn` is not something the language reads*, and the builder shows it in the
  margin's dim colour.

  **The question the framing left open was whether anyone is told.** *"Not an
  error and not a guess"* settles what the tree does and says nothing about
  silence — and silent was the wrong answer: `10 Thruster, unbrokn` is one
  keystroke from a constraint that decides whether a set counts, and a person
  writing on a whiteboard is worse off being told nothing. The precedent is the
  nested `score:` decision three entries above: **declining to give a form
  meaning is not a licence to drop what somebody wrote**, and the same holds for
  declining to give it *any* meaning.

  **Why a fourth severity rather than one of the three.** Not `error` — the rest
  of the line executes exactly as written, and the board and `wdl check` both
  gate on errors, so a phrase in the margin would refuse a workout. Not
  `warning` — "probably wrong" is a claim, and four corpus workouts carry
  deliberate prose the language models nothing of (`45lb plate overhead`), which
  is *allowed*: holding unknown text exists so that writing it is not a mistake.
  Not `question` — there are no readings to choose between. `note` claims
  nothing; it reports what happened and stops.

  **Where the line falls, because it is not "everything unrecognized".** An
  unrecognized header *kind* (`3 rounds of madness:`) stays a reported **error**,
  which it already was: the kind decides how the block executes, and failing to
  read it silently loses the three rounds. A *modifier* nobody taught the
  language costs nothing that runs. The test is what the miss changes about
  execution, not how unfamiliar the text is.

  **A consequence that was forced rather than chosen: canonical output writes
  `note: "…"`.** Once a bare phrase after a comma means *unrecognized*, the two
  cannot both round-trip bare — and unknown text is verbatim by definition, so
  the bare spelling is the only one it can have. The note is therefore what wears
  the marker. The exception is the three spellings the grammar reads back as
  notes on their own — `alternating`, `ramp …`, `wearing …` — which keep the bare
  form, because they read the same either way and `10 DB Snatches (split),
  alternating` is what a whiteboard says. **The position of an unknown is
  normalised, not preserved**: it is written after the modifiers that were
  understood. Text survival is the requirement; where it sat on the line is a
  fact about the input, and the formatter already normalises where every other
  modifier goes.

- **A comma with nothing after it separates nothing.** Settled 2026-08-15, while
  swapping the parser over, because it had to be: the old chain split on commas
  and let an empty piece fall through, so `10 Thruster,` and `3 rounds,:` had
  always worked by accident. Required in the grammar, a modifier after a comma
  made one stray keystroke cost the whole line's reading — its movement, its
  amount, its kind. `commaModifier` and `headerModifier` take an optional
  modifier. This is forgiveness at the *input* edge, in the same family as queue
  item 0b, and `wdl fmt` canonicalises the comma away.

- **`partner rotation:` is a block kind, and a team `alternating` still is not.**
  Settled 2026-08-15. Two athletes, two pieces of work at the same time, then
  they swap — spec §5.11.1. It looks like it reopens §5.11's refusal of a team
  `alternating` and it does not, because **§5.11's stated reason is that
  alternation does not generalise**: *"alternation only means anything for a team
  of exactly two, and says nothing a larger team can use."* That is an argument
  against putting it on `team of N`, not against the thing itself, and a block
  that is two athletes by definition never has to answer "what about four". It
  carries no count for the same reason. `team of N` is untouched, and its three
  qualifiers are not used inside a rotation — both athletes do everything by
  definition, `shared` would say the opposite, and `synchronized` means every rep
  performed together, which is what a rotation is not.

  **The harder objection is roadmap §2.5 — "when athletes swap is execution
  strategy" — and the answer is that here it is not.** That line was written
  about a team splitting 100 wall balls, where how they carve it up genuinely is
  their business. In a rotation one athlete's work *bounds* the other's:
  `1 Dead Hang` has no length of its own, it lasts exactly as long as the partner
  takes to pull the sled down and back. Take the alternation away and what is
  left is not a simpler prescription, it is a meaningless one. **The test is
  whether removing it leaves the steps still meaning something** — for the wall
  balls it does, here it does not.

  **Exactly two, as an error rather than a warning.** Three is not a longer
  rotation: with two athletes the third piece of work has nobody to be
  simultaneous with, so the block's whole claim would be false. **Two
  consequences are stated rather than left to fall out**: the timeline *warns*
  instead of computing a duration, because it cannot express "bounded by the work
  beside it" and inventing a length would be worse than saying so; and the block
  is `freeOrder`, because the two athletes take opposite orders so "which comes
  first" has no single answer — the same conclusion a tally block reaches from
  the other direction.

- **A line that is both a step and a block header is a block header.** Settled
  2026-08-15 by queue item 0b. *Since 2026-12-30 a header may leave its colon out, and then a dash does
  say step: [DEC-080](#dec-080-a-block-header-may-leave-its-colon-out-where-its-words-can-be-nothing-else).* Spec §2 has always said two things — a line
  beginning `- ` is a step, a line ending in `:` opens a block — and `- AMRAP
  3min:` satisfies both. The colon wins, because **a step never ends in one**, so
  it is the more specific signal, and because phase 1 has already given the line
  children on the strength of it: phase 2 disagreeing was the bug, not the input.
  Read as a step it became a movement named `AMRAP 3min:` and everything indented
  under it was dropped in silence. The dash is decoration on a nested block, as
  it is on a step, and `format` writes it back without one.

  **Extended 2026-08-28 to the inline-body forms.** The 2026-08-15 fix only
  covered a line *ending* in `:`. `- work 20s: Pull-Up`, `- min 1: 12cal Row`
  and `- every 1min: 5 Burpee` — a dash on the one-line "header, then its single
  child after the colon" form — still hit the `/^-\s+/` step branch first and
  became movement-named steps with the block (or overlay) dropped, no
  diagnostic. `parseNode` now strips the dash from these three the same way,
  since `format` already emits them dashless and `wdl fmt` was settling on the
  loss. A *general* inline block body (`AMRAP 3min: 10 Push-Up`,
  `for time: 50 Burpee`, `21-15-9: Thruster`, dashed or not) is still a step:
  only `min`/`work`/`every` and the brace form carry a body on the header line,
  so there is no rule to read it as a block. Found by driving the builder
  — the per-block `»` affordance now reaches the dashed rows. Tests in
  `packages/core/test/corpus2.test.ts`.

  **Extended again 2026-08-28: that general one-liner is now *reported*, not
  silent.** It was the one remaining silent mis-parse in this family — `tryStep`
  took the whole string (`"AMRAP 3min: 10 Push-Up"`) as a movement name,
  `quantity: open`, no error, so an AMRAP scored as one open-ended movement and
  `wdl check` said nothing. `parseNode` now probes the text before the first
  colon: if it parses as a recognized block *kind* (not the catch-all
  `headerName`, so `- 1:30 Row` and a `note: "…"` modifier don't trip it) and
  there is text after the colon, it emits *"`AMRAP 3min:` opens a block — put
  its body on the next line, indented, or use the brace form"*. The line still
  parses as the held step (the text survives, as an unresolvable name always
  does) — only the silence is fixed. **Supporting the one-liner** (a real
  `amrap` block with one step) was the other option and was declined: no corpus,
  spec or template file writes it, and it needs a grammar change plus a
  canonical-output / round-trip decision, for a form that only ever helps a
  one-movement AMRAP — the same rarity that kept AMRAP out of the `min`/`work`
  inline special-case in the first place. *Until 2026-08-29 the probe also
  caught the bounded interrupt overlay (`every 1min until failure: 5 Burpee`),
  which the overlay regex could not read; the next entry closes that — a bounded
  overlay now parses, so it never reaches the probe.*

- **The one-line interrupt overlay states its bound the way a clock header
  does.** Settled 2026-08-29, closing the [known debt](known-debts.md) of the
  same name. `every 1min: 5 Burpee` (spec §5.8) already parsed as an `Interrupt`,
  but `parseNode` read it with a one-token regex (`/^every\s+(\S+):\s*(.+)$/i`)
  that stopped at the interval, so the `every` grammar rule's bound tails —
  `x <n>`, `for <dur>`, `until failure` (spec §5.5) — were unwritable on one
  line and fell into the "`<header>:` opens a block" diagnostic instead.

  **Two calls, both made toward one spelling.** (1) The bound lives on
  `Interrupt` in the **same field names `Block` uses for a clock** — `count?`,
  `duration?`, `untilFailure?` — not a parallel vocabulary. The overlay and the
  block header state the *same* bound; giving it two shapes is the mistake the
  project already refused for an rx split vs a `variants:` table and for
  `sets x reps` vs spelled-out sets. (2) `parseNode` reads the head before the
  colon by handing it to the grammar's own `every` production through
  `tryHeader` — the block path's exact reader — and copies the bound off the
  resulting block. No second hand-rolled bound parser: "the parser is the
  grammar" means a new form is a new grammar rule, not a new regex chain, and
  this form already had its rule. A colon with nothing after it stays the block
  form and still goes to the header branch.

  **Canonical spelling mirrors the clock header**, minus the `EMOM` sugar — the
  overlay keeps the `every …` prefix it is parsed by, so `every 90s for 20min:`
  does not normalise to `E…MOM`. `format` writes `until failure` before a
  window before a count, the precedence `headerText`'s `clock` branch uses;
  every form round-trips.

  **The bound reaches the timeline but not the estimate.** `group.interrupt`
  carries `count` / `window` / `untilFailure` and `outline` prints them, so a
  display and a round trip see the bound. `estimate()` still ignores the
  overlay: an overlay is bounded by the primary work beside it, and whether its
  own bound ends the group first is a per-execution question the ordered
  timeline does not answer — the block path leaves the same question open for a
  bare `AMRAP:` under a cap. No corpus workout writes a bounded overlay, so
  `interpretations.json` and `registry/workouts.canonical.json` did not move.
  Tests: overlay twins of the `block/clock` vocabulary group in
  `test/golden/vocabulary.ts`, an `Interrupt`-shape check in
  `test/corpus2.test.ts`, a group/outline/estimate check in
  `test/timeline.test.ts`.

- **A file that was never indented is read, and the four rules that read it.**
  Settled 2026-08-15 by queue item 0b; stated in spec §2, rules 1–3 in
  `readLines` and rule 4 in `parse`. **An empty block adopts whatever comes next,
  block or not**, because a block holds no work of its own and empty it is not a
  thing that can stand as anyone's sibling; this cascades through nesting.
  **Once it has content, a plain line cannot close it** — a step is not a
  container. **A block header closes it only if that header is flat too**, and
  when it closes it closes every enclosing block populated by adoption, landing
  where its own indentation puts it. **A `score:` line is not adopted at all.**

  **Rules 3 and 4 were both settled twice on the same day, and the corrections
  are the reusable part.** The first version had *every* block header terminate,
  and accepted absorption for *every* kind of line. Both were decided against
  invented examples and both were wrong on the first real workout typed into the
  builder — a `For time:` buy-in with a nested `AMRAP 20min:` and a trailing
  `score:`, written half-indented: the AMRAP indents its own body but was never
  indented under the for-time. That file came out as three top-level things
  rather than one, and the trailing score landed on the block. **Neither the
  suite nor the 190-workout corpus could see it, because no example file is
  written that way.**

  **Rule 3's signal is that a block which indents its own body was written the
  ordinary way**, and something written the ordinary way inside a flat run is in
  the run rather than beside it. That is what separates the half-indented file
  from flat `warmup:`/`conditioning:`/`cooldown:` sections, where nothing is
  indented at all and the sections are siblings. Its cost is stated rather than
  hidden: **in a half-indented file nothing returns to the outer level**, so a
  `cooldown:` with an indented body after a flat `conditioning:` lands inside it.
  Without indentation one of the two shapes is inexpressible either way, and that
  is correct — this is forgiveness, not a second syntax for nesting.

  **Rule 4 is not a special case for convenience; absorbing a score does
  damage.** `for time:` is stored as a sequence carrying an *implied* `time`
  score, so a `score: rounds` landing on it overwrites the header's own kind and
  the block comes back out of the formatter as `sequence:`. A score is a
  statement about the whole rather than work in the block, and in a flat file the
  only whole that can be reached is the workout.

  **A header that lands somewhere its indentation did not put it is reported**,
  as a `note` — the severity 0d created for held-and-inert, applied to a
  *structural* guess for the same reason. Only the header, not every adopted
  line: a note per line in a deliberately flat file is noise.

  **What does not move is a file that *did* indent** — a dedented line there is a
  deliberate one, which is the only reason `score: time` under Fran is still the
  workout's.

  **Phase 1 keys on the trailing `:` and nothing else.** That is syntax rather
  than semantics — true of every kind of block without naming any of them — which
  is what keeps `readLines` free of WDL knowledge and phase 2 an ordinary line
  grammar (roadmap §5.1). A list of block keywords in phase 1 would have bought
  the same behaviour and cost the property the two-phase split exists for.

- **A score with no primary is written in braces.** Settled 2026-08-15, and it is
  the one exception to *"canonical output never writes a compound score in
  braces"* — forced by the rule above rather than chosen. The sibling spelling
  needs a head line to hang the siblings off, and a score that named only a
  tiebreak has none: the head comes out as a bare `score:`, which *opens a
  block*, so the `tiebreak:` under it is read as the nested form the language
  declines and one `wdl fmt` loses it. A score with no primary is therefore a
  score that has to fit on one line, which is precisely what the brace spelling
  is for. `score: {tiebreak: reps at 5min}` is now its own fixpoint.

### DEC-011 An rx split lowers into the variant resolver, not the variants: table
*Status: active. Settled 2026-08-18, closing queue item 1.*

- **An rx split lowers into the variant *resolver*, not into the `variants:`
  table.** Settled 2026-08-18, closing queue item 1 — and it is a deliberate
  departure from how that item was written ("`rx` should desugar into
  `variants:`"). The literal reading is a rewrite: `(women 105lb / men 145lb)`
  becomes two movement-keyed entries. That loses information, because **a
  `variants:` entry is keyed by movement and a split belongs to a step**. A
  workout with two Thruster steps at different splits collapses to whichever was
  written last, silently — the exact class of defect the split itself was written
  to avoid. So the split stays on the step, the table stays as it was authored,
  and `divisions()`/`resolve()` read both. What the item actually asked for —
  one namespace, `--variant` covering both, exporters knowing one mechanism — is
  bought without the loss.

- **With no division chosen, a step reads as its at-rest text: both magnitudes,
  labelled.** Settled 2026-08-18 with Chris, and the question was worth asking
  because *no division is ever chosen in either app* — nothing there offers the
  choice, so this is not a default, it is the only state. Four candidates: show
  nothing (what it did, and it is showing up to a session with no weights on
  screen), show both, show both labelled, or pick a base. **Picking a base is
  the one to refuse**: prescribing one athlete's weight to everyone *looks*
  right, which makes it worse than showing nothing. Showing both is what a
  whiteboard does. Rendering it through the formatter's own `formatRx` rather
  than a second spelling settled the order question for free — `(105/65)` is
  read by magnitude and normalized to the labelled form, so echoing it
  positionally would hand back the ambiguity the labels exist to remove.

- **A `variants:` value is read as a target first and a movement second.**
  Settled 2026-08-18. Both readings end in prose — `parseTarget` returns `raw`
  for anything it does not recognize, and a movement name *is* that — so
  whichever is asked second has to prove itself. A target proves itself from the
  text (`102kg` is a load, `9ft` a height); a movement cannot, so it is checked
  against the registry, and a value that is neither is **reported and not
  applied**. The registry consulted is the curated one *and* the canonical merge,
  because `Ring Row` — spec §10's own example of a movement swap — is only in the
  merge, and consulting the curated registry alone made the spec's example
  unreadable.

### DEC-012 A workout is a class; an execution is an instantiation
*Status: active. Settled 2026-08-19 with Chris.*

- **A workout is a class; an execution is an instantiation, and load lives on
  the instantiation.** Settled 2026-08-19 with Chris, prompted by noticing that
  *nothing* in the analysis layer reads an absolute load — `muscles.ts` never
  touches `targets`, `goals.ts`'s "targets" are muscle groups, and `volume.ts`
  reads a load in one place, `atOrAbove`, which filters on a percentage and is
  therefore blind to `@ 225lb` by construction. Measured: `volume` and
  `muscleLoad` are byte-identical across an unresolved rx split, `women` and
  `men`.

  That is **correct at this layer**, not a hole in it. The written workout is the
  class — what the session *is*, the thing on the whiteboard, the same for
  everyone who does it. What weight a particular person puts on the bar on a
  particular day is the instantiation, and it belongs to whatever leads or
  records a session, not to the definition. Reps, distance, calories and seconds
  are properties of the class and so they are what the class is analysed by.

  **The exception is a load the author wrote into the workout** — an rx split or
  a `variants:` entry. That is part of the class, because it was stated in the
  file, which is exactly why divisions resolve at the workout layer (§10.1) while
  a person's working weight does not.

  What follows: **"ramp the squat load week over week" is a statement about a
  series of executions, not about a series of workout files**, so the missing
  `load` dimension in `goals.ts` is not something to add to `Dimension` — it is
  something that becomes possible when results exist. Queue item 2 owns it.
  Meanwhile `measure: load` is *reported* rather than silently swapped for
  `reps`; see [known-debts.md](known-debts.md) for what that fixed.

- **Choosing a division changes the headline and never the board text, and the
  board's own picker is where that choice lives.** Settled 2026-08-20, closing
  queue item 1a. The obvious worry is that this contradicts *"the board renders
  source text, line for line"*: pick `women` and the bar says `@ 105lb` over a
  line that says `(women 105lb / men 145lb)`. It does not, and the reason is the
  class/instantiation split one layer down. **In both spellings the text already
  shows every division at once** — the split on the step, the whole `variants:`
  table further down the file — so the board is showing the class and the bar is
  showing the face of it you are doing. The headline is picking one of the two
  numbers the line is already offering, not disagreeing with it. Nothing has to
  rewrite a line to make a division visible, which is why no exception to the
  rendering rule was needed. The chosen division leads the sub-line under the
  headline so the reason for the difference sits beside the number.

  **The choice rides in the hash, beside the workout.** Not because session state
  survives a reload here — it does not, and the queue item's claim that it did
  was measured false — but because a division is not progress through a session.
  It is *which reading of the file is on the screen*, and the hash is already
  exactly that. The share link carries the reading with it, which is a coherent
  thing to send: "today's HYROX, women's". See
  [lessons-learned.md](lessons-learned.md) for the premise that nearly sent this
  the other way.

  **Switching does not restart anything.** Cursor, clocks and lap count are all
  held: a reader who says `women` three rounds in is answering a question about
  the weights, not asking to begin again.

- **A result names what it is a result *of*, and carries the workout text
  verbatim.** Settled 2026-08-23, closing queue item 2. The roadmap sketch
  (§3.2) wrote `result:` as a header with a `workout:` field under it; the head
  now carries the id directly — `result: crossfit:fran` — and `snapshot:` carries
  the text. Two reasons, and the deviation is a spelling rather than a model
  change. A result has no title worth writing, because the workout already has
  one and the fact you want at the top of a log entry is which workout it is. And
  `workout:` beside `snapshot:` would have been two names for the same thing one
  field apart, which is what queue item 1 spent a day unifying elsewhere.

  **The id is optional and the snapshot is the anchor.** A workout written this
  morning has no `@id` and was still done: the snapshot is what makes the record
  self-contained, the id is what makes it findable, and a record with neither is
  refused. The snapshot is sliced out of the **raw source** by line and column
  rather than read through the line tree and re-rendered — everything the tree
  does to a line (dropping blanks, lifting comments onto their owner) is a
  change, and a snapshot that has been changed is a copy of what the formatter
  thinks *today*, which is exactly the reference §3.2.1 rejected.

  **Fields read both flat and nested, and that is forced rather than generous.**
  `result:` with no id ends in a colon, so phase 1 opens a container and every
  line after it is its child (spec §2). Accepting one shape would have made the
  id optional in the type and unwritable in practice.

- **A result's loads are applied after its division, and a movement swap is not
  read at all.** Settled 2026-08-23. The division goes first because the author
  wrote both weights into the file — resolving it is *reading* the file, which is
  the 2026-08-19 exception. The recorded load goes over the top because the file
  says 145lb and you did 125lb, and the record of what you did is the one that is
  true of you. Matching is by movement through the registry, which is
  `variants.ts`'s machinery **shared rather than copied**: `movementLookup`,
  `sameMovement` and `withTargets` are now exported, because a table keyed by
  movement and applied to the steps it names is one operation and two copies of
  it would drift.

  A `variants:` value may name a **movement to swap in**; a result's may not, and
  the asymmetry is deliberate. What a division prescribes is part of the class,
  because it was written into the file. What somebody substituted on the day is a
  *modification*, and whether modifications want structure or free text is an
  open question in the roadmap (§3.2) — reading one here would have settled it by
  accident, so it goes in `notes:` and the question stays open.

- **`measure: load` is the heaviest, in kilograms, and never multiplied by
  rounds.** Settled 2026-08-23. Every other dimension is a total and this one
  cannot be: three sets at 100kg is not 300kg of anything. The heaviest is also
  what the language already means by a load — spec §9.1 reads `score: load` as
  "heaviest successful" — so the precedent was in the format rather than invented
  for the rule. Kilograms because two loads in different units cannot be
  compared, converted once at the edge, which is why `at least: 10lb` is read as
  4.54kg rather than compared against a number in another unit.

  **What stays unreadable is what the 2026-08-19 objection was actually about.**
  The goals spec said load needed "a 1RM and a model that turns percentages into
  comparable work". That is still true of a *percentage*, and `85% 1RM`
  contributes nothing; so does an unlabelled magnitude, since `(105/65)` is a
  real prescription on a whiteboard and not a quantity anywhere else. What is now
  read is the **absolute** load, which needs no model — it is a number of
  kilograms somebody lifted.

- **A `progress` rule that sees nothing says so.** Settled 2026-08-23. `now >=
  prev * 1.025` is satisfied by two zeroes, so a ramp asked of a series that
  records no load passed in silence, which is the worst answer available.
  **Across the whole series, not per slot** — the first version was per slot and
  re-created the exact noise the slot mechanism exists to prevent: "ramp the
  pull" finds no lats on leg day *because leg day was never supposed to have
  any*. The suite caught it; see [lessons-learned.md](lessons-learned.md).

- **Each CLI verb states what its file arguments are, by extension.** Settled
  2026-08-23. Four record types share one `wdl`, and `fmt`, `check`, `timeline`
  and `export` read anything handed to them as a workout — so `wdl fmt -w` on a
  `.wdlr` parsed a training log's fields as steps and wrote the mangling back
  over it. A workout can be retyped and a goals file rewritten; a log of what
  somebody did cannot. **The extension is the whole of the check**, deliberately:
  sniffing the contents would be a fifth grammar guessing at the other four, and
  a file with no extension or an unexpected one is left alone, because the guard
  exists to catch `wdl fmt -w *` and not to police what anybody names a file.
  A template, whose extension is honest `.wdl`, is exactly where it was — see
  [known-debts.md](known-debts.md).

- **The board writes the record, and records only what it observed.** Settled
  2026-08-23. It held the clock and the cursor — the two things the core
  deliberately does not have — so it is the only thing in this project that can
  say how a session went. It writes the time, the splits, and — where the workout
  is scored by rounds — how many closed. It does **not** write a load: what the file prescribes is
  not evidence of what anybody lifted, and an absent field is not a claim. Where
  it cannot compute the declared score it says so in a comment and leaves the
  line to be typed, keeping the elapsed time in the comment so nothing measured
  is thrown away. A plausible number invented there would be software making
  something up about somebody's training.

  What it writes is the **format's own text in an editable box**, not a form and
  not a download that appears without being read. The whiteboard constraint
  applies to a result for the same reason it applies to a workout, and one layer
  further: you should be able to see what is being claimed about you.

### DEC-013 The generation pool is a judgement, not a score
*Status: active. Settled 2026-08-23, closing queue item 4.*

- **The generation pool is a judgement, not a score.** Settled 2026-08-23,
  closing queue item 4. `core` — what `wdl generate` fills a `?` from, and what
  the builder's palette shows with an empty search box — is the union of the
  three `mark-core` signals that are somebody's judgement: a workout in our
  corpus writes it, the curator wrote a record for it in
  `registry/movements.json`, or a vendor tracks a 1RM for it. There is **no
  threshold**, and catalogue evidence — sources agreeing, heading a family,
  absorbing duplicates — cannot put a movement in the pool however much of it
  there is.

  **The thing to not re-derive is that this is not a tuning knob.** `commonality`
  measures how well *attested* a record is, which is what deduplication needs and
  what it was built for; the pool asks whether the movement is worth writing into
  a round. No cut along the first orders the second — at 5 the pool loses
  `Sumo Deadlift`, `Face Pull` and `Pistol` and keeps `Smith Machine Squat`. If
  the pool is wrong again, the fix is a record in the curated seed or a signal
  that is a judgement, **not a new number**.

  **What follows: curation is how the pool grows.** `registry/movements.json` is
  the only place a person's judgement enters the pipeline, so a movement that
  ought to be generated and is not gets a record written for it. Eight were
  written the day this landed. That also means the curated seed now says two
  things — this is the authoritative record, *and* this belongs in the pool — and
  the file's `$sources.curated` note says so.

  **And the pool is not the language.** A movement outside it still validates,
  still carries muscle data, still analyses, and the palette still finds it the
  moment you type. Keeping the pool tight is safe precisely because typing
  reaches past it; that is the builder's own rule, and it is what makes a cut
  from 178 to 129 a narrowing of what is *offered* rather than of what is
  *possible*.

- **A bound and a length are two fields, and what decides between them is what
  ends the work.** Settled 2026-08-23, closing queue item 3. The tempting
  simplification is the one that was already in the code: a cap bounds the
  workout, so report it as the duration and be done. It is wrong in the way that
  matters most here, because the number then appears on a whiteboard-adjacent
  screen under a word that means something else — `duration: 12:00` over a file
  that says *at most* twelve. So `Timeline.cap`/`Run.cap` carry the bound,
  `estimatedSeconds`/`totalSeconds` carry the length, and **neither is ever
  filled in with the other**. A surface that can only show one number must choose
  explicitly and say which it chose; `wdl export --to connect` does, because
  Connect has one field and nowhere to say "at most".

  **The test is not "is there a cap" but "does the work end when the work is
  done, or when the clock is".** A bare `AMRAP:` under a cap runs until the clock
  stops (§5.6), so it ends *at* the cap and the cap is genuinely its length —
  both fields are set for that shape and only that shape. Asked the first way the
  fix needs an exception list and breaks `77-tiff.wdl`; asked the second way the
  exception falls out of the rule. That is `fillsTheClock()` in `timeline.ts`.

  **A cap counts only on the spine**, which is the rule already settled for a
  window: an only child of an only child, up to the root. A capped section
  between two others caps that section and says nothing about how long the
  workout may take. Nothing about a cap justified a second rule for the same
  question.

  *The spine half of this was contested and is the one part not unanimous.* A
  second branch fixed the same defect at the same time and chose the other
  representation — one number plus a `capped` flag — and with it the opposite
  composition rule, on the argument that an at-most **aggregates** where a window
  and a loop do not. This entry is what the merged code does; that argument is
  open in [known-debts.md](known-debts.md) rather than lost, because the two
  branches agreed on everything except this and only one of them can be true.

### DEC-014 An explicit alias outranks a record's own id
*Status: active. Settled 2026-08-23, closing queue item 8.*

- **An explicit alias outranks a record's own id.** Settled 2026-08-23, closing
  queue item 8, and it is the *reverse* of the order
  [../movement_registry_design.md](../../movement_registry_design.md) §3 had stated
  since it was written. The two are not the same kind of statement: a record's
  id and title say what *that record* is called, while an alias is a curator
  answering the question actually being asked — when somebody writes this
  spelling, whom do they mean. Where both answer, only one of them was written
  about the contested name.

  **The old order made the answer an accident of upstream naming.** In a merged
  corpus, whether a record's id happens to be the contested spelling is a fact
  about what Garmin called a row, not about movement. `Squat` found an imported
  record whose id is `squat`, equipment `Barbell`, and threw away `air-squat`'s
  alias saying a bare squat is the bodyweight one. Fourteen names went that way,
  and **all fourteen id-holders were imported and all fourteen alias-holders
  curated** — the rule and the provenance agree on every case in the data.

  **It was decided on the rule, not on the provenance, and that was the
  choice.** "A curated record's alias beats an imported record's id" reads more
  cautious and is worse: `sources` is written by the merge pipeline and
  `registry/movements.json` carries none of it, so in the very registry
  `validate` consults every record would count as imported and the rule would
  invert itself silently. Provenance-blind behaves identically in both
  registries and needs no field that `MovementEntry` does not have.

  **Silence was the actual defect.** An id match is a hit, so the `ambiguous`
  branch §3 calls the whole point of the resolver could never be reached, and
  the curated registry and the merged corpus disagreed about `Squat` with
  nothing to say so. After the change the two agree on thirteen and the
  fourteenth is `ambiguous` on purpose — the merged corpus may now decline to
  answer where the curator has, but it may not contradict, and a test asserts
  that. `Registry.validate()` reports only what no rule can decide.

  **A record's own plural is not an alias, and finding that out was the cost.**
  Reversing the tiers first split `Squat` from `Squats`: the imported record
  carries `Squats` in its own `aliases`, so the plural hit the alias tier while
  the singular hit it on the other record. A regular self-plural is exactly what
  `depluralize` reconstructs, so it is not indexed at all and the plural now
  takes the same path as the singular. Caught by the pinned test that exists for
  precisely this — *never changes which movement a name resolves to* — which is
  the second time that test has earned its place.

### DEC-015 Two records are one movement only when a curator says so (sameAs)
*Status: active. Settled 2026-08-23, closing queue item 8's residue.*

- **Two records are one movement only when a curator says so, in a field that
  says nothing else.** Settled 2026-08-23, closing queue item 8's residue.
  `sameAs` on a curated record names ids in the merged corpus it is one movement
  with; `dedupe-movements.mjs` absorbs them and deletes the field, so no record
  in the canonical corpus carries one.

  **The tempting cheaper version is to read the alias that is already there**,
  and it is wrong. `Shoulder Press` carries `overhead press`, `Overhead Press`
  is a record, and merging on that would have been three lines and no new field.
  But an alias is a much weaker claim — it says a *name reaches this record* —
  and the standing rule that an alias must not be a movement in its own right
  exists precisely because reading one as a merge is how a real movement gets
  redirected into another record's muscles. The alias pass rejected **fourteen**
  candidates on that rule in one sitting, `Military Press` and `Barbell Row` and
  `Handstand` among them; had aliases merged, all fourteen would have merged and
  each would have been silent. The two claims have to be separable, so they are
  two fields.

  **It is an instruction, not a fact**, and that is why it does not survive into
  the corpus. What actually happened is in `mergedFrom` on the surviving record
  and in `asserted` in `registry/dedupe-audit.json`, so any merge can be read
  back or unpicked. A `sameAs` naming an id no source produced fails the build
  by name rather than doing nothing, because doing nothing leaves a collision
  that was supposed to be gone and no way to tell that from success.

- **A source's entry can be told which record it belongs to, and that is a
  separate mechanism from `sameAs`.** Settled 2026-08-23, by `Air Bike`.
  `sameAs` merges two records; nothing could *split* one, and one needed it.
  Three catalogues used the name "Air Bike" — Garmin for the fan bike,
  free-exercise-db and everkinetic for the bicycle crunch — so all three folded
  to one key and merged in `build-movements.mjs` before any dedup rule saw them.
  Every veto in the pipeline guards against *similar* names merging; an
  identical name was treated as proof, and for a name generic enough that two
  traditions reached for it, it is not.

  **The split is keyed on the entry, not the record**, as `source:upstream-id` —
  the pair `origin` already records — and valued by the title of the record the
  entry belongs to. Keying it on the name would be circular: the name is the
  thing that is wrong. Keying it on the *record* is what `sameAs` does, and a
  record that does not exist yet cannot be named.

  **It lives in the script, not in `registry/movements.json`.** Every other
  curated judgement hangs off a record, and this one has no record to hang off:
  it is a correction to a *source*, made at the moment the sources are read, and
  the file where curated movements live is not the place to say that
  free-exercise-db filed a crunch under the wrong name. `origin` keeps the name
  each source used, so the correction stays legible from the finished corpus
  rather than being tidied out of it — `bicycle-crunch` says
  `free-exercise-db: { id: Air_Bike, name: "Air Bike" }` in plain sight.

  **A directive that matches nothing fails the build**, for the same reason an
  unresolved `sameAs` does: the symptom of a dead directive is the defect still
  sitting there, which is indistinguishable from success.

- **A pair judged *not* the same movement has its alias withdrawn.** Same date,
  and it is the other half of the decision above — without it "no collisions"
  has two readings and the wrong one is easier. An alias naming a record the
  curator has just decided is a *different* movement is asserting something
  false; deleting it is correcting the claim, not quieting the checker. That is
  the opposite of deleting an alias for a pair that really is one movement,
  which throws away a curator's answer to keep a checker quiet and is what
  `sameAs` exists to prevent. `rack pull` came off `Block Deadlift` and
  `american swing` off `Kettlebell Swing`; `russian swing` stayed, because that
  one really is the same swing under another name.

  **A collision may also be correct and stay**, which is the third outcome and
  the one a rule would have missed. `assault bike` on `Bike` is true — that is
  what people call the machine — and `Bike` is a lump over several of them.
  Merging spreads one machine's muscles across all of them; withdrawing throws
  away a name people write. It is pinned in `fold.test.ts` with the reason,
  which is what a debt looks like when neither available move is an improvement.

  *Corrected 2026-08-23: `air bike` was pinned here beside it and is no longer.
  It looked like the same standoff and was not one — the `air-bike` record was a
  false merge, and once the split above took the crunch out, Garmin's fan bike
  claimed muscle-for-muscle what `Bike` already claimed. Nothing spread and
  nothing was thrown away, so it merged. Worth keeping because of what it says
  about the shape: a collision that looks like an unavoidable trade-off is worth
  checking for a bad record underneath before it is written down as a debt.*

- **A range does not carry a unit, and a range that has one says so rather than
  vanishing into the movement name.** Settled 2026-08-23, closing queue item 5.
  `8-12 Toes-to-Bar` is a first-class quantity because spec §3's unit table
  gives a range to reps and nothing else; `100-150ft Farmers Carry` matched no
  rule at all, so the whole token — digits, dash and unit together — fell into
  `movement`, the step matched no registry entry, `wdl check` said nothing, and
  `wdl fmt` pluralized text nobody meant as a noun into `Farmers Carries`.

  **The question was whether a range should generalise, and the answer is no —
  not here.** A carry written `100-150ft` says what `8-12` says (*somewhere in
  this band*), and `rest 60-90s` wants the same reading, which is a real
  argument for teaching `Quantity`'s `range` a unit. But that is a wider
  redesign — duration and distance ranges are different shapes, not one kind
  with a unit bolted on, and every consumer of `kind: 'range'` (`volume.ts`,
  `timeline.ts`, `format.ts`, both exporters) would need to stop assuming reps
  for a feature only ever asked for once. **What was not optional was the
  silence**, and that does not require settling the wider question: the grammar
  now matches `<int>-<int><letters>` as its own production, `unreadableRange`,
  ahead of `anyQuantity` — so it is *caught* rather than left for `movement` to
  absorb — and reads it the way an unrecognized comma modifier already reads
  (queue item 0d): quantity stays `open`, the raw text goes in `Step.unknown`,
  and `validate.ts`'s existing `unread()` reports it as a `note`. The movement
  name comes out right either way, so muscle attribution (name-keyed, not
  quantity-keyed) resolves normally; volume does not, honestly, because there
  genuinely is no single number to give it.

  A rest already closed this silence correctly before today: `rest 60-90s`
  fails `restLine` outright (no production accepts a dash there), so the
  existing fallback in `parseRest` reports `unreadable rest duration "60-90s"`.
  Only the step-line case needed the fix. Whether a range should generalise to
  a unit stays open — see [tasks/completed.md](../tasks/completed.md) (item 5)
  if it is raised again, with a real second caller wanting it.
  *Touched: `spec/grammar.ohm`, `packages/core/src/grammar/step-semantics.ts`,
  `spec/spec.md`, `packages/core/test/golden/vocabulary.ts`.*

- **A parenthetical the language does not read is held, inert, and noted —
  never swallowed into the movement name.** Settled 2026-08-29, closing queue
  item 14. This is item 5's `unreadableRange` decision one construct over, and
  it was taken the same way for the same reasons. `(both)` / `(split)` /
  `(per-side)` / `(total)` are laterality; `(women 105lb / men 145lb)` and
  `(105/145)` are an rx split. Anything else in parentheses after a movement —
  `(each direction)`, a bare `(wibble)` — matched no alternative, so PEG
  backtracked and the `(`, the `)` and the text between them fell into
  `movementName` one `nameChar` at a time. `12 Around The Worlds (each
  direction)` was a movement literally named `Around The Worlds (each
  direction)`: it resolved to no registry entry, dropped out of muscle and
  volume analysis, `wdl check` said nothing, and `wdl fmt` pluralized it to
  `... (each direction)s` — a stable round trip of a mangling.

  **The principle is Chris's, stated on the queue: putting anything in
  parentheses must not stop a movement being recognized.** The fix is the same
  as item 5's: a new production, `unreadableParen` (`"(" (~")" any)+ ")"`),
  added to `qualifiedPart` and `stepPart` *after* `laterality` and `rxSplit` so
  the recognised forms still win and this is strictly the fallback. Its
  semantics push the whole parenthetical — parens included — into
  `Step.unknown`, so `validate.ts`'s existing `unread()` reports it as a `note`
  and `format` writes it back after the modifiers it did read (`- 12 Around The
  Worlds, (each direction)`), which keeps `pluralize` away from it. Movement
  attribution (name-keyed) resolves normally once the name is clean.

  **Two edges drawn narrowly on purpose.** The match runs to the *first* `)`,
  so a nested `(a (b) c)` is not caught and stays in the name — unbalanced and
  nested parentheticals are rare enough on a whiteboard that the simple
  non-throwing rule wins. And ~15 of the ~970 registry titles (all from raw
  imports — `Front Squat (Clean Grip)`, `Box Jump (Multiple Response)`) carry a
  parenthetical themselves; these now have it peeled to a `note` and resolve
  against the base name. No corpus file writes either shape, so
  `interpretations.json` and `registry/workouts.canonical.json` did not move.
  *Touched: `spec/grammar.ohm`, `packages/core/src/grammar/step-semantics.ts`,
  `spec/spec.md` (§4, §11.1), `packages/core/test/golden/vocabulary.ts`,
  `packages/core/test/grammar.test.ts`.*

- **A qualitative load (`@ heavy`) is a `Load` kind, not raw text — and it stays
  exactly as unresolvable as the numeric loads that already have no kilogram
  answer.** Settled 2026-08-23, closing queue item 6. The two candidates were a
  real fork on paper — teach the language the vocabulary, or state in the spec
  that a carry prescribed by feel can never contribute to analysis — but reading
  what `loadKilograms` already does made it not one in practice. `85% 1RM` with
  no profile and `85% of a name nobody labelled` already return `undefined`
  rather than a guessed number; `heavy` joining them as a fifth `Load` kind costs
  nothing new and is the more honest reading, because `heavy` genuinely is not a
  number standing in disguise — it is a category, the same way `TM` or `FTP` are
  categories the language holds without resolving.

  **What actually moved is visibility, not resolution.** A raw target and a
  `Load` target look identical to a person reading the board — both round-trip,
  both display — but they are not identical to *code*: `heaviest()` in
  `muscles.ts`, and anything shaped like it, walks `targets` filtering on
  `t.kind === 'load'`, so a target sitting in `raw` was invisible to every
  load-aware check by construction, indistinguishable from a step that carries
  no load at all. Moving it into `Load` does not make it resolvable — it makes it
  *findable*, so a check built for loads can say "loaded, magnitude unknown"
  instead of silently skipping the step. Same shape as item 0d's `unknown` field:
  the fix was a place to be seen, not a way to be understood.

  **This did not reach item 5, and did not need to.** A carry with both a range
  quantity and a qualitative load (`100-150ft Farmers Carry @ heavy`) is
  upstream of `targets` entirely, in the quantity grammar, and closing item 6
  did nothing to it on its own — the two items were raised together because one
  workout hit both, and closing one was not evidence toward the other. *Correction,
  merge to `main`: item 5 closed independently the same day (see its entry
  above), so the combined case now reads correctly on `main` — `Farmers Carry`
  resolves, `@ heavy` is a `Load` target, and `100-150ft` is reported in
  `unknown` — but that is item 5's fix doing its own job, not anything this one
  reaches.*

- **The body map shows primary vs secondary as opacity, one colour per layer —
  not two colours, and not left unshown.** Settled 2026-08-23, closing queue
  item 7's one open design question. Two colours was the real alternative — a
  primary mover in one hue, a muscle a step only *assists* in another. Opacity
  won because every one of the map's four views already spends a
  colour on something else — the aggregate is one colour, a per-movement
  highlight is a second colour laid over it "against" the aggregate, the
  board's current-cue emphasis is a third context — and a two-colour
  primary/secondary axis on top would have meant naming a colour pair for
  *each* of those layers rather than one. Opacity composes with any of them
  for free: whatever colour a layer paints with, a primary mover gets it at
  full strength and a secondary one at about 40%, so the reader learns the
  vocabulary once ("faint means it only assists") and it holds everywhere
  rather than meaning something different pane to pane. Not shown at all was
  rejected outright — `muscles.ts` has carried the distinction since before this
  item, `goals.ts`'s `level: any` already keys off it, and a map that could not
  say a pull-up primarily hits lats rather than merely touching biceps would
  answer a shallower question than the data already answers.
  *Touched: `apps/shared/body-map.js` (`aggregateStates`, `highlightStates`),
  no core change.*

- **The heat map's scale is a choice per view, not one number, and a muscle
  worked by something the scale cannot read is hatched, never coloured cold.**
  Settled 2026-08-23, closing the second half of queue item 7. The item's own
  text named the trap: `volume.ts`'s reps are the honest number for loaded
  work and say nothing for a carry, a hold or a max effort, since `stepVolume`
  reads all three as zero reps by construction (see items 5 and 6 above) — a
  reps-only scale would paint every farmer's-carry-only muscle the coldest
  colour on the map, which reads as "not worked" and is a lie. **`frequency`**
  (`MuscleLoad.exposures` — how many steps touched a muscle, primary or
  secondary) is always defined, so it is the default; **`volume`** (reps) is
  offered beside it for the workouts where it says something a count cannot —
  which set moves the most iron — and a muscle with exposures but zero reps
  under it is marked `unmeasured` and drawn hatched, a third visual state
  distinct from both "not worked" (idle, uncoloured) and any real heat colour.
  Distance, calorie and duration work reads as `unmeasured` under `volume` too,
  for the same reason a carry does — reps is not a unit those quantities have,
  and inventing an exchange rate between metres and reps would be a guess
  wearing a number's clothes. *Touched: `apps/shared/body-map.js`
  (`heatStates`), no core change — the split is entirely a read of
  `MuscleLoad`'s existing fields, not a new one.*

### DEC-016 A hosted instance with PocketBase for auth and storage
*Status: active. Settled 2026-08-30, opening queue items 18–20.*

*The name, recorded 2026-11-29 from Chris:* **WEX** is **Workout EXchange**, the
hosted site at `wex.androidempathy.com`. **WDL** (Workout Definition Language)
is the format; WEX is the hosted place built on it.

- **The apps get a public URL on Chris's DreamHost VPS, with PocketBase beside
  them for Google sign-in and saved/shared workouts.** Settled 2026-08-30. This
  reverses the *"Sharing, accounts, a platform"* Non-Goal, which
  [goals.md](../goals.md) had gated on "the goal itself changes" — it now has
  (see that file's "## Pivots"). The trigger was practical: the apps only run
  behind a dev server that changes under whoever is testing, so there is no way
  for Chris or a training partner to sit with the real UX and report back.
  *"That will help steer and discover things for this work."*

  **What is and is not changing.** The two project goals — whiteboard-readable
  text, check/generate against intent — are untouched, and *"not competing for
  adoption"* still holds: this is a handful of known users on one small
  instance, not a platform. Crucially **nothing here touches `packages/core`,
  the grammar or the spec**. A stored workout is its `.wdl` source text in a
  database column; PocketBase stores and returns a string, and every existing
  consumer (the apps, `wdl` CLI, the tests) is unaffected. The signed-out
  experience — build, `Download .wdl`, `Open…` a local file, share via the
  board's `#<source>` hash — keeps working unchanged; accounts are purely
  additive.

  **Why the DreamHost VPS.** Chris already pays for it, so the marginal cost is
  $0, and it is **always-on with no idle-pause and no cold-start** — the two
  things that ruled out the free tiers considered beside it. Supabase free
  pauses a project after 7 days idle; Render's free services spin down at 15
  min idle with a ~50s cold start; the old Heroku hobby dyno (the thing Chris
  remembered wanting) was killed in 2022 and its successors all sleep or meter.
  A box that is already running and already paid for beats all of them for a
  low-traffic instance that must just *be there* when someone opens the link.
  The price paid instead is that Chris runs the process and owns backups —
  which for PocketBase is one SQLite file.

  **Why PocketBase for the backend.** One Go binary: SQLite, built-in auth
  including Google OAuth2, an admin UI, and a plain REST API. It gives the
  whole "users + save + share" surface as configuration rather than code, with
  no SaaS account and no ORM. Rejected alternatives: **Supabase / Firebase** —
  managed, fastest to a prototype, but a SaaS dependency and (free tier) the
  idle-pause above; **a hand-rolled Express + Passport backend** — exactly the
  wheel Chris said he did not want to reinvent, and the maintenance surface
  (TLS, process, session store, patching) is all downside here; **hosted auth
  (Auth0 / Clerk / WorkOS)** — still needs a database behind it for the
  workouts, so it removes no step; **a standalone OAuth server (OpenAuth,
  Auth.js)** — Auth.js is framework-coupled and the apps are a plain static
  SPA, and a separate identity server is more moving parts than one binary.

  **Why Google OIDC and nothing else at first.** No passwords to store or
  reset, and it is one provider toggle in PocketBase. More providers, or
  email-link auth, only if someone actually needs them.

  **Constraints carried in from the existing architecture.** No bundler and no
  npm runtime dependency is added ([DEC-003](#dec-003-src-is-portable-and-is-handed-its-data),
  [DEC-008](#dec-008-ohm-js-is-vendored-imported-by-relative-path)): the
  PocketBase client is either a vendored ES module by relative path or — more
  likely, since only ~6 calls are needed — a hand-rolled `fetch` wrapper. The
  static apps already use only relative paths, so the deploy is `scripts/serve.mjs`'s
  behaviour reproduced by nginx over a copy of the served subtree; PocketBase
  is reverse-proxied **same-origin** under `/api/` so there is no CORS surface.
  *Touched (planned): a new `deploy/` directory (nginx vhost, process unit,
  runbook), a deploy script under `scripts/`, and an `apps/shared/` access
  module. Recorded here before the work so the next session does not re-litigate
  the host or the backend.*

  **Item-20 implementation choices (2026-08-30), consistent with the above:**
  - **The PocketBase client is hand-rolled `fetch`, not the SDK** —
    `apps/shared/pocketbase.js`, ~8 calls. DEC-003 / DEC-008: no npm runtime
    dep, no build step. Header comment pins the PocketBase **v0.40.x** route
    names it targets.
  - **Google OAuth2 is the redirect flow, not the SDK's popup + realtime
    dance.** `auth-methods` → full-page navigate to Google's `authURL` with our
    `redirect_uri` → `auth-with-oauth2` with `code` / `codeVerifier` /
    `redirectURL`. Simpler to hand-roll (no SSE), no popup-blocker failure
    mode, works on mobile. The cost is a second authorised redirect URI in the
    Google console — `https://wex.androidempathy.com/apps/builder/auth-callback.html`
    (`deploy/README.md` §8) — alongside PocketBase's own `/api/oauth2-redirect`.
  - **The share URL is `/apps/display/?w=<id>`, not a pretty `/w/<id>`.**
    Measured against the live instance: PocketBase serves `pb_public/` with an
    index fallback, so an unknown path returns the root `index.html` — `/w/<id>`
    can't route without a `pb_hooks` handler, which is an infra change for no
    gain over a query param on a file that exists. The board reads `?w=<id>`,
    fetches the record, and runs it; a `#<source>` hash is unchanged and wins
    when both are present.

### DEC-017 A root Makefile is the task surface, not a root `package.json`
*Status: active. Settled 2026-08-31, closing queue item 21.*

- **The routine dev-lifecycle actions get one memorable command each through a
  root `Makefile`** — `make test` / `make build` / `make serve` / `make
  registry` / `make goldens` / `make deploy` / … — each a thin wrapper over the
  `node scripts/*` (or `npm --prefix packages/core test`) command that already
  exists. The Makefile is discoverability and muscle memory, not new build
  logic; every underlying command still runs directly, and the situational ones
  that take arguments (`find-duplicates`, `import-movement-curation`, the `wdl`
  CLI) are deliberately left out of it. `make` with no target prints the list.

- **Why a Makefile and not a root `package.json` `scripts` block.** `make` is
  already present on every dev machine and adds nothing to install. A root
  `package.json` is the more idiomatic Node choice and was the obvious
  alternative, but this repo is **install-free on purpose**
  ([DEC-003](#dec-003-src-is-portable-and-is-handed-its-data),
  [DEC-008](#dec-008-ohm-js-is-vendored-imported-by-relative-path): no
  `node_modules`, no lockfile, `ohm-js` vendored) — a root `package.json`
  invites a future `npm install` and a `package-lock.json`, which is exactly
  the state the vendoring work removed. The Makefile has no such gravity. A
  `package.json` shim that only shells out to `make` was considered and skipped
  as unearned until someone actually wants `npm run`.

- **Invariant the targets protect:** no target may add a dependency or a
  package-manager step; the registry pipeline stays one atomic `registry`
  target (never a per-step target — a step run alone is erased by the next
  rebuild, see [lessons-learned.md](lessons-learned.md)).

- **`deploy` host default (2026-08-31):** the Makefile sets
  `export WDL_DEPLOY_SSH ?= <ssh-alias>`, so a bare `make deploy` /
  `make deploy:dry` works on Chris's box. `?=` still defers to the environment
  when it is set, and the value is a `~/.ssh/config` alias — no host, user or
  secret — so it is safe checked in. The raw `node scripts/deploy-web.mjs`
  form does not inherit the default (pass `--ssh` or the env var).

- **`:` namespace separator + DB-side targets (2026-09-01, `2c1cdb0`):**
  multi-word targets use `:` not `-` — `curation:sheet` / `curation:check` /
  `curation:apply`, `movements:load` / `movements:dump`, `deploy:dry`,
  `deploy:db`, `backups:pull`; single-word targets unchanged. GNU Make needs
  the `:` backslash-escaped in the target definition (`curation\:sheet:`) and
  the `help` recipe's grep/awk parses the escaped form; verified on GNU Make
  3.81. Two new targets split the deploy surface by side: **`make deploy`**
  stays web-only (`--delete` rsync into `pb_public/`); **`make deploy:db`**
  rsyncs `deploy/pocketbase/pb_migrations/*.js` to `~/pb/pb_migrations/`
  (**no `--delete`** — the box also carries admin-UI snapshot migrations that
  are not in the repo) and restarts PocketBase so a new migration applies;
  **`make backups:pull`** is the M6 off-box backup copy (`rsync` of
  `~/pb/pb_backups/` to `$(WDL_BACKUP_DIR)`, no `--delete`). Still no dependency
  or package-manager step — all three are thin `rsync` / `ssh` wrappers.
  *(`WDL_BACKUP_DIR` default was `~/wdl-pb-backups` until 2026-09-02; now the
  repo-relative `db-backups/` — git-ignored contents, tracked README — so a
  `make` target never writes outside the repo unless told to.)*

### DEC-018 A bare-label block header is a section
*Status: active. Settled 2026-08-31, closing queue item 11.*

- **A header whose label is a bare phrase — everything before the first `,` or
  `@` is letters, spaces and hyphens, with no digit anywhere and not opening with
  a word that names a kind — parses as `type: 'section'`**, the inert labelled
  container the fixed eight `sectionWord` values already produce, now for any
  label. This makes spec §2's *"or any custom label"* true; before it, only the
  fixed eight were read and everything else fell through `headerName` to a
  `type: 'sequence'` carrying an `unrecognized block header` **error**. Execution
  was already identical to a section — `format.ts` writes the name back,
  `timeline.ts` defaults an unknown container to `sequence` — so only the
  diagnostic was wrong.

- **Read *and* said out loud, at the `note` severity.** `validate.ts` emits
  `custom-section` — *"read `Barbell movements` as a section label"* — beside
  `adopted-block`, the same place every other `note` lives. The fixed eight are
  silent because they are a closed vocabulary; a word the author just coined is
  one keystroke from a kind-word, so held-and-inert must not also be silent
  ([DEC-010](#dec-010-unknown-text-is-held-inert-and-said-out-loud-as-a-note)).
  Fully-silent (like the fixed eight) was the alternative and was declined.

- **Case preserved verbatim.** `blockKind_section` still folds the fixed
  vocabulary to lower case — those are canonical spellings — but a coined label
  keeps the capitals it was written with (`Barbell Movements:` stays).

- **Where the boundary falls, and the exclusion added mid-implementation.** A
  digit anywhere keeps the head an error (`3 rounds of madness:`). And a head
  that *opens* with a kind-word missing its parameter — `RFT:`, `rounds:`,
  `every:`, `build:` — stays the reported error, because the miss loses *how the
  block executes*, which is exactly the line
  [DEC-010](#dec-010-unknown-text-is-held-inert-and-said-out-loud-as-a-note)
  already drew between a modifier nobody taught the language (held) and a kind
  nobody taught it (error). The first `make test` surfaced the conflict —
  `RFT:` becoming a silent section contradicts spec §5.2's pinned reading — and
  Chris chose the narrow `kindLead` exclusion over rewriting §5.2. Bare phrases
  with no kind-word at all (`some shape nobody taught the parser:`) are sections.

- **A grammar production, not a `parse.ts` reclassification.** `customSection`
  (with a `kindLead` guard and an `emomWord` helper) is tried in `headerKind`
  after `blockKind` and before `headerName`, so the grammar still *owns what
  exists* ([DEC-006](#dec-006-the-grammar-is-written-in-peg-notation-carries-no-actions)
  / [DEC-007](#dec-007-the-grammar-is-an-ohm-grammar-semantics-in-a-separate-file)).
  `parse.ts`'s report condition (`block.name && block.type !== 'section'`) needed
  no change — the production sets the type, so a clean bare label is already
  gated out, while `Barbell movements, 3 rounds:` (a kind after the comma) turns
  the block into a real `repeat` and the leftover label is reported, the same
  "three rounds *and* an error" as `cap 12min, 3 rounds:`.

### DEC-019 The per-side laterality form is parenthesised: `(each arm)`
*Status: active. Settled 2026-08-31, closing queue item 13b.*

- **All four laterality modes are parenthesised.** `(split)` / `(both)` /
  `(total)` name *how* the count is performed; `(each <axis>)` names that plus
  the **axis** — `arm | leg | side | hand | direction`. Until 2026-08-31 the
  per-side form was written bare and without a comma (`14 DB Curl each arm`),
  which spec §4 had made deliberate — "it reads as part of the prescription
  rather than as a modifier of it". Chris reopened that: the asymmetry with
  `(split)` was the thing a reader tripped on.

- **`direction` is a new axis word** (`limbWord` in the grammar) — a rotation
  performed once each way. `12 Around The Worlds (each direction)` had **no
  reading at all** before: `(each direction)` fell to `unreadableParen` and was
  held as unknown text. The parser now *reads* the parenthesised per-side form,
  a `laterality = "(" lateralityWord ")" -- word | "(" eachWord ~wordChar spaces
  limbWord ~wordChar ")" -- perSide` split tried ahead of `unreadableParen`.

- **A registry field followed** (queue item 13a-curation, `71f9469`):
  `MovementEntry.lateralityAxis?: 'arm'|'leg'|'side'|'hand'|'direction'`, a
  curated root field (via `import-movement-curation.mjs`) naming the axis a
  per-side count runs across, so a tool renders `(each direction)` rather than a
  generic `(each side)`. Advisory; nothing in `packages/core` reads it. The
  builder's `»` panel **does** read it, as of queue item 13a (`1ffc8d0`) —
  `movementModifiers` builds the per-side option as
  `` `(each ${entry.lateralityAxis ?? 'side'})` ``, and `applyModifier`'s
  exclusive-class strip recognises the parenthesised per-side form so a re-pick
  toggles / replaces cleanly. `around-worlds` is the only entry carrying the
  field so far; a full curation sweep is unscheduled.

- **What did not change.** Bare `each arm` / `per leg` still parse (input
  tolerance); `total` still maps to `(split)` on output; `(both)` stays distinct
  from `(split)`. Side selectors (`first arm`, `trailingQualifier -- side`) and
  team words (`shared`, `synchronized`) stay **bare** — this is a
  laterality-only change. Canonical output writes the parenthesised form and
  keeps the axis word the author wrote.

- **Corpus cost, measured.** 9 `examples/corpus/*.wdl` files carried bare
  `each X` and were reformatted with `wdl fmt`. That moved **only the `text`
  field of those 9 records** in `registry/workouts.canonical.json` (plus its
  date stamp) — **0 AST changes, 0 summary changes**, so nothing about how any
  workout is *understood* moved; `interpretations.json` regenerated
  byte-identical. All 190 corpus files remain their own canonical fixpoint.
  *This is the norm the corpus is held to — every file equals `wdl fmt` of
  itself — which is why the 9 were reformatted rather than left as authored.*

### DEC-020 The curated movement layer lives in PocketBase; `registry/movements.json` is its committed dump
*Status: active. Settled 2026-08-31, opening the *Movements in the database —
Phase 1* epic (queue task M0).*

- **The curated movement layer is edited in a PocketBase `movements`
  collection, not by hand-editing JSON.** That layer is the ~972-entry set that
  carries `laterality` / `defaultLaterality` / `lateralityAxis` / `load` /
  `implements` / `measures` / `force` / `mechanic` / `equipment` / `aliases` /
  `muscles` / `pattern` on top of the raw imported records. The trigger was
  practical (see [builder-ux.md](builder-ux.md) "Accounts, IDs and layout"): the
  972-row × 32-column curation spreadsheet is unworkable to look at or reason
  about, and the need to fix or add a movement comes up *while building a
  workout* — so editing wants to be a GUI (M5), reached as a step in that flow.
  Phase 1 is **global (admin-edited) movements only**; user-scoped movements are
  Phase 2, deferred ([../tasks/deferred.md](../tasks/deferred.md)).

- **`registry/movements.json` stays in the repo as the reviewable dump of that
  collection.** `make movements:dump` (built in M4) reads `scope = "global"`
  from the live DB and rewrites the file in its current key order and
  formatting, so the git diff is a shape-for-shape review of what an admin
  changed. It remains the exact file `packages/core` reads
  (`packages/core/src/env.ts`), its tests read, and `scripts/build-canonical.ts`
  reads — **unchanged, offline, install-free**. This epic does not touch
  `packages/core`, the grammar or the spec ([DEC-003](#dec-003-src-is-portable-and-is-handed-its-data)).
  The canonical pipeline still merges `registry/movements.json` with the
  external sources; `registry/movements.canonical.json` is **built**, not
  ingested, and is untouched.

- **Production apps read movements from PocketBase; local `make serve` reads a
  mock.** Production goes through the same `/api/*` same-origin PocketBase the
  client already uses (`apps/shared/pocketbase.js`) —
  `/api/collections/movements/records`, wrapped in PocketBase's list/response
  envelope. Under `make serve` there is no PocketBase; M7 adds a mock `/api`
  (on by default, opt out with `WDL_MOCK_API=0`) and **`registry/movements.json`
  *is* the movements fixture** — the mock reads it and wraps the records in the
  same envelope. M4's dump keeps that file current from the live DB, so the
  fixture never drifts from production.

- **Why.** Editing wants to be a form with enum pickers, not a wall of CSV
  cells; `packages/core` must stay offline and install-free, so it cannot
  reach a database; the repo stays the durable, reviewable record of what the
  curated layer *is*; and user-scoped movements (Phase 2) drop into the same
  collection through the `scope` / `user` fields M1 adds — no second store.

- **Consequences / still open.** **Dump cadence is undecided** — a manual
  `make movements:dump` a curator runs, a git pre-commit hook, or a step in the
  deploy script; likewise whether an admin edit in prod is expected to be
  dumped + committed promptly or batched. Left for a later call once the
  round-trip is real. **The dump must round-trip:** dump → ingest (M3) → dump
  yields no diff; M3/M4 land with that check.

  *Closed 2026-09-01 (`e472cde`, queue task M4): `make movements:dump`
  (`scripts/movements-from-db.mjs`) reproduces `registry/movements.json`
  byte-for-byte from a fresh M3 ingest — `make movements:load` then
  `make movements:dump` leaves `git diff registry/movements.json` empty, and a
  one-field edit in the DB dumps back as exactly that one field. The
  dump → load → dump round-trip requirement is met. Dump **cadence** is still
  undecided — this ships no pre-commit hook, only a `--check` flag that a hook
  or the deploy step could call.*

- **Corrected/extended 2026-09-06 — "production apps read movements from
  PocketBase" was never true of the builder palette, and the fix is a *layered*
  read, not a DB-only one.** Chris found `sandbag-bear-hug-squat` in the palette
  with no DB record behind it and asked why the palette was not reading the DB.
  It never was: `apps/builder/builder.js` fetches `registry/movements.json` and
  `registry/movements.canonical.json` as **static files** and never calls
  `apps/shared/pocketbase.js`'s `listMovements()` (dead in the builder, one
  comment reference). The `movements` collection is touched only by the editor's
  single-record fetch and its writes — so an editor create / edit / D5
  soft-delete shows for the session but a reload reverts to the file until
  `make movements:dump` + commit + deploy. **Chris's call: load the files first,
  then layer the DB on top so a DB record takes precedence over the static
  record of the same id.** A movement he curates through the editor then wins on
  every reload; a static-only movement carries a visual "not in the DB" marker;
  and the editor pre-fills its whole form from the static record when there is
  no DB row (correcting the a643824 "id/title only" behaviour for that case —
  a643824 still stands when a DB row exists). `movements.canonical.json` stays a
  file and stays search-only; it is a build artefact, not in the DB. Queued as
  the **X1–X3** epic in [../tasks/current.md](../tasks/current.md). This does not
  touch `packages/core`, which still reads `registry/movements.json` as a file
  ([DEC-003](#dec-003-src-is-portable-and-is-handed-its-data)) — the layering is
  a builder concern only.

  *X1 landed `096d72f` — the layered read is live in the builder.* On
  bootstrap `apps/builder/builder.js` fetches `listMovements()` alongside the
  two static-file loads and `applyDbLayer` merges the DB list into the in-memory
  `curatedMovements` (DB row **replaces** the static curated record of the same
  id; DB-only appended) and `catalogue` (DB entry **overlaid** onto the
  canonical record; DB-only appended). Every merged entry carries `inDb:
  boolean` for X2 (the "not in the DB" marker) and X3 (editor pre-fill). `/api`
  absent → the file-only list stands, with a `console.warn`. Accepted X1
  limitation: a soft-delete only stays hidden across reloads for a movement with
  no static-file record — one also present in `registry/movements.json` reverts
  to the static version on the next reload; suppressing that needs a tombstone
  the merge can see, flagged as a follow-up. The layered-read decision **stays
  under DEC-020** rather than getting its own DEC — it is the mechanism by which
  "production apps read movements from PocketBase" becomes true of the palette,
  not a new structural choice.

  *X2 landed `a3d1a68` — a quiet marker off `inDb`.* A falsy `inDb` draws `●`
  (curated-static — in `registry/movements.json`, no DB row) or `○`
  (canonical-only — only in the 5-source merge) on the palette card, the step
  `»` panel and the editor header. Two tiers, told apart by glyph and a slight
  opacity step, not by colour and not by a new field — the tier is
  `curatedMovements` membership (a DB-only row there is `inDb:true`, so it never
  reaches the tier check). `.db-mark` is `var(--dim)` at `.75rem`, `aria-hidden`
  with the words in the card `title`; no new colour token, non-interactive so
  the ≥2rem-hit rule does not apply. `apps/builder/**` +
  `apps/shared/movement-editor.js` only; `make test` unchanged. The `●` / `○`
  glyphs and the exact wording are the session's defensible default, flagged to
  Chris for confirmation.

  *X3 landed `13c2831` — the editor pre-fills from the static record, and the
  X1–X3 epic is complete.* `openMovementEditor`'s `null` branch (no DB row) now
  falls back to the full static registry entry — `curatedMovements.find(id)`
  first, else `catalogue.find(id)` — mapped through a new exported
  `movementEntryToRecord(entry)` in `apps/shared/movement-editor.js` (the
  inverse of `movementRecordToEntry`) that carries only editor-owned keys and
  rebuilds `muscles` as `{primary, secondary}` only, so the canonical file's
  `support` / `sources` / `origin` / `muscleClaims` cannot be PATCHed back into
  the DB (the a643824 failure mode). **a643824 stands wholly where a DB row
  exists** — that row is fetched and used untouched; only the no-row fallback
  changed, and the static file is real curated data, not the "invention"
  a643824 guarded against. A `/api` read failure also falls through to the
  static pre-fill, but only when `movementDbState(id).inDb` is false (no known
  row, or `WDL_MOCK_API=0` where every id is stamped false) — a known live row
  keeps the "Could not read …" dead-end so a transient error can't open a stale
  form over it. An unchanged Save round-trips `make movements:dump` with 0 diff.
  `apps/builder/builder.js` + `apps/shared/movement-editor.js` only; no
  `packages/core`; `make test` 2064/2064.

  *Follow-up `71f591d` (2026-09-06) — the editor can now seed a new `scope:
  "global"` row from an existing one.* A **Duplicate movement** action
  (`.me-copy`, admin + real DB-backed rows only) re-opens the editor in create
  mode carrying every field of the source row except `movementId`, which is
  blank + required; a Save `POST`s a brand-new row and the source is untouched.
  Same admin boundary as every other `scope: "global"` write
  ([DEC-025](#dec-025-equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump)'s
  `@request.auth.admin = true` server rule); the source
  row is sanitised through the X3 `movementEntryToRecord` mapper so canonical
  cruft can't ride along. `apps/shared/movement-editor.js` +
  `apps/builder/builder.js` + `apps/builder/builder.css`; no `packages/core`, no
  mock `/api` change; `make test` 2064/2064.

### DEC-021 An account's handle is the `@id` namespace, forced onto every workout on save; `workouts.wdlId` mirrors it
*Status: active. Settled 2026-09-01, opening the *workout library* epic (queue
task L0). Absorbs and closes most of the deferred "account namespacing" /
"`@id` ↔ record-id" rethink ([builder-ux.md](builder-ux.md) "Accounts, IDs and
layout").*

- **Curated public workout sets are owned by flagged `users` rows, not a new
  collection.** A new `org` (bool) field on `users` marks an account that owns a
  curated set — `crossfit`, `hyrox`, `tabata`, room for more. An org row has a
  fixed id and is created by a migration (L1); it has **no OAuth identity and no
  password** — nobody signs in as it. Its workouts are owned through the
  **existing `owner` relation** at `visibility: "public"`, so every list/view
  rule (`owner = @request.auth.id || visibility != "private"`) and write rule
  (owner-only) on `workouts` already covers them unchanged. No new collection,
  no `workouts`-schema churn for ownership. The `org` flag itself only gates
  *who may write* the row (a later admin/loader concern) and lets a UI label
  "an org's set" — it is not read by `packages/core` or the grammar.

- **`users.handle` is the `@id` namespace for every account — orgs and people
  alike.** A new `handle` field on `users`: text, **unique** (unique index),
  `[a-z0-9-]+`, nullable at rest but never null for an account that has saved a
  workout. It is the username-style public identifier and the single source of
  the `@id` namespace prefix: everything the `crossfit` account owns is
  `@id crossfit:*`; everything a person whose handle is `chris` owns is
  `@id chris:*`. **The user picks and edits their own handle** — it is not
  derived from anything and not fixed. Org handles are just handles the L1
  migration sets.

- **Onboarding never blocks on the handle: a handle-less account is assigned a
  random `adjective-noun` one.** On first sign-in with no handle (or the first
  save, whichever the app reaches first), the app generates `brave-otter` /
  `quiet-harbor` from two committed word lists in `apps/shared/` (an adjectives
  list and a nouns list — plain data files, no dependency, the same way
  `fixtures/` is committed data), checks it is free against the collection,
  retries on collision, and persists it. The user can change it later in the
  builder header's account area to **any unused valid slug**; a taken slug, an
  empty one, a pure-numeric one, or a short reserved set (`api`, `admin`, `_`)
  is rejected client- and server-side. `apps/shared/pocketbase.js` grows
  `updateHandle(h)` and exposes `currentUser().handle` (L1).

- **Every save forces the workout's `@id` to `<owner-handle>:<slug>` — written
  or rewritten into the source text.** This is the load-bearing ruling. On every
  create and update of a `workouts` row by a signed-in user,
  `apps/shared/pocketbase.js` writes the `@id` directive line in `source` to
  `<owner-handle>:<slug>`:
  - **`<slug>`** is the slug portion of an existing `@id` in the text if there
    is one (`@id crossfit:fran` copied into a new buffer → slug `fran`); else a
    slug of the `# Title` (`Fight Gone Bad` → `fight-gone-bad`); else — no
    `@id`, no title — `untitled`, disambiguated by the suffix rule below.
    *Corrected 2026-12-29:* a value that is only a handle (`@id crossfit`: a library
    account's, the owner's or the signed-in user's) is what is left when the rest of an
    ID was deleted, so it has no slug and the title is used. It used to be taken for a slug
    and saved as `crossfit:crossfit`. `@id crossfit:crossfit` still means that. A handle
    that is none of those (someone else's, or an old one of yours) can't be told from a slug.
  - **A collision inside the owner's namespace** — another workout of the *same
    owner* already carries that `wdlId` and it is not this record — appends a
    deterministic suffix (`-2`, `-3`, …). The suffix must be stable across
    re-saves of the same record (derive it once, keep it in the stored `@id`).
    Collisions *across* owners are impossible by construction — the handle
    prefix differs — so two accounts may both hold `…:fran`.
  - **The `@id` line is inserted** into the preamble if absent, **overwritten**
    if present with any other value. There is therefore **no un-namespaced
    saved workout, no "mismatch" state, and no warn-on-mismatch UX to design** —
    the question the deferred rethink held open ("does saving reconcile, warn,
    or write back?") is answered: it always writes back, silently, every time.
  - **Copying another user's workout re-namespaces it naturally.** Open
    `crossfit:fran`, edit, Save → your record is `@id yourhandle:fran`,
    `wdlId yourhandle:fran`. No copy dialog, no "fork" concept — the save rule
    does it.
  - **Org workouts get the identical treatment via the L6 loader**, not an
    interactive save: `workouts-to-db.mjs` sets `owner` to the org row and
    forces `@id` / `wdlId` to `<orghandle>:<slug>` from each authored `.wdl`'s
    own `@id`, under the same slug and suffix rules. The rule is "every saved
    workout is namespaced by its owner's handle", and the loader is just the
    non-interactive writer.

- **`workouts.wdlId` mirrors the `@id` — `<handle>:<slug>`, indexed, set on
  save from the same value.** L2 adds the column (text, nullable, plain index).
  The same save operation that writes the `@id` line into `source` sets
  `wdlId` to the identical string, so the column and the text never disagree.
  Existing rows are `wdlId: null` until re-saved or loaded — no backfill is
  required (L3 covers new saves, L6 the library). `wdlId` is the
  human-readable, searchable, shareable handle for a record; the 15-char
  PocketBase record id stays the opaque one.

- **A lookup resolves either the record id or the `wdlId` to the same record.**
  `apps/shared/pocketbase.js` gains `getByAnyId(x)`: **a value containing `:`
  is a `wdlId`** → `filter=wdlId="<x>"`; a value with no `:` is a 15-char
  record id → `GET …/records/<x>`, with a `wdlId` fallback on miss. The colon
  is the unambiguous discriminator — a `wdlId` always has one, a record id
  never does. The board's `?w=<id>` resolution (item 20) points at this, so
  `?w=crossfit:fran` works end to end and `?w=<recordid>` still does. This is
  the "correlate `@id` and record id" ask from the rethink, answered as "both
  address the same row through one resolver" rather than by making the ids
  equal.

- **The mock `/api` mirrors all of it.** `fixtures/users.json` rows gain
  `handle` (and `org` where relevant); `fixtures/workouts.json` rows gain
  `wdlId`; `scripts/mock-api.mjs` resolves `filter=wdlId="…"`, parses `@id`
  out of `source` to set `wdlId` on mock create/update, supports the
  random-handle assignment path, and (L4) grows the `~` operator and the
  parenthesised `(visibility="public" || owner="<uid>") && (title~"…" ||
  wdlId~"…")` OR shape that search needs. A fresh `make serve` shows the whole
  library with no PocketBase, `registry/movements.json`-as-fixture being the
  precedent.

- **The library loader is the twin of `scripts/movements-to-db.mjs`.**
  `scripts/workouts-to-db.mjs` / `make workouts:load` (L6): reads
  `examples/workouts/**/*.wdl`, upserts each as a `workouts` row owned by the
  matching org handle at `visibility: "public"`, `wdlId` from `@id`,
  **idempotent on `wdlId`** (`POST` the absent, `PATCH` the changed, re-run
  writes nothing; `--dry-run`). The same run regenerates `fixtures/workouts.json`
  (the library rows) and `fixtures/users.json` (the org rows). Prod writes need
  admin auth (`WDL_PB_ADMIN_*`, exactly as `movements:load`); against the mock
  it just works.

- **`packages/core`, the grammar and the spec semantics do not change.** `@id`
  is already a grammar-accepted directive whose value is uninterpreted (spec §2;
  "never derived from the file's contents", roadmap §3.2.1). The
  `<handle>:<slug>` rule is an **app / hosting convention** enforced by
  `apps/shared/pocketbase.js` and the loader — not a language rule, not a
  grammar production, not a parser change. A local `.wdl` file on disk may still
  use any namespace or none; nothing about `wdl fmt`, `wdl check` or the corpus
  moves. **One spec note is warranted and lands in this commit**: a sentence in
  spec §2 beside the `@id` bullet recording that when a file is saved to a
  hosted account the namespace is by convention that account's handle and the
  host rewrites `@id` to match on every save — explicitly flagged as a hosting
  convention, so the "never derived from contents" language rule is untouched.

- **Deferred on purpose — the handle-rename staleness.** When a user renames
  their handle, every already-saved `<oldhandle>:<slug>` `@id`, every `wdlId`
  built on it, and every share link goes stale. Phase 1 does **not** solve this
  (Chris: "we can revisit that"); it is recorded in
  [known-debts.md](known-debts.md) with the three options to weigh later —
  rename-time rewrite of `wdlId` + the `@id` text across all the user's
  workouts (the natural extension of "save forces the namespace"); keep old
  handles as resolvable aliases; forbid the rename once a workout exists under
  the handle. DEC-021 picks none of them.

- **Out of scope — anything that is a *platform*.** Public signup flows,
  discovery, profile pages, follower graphs, scale: off the roadmap per
  [goals.md](../goals.md) Non-Goals and [../tasks/deferred.md](../tasks/deferred.md).
  This epic is a fixed handful of org accounts, an editable handle per user, and
  search over one's own plus public workouts — for a small known set of users on
  one small instance. User-scoped *movements* (Phase 2) are a separate deferred
  item and unrelated.

- **What this closes.** After L0–L7, the only thing left in the "Accounts, IDs
  and layout" rethink is the board **Edit** button round-tripping into the
  builder (a separate, still-unscheduled item) and the deferred rename debt
  above. The `@id` ↔ record-id correlation, the account namespace, `users.handle`,
  `workouts.wdlId`, forcing the `@id` namespace on save, and "open on the board"
  for any public workout are all decided here or by the L-tasks this note opens.

- **The order of the builder's lists** *(Chris, 2026-12-31)*: everybody's own workouts have the last saved on top, and a
  library goes from A to Z, for whoever looks. Chris weighed a setting for each library and dropped it. A search that
  starts with a library's prefix is a search of that library, by its owner and not by the words of the ID, whole and in
  title order; any other search, `Tabata: push` with its space included, has the last saved on top. Before, the chips
  shared that second order, which for a library says only when a file was loaded or corrected.

### DEC-022 A unitless load magnitude is pounds; `wdl fmt` writes the unit in
*Status: active. Settled 2026-09-01 by Chris, closing the "what a target with no
unit means" holding answer in [known-debts.md](known-debts.md). Rule 1 of the
"unit defaults" standalone task (`6829052`).*

- **`@ <number>` with no unit reads as `<number>lb`.** `parseTarget` in
  `packages/core/src/units.ts` fills `unit: 'lb'` for a bare magnitude
  (`/^\d+(\.\d+)?$/`), so the AST carries a real `{kind: 'load', load: {kind:
  'absolute', unit: 'lb', value}}` rather than `{kind: 'raw'}`. It reaches
  `formatLoad`, volume, muscle analysis and every exporter unchanged — a
  unitless load is now a load everywhere, not text that means nothing.

- **This overrides the earlier holding answer**, which was deliberate: `@ 95` was
  held as `raw` from 2026-08-15 on the reasoning that "`@95` is 95lb in one gym
  and 95kg in another, so a default is an invention". Chris settled it the other
  way — pound is the **dominant convention** for a load that omits its unit, so
  by design rule 3 ("default to the common case; say what it is") it is a
  documented default, not a guess. Recorded as a correction in
  [known-debts.md](known-debts.md) rather than by rewriting that entry.

- **`wdl fmt` rewrites `@ 95` → `@ 95lb`.** The chosen implementation (option
  (a): default at the parse, so the AST never carries an absent unit) makes this
  automatic — canonical output states the reading, which is the format's job.
  The at-rest text `@ 95` still reads fine on a whiteboard; what changed is only
  what it *means* and what `fmt` writes back.

- **Distance is unchanged — it still requires its unit.** A distance is written
  in feet, metres or miles about equally and there is no dominant one to default
  to; a bare `400` after `@` is not a distance. Only the pound/kilogram load
  scale has a default.

- **Not affected: the unlabelled rx split.** `(105/65)` still carries two
  magnitudes and no unit — it never goes through `parseTarget` (`step-semantics`
  builds its `Load` directly), so `Load.unit` stays optional and the `ast.ts`
  comment stands.

- **Blast radius, measured.** No corpus file writes a unitless load, so
  `interpretations.json` regenerated byte-identical. `vocabulary.json` moved for
  the pinned `@95` / `@ 95` forms only (now under `was-wrong`, canonical
  `@ 95lb`). `grammar.test.ts` and `units.test.ts` assert the new reading
  directly. `make test` 2064/2064, 1 pending — unchanged.

- **A magnitude that is really calories on a load-less machine** (`15 Row`) is a
  separate question — rule 2 of the same task, landed 2026-09-01 (`952c80c`):
  a *builder-only* suggesting diagnostic (`calorieUnitHints()` in
  `apps/builder/builder.js`, feeding the Analysis-tab diagnostics), **no
  parse-level default**, the board stays agnostic and the reading is unchanged.
  Fires when the movement resolves to a registry entry with `measures` ⊇
  `{calories}` and no `load`. See spec §7.1 and [builder-ux.md](builder-ux.md).

### DEC-023 `measures` on a movement is a capability set, not a choice
*Status: active. Settled 2026-09-02 by Chris, withdrawing queue item V3 of the
Vocabularies & editor ergonomics epic after the implementation disproved its
premise (`77bff40`). No code shipped — the V3 attempt was reverted.*

- **A registry entry's `measures` is the set of output units that movement
  *can* be prescribed in, not the one it is.** All four subsets are meaningful:
  neither (a squat), `distance` (a run), `calories`, and **both** — which is the
  correct, curated state for the three ergometers, `bike` / `row` / `skierg`.
  A rower is written `500m Row` or `20cal Row` depending on the workout; the
  entry has to say it can be either.

- **So the movement editor keeps its two checkboxes.** V3 proposed replacing
  them with a 3-way single-select segmented control (None / Distance /
  Calories) on the reasoning that measured output is mutually exclusive,
  explicitly contrasted with counting modes, which "genuinely co-occur".
  `measures` genuinely co-occurs too. **A checkbox pair is the right control for
  a capability set**, and there is no meaningless state for a segmented control
  to prevent — the review mistook the set for a choice.

- **The spec said so already.** §9.3 / `spec.md:178` — "`1min Row` ends on
  duration and *measures* calories"; `:185` — a duration-completed step
  "defaults from the movement's registry `measures` where present"; `:1058` —
  `- 1min Row, count cal`. And `scripts/import-movement-curation.mjs:232`
  maintains the field as a **per-mode independent** set in as many words
  (`Measures: distance` and `Measures: calories` are two independent CSV
  columns, and all-false is called out as "a real, common state").

- **Two shipped consumers read it as a set, and single-select would have broken
  both.** `calorieUnitHints()` — rule 2 of
  [DEC-022](#dec-022-a-unitless-load-magnitude-is-pounds-wdl-fmt-writes-the-unit-in),
  `952c80c` — fires only where `entry.measures` includes `calories`, and those
  three entries are its **entire** registry surface, so narrowing any of them
  switches the diagnostic off for that movement permanently. The `»` panel
  (`apps/builder/builder.js:329`) maps **one modifier pick per mode**, so a Row
  step offers both `, count distance` and `, count cal`; narrowing removes one.
  Verified live in the builder before the revert.

- **The failure mode was silent, which is why this is a decision and not a
  note.** The 3-way control seeded from the first known value, so `skierg`
  opened showing only *Distance* and a save would have written `["distance"]`
  with no warning — a curator editing a rower's *title* would have dropped
  `calories` and moved `registry/movements.json` under `make movements:dump`.
  Nothing in the form, and no test, would have said so.

- **What is still open from the same review.** The ergonomic complaint
  underneath V3 was real and survives it: the editor's grouped fields have a
  caption bug (a `<label>` labels only its first labelable descendant, so
  clicking a group's caption ticks its first checkbox) — recorded in
  [builder-ux.md](builder-ux.md), and **fixed by V5 on 2026-09-02
  (`10a2b8a`)**, as planned. The rest of the epic (V4→V5, Stage C V6→V8) was
  unaffected; V3 blocked nothing.

- **If this is ever revisited**, the thing to change first is the *data model*,
  not the widget: a per-movement "preferred" measure would be a new field, not a
  narrowing of this one. Re-curating the three ergs to a single measure each
  contradicts spec §9.3 and would need its own decision.

### DEC-024 The token input is one composition: chips + type-ahead + a filter/select picker
*Status: active. Settled 2026-09-02 with queue items V4 + V5 of the
Vocabularies & editor ergonomics epic (`10a2b8a`).*

- **A list-of-strings field is edited by one widget, `apps/shared/token-input.js`,
  which always renders the same three things**: removable chips for the current
  value; a text entry with type-ahead over the vocabulary; and, below the field,
  a filter box over a bounded, scrolling checklist of the whole vocabulary.
  Nothing about the *size* of a vocabulary selects a different layout.

- **The rejected alternative was a count threshold** — a "vocab tray" for short
  lists and a "show the first 15, then More" for long ones, which the design
  review proposed. It was dropped before V4 was written: a filterable picker
  with a `max-height` and `overflow: auto` already reads the same at 11 terms
  (movement patterns) and at 29 (equipment) and would at 1100, so the threshold
  buys nothing and costs a second layout every reader has to learn, plus a
  boundary where the control changes shape under someone mid-edit as a
  vocabulary grows. *One control that scales beats two controls that each fit.*

- **The only thing that varies is a vocabulary's absence, not its size.** With
  no vocabulary — `aliases`, whose whole point is a name nobody has written
  down yet — there is nothing to browse and nothing to complete, so the picker
  and the type-ahead are not rendered at all and the field is chips plus free
  text. That is a *degradation by missing data*, which is the kind this project
  already accepts everywhere (each registry fetch failing takes its own feature
  with it), not a size variant.

- **`allowCustom` is per field, and closed is the exception.** Equipment,
  patterns, aliases, related and same-as are open: a curator meeting a new
  implement writes it down rather than waiting for a vocabulary release, and the
  picker is a shortcut rather than a gate. **Muscles are closed** — the body-map
  SVG has one hand-drawn path per id and `scripts/build-movements.mjs` fails on
  anything not in `registry/muscles.json`, so an unrecognised muscle is a typo,
  not a new term. A closed field offers no `＋ Add "x"` row and refuses the
  token — but **leaves the typed text in the box**, because clearing it would
  make a refusal look exactly like a success.

- **Both popups sit in normal flow, not floating.** The type-ahead menu and the
  picker push the fields below them down instead of overlaying. It costs a
  little layout movement while typing and buys the guarantee that neither can be
  clipped by, or overflow, the scroll container of whatever modal is hosting the
  form — which is the failure this widget would otherwise hit at every narrow
  width. Verified at 768px inside the movement editor's `<dialog>`.

- **The vocabulary is `string[]` *or* a function returning one, possibly async.**
  That is what lets V8 swap equipment and patterns from
  `apps/shared/vocab.js`'s literals to a `/api` fetch with those literals as the
  offline fallback, and lets a *host* supply a vocabulary it already holds —
  which is how the builder feeds `related` / `sameAs` its movement-id lists
  without the editor ever reaching for a builder global.

- **Where the look lives.** The widget's CSS is in `apps/builder/builder.css` on
  the shared `--ink` / `--dim` / `--rule` / `--accent` / `--page` / `--panel`
  tokens only, with ≥2rem hit boxes and no text under `.75rem`, dimmed by colour
  rather than `opacity`. A second host restyles nothing; it inherits the tokens.

### DEC-025 Equipment & movement patterns are a DB-backed vocabulary layer; `registry/{equipment,patterns}.json` is the committed dump
*Status: active. Settled 2026-09-02 with queue item V6 of the Vocabularies &
editor ergonomics epic (`370b2d0`), opening its Stage C. The same move
[DEC-020](#dec-020-the-curated-movement-layer-lives-in-pocketbase-registrymovementsjson-is-its-committed-dump)
made for the curated movement layer, applied to the two open vocabularies the
movement editor offers.*

- **Equipment and movement patterns are rows in PocketBase `equipment` and
  `patterns` collections, with `registry/equipment.json` (29 terms) and
  `registry/patterns.json` (11) as the committed, reviewable dump.** One row per
  term: `termId` (the registry `id`), `name`, `synonyms`, plus `scope` and a
  nullable `user` relation carried over from `movements` unchanged. A term is
  added by a DB row, or by editing the file and running V8's `make vocab:load`.

- **The alternative was a hardcoded list edited in JS — which is literally what
  V5 shipped as the interim.** `apps/shared/vocab.js`'s `EQUIPMENT` and
  `MOVEMENT_PATTERNS` are the two lists as literals, deliberately static so V5's
  ergonomics could ship without waiting on the data work. That is fine for a
  fixed set and wrong for an open one: `allowCustom` is **true** for both fields
  ([DEC-024](#dec-024-the-token-input-is-one-composition-chips--type-ahead--a-filterselect-picker)),
  so a curator meeting a new implement types it in — and under a JS literal that
  term exists in the saved movement but never in the picker, so the next curator
  types it again, differently. A vocabulary that users can extend has to be
  storage, not source.

- **Where the boundary is: muscles stays a file.** `registry/muscles.json` is a
  **closed** 19-term set. The body-map SVG has one hand-drawn path per id and
  `scripts/build-movements.mjs` exits non-zero on a name it does not know, so a
  new muscle is a code change either way — the SVG is the real limit, not the
  storage. Making it runtime-editable would buy an admin the ability to add a
  term that renders as nothing and fails the next canonical build. `allowCustom`
  is false for muscles for the same reason. The rule is not "vocabularies go in
  the database"; it is **open vocabularies go in the database, closed ones stay
  files**.

- **The entry shape is `{ id, name, synonyms }`, matched to
  `registry/muscles.json`.** Not `{ id, label, ... }`, which is what the V6
  queue note asked for — the committed file it is modelled on uses `name`, and
  matching the file beats matching the note. `synonyms` is always present, empty
  where there is nothing to fold, because muscles.json is always-present and its
  reader (`scripts/lib/muscles.mjs`) iterates it without a guard. The collection
  column is named `name` to match. **A pure case variant is not a synonym**: the
  lookup folds case, spaces, hyphens and underscores, so listing `Barbell`
  beside `barbell` claims a distinction that does not exist. `patterns.json`
  carries no synonyms at all — `pattern` is a wdl-curated field with no upstream
  source, so there is nothing to fold, which is a finding rather than an
  omission.

- **The dump is the offline fallback, not just a review artefact.** V8 points
  `apps/shared/vocab.js` at `/api` with these two files behind it — the same
  fallback shape the apps already use for movements, and the reason `vocab.js`'s
  exports were written as `string[]`-or-function from the start. So a signed-out
  reader, a `make serve` with no PocketBase, and a failed fetch all still get a
  populated picker.

- **Two collections, not one table with a `kind` column.** They are independent
  vocabularies that happen to share a shape; the editor asks for one or the
  other and never both. A shared table would make every read carry a
  discriminating filter that a wrong or missing one silently widens — offering
  `hinge` as a piece of equipment. The cost is one migration describing the same
  five fields twice, which is why they are built from a single
  `vocabCollection(name)` helper rather than copy-pasted.

- **Consequences / still open.** Same open question DEC-020 left: **dump cadence
  is undecided** — whether an admin's edit in prod is expected to be dumped and
  committed promptly or batched, and whether a `make vocab:dump` twin is wanted
  at all (V8 lists it as optional). Until V8 lands there is **no loader**, so
  the collections are empty on the box and `vocab.js`'s literals are still what
  the editor reads; the migration ships the schema ahead of its data on purpose,
  the way M1 did.

### DEC-032 A score primary outside spec §9.1 is held and noted, and the vocabulary is one list

- **Settled 2026-12-01 (B1).** `validate` reports each term of a score primary the
  language does not read as a `note` (`unrecognized-score`), worded like
  `unrecognized-text`. It stays held: no error, `parse` unchanged. This is
  DEC-010 applied to the score line. Held-and-inert must not also be silent.
- **One list.** `packages/core/src/score-vocabulary.ts` holds `SCORE_TERMS`
  (`time reps rounds load max load distance calories complete best`) and the one
  compound `rounds + reps`. `result.ts`'s `READS` is tested to be a subset, so a
  new score is added in one place (G1's `tonnage` will be).
- **What counts.** A multi-term primary reports each unread term
  (`rounds + rep` → `rep`); if every term reads alone but the combination is not
  one the language has (`reps + calories`), the whole primary is reported.
  Aggregates (`min per round`, `max per round`, `sum of blocks`) and implied
  scores are skipped: the grammar recognises them by shape. A plain
  `score: blocks` is *not* `sum of blocks` and is reported. Case-sensitive, like
  every other reader of the primary (`Time` is not read by timeline either).
  Block scores and `{primary: …}` braces are checked the same way.
- **Not covered.** `on cap:` and `tiebreak:` values are free text and are not
  checked here.

### DEC-033 A rest bound the language cannot read is held in `Rest.unknown` and written back

- **Settled 2026-12-01 (W1).** `rest 2-3min` fails `restLine`; `parseRest` still
  reports the error, and now also keeps the text in `Rest.unknown`. `wdl fmt`
  emits it verbatim (before `after last`). A rest with no `duration`, `dynamic`
  or `active` means unbounded, so dropping the text changed the meaning (§11.1:
  held-and-inert must not also be lossy). DEC-010 / `Step.unknown`, one construct
  over.
- Still an error, not a note: a rest bound is read-or-wrong, and `check` already
  said so. Whether a rest range becomes syntax is not decided here. *It did, 2027-01-02 (DEC-094).*
- Tests: `errors.test.ts`, "fmt round-trips an unreadable rest".

What was *tried* and turned out wrong is in
[lessons-learned.md](lessons-learned.md); what is not built on purpose is in
[deliberately-not-done.md](deliberately-not-done.md).

### DEC-034 An intensity word on an open step is a pace target, not part of the movement name

- **Settled 2026-12-01 (W2; Chris's call 2026-11-29).** Spec §4's open-step
  example is `- Bike @ easy pace`. `- Bike easy` still parses (the movement name
  is `Bike easy`, `quantity: open`), and the parser does **not** learn a trailing
  intensity word: a free word after a movement is indistinguishable from the rest
  of the name, which is how every registry title is spelled.
- `, note: "easy"` is not the alternative on a count-less step: `- Bike, note:
  "easy"` is read as a block header and errors (known-debts.md). With a count
  (`5min Bike, note: "easy"`) it is fine.
- Tests: `units.test.ts` (`parseQuantity`), `grammar.test.ts` (spec harvest).

### DEC-026 The inline "＋ new term" slugs by lowercase + trim + collapse whitespace, keeping typed hyphens
*Status: active. Settled 2026-09-02 with queue item N1 / V9 (`2a534b6`) — the
admin "＋ new term" row in the token-input picker.*

- **The rule.** When a curator types a new equipment / pattern term into the
  picker, its `termId` is `text.trim().toLowerCase().replace(/\s+/g, ' ')` — no
  more. Internal whitespace collapses to one space; **hyphens the curator typed
  are kept, and spaces are not turned into hyphens.** `name` is the trimmed text
  as typed (case preserved).

- **Why not always hyphenate.** The two vocabularies spell compound ids
  differently and both are right: `registry/equipment.json` keeps spaces
  (`medicine ball`, `pull-up bar`), `registry/patterns.json` uses hyphenated
  compounds (`elbow-flexion`, `horizontal-push`). There is no single
  transformation that produces the house form for both. The curator is looking
  at that convention — the existing terms are in the very list they are filtering
  — so they type `battle rope` for equipment and `anti-rotation` for a pattern,
  and the slug preserves each. A forced hyphenation would have mangled every
  multi-word equipment term.

- **Duplicate suppression folds harder than the slug.** The row is withheld when
  the typed text folds — case, spaces, hyphens *and* underscores all stripped,
  the `scripts/lib/muscles.mjs` fold — to a term already in the vocabulary, so
  `Medicine-Ball` does not offer to re-create `medicine ball`. The looser slug
  is only what gets written; the tighter fold is what decides whether writing is
  even offered.

- **The server still owns uniqueness.** `termId` has a unique index
  (DEC-025's migration); a slug that collides returns a 400 the widget surfaces
  inline and rolls its optimistic add back. The client rule is a convenience,
  not the guard.

### DEC-027 Movement sets are a PocketBase collection on the workouts pattern; `localStorage['wdl.sets']` is retired
*Status: active, with the `movements` shape corrected 2026-11-29 by
[DEC-030](#dec-030-a-movement-sets-items-are-wdl-cue-line-fragments) (items are WDL
cue-line fragments, not ids). Settled 2026-09-02 with the movement-sets database epic (S0) —
the design task that opens tasks S0–S4. Mirrors
[DEC-021](#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it)
for workouts and
[DEC-025](#dec-025-equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump)
for the vocabulary layer, minus a first-party tier. No code shipped with S0.*

- **A `movement_sets` collection replaces the `localStorage['wdl.sets']` blob.**
  Today a movement set — the compose-by-hand repertoire in the palette modal's
  "Sets" section (landed 2026-08-28) — is an entry in a flat
  `{ "Set name": ["movement-id", …] }` map in the builder's `localStorage`,
  written only by `saveSets()` in `apps/builder/builder.js`. It moves
  server-side, one row per set, on the same collection pattern as `workouts`
  rather than the vocab pattern. This is the S1 contract:
  - `owner` — relation → `users`, required, cascade-delete.
  - `name` — text, required.
  - `setId` — text, required, **unique index**; the namespaced key
    `<owner-handle>:<slug(name)>`, the `workouts.wdlId` analog.
  - `movements` — json; an **ordered** array of movement ids — the registry
    `id`, the exact value the palette's `text/wdl-movement-id` drag payload
    already carries.
  - `visibility` — select `private | unlisted | public`, required, default
    `private` — the `workouts` set verbatim.
  - `description` — text, optional. Carried now so surfacing it is not a later
    migration; whether the create/edit dialog shows it is S4's call.
  - `created` / `updated` autodate.
  - **Rules** are the `workouts` rules: list/view
    `owner = @request.auth.id || visibility != "private"`; create / update /
    delete owner-only, `@request.auth.id = owner`. `down` drops the collection
    in one step.

- **Two scopes only — `org-library` and `user` — and there is no `scope`
  column.** A set is either **org-library**, owned by the `crossfit` / `hyrox` /
  `tabata` `users` rows (the L1 org accounts: fixed ids from a migration, no
  OAuth, DEC-021) at `visibility: "public"`, or **user**, owned by a person.
  Scope is *derived* from the owner — an org row versus a person — plus
  `visibility`, exactly the way it already is for `workouts`; nothing is stored
  to say which. This is deliberately unlike
  [DEC-025](#dec-025-equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump),
  whose `equipment` / `patterns` rows carry an explicit `scope: global|user`.
  The vocabulary layer needs `global` because a term is *applied everywhere by
  default* — the editor's picker shows it to everyone with no owner in the
  picture — so it needs ownerless first-party rows. A set has no such tier: it
  is a named list you compose *from*, always attributable to whoever made it, so
  there are no ownerless rows and no `global` value to store. Chris, 2026-09-02:
  "if it simplifies things, it can be org-library and user only." The parallel
  "applied everywhere by default" artifact is the goal ruleset, which *does*
  keep a `global` scope — that is the goals epic (DEC-028), not this one.

- **`setId` is `<owner-handle>:<slug(name)>`, forced on every create and update,
  re-slugged on rename.** The same rule as `workouts.wdlId` (DEC-021 —
  `forceNamespace` / `namespacedId` / `baseSlug` in `apps/shared/pocketbase.js`),
  with a deterministic `-2` / `-3` suffix appended on a same-owner slug clash. It
  is *simpler* than the workout rule in one respect: a workout's slug prefers an
  existing `@id` directive's tail and only falls back to the title, but a set is
  not a text document and has no `@id`, so the slug is derived from `name`
  alone. Chris's explicit call is to **re-slug on rename** — mirror workouts, do
  not freeze `setId` at create — so renaming a set changes its `setId`.

- **Consequence: a set inherits the handle-rename staleness debt.** Because
  `setId` is re-slugged whenever `name` *or* the owner's handle changes,
  renaming an account handle strands every `user`-scoped set's old
  `<oldhandle>:<slug>` key and anything linked to it — the same failure mode
  DEC-021 already carries for workout `@id`s and share links. S0 only records
  this: it is folded into the handle-rename entry in
  [known-debts.md](known-debts.md) alongside the workout case, not solved here.

- **Nothing ships at v1.** No sets exist today. There is **no committed
  `registry/movement-sets.json`, no `make sets:load` loader, and no authored
  first-party content.** A set is a builder *repertoire* — reference you compose
  from, like the vocabulary layer, not like a workout — so the "at-rest format
  must read on a whiteboard" constraint does **not** bind it. If first-party
  sets are ever added, they would follow the registry-dump pattern DEC-025
  established (a committed JSON dump plus an idempotent loader); until then that
  machinery is not built. Chris: "maybe later we'll sweep stuff out of existing
  workouts into a global one" — explicitly out of scope for this epic.

- **`localStorage['wdl.sets']` is retired with no migration.** Chris is the sole
  user and has created no sets, so there is nothing to carry over — a migration
  path would be code written to move zero rows. Sets become a **signed-in-only**
  feature, like Save to workouts: signed out, the palette modal's "Sets" section
  is hidden entirely. There is deliberately **no `localStorage` fallback
  interface** — S2 rewires the builder straight onto the collection with no
  local mirror to keep in sync.

- **The `movement-sets.json` Export / Import carrier stays — and this decision
  reopens the Non-Goal it comes from.** "A file format for palette 'sets'" was a
  Non-Goal ([deliberately-not-done.md](deliberately-not-done.md)), narrowed on
  2026-08-28 to allow a backup/transfer carrier and now reopened in full: with
  sets a first-class PocketBase collection, `movement-sets.json`
  (`{ format, version, sets }`) is a *supported* export / import format for
  moving a set between accounts, not a rejected one. Recorded here the way
  DEC-020 / DEC-021 / DEC-025 each recorded their own Non-Goal reversals. S4's
  UX pass decides how prominent the carrier is, not whether it exists.

- **Sibling epic.** The goals database epic (DEC-028, tasks G0–G4) promotes
  `localStorage['wdl.goals']` on a *parallel but different* pattern — the
  vocabulary model, `global` + `user` scopes, `examples/goals/*.wdlg` as the
  `global` rows ingested by `make goals:load`. The two epics are independent and
  landed as separate decisions; a reader here should know they are siblings, not
  one call.

**Proposed extension, pending Chris (2026-09-10).** Chris wants a set element to
carry **per-movement quantity / load / modifiers** so `↧` "to outline" splices
ready cue lines, not bare defaults — which reopens the "`movements` stays an
ordered id array" call above (and the `movement-sets.json` Non-Goal again).
Shape options (array-of-objects / parallel arrays / raw WDL fragments), blast
radius, and the id-array back-compat constraint are written up as a
**PENDING DECISION (needs Chris)** in
[../tasks/current.md](../tasks/current.md) → *"should a movement set carry
per-movement count / weight / modifiers?"*. The decision above is unchanged
until Chris rules.

What was *tried* and turned out wrong is in
[lessons-learned.md](lessons-learned.md); what is not built on purpose is in
[deliberately-not-done.md](deliberately-not-done.md).

### DEC-028 Goals are a PocketBase collection on the vocab scope model; `localStorage['wdl.goals']` is retired
*Status: active. Settled 2026-09-03 with the goals database epic (G0) — the
design task that opens tasks G0–G4. Mirrors
[DEC-025](#dec-025-equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump)
for the vocabulary layer and the L5/L6 authored-content-in-repo loader shape
[DEC-021](#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it)
established for the org workout library. Sibling to
[DEC-027](#dec-027-movement-sets-are-a-pocketbase-collection-on-the-workouts-pattern-localstoragewdlsets-is-retired),
not the same call. No code shipped with G0 — this is a docs-only design note;
the suite was not exercised because nothing it covers moves.*

- **A `goals` collection replaces the `localStorage['wdl.goals']` blob.** Today
  a saved goal ruleset — a "Yours" entry in the builder's Analysis-tab Goals
  block (R5) — is a value in a flat `{ "name": "<.wdlg source text>" }` map in
  `localStorage['wdl.goals']` (`savedGoals` in `apps/builder/builder.js`,
  written only by the block's Save-as and Delete handlers). It moves
  server-side, one row per ruleset, on the **vocabulary pattern** (DEC-025), not
  the `workouts` pattern DEC-027 took for sets. This is the G1 contract:
  - `title` — text, required. The `.wdlg` title, i.e. `parseGoals(source).title`
    (the inline text after the `goals:` header).
  - `goalId` — text, required, **unique index**. `wdl:<slug>` for a `global`
    row (a fixed first-party namespace, set by the loader) or
    `<owner-handle>:<slug(title)>` for a `user` row.
  - `source` — text (`editor` / long), required. The raw `.wdlg` source,
    verbatim.
  - `scope` — select `global | user`, required.
  - `user` — relation → `users`, **nullable** (null for a `global` row),
    cascade-delete.
  - `created` / `updated` autodate.
  - **Rules.** Read `scope = "global" || user = @request.auth.id`;
    create / update / delete
    `(scope = "user" && user = @request.auth.id) || @request.auth.admin = true`
    — a user owns their own rows, and an admin may write the `global` tier.
    `down` deletes the collection in one step.

    *Correction 2026-09-03, found while verifying G4's prod deploy: these rules
    as written are missing an `@request.auth.id != ""` guard. An unauthenticated
    caller has `@request.auth.id == ""`, so `user = @request.auth.id` is
    `"" = ""` — an anonymous `POST` of `{scope:"user"}` with no `user` field
    passes the create rule and lands an ownerless `user` row, and the same
    `"" = ""` lets an anonymous caller read ownerless rows through the list
    rule. The exposure is narrow (a `global` row, or a `user` row attributed to
    a real uid, is still `400`), so it is collection spam rather than privilege
    escalation, but it is a gap the sibling collections do not have —
    `movement_sets` and `workouts` both guard create with `@request.auth.id !=
    ""` (and their read rule's owner clause is safe only because `owner` there is
    *required*, which `goals.user` is not). G1's local up/down verification
    checked the schema, not anonymous-write rule semantics, and G3's mock `/api`
    is stricter than the live rule (it 403s an unauthenticated write outright),
    which is why it surfaced only at the prod deploy.*

    ***Fixed 2026-09-03** by
    `deploy/pocketbase/pb_migrations/1757400000_harden_goals_rules.js` — a
    follow-up migration editing the existing collection's five rules to the
    guarded forms:
    list / view `scope = "global" || (@request.auth.id != "" && user =
    @request.auth.id)`; create / update / delete
    `@request.auth.id != "" && ((scope = "user" && user = @request.auth.id) ||
    @request.auth.admin = true)`. Verified up / down / up against a real
    pocketbase v0.40.1 binary; `down` restores G1's original strings. **Applied
    on prod 2026-09-03** (`make deploy:db`) — the five live rules read back as
    these guarded forms, and an anonymous `POST` of an ownerless
    `{ scope: "user" }` row is now rejected (PocketBase answers a guest that
    fails a non-null rule with `400 "Failed to create record"`, not `403` — the
    same shape it already gave an anonymous `scope: "global"` write; the point
    is no row is created, where before the fix this exact request returned `200`
    and created one). The 3 `global` rows are unaffected. **The guarded forms
    above are now the settled `goals` rules**; the G1 strings at the top of this
    bullet are kept for the trail. A superuser bypasses rules so `make
    goals:load` is unaffected, and a `users` admin row is authenticated so the
    `global`-tier admin write still works.*

- **Two scopes — `global` and `user` — and there *is* a `scope` column.** This
  is the [DEC-025](#dec-025-equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump)
  vocabulary model (`scope: global | user` plus a nullable `user` relation),
  **not** the `workouts` `visibility` model, and this is the one place the goals
  epic diverges from its sibling [DEC-027](#dec-027-movement-sets-are-a-pocketbase-collection-on-the-workouts-pattern-localstoragewdlsets-is-retired).
  A goal ruleset that is `global` is *the ruleset applied / available by default,
  everywhere* — it is shown to every reader with no owner in the picture — so it
  needs ownerless first-party rows, exactly as an `equipment` term does. That is
  a vocabulary-like notion, not a sharing one, so `visibility` (`private /
  unlisted / public`) and a derived scope would be the wrong frame. **There is
  no `org-library` tier.** Chris, 2026-09-02: *"there wouldn't be any org-library
  ones — I don't think Hyrox or CrossFit have any given rules; there's not
  really much to enforce there."* A movement set is a named list attributable to
  its maker, so DEC-027 could derive scope from the owner and skip a `scope`
  column; a goal ruleset has a genuine ownerless default tier, so it keeps the
  column.

- **`examples/goals/*.wdlg` are the committed `global` source — the L5/L6
  shape.** The goal files that ship in the repo today
  (`rotate-muscles.wdlg`, `ramp-the-pull.wdlg`, `ramp-the-squat.wdlg`) stay the
  source of truth; the DB rows are a mirror. `make goals:load` (G3) upserts each
  file as a `scope: "global"` row whose `source` is **byte-identical** to the
  file and whose `goalId` is `wdl:<slug>`, and regenerates the fixture — the
  same authored-content-in-repo + idempotent-loader pattern
  [DEC-021](#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it)'s
  L6 org-workout loader uses and
  [DEC-025](#dec-025-equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump)'s
  `make vocab:load` uses. **`rotate-muscles.wdlg` in particular is a keeper Chris
  flagged explicitly** 2026-09-02 — *"the original goals rules that were around
  since the early days"* — title `Rotate the muscles, don't stack them`, with
  its `no repeat` / `cover` / `balance` / `limit` rules and their comment
  blocks. Its exact text must round-trip untouched: the ingest must not
  reformat, re-comment, or "canonicalise" it, and a signed-out builder's offline
  fallback (G2, the `vocab.js` `muscleIds()` fetch-then-`.catch`-to-bundled
  shape) reads the same file bytes.

- **`goalId` namespacing.** `wdl:<slug>` for a `global` row — a fixed
  first-party namespace the loader sets, the goals analog of the `wdl:` prefix
  the vocabulary layer would use for its own defaults. `<owner-handle>:<slug(title)>`
  for a `user` row — the `workouts.wdlId` / `movement_sets.setId` rule
  ([DEC-021](#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it) /
  [DEC-027](#dec-027-movement-sets-are-a-pocketbase-collection-on-the-workouts-pattern-localstoragewdlsets-is-retired)),
  slugged from the ruleset title (a `.wdlg` has no `@id` directive to prefer),
  with a deterministic `-2` / `-3` suffix on a same-owner clash. Chris's call,
  mirroring sets: **re-slugged on rename**, not frozen at create — renaming a
  ruleset changes its `goalId`. Unique index across both tiers.

- **Consequence: a `user` ruleset inherits the handle-rename staleness debt.**
  Because a `user` row's `goalId` is re-slugged whenever the title *or* the
  owner's handle changes, renaming an account handle strands every `user`-scoped
  ruleset's old `<oldhandle>:<slug>` key and anything linked to it — the same
  failure mode
  [DEC-021](#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it)
  carries for workout `@id`s and DEC-027 folded in for `movement_sets.setId`.
  G0 only records it: it is folded into the handle-rename entry in
  [known-debts.md](known-debts.md) alongside the workout and set cases, not
  solved here. `global` rows (`wdl:<slug>`) are unaffected — no handle in the key.

- **`localStorage['wdl.goals']` is retired with no migration.** Chris is the
  sole user; the local map carries nothing worth a migration path. Saved
  rulesets become a **signed-in-only** feature, like Save to workouts and like
  sets under DEC-027: signed out, the Goals block still shows the `global`
  rulesets (still fetchable, or the bundled `.wdlg` files offline) but renders no
  "Saved" group. There is deliberately **no `localStorage` fallback interface** —
  G2 rewires the builder straight onto the collection with no local mirror to
  keep in sync.

- **No Non-Goal to reopen.** Unlike DEC-027 (which reopened the "file format for
  palette 'sets'" Non-Goal) and DEC-020 / 021 / 025 (each of which recorded a
  Non-Goal reversal), goals always had `.wdlg` as a real, first-class format —
  `wdl goals --goals` reads it, the spec documents it, and `packages/core`, the
  grammar and the spec are **untouched** by this epic. This decision only
  records the `localStorage` → collection storage move; a `.wdlg` ruleset *is*
  an at-rest whiteboard-adjacent artifact and the "at-rest format reads on a
  whiteboard" constraint is not disturbed.

- **No dedicated UX-rework task.** The Analysis-tab Goals block is already fine
  (R5), so the goals epic is G0–G4 with **no S4-style UX pass**. G2 folds any
  picker restructure into the rewire: the current **Examples** optgroup (labelled
  "Examples", fed from the `GOALS` filename list) becomes a **Global** optgroup
  fed from `listGlobalGoals()`, and the current **Yours** optgroup (fed from
  `Object.keys(savedGoals)`) becomes a **Saved** optgroup fed from
  `listMineGoals()`, rendered only when `currentUser()` is set. An **Import**
  affordance for symmetry with sets is optional and unrequested — left out unless
  the rewire makes it free.

- **The `GOALS`-const discrepancy is a G3 reconciliation item, not resolved
  here.** `apps/builder/builder.js` (`const GOALS = ['rotate-muscles.wdlg',
  'ramp-the-pull.wdlg']`) names **two** files, while `examples/goals/` holds
  **three** — `ramp-the-squat.wdlg` (title `Put weight on the bar, week after
  week`) is present on disk but absent from the const, so the builder's Examples
  optgroup never offers it today. **G3's loader ingests whichever files are
  canonical**; if `ramp-the-squat.wdlg` is real it belongs in both the loader's
  input and the const, and if it is vestigial it should be deleted. G0 records
  the discrepancy; it does not decide it.

- **Sibling epic.** The movement-sets database epic
  ([DEC-027](#dec-027-movement-sets-are-a-pocketbase-collection-on-the-workouts-pattern-localstoragewdlsets-is-retired),
  tasks S0–S4, complete 2026-09-03) promoted `localStorage['wdl.sets']` on the
  *`workouts`* pattern — `org-library` + `user` scopes derived from owner, no
  `scope` column, no first-party content. The two epics are independent (different
  collection, different scope model, no shared code beyond the `pocketbase.js`
  idioms) and landed as separate decisions; either could run first.

What was *tried* and turned out wrong is in
[lessons-learned.md](lessons-learned.md); what is not built on purpose is in
[deliberately-not-done.md](deliberately-not-done.md).

### DEC-029 Soft delete is a nullable `deleted` timestamp, hidden by server rules; hard delete is retired
*Status: active. Settled 2026-09-05 (`ae6c469`), opening the *Soft delete
across records* epic (queue task D0). Docs-only design note — no code shipped;
the suite was not exercised because nothing it covers moves. D1–D6 implement
this contract.*

Every user-facing record type — `workouts`, `movements`, `movement_sets`,
`goals` — gets a nullable `deleted` column. The existing hard-`DELETE` buttons
(`workouts` `deleteMine`, the set card `✕`, the goals `✕`) become soft-deletes,
and `movements` — the one surface with no delete control — gains an admin-only
one in the editor. **App + DB only; nothing in `packages/core`, the grammar or
the spec moves.**

- **Field.** `deleted` — PocketBase `date`, **nullable, no schema default**.
  `null` = live; an ISO-8601 timestamp = soft-deleted, and the value records
  *when*. Chris's wording (`deleted`, not `deletedAt`) — a bare column name is
  enough because the `date` type already says it is a time. One D1 migration
  adds it to the four collections through a single helper over the collection
  list (the `1757100000_create_vocab.js` `vocabCollection` pattern) so the four
  cannot drift; `down` removes it from all four.

- **The filter is enforced in the collection rules, not left to the client.**
  Chris's call, 2026-09-05 — **overriding the brief's "permissive rules +
  client filter" recommendation.** D1's migration ANDs `deleted = null` into the
  **list and view** rules of all four collections:
  - `workouts` / `movement_sets`:
    `(owner = @request.auth.id || visibility != "private") && deleted = null`
  - `movements`: `scope = "global" && deleted = null`
  - `goals`:
    `(scope = "global" || (@request.auth.id != "" && user = @request.auth.id)) && deleted = null`

  A soft-deleted row is then invisible to **every** reader — the mock `/api`
  (D3) mirrors the same rule — so a tombstone cannot leak through a read that
  forgot a clause. **Create / update / delete rules are left untouched:** the
  owner still `PATCH`es `deleted` to a timestamp (the soft-delete) and back to
  `null` (a restore) under the existing write rule, which does not test
  `deleted`.
  - *Consequence:* fetching a soft-deleted row by direct record id or a `?w=`
    link fails the view rule and 404s — the not-found shape `getById` /
    `getByAnyId` / `getSetByAnyId` / `getGoalByAnyId` and the board's `catch`
    already handle, so D2 needs no new error path.
  - *Consequence / still open:* a future trash/restore *view* cannot list
    tombstones through the normal rules — it needs a superuser/admin read path
    or a dedicated endpoint. No trash UI ships in this epic; D5 only softens the
    "cannot be undone" confirm copy because a restore is now possible *in
    principle*.
  - D2's read work shrinks accordingly: the server enforces exclusion, so D2 is
    `remove*` → `PATCH { deleted }` plus, defensively, the same `&& deleted=null`
    clause added to the `apps/shared/pocketbase.js` filter strings so a caller
    that ever reads a list with superuser auth (rules bypassed) still gets
    live-only rows.

- **Hard delete is retired entirely.** Chris's call — no `purge*`. `remove` /
  `removeSet` / `removeGoal` and the new movements delete path all become
  `PATCH { deleted: <ISO now> }` (D2). Nothing in the app issues a true
  `DELETE`. A real retention / erasure job (purge tombstones older than N days,
  honour a delete request) is a separate future task — better as a server-side
  cron or migration than a client method; an unused superuser-gated `purge*` was
  declined as dead code with a dangerous signature. The collections' `delete`
  rules stay as they are (harmless once nothing calls them); D1 *may* optionally
  tighten them to `@request.auth.admin = true` as hardening — not required.

- **The dump must exclude soft-deleted rows — hard requirement, D4.**
  `make movements:dump` (`scripts/movements-from-db.mjs`) reads
  `filter=scope="global"` **unauthenticated**, so the tightened list rule
  *already* filters tombstones out; D4 additionally adds an explicit
  `&& deleted=null` to that query so a future authenticated dump (rules
  bypassed) cannot regress. `registry/movements.json` — and therefore
  `packages/core`, its tests and `build-canonical.ts` — must never see a
  soft-deleted movement, which would otherwise still resolve and still carry
  muscle data. Any later goals / vocab dump inherits the rule. The `make
  aliases` baseline (`curated — 972 records, 0 contended`) is re-checked after
  D4 and the new baseline recorded if a deletion moves the count.

- **A soft-deleted row releases its natural key.** Verified against the
  migrations:
  - `workouts.wdlId` is **already a plain, non-unique index**
    (`1757000000_add_workouts_wdlid.js` — "the index is plain, not unique"), so
    two owners share a slug today and nothing changes; a re-created workout with
    the same `@id` just works.
  - `movement_sets.setId`, `goals.goalId` and `movements.movementId` are
    **unique indexes**. Once the list rule hides the tombstone, the client
    clash-check (`forceSetNamespace` reading `listMineSets()`,
    `forceGoalNamespace` reading `listMineGoals()`, the movement editor's
    `movementId` check) will not see it, mint the same key, and hit `UNIQUE
    constraint failed` at the DB.
  - **Fix (D1):** rebuild those three as **partial unique indexes** —
    `CREATE UNIQUE INDEX … WHERE deleted IS NULL` (SQLite supports the partial
    form; the migrations already emit raw `CREATE … INDEX` SQL). The key stays
    clean — no suffix, no mutation — and a soft-deleted row no longer occupies
    its `setId` / `goalId` / `movementId`. A restore then succeeds only while
    the name is still free; a name collision on restore is a D-epic non-goal
    (it surfaces as the same unique-constraint error, which the unbuilt restore
    UI would handle).
  - **Correction (D1, `487668e`, 2026-09-05).** The predicate above is wrong in
    the letter: PocketBase stores an unset `date` field as the empty string `''`
    in a `NOT NULL` column (`"deleted" TEXT DEFAULT '' NOT NULL`), never SQL
    `NULL`, so `WHERE deleted IS NULL` matches no rows and the partial index
    enforces nothing. The migration
    (`1757500000_add_soft_delete.js`) uses **`WHERE deleted = ''`** — same
    intent (a tombstone, `deleted` = an ISO timestamp, leaves the uniqueness
    scope; a live row, `deleted = ''`, stays in it), and the exact form
    PocketBase itself emits for an optional unique field (`WHERE `f` != ''`).
    Verified: a second live row with a duplicate `setId` / `goalId` /
    `movementId` is rejected, the same key inserts once the first row is
    tombstoned.

- **Scope: the four named collections only.** `equipment` / `patterns` do
  **not** get `deleted` in this epic — Chris's call, 2026-09-05. They are
  admin-only global vocabulary with low delete pressure, and V6's
  `vocabCollection` helper can add the column in a later migration the same way
  if it is ever wanted.

**Why.** [DEC-020](#dec-020-the-curated-movement-layer-lives-in-pocketbase-registrymovementsjson-is-its-committed-dump)
makes `registry/movements.json` a dump of the DB that `packages/core` reads
offline; a hard `DELETE` of a curated movement is unrecoverable and, worse,
indistinguishable from a bug that dropped a row. A nullable timestamp is the
minimal reversible record — it says *whether* and *when* in one column, needs no
second table, and leaves the whiteboard-at-rest constraint untouched (nothing
about the `.wdl` / `.wdlg` at-rest formats moves). Enforcing the filter in the
collection rules rather than the client was Chris's preference over the brief:
it is one edit per collection in the same migration that adds the column, both
verified together against a real binary, and it makes a leaked tombstone
*impossible* rather than merely unlikely — the cost, an admin-authed path for a
future trash view, is deferred work that view needs anyway.

**Consequences / still open.**
- No trash / restore UI ships in D0–D6; D5 only softens delete-confirm copy.
- A future trash view needs a superuser / admin read path — the rules hide
  tombstones from everyone, including the owner.
- `equipment` / `patterns` soft-delete is deferred; a later migration mirrors
  this contract if it is wanted.
- Retention / purge of old tombstones is unspecified — a separate future
  server-side task, not a client method.
  *Since 2026-12-30* a deleted session is emptied, and an account can really be
  deleted: [DEC-079](#dec-079-an-account-can-be-deleted-for-good-and-a-deleted-session-is-emptied).
- D1 carries more than the brief's "just the column": it also edits the four
  list / view rules and rebuilds three unique indexes as partial. All three are
  schema / config and share one real-binary up / down verification (the M1 / M2
  / G1 method).

### DEC-079 An account can be deleted for good, and a deleted session is emptied
*Status: built 2026-12-30. Chris: "Build it", to a plan that came up with the watch app's listing: Garmin's agreement wants what came through the app gone when somebody asks. How: `deleteAccount` and `removeSession` in `apps/shared/pocketbase.js`, `#leave` in `apps/settings/`. Narrows [DEC-029](#dec-029-soft-delete-is-a-nullable-deleted-timestamp-hidden-by-server-rules-hard-delete-is-retired) for sessions and accounts.*

- **The server allowed it already.** `users.deleteRule` is the account itself, and every relation to an account cascades.
  `pb_rules.test.mjs` asks PocketBase for the list of those relations, so a new collection that leaves something behind
  fails there.
- **The handle is typed to go on.** A signed-in screen in a gym is one press away from anybody. *Rejected: a second
  sign-in with Google,* which leaves the page and comes back, and says nothing more about who is there.
- **It looks again at who is signed in, just before.** Another tab may have signed in as somebody else.
- **A session's row stays,** with its number, its owner, and when it was saved and deleted. The number says when the
  session began, because it is made of that. A device that
  was offline may still send it, and is refused because of that row (DEC-065). The server wants a text and a time in every
  session: a dash, and the time of the deletion. *The cost:* nobody can bring a session back by hand any more.
- **Not in it:** workouts, sets and goals that are deleted, and sessions deleted before 2026-12-30, are only hidden, unless the
  account goes. Erasing those after a while needs a job on the server, with a database step.
- **A save that crosses the delete empties the row again** and says the session was deleted. An app that a browser still
  has from before 2026-12-30 doesn't. The server could refuse it, by a rule and so with a database step.
- **A restore from a backup brings a deleted account back.** Nothing keeps a list of them yet.

### DEC-030 A movement set's items are WDL cue-line fragments
*Status: active. Settled 2026-11-29 by Chris, closing the movement-sets "per-movement
count / weight / modifiers" question raised 2026-09-10 (see
[../tasks/current.md](../tasks/current.md), MS1). Corrects
[DEC-027](#dec-027-movement-sets-are-a-pocketbase-collection-on-the-workouts-pattern-localstoragewdlsets-is-retired)'s
"`movements` stays an ordered id array end to end". No code shipped with the
decision.*

- **Shape.** `movement_sets.movements` stays an ordered JSON array of strings,
  but each string is now **one WDL cue line without its leading `- `**:
  `"10 Back Squat @ 100kg"`, `"400m Run"`, or a bare `"Back Squat"`. A set is
  a reusable chunk of a workout, not just a shortlist of movements.
- **Why fragments, not objects.** The at-rest format must read on a
  whiteboard, and that is a hard constraint. A fragment is already WDL, so the
  stored set reads like the workouts it feeds, and `↧` "to outline" becomes
  "prefix `- ` and indent". The rejected alternatives: an array of
  `{id, quantity, load, modifiers}` objects (easiest to edit field by field,
  but the stored form isn't WDL) and index-aligned parallel arrays (fragile:
  four arrays kept in lockstep).
- **Reading a fragment.** The builder finds the movement by parsing the
  fragment with the core parser and resolving its name through the registry,
  the same path a workout's cue lines take. The palette, reorder and
  "in this set" filters use that resolved id.
- **A fragment that doesn't parse or resolve** is kept as typed and flagged on
  the set card, never dropped or rewritten. Same rule as everywhere else:
  held, not silently lost.
- **Back-compat.** Existing rows hold registry ids (`"back-squat"`). A read-time
  normaliser treats an entry that is exactly a registry id as the bare cue for
  that movement's title. The `movement-sets.json` Export/Import carrier and
  its bare `{name: [ids]}` path keep reading for the same reason.
- **Still open, for MS1 to settle:** whether the set card edits a fragment as
  free text or through count / load fields that write the text; whether
  normalised legacy rows are rewritten on next save; the carrier format's
  version bump. *(All three settled by MS1, below.)*

**Correction to DEC-027 (2026-11-29).** DEC-027's "`movements` — json; an
**ordered** array of movement ids" is superseded by the shape above. The
collection, its rules and `setId` are unchanged.

**Settled by MS1 (2026-12-01, `9c32051`).** Built, and the forks the entry left
open were closed on the conservative reading (no human was reachable; Chris to
overrule):

- **Free text, not count/load fields.** The card edits the stored string as
  typed; a field editor would be a second, lossy view of WDL the parser already
  reads. Enter commits, Esc reverts, empty removes. Easy to add fields later
  over the same string.
- **Legacy rows are rewritten on next save, not eagerly.** Every write sends the
  whole list through `localMovements`, which normalises. No bulk rewrite of prod
  rows; a row nobody edits keeps reading as ids.
- **Carrier is version 2.** Export writes fragments (legacy rows normalised so a
  file never mixes the shapes); import accepts v1, v2 and a bare `{name:[…]}`,
  reading ids as bare cues.
- **A legacy id becomes its title only if the title reads back as that id.** The
  core parser strips modifier words from a name, so ~5% of titles (46/972) do not
  round-trip (`Alternating Deltoid Raise` → `Deltoid Raise`, unresolved; `Alternating
  Hang Clean` → `Hang Clean`, a different movement). Those stay as the id string.
  Membership tests (`isMovement`) also match an entry that is exactly a movement's
  id, title or default cue.
- **`unresolved` and `malformed` are both kept and flagged ⚠;** only `malformed`
  (empty, multi-line, parse error, not one step) is skipped by `↧`, with a
  message, since it would put a parse error in the outline. `unresolved` is
  legal WDL (a workout may name an unregistered movement) and is spliced.
- **Entries are positional.** Reorder and ✕ act on the index; a set may hold two
  lines for one movement. The compose toggle removes every line for the
  movement it un-ticks.
- **No migration.** Field type and `maxSize` 20000 are unchanged; revisit if a set
  nears ~400 entries.

**Addendum 2026-12-04 (Chris, reviewing MS1).** Free-text editing, lazy rewrite
of legacy rows and no migration stand (prod holds no movement sets). Two fixes:
import keeps repeated lines (it ran the list through a `Set`), and un-ticking a
movement while composing removes only untouched lines (its id, title or default
cue), never one with the author's own count, load or note.

### DEC-031 `±N each round` resolves in an interval block only when the cycle count is exact
*Status: active. Settled 2026-12-01, closing G3 (`8438fff`).*

- **Rule.** A `clock` block expands per cycle (as `repeat` does) when a child
  step has `perRound` and the cycle count is *exact*: stated (`every 1min x 8`)
  or a window the cadence divides evenly (`EMOM 8min`, `every 90s for 12min`,
  both 8). Otherwise the rule stays on the step, in its label, and volume counts
  it open. `until failure` is never exact.
- **Why the conservative reading is "exact", not "stated".** `EMOM 8min` and
  `every 1min for 8min` parse to the same `every` + `duration` with no `count`,
  so they cannot be told apart. Requiring a stated `x N` would leave EMOM, the
  commonest interval spelling, open. A remainder (`every 90s for 10min`, 6.67
  cycles) has a partial last cycle whose round value would be a guess, so only
  that case stays open. `validate` uses the same rule (`clockCount`), so the
  zero check and the unbounded-descent warning agree with the timeline.
- **Shape.** The block becomes a `sequence` wrapper (label unchanged) holding one
  single-cycle `clock` group per round (`every`, `rounds: 1`, label
  `round r`). Each cycle keeps its cadence, so `estimate` still reads
  `every * rounds`; the wrapper stops volume, `run` and the adapters
  multiplying the cycles a second time. The block's own `window`/`every` live
  on the cycles, so `run().window` is not hoisted for these blocks. *Known
  cost:* `roundLabel` shows no `round r/8` on cues of an expanded clock, the
  same as an expanded `repeat`.
- Tests: `timeline.test.ts`, "resolves -N each round inside a counted interval
  block" and "leaves -N each round open when the window leaves a partial cycle".

What was *tried* and turned out wrong is in
[lessons-learned.md](lessons-learned.md); what is not built on purpose is in
[deliberately-not-done.md](deliberately-not-done.md).

**Correction 2026-12-04.** The *known cost* above was wider than stated and is
fixed. Writing the rounds out lost the `round r/8` label, dropped every rest
between rounds inside an interval, and dropped the block's window; a `rounds:`
block with a per-round change (older than this decision) kept a rest after its
last round. The wrapper now carries `TimelineGroup.unrolled` and keeps `window`;
`run` and `estimate` read them, so only the changed numbers differ from the plain
block. Chris did not accept losing the labels.

### DEC-035 An unresolved movement is a `note` from `wdl check`, against the merged corpus; ambiguous too
*Status: active. Settled 2026-12-01, closing W3 (`559ae7e`).*

- **Rule.** `wdl check` notes each step movement (and each `or` alternative) the
  merged canonical registry does not resolve (`unregistered-movement`) or
  resolves to several entries (`ambiguous-corpus-movement`, candidates listed).
  Both are `note` (DEC-010): an unregistered name is always legal (registry
  §7), so nothing claims it is wrong, only that it drops out of muscle, volume
  and goal analysis, which is what a typo costs.
- **Ambiguous is a note, not a question.** The author's word is legal and
  nothing is blocked; the analysis just cannot pick. The curated registry's
  existing `ambiguous-movement` *question* still wins for the primary movement
  when it fires, so one name is not reported twice.
- **Corpus, not curated.** The skill's helper already used the canonical
  merge; the curated registry is small and would note most real movements.
- **Browser-safe by option, not by import.** `validate(w, { corpus })`; only
  `bin/wdl.ts` passes `canonicalRegistry()`. Without it `validate` is unchanged,
  so builder and board show no new margin notes and never load the file.
- **Skipped:** `?` / `? pull` template holes. Section and label text never
  reaches a step's `movement`; rest has its own node and is not checked.
- **A legitimate trip is reported, not silenced:** `chad.wdl`'s `Box Step-Ups`.
- Tests: `validate.test.ts`.

*Chris, 2026-12-04:* `Box Step-Up` becomes an alias of `step-up`
(tasks/movements.md); `chad.wdl` is not edited.

### DEC-036 `score: tonnage` and an `unscored` step flag
*Status: active. Settled 2026-12-01, closing G1 (`69e5268`).*

- **Notation (candidate 1 of the report).** `score: tonnage`, and `unscored` as
  a step flag beside `unbroken` / `building` / `reversed`, canonical
  `- 8 Pull-Ups, unscored`. Chosen because `tonnage` is the gym's word, and
  `unscored` follows `synchronized` (§5.11) as a step-level scoring keyword that
  reads on a board. One grammar word (`stepFlagWord`), so parse, `format`,
  the timeline's `flags` and the builder needed nothing else.
- **It is a score (§9), not a goals measure.** `measure: load` is the heaviest,
  not the total; goals' `measure: tonnage` stays unread (`goals.test.ts` pins it).
- **`unscored` means "done, paces the round, adds nothing" — not "optional".**
  The report left open whether it also leaves `score: reps`; one meaning
  covers both (any score that adds steps up). In a partial AMRAP round an
  unscored step still takes its reps off the count, so the pull-ups cannot be
  skipped for free. Against any other explicit score it does nothing, and
  `validate` says so (`unscored-no-effect`, `note`) rather than hold a dead flag
  silently.
- **Units and pairs.** Loads convert to kg once through `loadKilograms`
  (2dp per rep, so `10 × 100lb` is 453.6kg, not 453.59). `2x24kg` is the pair. A
  bare `@ 24kg` on a `(both)` step is **not** doubled: laterality describes
  limbs, and doubling would be a guess. Write the pair.
- **Where it is computed.** `tonnage(timeline, { rounds, reps })` in
  `volume.ts`; only fixed-rep steps with a kg load add; others are listed in
  `unloaded`, never invented. An AMRAP needs the result's rounds + reps, else
  it contributes 0. Athlete-chosen loads come from the result's `loads:`
  through `instantiate`, unchanged.
- **Result side.** `READS.tonnage` accepts a number with optional `lb`/`kg`/`pood`
  and thousands commas.
- **Out of scope (Chris, 2026-11-21), not built:** tonnage ÷ bodyweight (quoted
  comment; no `bodyweight:` result field); a load dropped at round N (comment).
- **Not built, and not asked for:** a `wdl` verb or board view that *prints* a
  tonnage; `tonnage()` is library-only. Mixed-unit board display is therefore
  unsettled.
- Tests: `truth.test.ts` (sums by hand), `result.test.ts`, `validate.test.ts`;
  golden `vocabulary.json` gained the two `unscored` forms (additions only).

### DEC-065 A session is private until its owner shares it, and others get a copy written for them
*Status: active. Chris, 2026-12-29: a "default visibility for sessions being public or private", "on each session being able to set it as public or private", "a public page for each user that you can see all of their public sessions, as well as a session view for any session that's public". The default starts at private ("Keep private", the same day). How it works is ours. Changes [DEC-051](#dec-051-a-session-saved-to-an-account-is-its-owners-alone-and-is-kept-on-the-device-until-the-server-answers).*

- **`sessions` is as closed as before.** What others read is `public_sessions`, a view in the
  database with three columns: the session's id, its owner's handle, and `sessions.shared`, the text
  the owner's app wrote for them. *Rejected: a `visibility` column with the list and view rules
  opened to it, as workouts have.* A rule opens a whole row, and the row has the notes, the time it
  began and the owner's id. A page could leave them out, and anyone asking the server would have them.
- **One column says whether and what.** `shared` is empty while a session is private. *Rejected: a
  switch beside the text,* since the two could disagree, and the way that matters is a session
  marked private that can still be read.
- **Held back: the notes, the time of day, the athlete's name and the slot.** Notes are written to
  oneself and are where an injury goes. The time of day says when somebody is out. `forOthers` in
  `result.ts` names what is let through, so a field added to the record later is held back.
  *Shown:* the score, every time, the weights, the day, and the workout as written.
- **The workout's text goes with the session, even a private one's,** comments and all, because the
  times mean nothing without it. The words beside every switch say so.
- **Saving never changes who can see a session.** A new one is saved private, and a correction keeps
  what the server has. Showing it to everyone, or to nobody else again, is a request of its own that
  goes out at a press (`shareSession`) and is never kept to be sent later. The board's "Save and make
  public" is the two in turn. *Corrected the day it was built:* the wish first went along with the
  save, and two reviews found a dozen ways an old one, waiting on a phone or left on a board, showed
  a session again after it was made private or deleted elsewhere. *What it costs:* a session saved
  without a connection is private when it arrives, even where new ones start out public, and the
  board says so. Who can see a saved session is changed on the sessions page alone, not in its editor.
  *Since 2026-12-30 there is one share without a press:* a new session from the watch, by the setting (DEC-075).
- **The server holds to that.** It refuses a change that takes a private session public without
  `?share=yes`, a correction of a public one that doesn't bring what others see (an older app), and
  a save marked `?again=yes`, one that had been waiting, of a session deleted since
  (`wdl_guards.pb.js`). What others get is written from the server's copy and not the page's.
- **The setting is `users.shareSessions`** and covers new sessions only. Anything saved before it
  is private, as before.
- **Addresses.** `apps/people/?u=<handle>` is a person and `&s=<id>` one session. The session is
  found by its id, so a link to it outlives a changed handle, and the address is put right. The
  person's page moves with the handle: the old address shows nothing, and somebody else may take
  it. The settings page says so before a change. *Rejected for now: keeping old handles as
  aliases,* which is the same open question as the workout IDs ([known-debts.md](known-debts.md)).
- **Nobody by that name and nobody who shares** get the same answer, so the page can't be used to
  find out who has an account.
- **The handle is changed on a settings page,** `apps/settings/`, reached by your name on every page
  and from the choice on the board. It was a pencil in the builder's menu, and it is now also the
  address of a page.
- **Each group of settings is a card, with its title in it** (2027-01-02). Chris: "It's not clear, for example, that always on it is
  talking about what is always on your watch", and to make them "into cards so that like each has like a little border and a
  distinguishing background". *General* (the handle, who sees a new session), *Your watch* (with one or without), *Reports* (an
  admin's) and *Account* (sign out, and deleting it under a line). A new setting goes in one of them or gets a card. A title
  inside a card names its thing, and doesn't say "it".
- **It waits for the server.** Until the migration has run, a user's record has no `shareSessions`, and
  the apps then offer nothing to do with sharing (`canShare`). So the merge and `make deploy:db` can
  come in either order.
- **Search engines are asked to stay away** (`noindex`) from the public pages.
- **Not covered:** a feed of everyone's sessions (one workout's are, since
  [DEC-070](#dec-070-a-workouts-public-sessions-are-found-by-the-first-line-of-what-is-shared)), though the server would list them all to whoever
  asks, following somebody, and a public session's order within its day (the list is in the order of the
  ids, which are random).

### DEC-074 A front page for people who don't know the app, and Browse for those who do
*Status: active. Chris, 2026-12-29: "a landing or splash page that uses some screenshots and really tries to effectively communicate all of the great features", for "CrossFit and Hyrox" people first, and "Build it as the front page". The rest is ours. Replaces the choice of 2026-12-26 that Browse opens at `/`.*

- **At `/`, because that is the address people pass on.** *Rejected: an address of its own.* Whoever
  hears of the site types the bare domain, and would have met a list of workouts with no word on what
  the site does. No address that existed changes: `/` was only a redirect.
- **People who have used the apps go on to Browse.** The test is anything under `wdl.` in the
  browser's storage, which the board and the builder leave behind. It runs in the page's head, so
  nothing is drawn first. A tab that has shown the page keeps showing it, or Back from the board would
  skip it. `/?home` always shows it, and the name in the header of the other pages links there.
- **The first thing to do is run a workout,** with no account. `/apps/display/?try#…` is the board
  without the question about weights coming up by itself, which was the first thing a stranger met. That
  is for this one workout until it is started over, and `try` leaves the address at once. *Corrected in
  review:* it stayed, so the tab never asked again, and neither did a link passed on from it.
- **The pictures are the real apps,** taken by `scripts/home-shots.mjs` with invented workouts and an
  invented person. Take them again when the pages change their looks. The workouts were written for
  the page. *Rejected: the benchmarks from the library.* They are other people's, and this is promotion.
- **The product's name is in one file here,** `apps/home/index.html`, and in none of the pictures, so
  that it is easy to change. The other pages have it in their titles and headers. *Since 2027-01-02* its
  drawing is a file of its own, for all of them (DEC-096).
- **The watch is on it since 2026-12-30.** Chris: "The splash page should also be updated to include the
  Garmin app. Perhaps [...] some of the screens could be shown, or even shown like on a Phoenix 7." After the
  phone and the laptop, two screens drawn by the app's own `BoardView.mc` (`scripts/home-watch.mjs`), with
  Roboto Condensed for Garmin's letters. The watch around them is a drawing of ours. *Rejected: a picture or
  a likeness of the fēnix 7.* The design and the marks are Garmin's, and the footer says that we aren't
  connected with them. The link to Garmin's store is there since the same day, before Garmin had approved the app (DEC-078).
- **It says what an account keeps, and doesn't ask anyone to sign in.** [goals.md](../goals.md) puts
  reporting, hiding and rate limits before that (MOD1, done since 2027-01-02).
- **Not covered:** those, a privacy page, and measuring visits.

### DEC-070 A workout's public sessions are found by the first line of what is shared
*Status: active. Chris, 2026-12-29: "On a workout [...] a link to all public sessions in chronological descending order for that workout", and "how many unique users and how many sessions". How it works is ours.*

- **On the workout's page under Browse:** `8 public sessions by 3 people`, a link to
  `apps/people/?w=<id>`, or `No public sessions yet`. The numbers come after the page, on a line kept
  free for them. Where they can't be had it stays empty, since nobody came for them.
- **The list** is each session under its person's name, the newest day first. As on a person's page,
  two on one day have no order to show (DEC-065).
- **The server was not changed.** The text others get starts with `result: <id>` on a line of its own,
  because `formatResult` writes it so. The apps ask for the texts with those words in them and read the
  line themselves, which keeps `fran-2` out of `fran`. *Corrected before it was merged:* the first draft
  asked for the whole line with a pattern, `~ "result: <id>\n%"`, which a real PocketBase answers and the
  live site doesn't. The web server in front of it gives a 500 for any `%` in a filter. *Rejected for now: a view with a workout column and the counts worked
  out.* It costs a migration and its own yes, and buys speed that some hundreds of sessions don't need.
- **Counting asks for the handles and the start of each text,** a thousand at a time. A person is a handle here,
  and a handle is one account's.
- **Only public sessions count.** *Private ones as anonymous totals would need the server:* a view
  with two numbers for each workout, read from `sessions.source`. It should hold public workouts only,
  or it lists the IDs of private ones, and on a workout few have done, the numbers say that somebody
  did it who chose not to.
- **What a stranger can learn is what they could before.** `public_sessions` was open to anyone, and
  the ID is in each text. It is now a press away and not a script. A private workout's public sessions can be
  listed too, by whoever knows its ID, and each of them already showed that ID and the whole text.
- **The same workout is the same ID.** A session of a workout with no `@id`, or of a copy, which gets an
  ID of its own, isn't among them. Nor is one from before an ID changed ([known-debts.md](known-debts.md)).
- **Nobody checks what a session says.** Whoever makes one public can write any ID in it. One that
  can't be read is left out of the list, so it can't take the others with it.
- **Not covered:** the numbers on the cards or as an order (FV1 in the queue), a workout that Browse
  doesn't list, and fetching the list in parts. It loads whole, as a person's does.

### DEC-051 A session saved to an account is its owner's alone, and is kept on the device until the server answers
*Status: active. Chris, 2026-12-27: save it "to their account if they're signed in", with the weights, date and time, "so that there can be, you know, like progress recorded over time".*

- **One row is one `.wdlr`** (DEC-050), in `source`. The only fact copied into a column is when it
  began, which the list is ordered by. *Rejected: columns for the times, the score and the
  weights.* They would be a second account of the session, out of date at the first correction.
- *Corrected 2026-12-29 by [DEC-065](#dec-065-a-session-is-private-until-its-owner-shares-it-and-others-get-a-copy-written-for-them): the owner can show a session to everyone. Nobody else reads the row itself even then, so the next point stands for the collection.*
- **Only the owner reads it.** There is no `visibility`, and admins are not let in either, which
  sets it apart from workouts, sets and goals. A PocketBase superuser and the backups still hold
  everything, so the page says "only you can see them" about the app and not about the server.
- **Saving is a press, not automatic.** The record is shown to be corrected first. After a save the
  same button offers to save what changed.
- **It is written to the device before it is sent**, and taken off when the server has answered.
  A dropped connection, a sign-in that ran out or a closed page leaves it waiting, and the board
  and the sessions page send it when they next open. What waits belongs to the account it was
  saved from: *rejected, sending it for whoever signs in next*, because a gym's screen is shared.
- **`sessionId` is made when Start is pressed** and is unique for each owner, so a save sent twice
  is one row.
- **Signing in afterwards** leaves the page, so the wish to save goes into the session the board
  keeps on the device, and is granted on the way back. A cancelled sign-in saves nothing and
  loses nothing.
- **A session links to its workout** where it holds an `@id` (Chris, 2026-12-28): to the browse
  page where the workout is listed there, and otherwise to the board, both by `?w=`. The address
  is looked up first, so a workout that was renamed, deleted or made private says so instead of
  opening nothing. What the session shows is still its own snapshot, since the workout may have
  been edited since.
- **The same workout** is the same `@id`. Without one it is the title and the text with the numbers
  taken out, so more weight is still the same workout and two called `WOD` are not.
- **Any saved session can be corrected from the sessions page** (Chris, 2026-12-29: a wrong weight
  could only be put right while the workout was still on the board). It is the board's own result
  panel (`recordPanel`), opened on the saved record, so there is one form and one set of
  corrections, and it saves over the same row.
  - A record names movements and not lines, so `cuesDone` in `session-model.js` walks it beside
    its own snapshot to find which weight goes with which round. A test holds that to what the
    board had, for every example workout.
  - The board may still hold the same session, on the screen or put away by *Start over*. It takes
    the correction from this device's storage (`keep.correct`), or its next save would undo it. A
    session still going takes only the weights and the notes. *Not covered:* a board on another
    device, which still saves what it has.
  - Edit and Delete are on each card and under the title. Delete had been the last button of the
    page, below the times and the workout, and on a phone nobody scrolled to it.
- **Not covered:** charts, importing a `.wdlr` made by hand, and finding a
  session by name.

### DEC-083 A pick is a reading of the workout, given before the start and kept in the record
*Status: active. Chris, 2026-12-31: "there should be, while entering the weights, the option to specify which was used or which will be used in the workout", and "the option to switch out or alternate or change what exercise was selected for a given round". The same day, on where: "the dialogue for entering the weights before the workout starts should be where that's done. I want to keep the actual interactions during the actual workout very, very simple and minimal."*

- **What was wrong.** The panel asked for a weight for each alternative, so which one was done could
  only be guessed from which had one. A run, a row, a ski and a bike weigh nothing, so that choice
  was never asked about and the record held the four names.
- **A pick is read into the workout as a division is** (`withPicks` in `choices.ts`), before it is
  laid out. So the label, the clock of `400m Run or 1min Bike`, the sets of `5x5 Back Squat or 3x10 Front
  Squat`, the weights asked for, the watch's plan and the names in `times:` are all the picked
  movement's, and none of them knows about picks. *Rejected: a pick as a label over the choice.* Each of
  those would have needed a rule of its own.
- **Its own field, `choices:`, shaped like `loads:`**: one value for each time round, the last
  holding. The times name the movement too, as they do where a division swaps one. The field
  is what says it before there are times (the board before Start, a plan on its way to a watch, a
  record kept by hand). *Rejected: only the name in the times*, for those three. *Rejected: a movement
  with a weight is the one that was done*, since most choices have nothing to weigh.
- **An entry is for a line of the workout, and not for a movement as `loads:` is.** A buy-in and a buy-out may
  offer the same choice, and a list over all of it in order would give the buy-out's pick to a
  round of the AMRAP between them as soon as that came round once more than planned.
- **Nothing is assumed.** No pick is offered as the default, a round nobody said anything of is `?`,
  and old records read as they did, with the choice's own name and no pick.
- **A round that was never given goes by the one before it**, drawn as an outline in place of a filled button.
  That is the record's own rule, and switching for good from round 3 is one press.
- **The weights are asked for what was picked**, in the rounds it is done. Until then an alternative's
  weight isn't asked. It can still be given under *Add a weight to…*. A weight given by the round
  stays with its round when a pick changes (`followPicks`).
- **Nothing to press during the workout.** The board shows the movement picked for the round. The
  panel is where it always was, under *Result* and *More*, and a pick can be corrected there and on
  the sessions page, as a weight can. There the times are renamed (`renamed` in `session-model.js`). *(That it can be
  corrected afterwards is the session's reading, told to Chris.)*
- **A session that has begun keeps its number of steps** (`begun`), because its marks are places in the list of cues.
  `Front Squat` picked afterwards for five sets of back squats is five sets of front squats.
- **An AMRAP** has no number of rounds, so the panel shows three and *One more round*. **An AMRAP that
  comes again** (`3 rounds: AMRAP 3min:`) has one pick each, for all its passes. *The first try counted
  passes over all of them, and gave the second pass of the first AMRAP the third one's pick: the review of the
  pull request ran it.*
- **The step the board stands at keeps its clock when its pick is changed**, until it is left. `400m Run` after 95
  seconds, changed to `1min Bike`, would otherwise be over at once.
- **What the workout doesn't know stays in the record** (`choicesOf`, `was`): an entry it offers no choice for, and a pick
  that is none of them, until another is picked there.
- **The watch shows the picked movement** with no change to its app. Where the pick changes in an AMRAP
  it shows the whole choice, since it has one label for every pass. The record that comes back
  has each round's pick all the same.
- **Not covered:** in an analysis (`wdl result --goals`), a pick that changes in rounds inside rounds or in an
  AMRAP counts as the one picked most. Nor can a pick change between the rounds of an AMRAP that comes again.

### DEC-085 A forgotten press gets an estimate that the person takes, beside the time that was measured
*Status: active. Chris, 2027-01-01: "when there's like a forgotten button press for a movement, at the end have a button when editing that allows one to take a look at the trend of that movement across all reps, as well as infer previous rows or previous movements to kind of derive what the likely time split is amongst the grouped movements that are missing an individual time."*

- **An estimate never passes for a measurement.** DEC-050 records a shared time over all its movements
  because dividing it "would be making it up". That holds: the time over them stays, `seconds` stays `null`, and a
  round that the time runs across still has none. What is new stands beside it, is called *about* wherever it
  shows, and is there only once the person took it. An estimate is never evidence for another one.
- **The smallest change to the record: `, about 0:47` after a movement under `together`.** WDL 0.6. A reader from before
  takes it into the movement's text, still finds the movement and its amount, shows the words, and writes them back.
  *Rejected: `in about 0:47`*, which reads better and which the old reader makes part of the movement's name.
  *Rejected: a section of its own*, which older readers refuse with the whole record. In the JSON it is `estimatedSeconds`, a field of
  its own, so `wdl-result/1` stays.
- **The method** (`src/estimate.ts`): the middle one of a movement's paces (seconds a rep, a meter, a calorie) in the rounds
  where it was timed alone, moved along one slope for how the whole session slowed down, and then stretched so that the parts
  come to the time that was measured. Whatever a clock ends (a rest, a timed hold) is not stretched.
- **Cleverer ways did no better** on made-up sessions with times taken out. The nearest rounds alone, or a line
  between them, were worse (9 against 7.5% off), because one round is mostly noise. The stretching does nearly all the work: a pace
  that is off for everything cancels out. The slope earns its place where somebody slows a lot, and for what is left over.
- **How far off:** one press missed, 5 to 10% of a movement's time, where halves are 17 to 45% off. Two in a row, 7 to 12%. In
  seconds 2 to 5 for movements under two minutes. `node packages/core/test/made-sessions.ts` prints the table. **These are made-up
  sessions.** They were made by other rules than the method's, and still say nothing of how real people go.
- **So the app says it from the session itself:** the same movements in the rounds that were timed are split as if they had not
  been, and how far off that came out is under the estimate. On the made-up sessions that figure was 0.8 to 1.5 times the real one.
- **One that was never timed alone gets what the others leave**, and the app says that this is rougher. Under 15% of the time
  it is mostly the others' error, and there is no estimate. **Two of them can't be told apart**, so a workout that goes round once, or one
  press a round, gets no numbers and a sentence that says why.
- **Only after the clock has stopped,** in the panel where a session is corrected. Chris wants the workout itself "very, very
  simple and minimal" (2026-12-31).
- **The panel hands over the parts and not a record.** The first try gave back the record as it was last drawn, and lost the
  notes and weights typed since: the review of the pull request ran it.
- **Taking it back:** *Change the estimates*, and *Remove the estimates* there. A part changed by hand stays, and the others
  take up the difference. Another pick for a movement in the group takes the estimate out, since it went by another pace.
- **A thin box around the movements that share a time, with the time in the middle** (Chris, the same day: "a thin line white box
  around all the groups and center the time in the center of that box"), in place of `2:23 together`. In a list the time
  is beside the movements, halfway down. A round on a phone that holds only some of them says `part of 2:31`.
- **Not covered:** a weight that changes between rounds is not in the pace, other sessions of the same workout aren't
  looked at, and a round that a shared time runs across gets no estimated total.

### DEC-086 One press skips a round, and the record says it wasn't done

*Status: active. Chris, 2027-01-01, dictated: while doing a workout, to be able to mark it, "and for that to be able to be represented in the persisted data" and the display. First read as doing the movements in another order, and built that way (the first version of pull request 88, never merged). Chris, the same day: "No, I meant I skipped the round. I didn't do it. Not skip around." and "There's no reason to support on the fly reordering or changing of what was done. This is about skipping things."*

- **One button, *Skip round 3*, beside Back and Pause.** It goes to the start of the next round, and Back takes the whole of it back.
  Chris wants the workout itself "very, very simple and minimal" (2026-12-31), so there is no question and no second button for
  one movement. The number is on it because during a rest it means the round that comes next.
- **What one press skips** is what is left of the innermost counted round: a round, a set, a minute of an EMOM, a tier of 21-15-9. What was
  done of it before stays done. At the start of a round that has sets or rounds in it, it is the whole of that one, and further in it is *Skip set 2* or
  *Skip inner round 2*. In no round it is the one movement, *Skip this*. **Not in an AMRAP**, where nobody owes another round,
  and a pass with a hole in it would count for the score; an AMRAP that is itself a round of something can be skipped until it begins.
  Never the whole workout.
- **A second press within 0.7 seconds is not another skip**, as the second half of a double press on Next isn't.
- **The record uses `, skipped`, which was there.** Until now only the board wrote it, for work that it was moved past sooner than anybody
  could do it and that had nothing to join. That is the same fact, it wasn't done, so there is one word and not two. *Rejected: telling "said so" from
  "pressed past",* which no reader would do anything with.
- **What was wrong before:** somebody who skipped a round pressed Next through it, and the round went into the time of the movement before it as
  `together`, as work that was done. It still does, since a press that was forgotten looks the same. *Mark something you skipped* in the
  result puts it right, and the movement before it has its own time again.
- **It takes no time, mostly.** The time the marker stood on it is kept (`in 0:25, skipped`), so that the times still add up to the session, and it is
  never read as how long the work took: `seconds` is null, and so is a skipped round's. No sum, trend or estimate takes it, and a weight isn't
  given as used in it. The total stays the clock's, and the board says beside a time score that some of the workout was skipped.
- **Under `together` a movement may say `, skipped`, WDL 0.7.** Where a round is marked afterwards in the middle of a time that the ones before and after
  it share, nothing else would be true. An older reader takes it into the movement's text and writes it back. `- 15 Pull-Ups, skipped` with no time is read as
  0:00, for who types it, and is written with the time, because an older reader refuses a line without one.
- **Afterwards:** a round or any movement, in the board's result and a saved session's editor, and *I did it* takes it off. On the board the mark is on the presses, so
  the times come back as they were. In a saved session what was done after all and has no time shares the one before it, which is what the board would have made of it.
- **A rest is never skipped work.** One in a skipped round that was passed at once is left out. One that was taken keeps its time.
- **A round that is partly skipped is no whole round.** It isn't in the number of rounds done, its bar on a phone is half filled, and its line in the
  result says how many movements were skipped beside its time. One that was skipped is an outline.
- **The next round's clock waits for a press,** also in intervals, where everything goes on by itself otherwise. Skipping the round after this rest mustn't cut
  the rest short and start the work (found in the review: it did). On a cadence it starts with its interval, as always.
  *Until the watch could skip, it didn't wait where the clock of what was skipped had been started,* because its last mark is that start and not the one that
  says skipped. The watch did wait, so WEX couldn't read such a session (found in that review).
- **On the watch since version 1.2.0,** built 2027-01-01. Chris, the same day: "Add it to the watch". The rest is ours:
  - *It is a line in the list that the pause button opens,* under Resume: DOWN, DOWN, START, and then the clock runs again. All five buttons have a job in a
    workout, and touch is refused. *Rejected:* holding a button, which nothing on the screen would say, and Garmin promises an app only UP held; and a second press of Next, which is how a double press
    looks. *The cost:* the clock stands while the list is open, as with *End this part*. With UP held it goes on.
  - *The watch finds by itself what a skip goes past,* `skips` in `Walk.mc`, by the rule of `skipFrom`. `watch.test.ts` compares the two from every place of every workout.
    *Rejected:* WEX sending it with the plan, as DEC-068 would have it, because the workouts that are on a watch already would then have no skip until they are sent again.
  - *In the link it is a move of its own,* `k0n3`: milliseconds, and how many movements it went past. So WEX goes where the watch went, and an older session still reads when the rule changes one day.
    The server took such a link before, so there is no database step. A page that was open since before the change says that it can't read it, keeps it, and reads it after a reload.
  - *On the bars it is as dark as what is ahead,* since green is what was really done, and a round that was partly skipped is half green. *Rejected:* an outline, as on the phone: the bars are 4 dots high.
  - *What a clock ends while the list is open isn't skipped for it.* If the workout has gone on to another round by then, nothing is skipped.
- **One movement of a round, on the watch since version 1.3.0,** built 2027-01-02. Asked whether to, with the advice to leave it out, Chris said: "Add it". The rest is ours:
  - *It is a line of its own under* Skip round 3, *Skip movement* with the movement's name: DOWN three times, then START. So the line for the round stays where it was.
    It is there whenever the round has another movement, also at the last one, where both lines do the same unless the round ends with a rest, which *Skip movement* still takes: a list that is the same
    everywhere is easier to press without reading.
  - *Not where the round is only that movement,* like a set of 5x5 or the minute of an EMOM, and not inside an AMRAP.
  - *At the first set of a round with sets in it* it is that one set, and the line above it is the whole round.
  - *The link and WEX needed nothing new:* it is `k8000n0`, as in a workout without rounds. So there is no database step, and the page reads it as it is.
  - *The board on the phone has no button for it.* There a movement can be marked afterwards. Chris was asked about the watch alone.
- **Not covered:** the volume and muscle figures of `wdl result`
  still count the workout as it is written, as they do for one that was stopped halfway (known-debts.md). The check says so.

### DEC-096 The logo's E is the watch's three bars: done, now and ahead
*Status: active. Chris, 2027-01-02: "the splash page needs WEX more prominently displayed", and a logo, "or at least a temporary one". Chris picked the drawing and the colors out of three rounds. How the pages take it is ours.*

- **WEX, with an E of three stacked bars:** green for done, blue for now, gray for ahead, the watch's own colors from
  `BoardView.mc` (DEC-068). The phone's board still has white and yellow, so the logo matches the watch and not the board.
- **The small one is a W over the same three bars,** `apps/home/img/icon.svg`, in the browser tab of every page. Until now only the front page had an icon.
- **On the front page it stands above the headline,** with "Workout EXchange" under it, since the letters alone don't say what WEX is
  short for. The line starts under the middle of the W and ends with the X: Chris found it flush left on the first draw, and asked for it further in. It left the header there, or the name would be on the first screen twice. *Rejected: larger, in the header only.*
- **One file, `apps/shared/logo.svg`,** taken with `<use>`, so that the letters get the color of the page's text in both themes. On a light page
  the last bar is the light gray `--logo-ahead`, because a dark one looks as done as the first.
- **Rejected by Chris:** a yellow stroke through the W ("just does not work"). Also drawn: one yellow bar in the E, bars under the word, marker
  letters, Workout over EXchange, a W that is the E turned, and a W on a yellow tile.
- **Away from WEX Inc.,** the payments company: red, small round letters, an arrow in its x. So no red, no lower case and no arrow.
- *Not covered:* the watch app's icon, Garmin's store and Google's sign-in page, which are Chris's to change, the word WDL in the builder's
  header, and the picture that a link to the site shows (`card.jpg`), which has no name on it.

### DEC-094 The rest between sets: on the line, once for all of them, or given before the start
*Status: active. Chris, 2027-01-02: "if we're going to say that we're supporting strength training, then being able to properly and efficiently express a strength training session is important." The spelling is a pick of the session that Chris has been shown.*

- **`rest 2min between sets`**, [spec §6.1](../../../spec/spec.md), WDL 0.11, for the workout or for a block. Chris: it "would cover breaks between sets only".
  `rests: 2min` reads as well, in the image of `loads:`. *Why it isn't what `fmt` writes:* beside `rest 2min`, which is one rest, a single `s` is easy to miss on a board. `rest: 2min` is an error for the same reason.
- **Both ways to train.** All the sets of one exercise and then the next, each on one line with no block around it. And supersets, "the way I actually do things a lot of times": the rest comes after each
  round but the last, and not between the exercises. `superset x3:` says the rounds, which `superset:` couldn't. With `3x10` on each of its lines a `superset:` is three rounds too. It was all the sets of one and then all of the next, which is no superset.
- **Which rounds are sets.** `5 sets:` always. `5 rounds:` only when everything in it is counted in reps and nothing is for time, because Chris writes lifting as `5 Rounds:` and a run in a round mostly means conditioning.
  `check` says which rounds were passed over, and the board shows that. *Rejected: only the word `sets`*, which would have left out the workout Chris was running. Not taken by: work for time or on a clock, teams, any order, builds, complexes, warm-ups and cool-downs.
- **A rest on the line of a step with no sets comes after that step,** in rounds and outside them. This reverses the third bullet of DEC-042. Chris ran `5 Rounds:` with `- 10 Back Squats @ 50lbs, rest 3min` and had no rest. `check` had said so, and nobody runs `check` from the board.
  With a rest line right under it too, there is one rest, the one on its own line.
- **Open rests are asked for before the start,** in the form that asks for the weights, one for all or one for each exercise. Once begun they stay as they were, since the marks of a session are places in its list of steps. They are `rests:` in the record.
  The form opens by itself only where the workout leaves a rest open. Sets that say nothing of a rest can be given one there too, and nobody is asked. `90` typed is 90 seconds and `2` is two minutes.
- **A range is one rest with two ends.** The clock runs to the longer and the person can go on sooner. *Rejected: a second clock, or a mark at the shorter end.* Chris wants the workout itself "very, very simple and minimal".
- **The line stays in the tree as written,** as `loads:` does. `withRests` in `packages/core/src/rests.ts` puts the rests where they are taken, and `compile()` calls it, so the board, the totals, the exports and the watch see ordinary rests.
- **Two flaws went with it.** In the last round every rest was left out, also one in the middle of it; now only the last thing of the round is. And a rep scheme rested after its last tier.
- **On the board a rest that is said on an exercise's line has a row of its own,** indented under it, and the marker is on it during the rest (`apps/display/rows.js`). Chris, the same day, "more inclined to move the rest to the line below it and indent it", over two shades of one line.
  The text stays one line. A rest said once for all sets gets its row too. Under a superset it stands level with the exercises, since it is the round's.
- **The board says when part of a workout isn't acted on:** the findings in `NOT_ACTED_ON` (`validate.ts`), where errors already stood. None of the 190 workouts of the corpus has one. Words that are only kept aren't among them, since they are on the board as written.
- **Not covered:** see queue item ST1.

*Settled in the review of #105, the same day.* Where sets stand inside other rounds, the inner ones are
the sets and the outer rounds take no shared rest (`2 rounds:` over a run and a `superset x3:`). In a
Tabata a rest on a movement's line is the break after that movement's rounds, as a `rest` line there is,
and never the ten seconds. And whether a line is the shared rest is for the grammar to say
(`saysRests` asks `tryRests`): a pattern over the words also took `- 3x10 Curl, rest 60s between sets`,
and moved the curls out of their block without a word.

### DEC-093 Sets, reps and weight in one go, and a weight is known by its unit
*Status: active. Chris, 2027-01-02, asked to write "5 sets of 5 reps at 25 pounds" as one thing. WDL 0.11.*

- **`5x5x225lb Back Squat`**, before the name or after it, with a percentage, bodyweight or a pair as well. It makes the tree that `5x5 Back Squat @ 225lb` makes, and `fmt` writes the `@`.
- **The third number is pounds where it has no unit** (DEC-022), and no weight where it has another one: `3x5x100m`.
- **Sets come first, always.** Some logs have the weight first, `225x5x5`. Telling the two apart by size would read `50x5x5` one way and `45x5x5` another, so it is 225 sets and `check` warns. The board shows that too.
- **A weight with its unit needs no `@` beside a movement,** which closes an entry of [known-debts.md](known-debts.md). `lb` and `kg` measure nothing else a step can have. *Not* heights, since `24in` can be how far, and not a pair with no count before it, since the `2` may be the count.

### DEC-091 The browse page opens on one org, and the org and the type are one pill each

*Status: active. Built 2027-01-02. Chris that day, on the filters of DEC-087 behind a button: not "easily discoverable", newcomers get "blasted with a bunch of not necessarily interesting to
useful workouts", and "I think it will be a bad experience for someone new".*

- **One row: *Org* and *Type*, each a blue pill with the chosen one, and the number of the others tucked behind it.** A press opens the whole list under the row. Chris's
  words: "the active one, so be a blue pill", with "a couple of pills stacked behind it", because more orgs or types would "push the workouts that are shown further down".
  *Tried first and dropped:* every org and every type in view, as two rows of links. On a phone they wrapped to four lines, and the first workout was below the fold.
- **Any number of orgs and of types can be checked, and none checked is all of them.** Chris, later that day: "those should be toggleable so that, again, if all get unchecked, it winds up flipping
  to all", to "be able to search CrossFit and High Rocks at the same time". *Until then* choosing one replaced the other and closed the list; now the list stays open, and every one checked is *All* too.
  The pill counts several, "2 orgs", and names two only on a wide screen. *Tried first:* both names on a phone. *Type* then went to a second line, and the list moved under the finger with the press. Several orgs are one list, the best known of each first. A press replaces the address, as the movements do, so Back leaves
  the page and doesn't undo four checks one by one. Somebody who opens the page and wants only HYROX checks it and unchecks CrossFit: two presses, where it was one.
- **It opens on CrossFit, and on every type.** `START` in `apps/shared/browse-model.js` is the setting Chris asked for. It is a constant because a change is rare and a publish is quick; in the database it
  would be one more request before the page can draw, and a form to keep. An address that names an org or a type goes by what it names, and `?lib=all` and `?format=all` ask for all of them.
- **A search looks in every org until one is chosen.** Whoever types `sled` on a page that opened on CrossFit didn't ask for CrossFit's. The pill says *All* then.
- **The best known come first** (Chris, the same day: "Best known first"). `first` in `apps/shared/libraries.js` names them, in order, and the rest follow by title. Title from A to Z is in the sort
  menu, at `?sort=title`. *Inferred:* the order of CrossFit's thirteen is a session's pick and not a count of anything. HYROX's is the race and then its stations as the race has them.
- **All orgs show four workouts from each, under its name,** and one list as soon as somebody searches, asks for a movement or picks another order.
- **Choosing an org keeps the search, the movements and the type,** and the page says so where nothing matches, with a button to the other orgs.
  *Found in two reviews:* at first all of them were dropped, so somebody leaving out running was shown runs again. Then only a type that the org has none of was, which lost *Strength* to whoever
  unchecked CrossFit on the way to another org. Now nothing is, and a second press always undoes the first.
- **"Org" on the page, `lib` in the address.** Links from before still work, except that one which names no org now shows CrossFit's.
- **Breakfast Club has no `first`,** because this repo names none of its workouts (DEC-047).

### DEC-087 What a workout is filtered by is worked out once, and stored beside its text

*Status: active. Built 2027-01-02 as stage 2 of [the browse plan](../../browse_page_plan.md), which Chris approved 2026-12-26. That day also: no guessed times.*

- **`describe()` in `packages/core/src/describe.ts` is the only place** a format or a movement is worked out. The builder's save, `make workouts:load`
  and `make workouts:describe` all store what it says, so the browse page filters without the core.
- **One JSON column, `facts`, in place of the plan's six.** `{ v, of, format, moves }`. The next fact then needs no database step: raise `FACTS_VERSION` and run
  `make workouts:describe`. PocketBase filters inside it (`facts.format="amrap"`), so the plan's way past 500 workouts stays open. *The cost:* no index on the format, which a
  few thousand rows don't need.
- **The facts carry a mark of the text they are of** (`of`, in `apps/shared/facts.js`), and count as none once the text is another. A page left open since before this, PocketBase's
  own admin page and an old checkout's load all change a text without its facts. *Rejected:* a hook that empties them, which would have to guess whether facts that came along unchanged are right.
- **The formats, the first that fits:** an AMRAP among the parts; a time score anywhere; an AMRAP inside something; work on a clock, if it is more than one piece; attempts or a build; else
  *Not timed*, where no clock, cap or score is written, or `other`, which is never said on a card (a cap with no `for time`, a score of reps). Of Breakfast Club's files nearly half are *Not timed*, so "Other" would have said nothing. **No duration is stored**, and none is guessed.
- **A movement is every movement with its words in the name, next to each other.** Burpee is also the weighted burpee and the burpee broad jump, Push-Up is also the
  handstand one. Somebody who leaves out burpees doesn't want those either, and the library names some 140 movements, many of them once. **Row is the exception:** it is the machine, and a
  ring row isn't one (`ONLY_ITSELF` in `browse-model.js`).
- **What a key alone changes in a movement list waits for Enter, or for leaving it.** With the list closed, Windows and Linux report each arrow key and letter as a
  choice, and every one became a filter (found in the review).
- **An active rest counts:** `rest 400m Run` is running (found in the review, which filtered a workout as without Run that had it). Only what the registry knows, so `rest 1min between rounds` adds nothing.
- **Leaving one out keeps what can be done without it.** `Run or Row` passes "without Run", and not "without Run, without Row". `moves` holds each line's movements together for that.
- **A workout with no facts is in no answer about formats or movements.** The plan had it count as `other`, but then "without Run" would show one with running in it. The filters
  hide until more than half have facts, so the apps and the database step can go in either order, and one save in between doesn't bring them out.
- **`make workouts:describe` writes library rows only.** A write makes a row the last one edited, and people's own lists are in that order (2026-12-31). Stage 4 needs another way for other people's.
- **Not covered:** a division that swaps a movement is filtered by the workout as written. ~~Lifting by sets with no attempts or build is *Not timed*~~ (it is *Strength* since DEC-089). The clock and the small body map on a card, also in the plan's stage 2, aren't built.

### DEC-089 The WEX library holds strength and endurance workouts, and lifting is found under Strength

*Status: active. Built 2027-01-02, the first part of stage 3 of [the browse plan](../../browse_page_plan.md). Chris saw the list of 42 that day and said "Use all 42".*

- **A fifth library account, `wex`** (`org0wex00000001`, `1799150000_add_wex_org.js`), with its workouts in `examples/workouts/wex/`. It is for workouts that are nobody's brand.
- **The 42 come from `examples/corpus`, and aren't copies of those files.** The corpus is there to test the syntax, so what was odd as training was changed on the way: of nine squat workouts three became
  a power clean, a deadlift and a press; fixed weights became a percentage or none, since the board asks for the weight; the wave loading rests after each set; the drop set is done three times; the ruck march
  is walked; the mile is for time. The review added five more: one bar in the barbell complex, rests in the swim pyramid, a hill in the hill repeats, all-out sprints
  with a warm-up on the bike, and no fixed reps in the middle of the drop set. The corpus files stay as they were.
- **Named programs were left out:** 5/3/1, Starting Strength, Texas Method, GZCLP, Smolov, Simple & Sinister and Armor Building Complex. *Yasso 800s* is in as `10x800m Run`. The corpus doesn't say where
  its files came from.
- **A format follows from what the text says of the load or the sets** (`isStrength` in `describe.ts`, `FACTS_VERSION` 2): attempts, a build, reps at a percentage of a max or building up, or sets of reps, also as `5x5`. A run or a row at a percentage counts no reps, so it isn't. It comes
  before intervals, so heavy doubles every 90 seconds are *Strength*. An AMRAP or a time score still comes first. `rounds` of reps say nothing of the kind and stay *Not timed*.
- **The same distance again and again with a rest of a stated length between is *Intervals*** (`8 rounds: 400m Run, rest 90s`), though no clock ends the work. Before, it was *Not timed*.
- **No workout of the other four libraries changed its format** by this, going by their files. So what is stored beside those stays right, and only its version is behind until `make workouts:describe` runs.
- **Titles are typed the way people search:** `5x5 Back Squat` and not `5 × 5`, which the browse page's search doesn't find by `5x5` (found in the review).
- **Not covered:** the weights dialog holds one weight a movement for each round, so the three weights of a wave or a drop set can't all be written down.

### DEC-090 A weight for each implement is said once, on a line of its own

*Status: active. Chris, 2027-01-02, asked to choose between this and the same words in the header: "Their own line". And: "It also should be able to support the form of the split for women versus men, which is a syntax supported on movement lines."*

- **`loads: KB 50lb, DB 30lb, box 24in`**, [spec §7.2](../../../spec/spec.md), WDL 0.8. *Rejected: `5 rounds for time, KB @ 50lb, DB @ 30lb:`*. A workout with three
  parts has three headers, or none, and a header's `@` already means every step under it.
- **The line stays in the tree as it is written,** and `fmt` writes it back. `withLoads` in `packages/core/src/loads.ts` puts the sizes on the
  steps, and `compile()` calls it first, so the cues, the totals, the exports, the form for weights and the watch see ordinary steps and
  know nothing of it. *Rejected:* the parser putting them there, which would lose the line at the first format.
- **By the name first, then by the movement list.** The name is what the author said, and needs no registry. The list knows that a goblet squat is done with a
  kettlebell. Tried on the 233 workouts we have with made-up weights before it was built, and no step got one that it shouldn't.
- **Where two fit, or the movement is often done with nothing, no weight is given** and `check` asks. A wrong weight on a board looks like the coach's
  word. A missing one shows. Of a name that fits two entries the longer match wins, so a movement can have an entry of its own.
- **`check` lists in one note what went by the movement list,** because that is the part the author can't see in the text. Elsewhere the list changes with the
  registry, so the same file may read otherwise once a movement gains an implement.
- **A step-up takes the `box`,** whatever it is done with (2027-01-02): `DB 50lb, box 24in` over `DB Step-Ups` gave the weight and said that no step takes the box.
  What a movement is done with isn't the language (DEC-071), so this has no version, as `3 attempts` had none.
- **Which one holds:** the step's own, then the nearest block. In one block the implement beats the header's `@`, which is said of everything. Weight and height are
  asked separately, so `9 Wall Ball @ 20lb` still takes a height.
- **Work that says how heavy it is in any other way takes none,** nor does a block whose weight the athlete is there to find. So a strength part and a metcon
  can share the page. *Corrected in review:* only a weight in figures counted as a step's own, and `build to a heavy single` over `Back Squat` read `Back Squat @ 95lb`.
  `check` notes it where that is said in words, because `@ easy` may not be about the weight, and where an entry is left to nobody it says so and why.
  *Corrected the same day, by Chris on a phone:* `3 attempts` counted as finding the weight too, so `loads: BB 225lb` over the CrossFit Total gave no step a weight. The
  check said "no step takes `BB 225lb`" and not why, and the board's form offered nothing. Attempts take it now: they are as often singles at a weight that is set.
- **The browse page and the board fetch the long movement list for a workout with this line,** some 250 kB on the wire. The short one often leaves out what a movement is done with. *Found in
  review:* a workout sent to the watch from its page had no list at all, and lost the weights that go by it.
- **A flat file's line is the workout's, wherever it stands,** as `score:` is. So a block that has nothing else indented under it takes in what follows as if the line weren't there
  (`aside` in `lines.ts`). Found by trying the line at every place of some 1,700 workouts: it cut a header off from its steps.
- **An entry without a size is an error and not a movement,** and work is never read as an entry. Where the next line looks like one (`loads: KB 50lb,` and `DB 30lb`), it is work and `check` asks.
  *Tried in review and taken out:* reading such lines as entries. What is an entry and what is a step there is a guess, and every edit in the builder broke the line. Before, `loads:` with lines under it was a part of the workout called *loads*.
- **In the builder** the line is a row like any other, and Add offers it for what is typed (`KB 50lb`) where every entry is an implement with a size.
- **A weight is made into the women's and the men's with a button,** on this line and on a step, and back into one (`splitWeight` and `joinWeight` in `line-numbers.ts`).
  Chris, 2027-01-02, had to go to the text for it: "Should be a way to be able to split." Both begin as the weight that was there, and a number has *Women* or *Men* beside it.
  *Rejected:* a guess at the lighter one. Each rewrite is read back and has to say the same but for that one weight, so where a split can't say it (`2x30lb`, `75%`, a height) there is no button.
- **The form for weights says both weights of a split** until women or men is picked. It was empty, which looked as if the weight wasn't read.
- **Not covered:** a height for women and another for men, which a step can't say either (a `variants:` table can). `medium` isn't a word for a weight, `moderate` is. Where a
  barbell and dumbbells are both listed, `Clean and Press` takes the barbell, as the movement list has it, and the note says so. The line can't be made from weights that are on the steps already.

### DEC-092 A rest with a dash is the same rest as without one

*Status: active. Chris, 2027-01-02, with `- rest 3min` under `- 10 Back Squats @ 50lbs` on the board: "it then moved to the 3-minute countdown for rest, but didn't just start. It waited for me to click space again", "There's no need for an explicit beginning of a rest." And: "Tidy" should make it "the normative `rest 3min`".*

- **`- rest 3min`, `3min rest` and `- 3min rest` are `rest 3min`,** [spec §6](../../../spec/spec.md), WDL 0.10. `restOf` in `packages/core/src/headers.ts` says which lines those are,
  and the parser, the headers without a colon and the tests all ask it. `fmt`, and so *Tidy up*, writes the one spelling.
- **The fault was in the reading, not in the board.** A dash made a movement called "rest" with a time, and a timed movement waits for its press (DEC-063). It also came once more after the
  last round, where a rest doesn't, and `fmt` settled it as `- 3min rest`. `check` only said that no movement is called that. *Rejected:* teaching the board that a movement
  called "rest" is one. The total, the estimate, the exports and the watch would each have needed the same.
- **No reason was found for keeping the two apart.** The spec said "a line beginning with `- ` is a step", and the dash was already decoration on a block. None of the corpus or library files has such a
  rest, and none of their readings moved.
- **A line that begins with the word is a rest even where its bound can't be read** (`- rest 2-3min`), and it is an error, as it was without the dash. What stands behind a rest it can read (`, easy`, `(walk)`, `@ easy`, `x3`, `each`)
  is an error too, but the rest keeps its time. Before, `rest 3min, easy` was a rest with no end, and `rest 3min (walk)` recovery by a movement called `(walk)`. *The second was found in the review.* Lines indented under a rest were dropped without a word, and are held and reported now, as under a step (DEC-038).
- **Left as steps:** `400m rest` and `50m rest`, which are distances, `90 rest`, whose unit is anybody's guess, `2-3 min rest`, `max rest`, `2min active rest` and `2min rest between rounds`.
  Nothing reads those as rests yet, and they still wait for a press. So does a rest among the alternatives of a `choice:`, or as the body of an `every 2min:` overlay.
- **Space during a rest still pauses it,** and the right arrow skips it. But the second half of a double press no longer does (`doubled` in `apps/display/session.js`): it left the rest it had just brought up standing at
  3:00, which looks like the same fault. Next on a phone is still two moves for two taps, because Back undoes those.
- **On the watch** nothing had to change: it plays what WEX worked out when the workout was sent, so one sent before this has to be sent again.
- **Older sessions are still read.** A record that says `3:00 rest in 1:40` is a rest of three minutes in `resultData`. A session kept on the device whose text has lost its last rest
  comes back without that mark, where it couldn't come back at all. Both found in the review. *Not covered:* with two such blocks the marks after the first stand one step
  off, for a session begun before this and picked up after it within two hours.
- Seen in Chromium and in WebKit, with the focus on Start and off it. Not in Firefox.

### DEC-050 One record of a session: the times are in the `.wdlr`, and JSON is printed from it
*Status: active. Chris, 2026-12-27: "capture all of the metrics or all the stats, like time taken for every movement as it cycles through each round, time for every round, and total time", saved "to like a JSON file or something, or to their account", with "the weight or the scale of the equipment used, along with [...] the date and time".*

- **The `.wdlr` is the record, and it gained what it lacked** (`times:`, `paused:`, a weight for
  each round). The JSON is `resultData()` over it, written each time and never read back.
  *Rejected: a JSON format of its own beside the `.wdlr`.* Two accounts of one session disagree
  the first time either is corrected, and correcting it is what the panel is for.
- **Times are gaps between marks, and sums are not stored.** Every move of the cursor is a mark
  on the workout's clock. A round's time and the total are worked out wherever they are shown,
  and on a heading they are comments. Each mark is read once, in the
  seconds that had passed, so they add up and the total is the one the board showed.
- **Back removes a mark** instead of adding one. The alternative, summing every visit to a
  cue, turned a mis-tap into a movement of one second and a round that had closed twice.
  *Since 2026-12-28, after Chris asked that Back "does the right thing as far as aggregates and
  time of the movement":*
  - Next within three seconds of Back puts the old mark back, because Back was the slip. It does
    not where the old mark ended a movement sooner than anyone could have done it, because then
    that mark was the slip.
  - Every clock is read off the marks, a section's included, so Back over a section's start or
    end leaves none of them with seconds that are not theirs.
  - A timed step gone back to carries on with what it had left, and starts again only if it had
    nothing left.
  - Back out of a finish that was pressed carries on as if it had not been, the time since
    included, for a minute. After that the finish is held and the clock waits for Resume,
    because the session is being corrected and not continued.
- **A time nobody observed is not written.** Movements pressed through at once share one time
  (`together`), and where that runs over the end of a round, neither round has a time. In the
  JSON their `seconds` is `null`. *Rejected: splitting the time by reps*, which is a guess that
  looks measured. *Also rejected: writing the 0:01s*, which is what the first draft would have
  done. The test for "too short" is one second, or a pace nobody could hold; for a rest or a
  timed step it is two seconds. *It was two for everything until 2026-12-28. One rep can be
  done in a second and a half, and Chris pointed out that a tap too many is not final: "There's
  always the back button, so a double tap is not irreversible."*
  *Since 2026-12-29 the page says why a time is missing.* Chris tried the watch app by
  pressing through Fran in 20 seconds and took it for a fault. "Skipped" was explained, but only as
  the board being moved "straight past", and in the last line. Where most movements have no time of
  their own, the explanation now comes first. The rule stays (`least` in `session.js`). *Rejected: the reason
  as a comment in the `.wdlr`,* because writing a record differently is a new version of the language.
- **The prescribed weight is offered, not filled in.** It stands in the empty field, and one
  press takes it. An absent field is not a claim (`results.md`), so a session where nobody
  touched the weights says nothing about them.
- **The board asks for the weights when a workout is opened** (Chris, 2026-12-29: "Whenever a new
  dashboard is started, if there are any [weights] that could be recorded, it should show up. So as
  a prompt and a reminder to enter them."). It is the same panel, opened by itself before Start:
  - Once for a session. Skipping it, or pressing Start, is an answer. Another workout, or *Start
    over*, is a new session and asks again. Another division redraws it and doesn't ask again.
  - Never for a session that was picked up again, in the result, or where no movement has a
    weight or a size to put down (`tally().all`, which counts `sized` rows).
  - It never stands in the way of Start: on a computer Start and space work with it open, and on a
    phone one button at the bottom closes it. *Rejected: a dialog over the board*, because the
    weights are for the record and the workout doesn't need them.
  - The movement list comes in two parts, and the second can show that a movement has a weight,
    so the question may come up a moment after the board does.
- **Whether a movement takes a weight is read from its name as well as its record** (`sizesOf`, since
  2027-01-01; Chris: "The weighted lunges aren't being picked up as something that needs to have a weight
  entered for them"). Half of the registry has no equipment listed, and a workout can name a movement
  that isn't in it. So, the surest first: the record's `load`; an implement, in the equipment or the name;
  a name that says *weighted*; a name that is a lift (`clean`, `press`, `curl`), unless the name, or equipment
  such as a band or rings, says it is done another way. The name is read through the registry's own
  shorthand, so `DB`, `Medball` and `Med Ball` are what they stand for. 522 of 3,152 titles began to ask,
  366 of them called *Weighted*, and 18 stopped: cardio machines, and names with *body-weight* in them.
  - A name that is done both ways (`Lunge`, `Calf Raise`, `Hip Raise`) doesn't ask, and any movement can
    still be given a weight in the panel.
  - *Corrected 2027-01-02, by Chris:* an implement listed beside `bodyweight` is one the movement can have, and not one it has.
    `60 Step-Ups` asked for a weight in lb and then a height, and the 24 for the box went in as 24lb. "Unless it's a weighted box
    step-up, it should just be asking about height. A weighted box step-up should be asking for both." So such a movement asks for a
    weight only where the name, the line, `loads:` or what is worn says that it has one (Chad: `wearing 45lb Pack`, `worn` on a cue). Of the 1,784 that asked, two change, `Step-up` and
    `Russian Twist`: no other record lists both. *Not taken:* `none (bodyweight exercise)` as the same word. One source gives it to
    lifts, and `Box Squat` and `Good Morning` are asked about as before.
  - Every step-up has a height, `DB Step-Up` and `Weighted Step-Up` too, whose records list no box.
  - The panel has a field for whatever is recorded, so a weight that was saved on a plain step-up stays. *Add a weight to…* also lists
    a movement that is there with only its height. Beside a height, the weight says that it is one,
    and where there are only heights the panel asks "What heights will you use?".
  - Where nothing says what is lifted, one or a pair can be given.
  - *Rejected: writing `load` into the records.* It is a claim for each of 500 records, needs a load of the
    database, and does nothing for a name the registry doesn't know.
  - *Rejected: asking about everything that isn't known to be bodyweight.* Most of what is unknown is
    a stretch, a plank or a jump.
- **A list of weights goes by time round**, `Back Squat @ 60kg, 80kg`, not by line or by round
  number. It reads as people write it, needs no `times:` beside it, and the last value holds,
  so a workout with twenty rounds and one drop is two or three values.
- **The board stopped writing `splits:`.** `times:` says it. The field stays for records kept by
  hand, and `wdl result` notes a record that has both.
- **Not covered:** reps done in a movement that was cut off are still typed into the score, and a
  block done in any order is timed in the order it is written.

### DEC-037 A per-round change with a unit: the unit picks the field that changes
*Status: active. Settled 2026-12-01, closing G2 (`f06bde1`).*

- **Notation (candidate 1 of the report).** `±N` followed by a unit: `+10lb`,
  `+2.5kg` (load); `+100m`, `-50ft` (distance); `+10s`, `-1min` (time). No unit
  is still reps. It is the spec's own §8.1 example, collides with nothing, and
  reads on a board. Candidates 2 (`135/145/155lb`, collides with the rx split's
  `/`) and 3 (`@ 135..175lb` header, no step size) were not taken.
- **The unit picks the field; no `@ +10lb` marker.** Answers the report's first
  question: the unit is already unambiguous (lb/kg, distance units, duration
  units never overlap, and `m` vs `min` is the order the quantity layer already
  uses), so a second marker would only be more to type.
- **Inherited header target.** Answers the second: a load change acts on the
  merged targets, the step's own first, else the header's, so
  `5 sets @ 135lb:` over `- 5 Back Squat, +10lb each round` climbs from 135. A
  step's own load wins, as everywhere (`mergeTargets`).
- **Percent is not read** (the third question). `+5% each round` stays held
  text. Percent of the starting load, of the 1RM it names, or percentage points
  on a `75% 1RM` are three readings, and the one real case behind this task is
  absolute loads. **A real fork, decided conservatively in the absence of Chris;
  reopen it with a case.** Not in `deliberately-not-done.md`: it is deferred,
  not declined.
- **Stored as written, lossless.** `perRound` is `{ delta, unit }` with `unit`
  `reps | lb | kg | m | km | mi | ft | yd | s | min | h`; only the spelling is
  normalised (`lbs`/`#` -> `lb`, `seconds` -> `s`). `+90s` stays `+90s`, never
  `+1.5min`, so `fmt` is idempotent and loses nothing (W1's lesson). `pood` is
  left out of the load units because `Load.unit` cannot hold it.
- **Mixed units convert into the base's.** `@ 100lb, +10kg each round` adds
  22.05lb (2dp). A paired `2x24kg` changes per implement. Resolved by one
  `applyPerRound` in `units.ts`, used by the timeline and `validate`.
- **Unresolved means unchanged and said so.** Where the round is not known (an
  AMRAP) the rule stays on the step and in its label and volume counts it open,
  as for reps (DEC-031's exactness rule applies unchanged). Where the step has
  nothing of that kind to change (no load, a percent or `heavy` load, a distance
  change on a reps step) it is a new warning, `per-round-no-base`: the rule is
  *read* and then does nothing, which is worse than unrecognized text. An
  unresolved rx split counts as a base; the change is held until the division
  is chosen (`variants.resolve` runs on the AST before the timeline, so it
  resolves then).
- **The checks cover every kind.** `per-round-below-one` is an error when a
  count, load, distance or time reaches zero or below by the last round;
  `per-round-unbounded-descent` names the round after which it runs out, in the
  base's own unit.
- **Downstream needed nothing.** Volume, `tonnage()` (G1), the cue label, the
  board and goals' `measure: load` read the resolved steps, so a ramp now counts
  at each round's load. Tests: `per-round-units.test.ts`.
- **Result side unchanged.** A load dropped mid-workout is still a quoted
  comment (Chris, 2026-11-21).

*Confirmed by Chris, 2026-12-04:* leave percent unread; it is not a notation they
use or have seen.

### DEC-049 A run on a step, `8..1 Burpee`, is ±1 each round with a stated end
*Status: active. Chris, 2026-12-27, asking for `X..1 movement` and `1..X movement` beside `X movement, -1 each round` and `1 movement, +1 each round`. The X is a placeholder for a number (told to Chris), not a variable. DEC-048 is taken by pull request 10. Kept here beside DEC-037, which it extends.*

- **What it replaces.** On 2026-10-28 a run on a step was held and reported, with
  "read it as a per-round scheme" left undecided. This decides it, for a plain run only.
- **One mechanism, not a second one.** `8..1` parses to the count `8` and
  `perRound: { delta: -1, unit: 'reps', to: 1 }`. Everything that resolves a change
  already read `delta`, so volume, cues, goals and exports needed nothing. A new kind of
  quantity was the alternative, and every `switch` on a quantity would have had to learn it.
- **`to` does two jobs:** `fmt` writes the run back, so neither spelling turns into the
  other (spec §8.1 already promised that for `8..1:` and `-1 each round`), and `validate`
  knows how many rounds the run has a count for.
- **A wrong length is an error, `rep-run-length`.** `-1 each round` in too few rounds is
  fine because it never says where it stops. A run does, so `10..1` in eight rounds
  contradicts its header, and picking one silently is the misreading to avoid. Each round
  still takes the count the run states for it. Past the end the step is `open`, not nought
  and not a guess, so a total says it is a floor.
- **Unknown rounds are a warning, `rep-run-no-rounds`,** in an AMRAP, `until failure`, a
  partial window (DEC-031's rule), an overlay, or a block with no rounds. The run stays as
  written in the label. Same severity as a descent with no round limit.
- **One change per step.** A `±N each round` beside a run is held and reported
  (`rep-run-and-change`), whatever its unit. Overwriting is what two plain changes do today,
  silently (known-debts).
- **Beside a set count it is held.** `3x8..1` is three sets of each round's count, or one
  count a set. Both are written; the warning gives the spelling for each.
- **`..` only.** `8-12` is a rep range and stays one. Loose input reads (`8 .. 1`,
  `8..1 reps`, `Burpee 8..1`), and `fmt` writes `8..1 Burpees`.
- **An alternative may have its own run** (`8..1 Burpee or 4..11 Air Squat`), because it is
  that alternative's count. `StepOption.perRound` is set for runs only.
- **An uneven scheme on a step is not built.** `21-15-9 Thruster` steps by six, so
  `21 Thruster, -6 each round` already says it and the warning offers that. `21-12-9` would
  need the list itself on the step: a third form of `perRound` that indexes by round, the
  same length check, and `fmt` and labels to match. `heldScheme` already matches the text,
  and three tiers or more never collide with a range. It waits for Chris to ask.
- **Not read either:** a run with a unit (`8..1 cal`), and one that turns (`1..5..1`).
- Tests: `rep-runs.test.ts` writes 12 headers × 12 step shapes × 4 runs both ways and
  requires equal timelines and equal diagnostics, then compares every export and total.

### DEC-053 In `A or B`, what follows the last alternative is said of all of them
*Status: active. Built 2026-12-28 on Chris's yes to fixing the dropped text; the rule is the session's reading, stated in the spec under "Pick one of". Confirmed by Chris 2026-12-29: one weight at the end applies to both, and the only way to give one a different weight is to write it.*

- **What was wrong.** An alternative kept a movement and an amount. Everything else it said
  was parsed and thrown away, so `8 Pull-Up or Ring Row, unscored` was scored, `check` said
  ok, and one `fmt` deleted the word. Reported for four modifiers; it was all of them, plus
  a part on an *earlier* alternative (`10 Curl (each arm) or 10 Row` was a movement called
  `Curl (each arm)`), the sets and side of `5x5 A or B` after a second `fmt`, and every line
  of a `choice:` block.
- **Two rules.** An alternative with no amount takes the first one's whole amount. What
  trails the last is about all of them, unless an earlier one says that same thing itself.
  "The same thing" is one question with one answer: a division's loads and a plain load
  both answer *how heavy*.
- **Why the end of the line belongs to everyone.** `fmt` already wrote the first
  alternative's parts there, so canonical text already meant it. And it is how a board
  reads: `Pull-ups or ring rows, unbroken`.
- **What is shared is not stored.** `StepOption.parts` is there only when an alternative
  differs from the step, and `factor()` in `options.ts` finds what they agree on. So a
  chosen division or a round's change can move one alternative and nothing has to be kept
  in step with it.
- **A side or a set count that is one alternative's own is written into its amount**
  (`or 12 (each leg) Lunges`, `or 3x10 Front Squats`), because after the movement it would
  read as everybody's.
- **A target does not end at every `or`.** `@ 95lb or 65lb` and `@ RPE 8 or less` are
  targets. A word list for `less`, `heavier` and the rest was not wanted, so the grammar asks
  what follows instead (`nextStep`), and `or-in-target` warns when a registered movement
  went into a load.
- **Rejected: reporting the text as unread.** It would have been true and useless: the
  author wrote something the language has a word for.
- **Not built:** a result that says which alternative was done. `volume`, muscles and
  tonnage still count the first, as the spec says.

### DEC-038 Lines indented under a step are held, written back, and reported as an error
*Status: active. Settled 2026-12-01 (originally landed as `0913e0a`, which a later force-reset of `main` dropped; re-applied on `claude/fmt-note-child`). The number is kept as first recorded, so DEC-031 to DEC-037 are absent here: they belong to other lost work.*

*Correction, 2026-12-04: DEC-031 to DEC-037 were recovered and applied beside this one, so the sentence above about their absence no longer holds.*

- **The defect.** `- Bike` over an indented `note: "easy"`: `parseNode` read the
  step line and never looked at `line.children`, so the whole subtree was dropped.
  `check` said `ok`; `fmt` deleted it. Text the language cannot read vanishing
  from the author's file. It was *any* indented line under a step (`garbage`, a
  nested `- 3 Squat`), not only `note:`.
- **No child note form exists.** Spec §11 puts a note after a comma, and a step
  is not a container. Defining `note:` as a child line is a language change with
  a second spelling for one thing, so it was **not** made; no human was
  reachable, so this is the conservative reading. If wanted, it is a later spec
  decision.
- **Fix: held and reported.** `Step.strayLines?: string[]` keeps each child line
  verbatim (indent relative to the step, own-line comments kept as `// …`),
  `fmt` writes them back one level under the step, and every one is a parse
  error ("indented under a step … put a note on the step line"). An error, not
  a note: the author's intent (a note the athlete sees) is lost to every
  consumer.
- **Inert.** Held lines reach no cue, export or analysis, like `Step.unknown`.
- **Not covered, left recorded.** `- Bike, note: "easy"` with no count is still
  read as a block header. Indented children under a `rest` line are not checked
  and may be dropped the same way (found here, not fixed).
- Tests: `errors.test.ts`, "fmt keeps … indented under a step and reports it"
  (fmt of the source equals the source). Spec §11.1.

*Confirmed by Chris, 2026-12-04:* no indentation-significant child lines for
notes; a stray line is not normal and stays an error. Where `fmt` puts comments
is queued as C1 (tasks/current.md).

### DEC-039 One `.wdl` file is one complete workout
*Status: active. Rule set by Chris, 2026-12-03; written down 2026-12-04 (G5).*

- **Rule.** Top-level steps and blocks are parts of one workout and run in the
  order written. No wrapper is needed; `sequence:` is written only to carry a
  modifier or a score on part of the file. Spec §2, §5.1.
- **Warm-up, lift and metcon in one file are still one workout.** Sections (§5.1)
  group them and change nothing else. This closes the question the queue entry
  left open.
- **Scores.** A top-level `score:` is the workout's; a part scored on its own
  carries `score:` on its block (§9). Nothing new in the language.

### DEC-040 A set count goes in front of any amount, and a unit is one word however it is attached
*Status: active. Settled 2026-12-26, from Chris's ask to start on the everyday syntax. Extends the 2026-09-03 confirmation that `NxM` before the movement is sets × reps.*

- **The defect was one shape, not a list.** `setsByReps` fused a set count to a
  bare integer, so `3x8-12`, `3x30s`, `4x500m`, `3 x 10` and `3 sets of 10` all
  fell into the movement name, most of them with no more than an
  unregistered-movement note. The grammar now has `setsLead` (how many times)
  and `amount` (how much), and the step line is one followed by the other.
  Nothing downstream changes: the tree is the one the trailing `x3` always made.
- **Units had four lists that had drifted**: tight, spaced, rest and header.
  `distWord` / `durWord` / `calWord` / `repWord` are the only lists now, and
  `unitGap` (nothing, spaces, or a hyphen) is the only statement of how one is
  attached. `durationQty` is the one duration for steps, headers, rests and caps,
  so `AMRAP 20 min:` reads. `looseDuration` is gone.
- **An amount ends at a token end, inside each alternative** (`amountEnd`). A PEG
  does not come back to an alternative that succeeded, so a check placed after
  the choice made `10 c&j` ten calories of `&j`.
- **Decisions already made stand.** `10x Curl` is ten reps; a trailing `x3` is
  three sets; a range in anything but reps is held, not read; canonical output
  still writes the trailing `x3` (which spelling is canonical is open in
  known-debts).
- **Cost, stated:** a movement whose name opens with a number needs a plain
  count. `10x 1 Leg Box Squat` was ten reps of it and is now ten sets of one.
  Measured over the 3,528 registry names with four different leads, two readings
  got worse (`10x 1 Leg Box Squat`, `10x 3008 Abdominal Crunch`) and six got
  better.
- **Checked against** 88 lines from 14 published plans outside the CrossFit and
  Hyrox canon, kept as `packages/core/test/everyday.test.ts`. No workout in the
  repo changed its tree, its diagnostics or its timeline.

### DEC-041 An amount after the movement is read, and written back in front of it
*Status: active. Chris's call, 2026-12-26 (offered with DEC-040; the other way was a warning naming the count-first line).*

- **Why read it.** Of the 88 everyday lines in `everyday.test.ts`, 41 put the
  amount last. A warning on every line of a pasted training log is a language that
  does not read training logs.
- **Why not keep it.** Two orders at rest is two languages. Input is forgiving and
  output is strict (spec §1 rule 2), so `fmt` writes `5 Back Squats x5`.
- **What bounds it.** It needs a set count or a unit, one amount per step, and a
  space in front. Over the 3,528 registry names no name lost its number to this.
- **A target gives way to a set count only.** `Bench Press @ 135lb 3x8` is a load
  and three sets of eight; `400m Run @ 95% 5k` is still a pace.
- **Not covered:** `Push-Up x 20` is twenty sets (Chris, 2026-09-03).

### DEC-072 One small button beside the title copies the link
*Status: built 2026-12-29. Chris: "a reusable component that uses the typical double overlapping square icon for copy to be used everywhere", "typically next to the title of the page or the object being viewed". The rest is ours.*

- **One component.** `copyLink(title)` in `apps/shared/copy-link.js`, with `copy-link.css`, puts the button
  beside a title, and `.to(address)` says what it copies. It replaced three "Copy link" buttons that each did
  it their own way. A new page with something to share uses this one.
- **The link is for whoever gets it, not a copy of the address bar.** An owner's session page copies the
  session's public page. The board and the builder give a saved workout by its record's id, which outlives a
  changed `@id` and a move from public to unlisted. *Since 2027-01-02 the builder gives the workout's own page
  and not the board (DEC-095).*
- **Where nobody else could open it there is no button,** rather than one that is off: a private session or
  workout, one that *may* be public (the answer was lost), your own list of sessions, the settings.
- **Where it is:** the browse list, with its search, libraries and order; a workout there; a person's page; everyone's
  public sessions of a workout; one public session; your own session while it is public; the builder, for a saved workout that isn't private;
  the board.
- **On the board, a workout that isn't saved has its text in the address,** so that link works for anyone. The
  same goes while a division is picked. After a reload the saved one is asked for first, so that a private
  one's text isn't offered. A session picked up from the device, or a pasted text, says nothing of where it is
  from, and has the button. A workout without a title has none.
- **The builder's was in the Save panel,** under Sharing. An organization's workout had it alone in that row,
  so for those the row is gone.
- **Pressed, it turns into a tick and says so under the title,** over what is there, so nothing moves. Where the
  browser refuses, the link is shown there instead, to copy by hand.
- **It is 44 px for a thumb, and doesn't make the title's line taller:** `--title-line` says how tall that is.

### DEC-095 Every saved workout has a page, and that is the link to give
*Status: built 2027-01-02. Chris, that day: "in general, the link that we'd want to share or grab is the workout details
page", and "the dashboard should have a clickable link to the workout itself if one wanted to see it or edit it". The
dashboard is the board. How it works is ours.*

- **What was missing.** Only a library's workout had a page. `apps/browse/?w=` of anybody else's said that it wasn't
  there, so the builder's button, the sessions and the people page gave the board in its place.
- **The page opens any workout that the server gives whoever asks** (`toEntry`, `fetchApart` in `browse.js`): a library's
  from the list, and any other by itself, by its ID or its record's id. So an unlisted one opens by its link, and a
  private one for its owner, signed in. It says whose it is, and *Private* or *Unlisted*. Nothing more is *listed* than
  before: browse still holds the libraries alone.
- **On that page the builder's button says *Edit*** to whoever Save would save over it for, and *Edit a copy* to everyone
  else. Your own has no Report button. A private one has no copy button (DEC-072).
- **The builder's copy button gives the page** (`pageUrl`). **The board's goes on giving the board** (`boardUrl`): Chris, "for
  the dashboard that makes sense". Links to the board that were given before still work.
- **The board has *Workout page ↗* beside the title,** for a saved workout. It opens a tab of its own, as the builder's
  links do, because the clock may be running. On a phone it is there before the start, with the title. A text that was
  pasted, or changed on the board, is no saved workout and has none.
- **The builder opens the board by `?w=`** where the workout is saved and has no changes, or the board couldn't know which
  one it has. With changes it is the text, as before. So the board of a private workout has no copy button any more when it
  is opened from there: until now that link had the whole text in it.
- **After a reload with a division** the address holds the text and the ID. The board takes it for the saved one only
  while the two texts are the same, for the reason in DEC-082.
- **A session's workout is a link to its page** everywhere (`workoutLink`).

### DEC-066 After a bare number, `fmt` writes a set count behind a comma
*Status: active. Built 2026-12-29 on Chris's yes to fixing the lost sets; the spelling is the session's.*

- **What was wrong.** `5x5 Back Squat @ RPE 8` formatted to `@ RPE 8 x5`, and since DEC-041 made
  a target give way to an amount, `8 x5` was eight sets of five. With a count in front the sets were
  held as unread text. With none, `3 sets of Back Squat @ RPE 8` quietly became eight sets of
  three. Until 2026-12-26 the line read right, so this puts a reading back.
- **It was never about RPE.** Any text that ends in a bare number does it: a target nobody listed
  (`@ damper 5`), and a movement's own name (`Bear Walk 2`, `Kettlebell Figure 8`).
- **So the writer looks at how the text ends, not at what it is.** Behind a comma the count can't
  join the number. A decimal, a range and a tempo go the same way, though most read either way:
  `RPE 7.5 x5` above `RPE 8, 5 sets` would look like two different things.
- **Rejected: sets first (`5x5 Back Squat`).** It is what a gym writes, but which spelling is
  canonical for *every* line is a question of its own, open in
  [known-debts](known-debts.md), and a bug fix is not where to answer it.
- **Rejected: `x5` in front of the target.** It does nothing for a name that ends in a number.
- **The reader has a list, and can afford one.** `numberedTarget` in the grammar gives RPE, RIR, zone,
  level and tempo their number, so typed lines and files formatted since 2026-12-26 read. Taking the
  number for *any* word would break `@ heavy 5 x5`. `fmt` doesn't depend on the list. What it wrote in
  those days after a name (`Bear Walk 2 x3`) or an unlisted word can't be told from an amount.
- **A listed word gives its number up when more than `x5` follows** (`countGoesOn`): `zone 2 x 20min`,
  `RPE 8 x 5 reps`. The first version didn't, and took `10x` for a tempo in `Run @ tempo 10x 400m`. The
  pull request's review found both. So a tempo's X is a capital.
- **`@tiebreak` is written before the commas** for the same reason: behind one it was part of the
  modifier's text, and `10 Rows, unbroken @tiebreak` was an unreadable line.
- **Why no test saw it.** The vocabulary asked whether a second `fmt` changes anything, and the first
  one did the damage. `set-counts.test.ts` compares what each form means before and after one `fmt`.
- **Checked against** the 323 workout files at hand, the outside library included: no tree and no canonical text
  changed.
- **For SV1:** the reading is what 0.1 had, so only the spelling is new. It is in the plan's 0.2 list.

### DEC-082 A workout's text can be changed wherever it is shown, and goes along as text
*Status: built 2026-12-31. Chris, that day, on the front page: "a second button, edit this workout. I think it's a
perfect opportunity to let them go right to running it or to editing it", and on the board: "There's no place for me to
edit the current text [...] both in a web, like a desktop, like a regular browser, as well as a mobile browser version".
How it works is ours.*

- **What was missing.** The board's *Edit in builder* (N3) was there for a saved workout alone, because a board made
  from text had "nothing saved to round-trip to". That is every board opened from the front page or from the builder.
- **On the board it is changed in place** (`apps/display/edit-text.js`): the text takes the screen, Done puts it on the
  board. *Rejected: the builder, as the only way.* It is a tab away on a computer and a page away on a phone, and what
  people change in front of a board is a number. The builder is one link under the text, for saving.
- **From the front page it is the builder,** since the box there takes typing already. What the builder adds is the
  blocks, the suggestions, the muscles and undo. No account is needed.
- **Nothing saved changes from the board.** A changed `?w=` workout becomes a board made from text, with its own
  address. Opened in the builder before Done it is still that workout with changes, and its owner's Save updates it.
  *After Done it is only text,* and Save makes a new one: an address that named the workout beside another text would
  let Save write one workout over another. The board also says which text it had, in `v`, and the builder makes
  a new one when the saved workout has another by now: a board can stand for hours with a text that isn't the
  newest. The review of the pull request found that Save wrote over the newer one.
- **The builder takes `#<source>` out of its address at once,** and counts it as unsaved. It was typed somewhere and
  saved nowhere, so a closed tab must not lose it (DEC-055), and a reload must not bring the old text back.
- **A session on the board is paused, and put away by Done,** to be brought back like any other. *Rejected: going on in
  the changed workout.* The times would belong to movements that aren't there any more. Weights set before the start
  do go along, where the movement and what it asks for are the same.
- **The editor is an entry in the browser's history.** Back closes it, after Done Back shows the workout as it was with
  its session, and a session on the changed one is put away in turn and offered. Two are kept, as before: the one on
  the board and the last one put away. A reset one doesn't come back by itself (`left` in `keep.js`).
  Changes that weren't used are one press away, and what is typed is kept for the tab.
- **On a phone, Run is in the builder's header** and opens the board in the same tab. It was in the menu behind three
  dots, and a new tab. On a computer it stays out of that menu too, where the rest folds into it.
- **The `@id` stays in a changed text,** so a session of it counts as one of that workout (DEC-070). Somebody who takes
  Fran with 65 lb still did Fran. It was so for a text changed in the builder already.

### DEC-081 A Tabata is read into the blocks it stands for, one for each movement
*Status: built 2026-12-30, WDL 0.4. Chris, that day: "Fix Tabata and RFT 4", in answer to the offer that Tabata mean
8 rounds of 20 seconds on and 10 off unless other times are written. Spec §5.5.1 and §5.2.*

- **It has no kind of its own.** `src/tabata.ts` writes a `section` called Tabata with `8 rounds:`, `work 20s:` and
  `rest 10s` in it, so the timeline, the board, the watch and the exports learned nothing, and `fmt` writes that long
  form, as it does for `RFT`. *Rejected: a block type that `fmt` writes back short.* Everything that walks a
  workout would have to know it, for a word that says nothing the blocks don't.
- **Several movements each get their own 8 rounds.** crossfit.com's "Tabata Something Else" (2012-08-06) is "the first
  8 intervals are pull-ups, the second 8 are push-ups", with no rest between, and "Tabata This" is `Tabata Row`,
  `Rest 1 minute`, `Tabata Squat`. The library's own two are written out that way. Gyms say "alternating" when
  they mean the other, and then it is four minutes in all, so that word does it.
- **`8 rounds` on a line of its own is a block**, and goes round its lines, because that is what it is everywhere else.
  After a comma or on the word's own line it is how many rounds each movement gets.
- **Blocks under it that have a clock keep it.** So the long form reads back as itself, and every workout in the repo
  with a Tabata reads as it did. That is also why it is no error to write `Tabata:` over `8 rounds:`.
- **A one-line Tabata needs no registry:** `Tabata` and then anything that is no time, count or name on the list is
  the movement. None of the registry's 3,537 names begins that way (`tabata.test.ts`).
- **Times after the movement count too** (*found by the review of #73: `Tabata Burpee (40/20)` ran 20/10 and called
  40/20 a weight for men and women*). A bare pair there is a guess: times when no times were said before
  it, and the first is at least twice the second (and that is no more than 60), or the same, and otherwise the weight that `(20/14)` is on any other line. Weights
  for two are seldom that far apart; a `(50/25)` would be read wrong, and `@ 50/25` says it. Not on a movement's own line under a header.
- **The colors read a Tabata's facts one at a time** (`pastAll` in `workout-parts.js`), and never as `(…)*` in one
  regular expression, which froze the page on a line of 100 characters (*same review*).
- **The clock had two holes, for every interval and not only here.** A step in `work 20s:` had its 20 seconds only
  where it said nothing else, so `max Row`, as the library's own Tabatas have it, waited for a press (`timeline.ts`).
  And `run()` left out the rest of an interval's last round, so the next movement began at once, though §5.2 and the
  estimate both count it. The last rest of the whole workout is still left out,
  unless it says `after last`. The Connect export does the same. A run that was under way when this went live, or a
  plan sent to a watch before it, counts the steps the old way, so its times can land one step off.
- **Found on the way:** a cycle whose first thing was a block ended after that block's first step (`cycle.to` in `run.ts`).
- **A `changed` line can say what it is `about`** (`version.ts`), so that only a text with a Tabata in it is told.
- **Not covered:** `8 min Tabata` and `Row Tabata`, with the word last; `Tabata: squats, push-ups` as a list after commas,
  which the checker says it doesn't read; "double alternating".

### DEC-080 A block header may leave its colon out where its words can be nothing else
*Status: built 2026-12-30, WDL 0.3. Chris, that day: "fix the AMRAP 12 issue (it's like broader than that; for
anything that normally has a trailing ":")". Spec §2, "Headers without their colon".*

- **The gap was raw text:** the Text tab, a paste, a file, and the box on the front page. The Add box has taken
  `AMRAP 12` and written the colon since DEC-061. Both now ask the same list, `bareHeader` in the grammar, so
  they can't drift apart. The Add box changed in one way: `Buy-in`, `Metcon` and the other names on that list are
  offered as a part first, as `warmup` was, and not after the movements.
- **One rule:** it reads as if the colon were there. `parseNode` puts the colon back, so there is no second
  reading of a header, and where the block ends is what it was for a flat file (§2).
- **Phase 1 still knows no words.** `readLines` takes `opens`, a question about a line and its neighbours, and
  `src/headers.ts` answers it from the grammar. `readTree` is the two together. **Whoever reads a workout's lines
  uses `readTree`**, or a header with no colon is a step there: `parse.ts`, `edit.ts` and the builder's rows do.
- **Why a dash still says step.** `fmt` writes a dash on every step and a colon on every header, so nothing that
  was ever formatted is even asked. That was checked over every file and form in the repo.
- **The evidence.** None of the registry's 3,537 names and aliases is a header by `bareHeader`. Of 896 headers in
  329 workouts, all read the same with the colon off, and all but three with the indentation off as well: those
  are `build to …`, on purpose. `headers.test.ts` repeats this.
- **Rejected: any plain words over a line with an amount.** `Plank` over `10 Burpee` is a plank, and only the
  registry could tell it from `Finisher`. A parse that depends on the registry was declined long ago (spec §3). So
  the usual names of parts are a list, and for the rest the checker's note says to add a colon.
- **Rejected: a blank line ends the block.** It would be a second way for a block to end, with the colon and
  without it reading differently, and people put blank lines after headers.
- **An edit first writes on each such line what it is read as** (`marked`): a colon on a header, a dash on a step
  with a header's words. Which it is depends on its neighbours, and an edit changes those. *With the colon alone,
  one edit in seven was refused beside such a step (found in review).* A last line with nothing under it is
  waiting for its work, so it gets the colon.
- **Not covered, since the colon isn't what is missing:** `4 RFT (20 min cap)` and `, 20 min cap`; `5 rounds of`;
  `A. Strength`; a `Tabata` with a clock (*since built, DEC-081*); `95/65` without its `@`; a title with no `#`. `work 20s` and `min 1` need
  their lines indented, because in flat text the `Rest 10s` or the `Min 2` after them goes to the wrong place.
  It does with the colon too.

### DEC-071 One number for the language, and a record that is measured
*Status: active. Chris's ask, 2026-12-29; both parts of [the plan](../../syntax_versioning_plan.md) are built.*

- **What has a number.** What text is read and what it means, for workouts, goals, programs and results
  together. Not the registry, the exporters or the apps. `packages/core/src/version.ts` is where it is
  written; everything else is generated from it or held to it by `versions.test.ts`.
- **It goes up with each change of the language,** in the same pull request. A merge is live in minutes, so
  a batch would leave the site reading forms that no number names. Chris took this over monthly releases.
- **Workouts are not stamped,** Chris's pick: a line about the tool over every whiteboard. Text with no
  `@wdl` is the current version.
- **"Since" is measured, not remembered.** `make versions` takes each earlier version's parser out of git
  and asks it. A list kept by hand had already gone wrong: `+10lb each round` and what follows an `or`
  were in no vocabulary case.
- **What counts as read.** Nothing refused, nothing held, every movement known. Without the last, every
  new form is a breaking change, because the old parser made a movement name of it and said nothing.
- **0.1 is the parser of 2026-08-30,** the day the site went public. Everything since is 0.2.
- **A session is the one record that is stamped,** `wdl:` in the `.wdlr`, because its snapshot is never
  brought up to date. One without it was read by 0.2. Its date can't stand in: it says when the workout was
  done, and can be typed.
- **The record covers all four:** 633 forms of a workout, 43 of goals, programs and results
  (`records.ts`), and the example files.
- **One parser, the current one.** A file's `@wdl` line changes nothing about how it is read, only what is
  said of it (`checkVersion`): a note naming what came to mean something else since an older one, a warning
  for a newer one or for no version. A record's `wdl:` is asked the same.
- **A newer file is never written over.** `wdl fmt -w` and `generate -w` refuse, and Tidy up in the builder
  is off. What this parser misread would be lost for good.
- **`fmt` raises an older line and never adds one.** That isn't a change of the language and has no number,
  or every version would be a respelling of every such file. The ledger leaves the line out for that reason.
- **What it can't see:** a change of meaning outside the grammar that no case or example uses. Goals,
  programs and results have no grammar rules at all, so a new field there needs its case added by hand.
  Whether a goal is met is no part of a reading either.

### DEC-042 A rest on a sets line is the rest between the sets
*Status: active. Chris's call, 2026-12-26 (offered with DEC-040; the other way was to hold it and report it).*

- **It is the block, not a second rest.** `5x5 Back Squat, rest 3min` compiles to
  the group `5 sets:` makes, so four rests (§5.2), round context, totals and
  exports follow with no rule of their own. `run.test.ts` holds the two equal.
- **Why the reading is safe.** Between sets is what §5.2 already makes of a rest
  under `5 sets:`, and it is what the rest on a sets line means in all five of the
  everyday lines that carry one.
- **Only with sets.** `10 Curl, rest 60s` could be a rest after the step or between
  sets nobody wrote, so it is held and reported. *Reversed 2027-01-02 by DEC-094:* it is the rest
  after the step. Chris wrote one in `5 Rounds:`, and a report that only `check` makes didn't reach them.
- **Cost.** `Step` gains one optional field, `rest`, and a rest can now be written
  two ways. `fmt` keeps whichever was written.

### DEC-043 GitHub is the primary repository
*Status: active. Chris's call, 2026-12-26.*

- **What changed.** The primary was a private Gitea, with GitHub a one-way mirror
  of it. Chris archived the Gitea repo and removed the mirror. GitHub's `main` is
  now the only `main`, and `origin/main` in these docs means that one.
- **What it buys.** A mirror sync overwrote work that cloud sessions had pushed to
  GitHub, and it had to be re-applied on 2026-12-04
  ([../current/recent-changes.md](../current/recent-changes.md)). With one
  repository there is nothing to overwrite it. Pull requests also work, since a
  merge on GitHub now stays merged.
- **What did not change.** `git push origin <branch>:main` still lands directly on
  `main`, as [AGENTS.md](../../../AGENTS.md) says; `main` has no branch protection.
- **An older checkout** may still have `origin` pointing at Gitea. Check
  `git remote -v` before the first push.

### DEC-044 A push to `main` publishes the static apps
*Status: active. Chris's ask, 2026-12-26: "the same exact pattern" as Talespinner. Running since that day: the first healthy run from GitHub was `07a9cd8`.*

- **What it replaces.** `make deploy` from Chris's machine, which is still there
  for a bad day. The rule that a session never deploys now covers everything but
  the consequence of landing on `main` ([AGENTS.md](../../../AGENTS.md)).
- **The VPS builds, GitHub tests.** The box has 1 GB of RAM. The build needs under
  100 MB and under a second, since it only strips types and copies files.
- **Where it differs from Talespinner, and why.**
  - *The run names the commit it tested.* Publishing whatever `main` is by then can
    put up a commit whose tests are still running, or failing.
  - *A symlink swap, not a restart.* PocketBase opens `pb_public` per request, so
    one rename changes the whole site at once and the service never stops.
  - *Checks before anything moves.* Talespinner's site went down for a minute when
    the script fetched a `main` without the app in it.
  - *Host, user and host key are secrets, not variables.* This repo's logs are
    public.
- **What "healthy" means for a static site.** Before the swap every module is
  linked, so a syntax error or a missing export in `apps/`, which no test loads, is
  caught. After it every file is compared through PocketBase, because its index
  fallback answers 200 for a missing one.
- **Rolling back touches the files.** PocketBase answers `If-Modified-Since` by
  date, so an old release with its old dates would leave the bad files in any
  browser that had cached them.
- **The database is not part of a push.** Old code
  put back does not undo a migration. The run compares the repo's migrations and
  hooks with the box's files and warns until they match. *Corrected 2026-12-29: this said
  that "the database stays manual, and that is not settled by Chris yet". Chris settled
  it that day: the same workflow applies them, and only when started for it (DEC-069).*

### DEC-069 Database changes are applied from the Deploy workflow, on Chris's word, with a way back
*Status: built 2026-12-29. Chris: "Add the GitHub step", to the offer of a database step in the GitHub deploy that runs only when Chris says so and backs up the database first. How to run it: `deploy/README.md` §11, "Database changes".*

- **What it replaces.** `make deploy:db`, which needs a terminal with SSH to the VPS. It copies
  the files under a running PocketBase and restarts it, with no snapshot. A migration that
  doesn't parse makes PocketBase exit at every start, so the site would have been down until
  somebody fixed it by hand. It stays, for a day when GitHub can't be used.
- **No new key and nothing to set up.** The deploy key's forced command is `deploy.sh`, from a
  checkout that every publish updates. It takes a second command, `database <commit>`, and that
  commit has to be on `main`. So the key can do no more than whoever can push to `main` already could.
- **A box to tick, in the same workflow.** A push has no box, so it can't apply anything by itself.
  The job has an environment, `database`, where Chris can have GitHub ask before each run.
- **Rehearsed on a copy first,** because that finds what a health check afterwards finds, at no
  cost. PocketBase runs there with `--hooksWatch=false`. With it on, which is the default and what
  the live unit has, a hook that doesn't load is left out and PocketBase starts all the same: a
  write guard would be gone, and only its own log would say so.
- **Stopped, then the snapshot.** With PocketBase running, whatever is saved between the snapshot
  and a restore is lost. Stopped, there is nothing to lose until it starts again, and the database
  from those last seconds is kept if it has to be undone.
- **Not chosen: undoing with a migration's own down half.** It isn't tested on the live data, and a
  dropped column doesn't come back with what was in it.
- **The newest database files or none.** A commit whose migrations and hooks are older than `main`'s
  is refused, or running an old run again would put old hooks back.

### DEC-067 The session that opens a pull request has a subagent review it
*Status: active. Chris's rule, 2026-12-29. The steps are in [AGENTS.md](../../../AGENTS.md), "Opening a pull request", and the reviewer's brief is [pull_request_review.md](../../pull_request_review.md).*

- **What it replaces.** A workflow (#38) that ran `anthropics/claude-code-action` on every push, for
  under two hours on Dec 29. Its reviews were useful: three of the first six pull requests had a real
  point. Chris took it out because it was using API credits that are needed for something else.
  Anthropic's documentation says that a token from `claude setup-token` uses the subscription, and
  why Chris saw credits go wasn't looked into.
- **What is kept.** What to look for, and that a point needs tracing before it counts.
- **What is gained.** The session that wrote the code reads the review while it still knows why the
  code is that way, and acts on it. The workflow only left a comment.
- **What is lost.** Nothing reviews a pull request opened by hand, or by a session that skips the rule.
- **When to review again** is a suggestion, not Chris's. The workflow read every push, also one that
  only fixed a figure in a document.

### DEC-045 `public` is listed, `unlisted` opens by its link
*Status: active. Chris agreed 2026-12-26, before the browse page, and ran `make deploy:db` that day. The deploy of `3a669e7` found no migration waiting.*

- **The rule.** `workouts` and `movement_sets` have separate list and view rules
  (`1798300000_list_public_only.js`). A list or search holds your own rows and
  `public` ones. A fetch by record id also opens an `unlisted` one. `private` is
  its owner's alone, as before.
- **What a link carries.** A lookup by `<handle>:<slug>` is a list request in
  PocketBase, so a readable name finds someone else's row only when it is
  `public`. `linkKey()` in `apps/shared/pocketbase.js` picks the key, and both apps
  use it. **Copy link** always used the record id and is unchanged. A readable
  link typed by hand to an unlisted workout stops working for other people.
- **Where it is tested.** `listing.test.ts` runs the apps' client against the mock
  `/api`, which applies the same two rules.

### DEC-046 The VPS pushes each night's snapshot to Wasabi and Backblaze B2, with keys that can only add
*Status: built 2026-12-26 and run by hand from the VPS the same day, not switched on at night yet. Chris asked for automated backups to S3 and then chose Wasabi and Backblaze B2 as the targets, which is read as both, every night, and then added encryption. How it works is a session's proposal, and the choices still open are his (`deploy/README.md` §9).*

- **What changed since "a pull, not a push" (M6).** Its reasons were a keypair minted
  on the VPS and a laptop that must be awake to receive. These services are always up,
  and their keys can be limited until they are not worth stealing. `make backups:pull`
  stays as the copy that depends on neither.
- **Encrypted before it leaves, to a key the VPS does not have.** A snapshot holds the
  keys that sign logins, enough to forge a sign-in as anyone, plus the Google client secret
  in plain text, email addresses and private workouts. So a copy in the wrong hands is the
  whole site, not only its data. *Corrected 2026-12-26: the first draft advised against
  this, since a lost key makes the copies useless. That risk is covered by the unencrypted
  snapshots on the VPS and the Mac, and it is smaller than the one it accepted.*
- **It fails closed.** No age, no key, an error or an output without age's header all stop
  the run before anything is sent, with a `FAILED` line in the log. There is no setting that turns
  encryption off.
- **age, not GnuPG or our own code.** It is one static file that runs without root, does
  this one thing, and any computer with age can decrypt without this repo. Since 1.4.0 its
  keys are post-quantum by default, and age before 1.3 cannot encrypt to them. That is why
  the VPS gets the pinned 1.4.0 and not a distribution's package.
- **One run, one service.** A target is a settings file with its own cron line. One script that looped over both would need rules for a half success; two
  runs cannot have one. A third service is a third file and line.
- **The keys can add, not read, list or permanently delete.** Anyone who can push to
  `main` runs code as the VPS user (DEC-044), so assume a key can leak. On Wasabi that
  is a policy with `s3:PutObject` alone. On B2 it is `writeFiles` alone, which also
  covers hiding a file by name. An overwritten or hidden snapshot stays for 90 days as
  an old version.
- **The proof is the ETag, compared here.** The first draft relied on
  `x-amz-checksum-sha256`, which AWS verifies. Backblaze's documentation does not mention
  that header, and Wasabi's describes a check only in its console. So the script compares
  the ETag in the answer with its own MD5: for an upload in one piece it is the MD5 of
  what was stored. Wasabi documents that. Backblaze's documentation shows such values
  without saying so, and one outside project
  [measured it](https://github.com/axpdev-lab/aeroftp/pull/722), encryption included.
  *Settled 2026-12-26: on the first run by hand both services answered with the right MD5.*
- **No monitoring service** (Chris, 2026-12-26: "I don't want it"). The first version
  called a URL after each confirmed upload, for an outside service that emails when the
  call does not come. What that leaves: a failed run is a `FAILED` line in `s3.log`, a run
  that never happened is a missing line, and nobody is told of either. Offered an email
  from the server on a failure, he chose the log alone. Don't propose either again. A `PING_URL` left in a settings file is ignored.
- **What is encrypted is what was checked.** The same bytes are opened, put through
  SQLite's integrity check and counted. An empty `users`, `workouts` or `movements`
  is a failure, because a wiped database is a perfectly valid file.
- **Tonight's file, by name and by age.** It must carry today's UTC date and be less than
  an hour old. The name alone is not enough, since one taken by hand in the evening can
  carry the same date. What is left: one taken by hand in the half hour before 03:17 UTC
  hides a failure of that night's line until the next night.
- **Node and no package.** Whether the VPS has an S3 tool is unknown, and it has no
  root. Node 22 is there for the deploy, and its own crypto, `fetch` and SQLite are
  enough for all but the encryption. The signature is tested against the example in the AWS documentation.
- **Not PocketBase's own backups to S3.** They take one target, would keep its key inside
  the database and so inside every snapshot, need a key that can delete to prune old
  copies, and tell nobody when they stop.
- **Cost is not a factor** (Chris, 2026-12-26). He already keeps other backups at both, so
  the bucket and the key here must be new ones.
- **A trap found by running the crontab line itself in the tests.** The script asked
  "am I the program?" by comparing paths. Behind a symlink the answer was no, and the
  nightly run did nothing and exited 0. It compares real paths now.
- **Tried end to end on 2026-12-26,** on a cloud machine with a stand-in for the service:
  PocketBase 0.40.1 with this repo's migrations, snapshot, encrypt, upload, download,
  decrypt, and PocketBase 0.40.1 and 0.40.6 started on the result. The superuser could sign
  in and a private workout was there. Its secrets were readable in the snapshot and absent
  from what was uploaded.
- **The first run on the VPS, 2026-12-26: both services refused, and both causes were in the
  setup steps.** The Wasabi policy still had `<bucket>` in it (`403 AccessDenied`), which
  Wasabi saves without a word. The Backblaze settings still had the README's example
  region (`403 InvalidAccessKeyId`, which says nothing of a region). With those fixed both
  took the upload. An example that looks like a real value gets kept, so the settings
  blocks now hold only `<placeholders>`.
- **Not covered:** a failed night is not sent later (the VPS keeps it for 30 days). Not
  tried yet: restoring a copy downloaded from the real services. The checksum of age in the setup steps is of the
  file as GitHub served it on 2026-12-26; its publisher's own signature was not checked.

### DEC-047 Breakfast Club is a library account whose workouts are only in the database
*Status: active. Chris, 2026-12-27: a new fourth organization, all public, and "they won't go into the repo, this is for the DB".*

- **What is here:** the account. A line in `apps/shared/libraries.js`, and its `users` row
  (`breakfast-club`, `org0breakfast01`) from `1798400000_add_breakfast_club_org.js`. That is
  all the browse page and the builder need to list it.
- **What is not:** its workouts. Not in `examples/`, `fixtures/`, the tests or the docs.
  They are public on the site, so this is about where they are kept, not about secrecy.
- **How they get in:** `make workouts:load ARGS="--from <folder> --library breakfast-club"`.
  Same upsert as the benchmarks, keyed by `wdlId`, so a corrected file can be loaded again.
  It touches no other account's rows and no fixture.
- **The nightly database backup is their only copy besides Chris's files.** So the
  migration's `down` refuses while the account owns workouts: `workouts.owner` cascades,
  and rolling back would delete them.
- **Tried on a throwaway PocketBase 0.40.1** with this repo's migrations: the load fails
  cleanly without the migration, adds the folder with it, and changes nothing the second time.

### DEC-048 An admin may save over an organization's workout, and the builder asks which every time
*Status: built 2026-12-27, live once Chris runs `make deploy:db`. Chris: "for admins, it should be an option when loading an organization workout into the builder, or at least on saving, whether the save rewrites the prefix or keeps the organization like namespace."*

- *Superseded 2026-12-29 by [DEC-059](#dec-059-an-id-is-which-workout-it-is-so-another-id-saves-a-new-one-and-the-id-line-says-whose):* the two buttons (now one, and a pick), "the button decides
  the prefix", "an edited `@id` slug changes the ID", and "creating for an organization" under *Not widened*.
- **Two buttons, no setting.** The Workouts menu shows `Save to <organization>` and `Save
  to my workouts`, with a line on what each does. A mode picked at load and forgotten by
  Save is how a public workout gets overwritten by accident. After a copy the buffer
  belongs to the copy, so the plain `Save` that follows can't reach the organization's.
- **The button decides the prefix, not the text.** As DEC-021 has it for your own: whatever
  prefix the `@id` line carries is rewritten to the owner's. So pasting a text that
  says `crossfit:fran` into a new buffer still saves your own copy.
- **Title and slug behave as on your own workout.** A new title leaves the ID alone. An
  edited `@id` slug changes the ID (with `-2` if the organization already has it), and the
  builder says so, because `?w=<old id>` links stop working.
- **The rule is the boundary** (`1798420000_admin_edits_org_workouts.js`): `users.admin`, on a
  row whose owner has `users.org`. Neither flag can be set from a client. It admits
  `title`, `source` and `wdlId`, and no change to `owner`, `visibility` or `deleted`: an admin
  can't read a private or removed row, so either would take the workout away from the
  person editing it as well. Hiding or removing one stays in the PocketBase admin UI.
- **The hook binds an updated ID to the row's owner's handle**, which used to be the same thing as
  the writer's. An admin can't move a workout under another prefix.
- **Not widened:** other people's workouts, public or not; creating or deleting for an
  organization; organizations' movement sets.
- **The loader still wins.** `make workouts:dump` brings such an edit into the files first
  ([DEC-052](#dec-052-make-workoutsdump-copies-the-sites-library-workouts-back-into-their-files)).
- **Order:** the rule and the hook only add a case, so they can go live before the apps. The other
  way round, `Save to <organization>` is refused until the rule is there, with nothing lost.
- **Tried on a real PocketBase 0.40.1** with this repo's migrations and hooks: 68 direct API
  calls as an admin, a regular user, a guest and a bad token, and the builder's own code
  against it under jsdom. Details in `pb_migrations/README.md`. Not seen in a real browser.

### DEC-059 An ID is which workout it is, so another ID saves a new one, and the `@id` line says whose
*Status: built 2026-12-29, live once Chris runs `make deploy:db`. Chris, 2026-12-28: "if I have the editor open to an existing workout and I change the ID, it changes the existing record and changes its ID rather than just saving it as a new one. That's a problem." And: "If I have the namespace prefix in the text of the workout, it should accept that if I'm an admin, or at the very least allow me to select an organization to save it to besides just my own personal." Replaces three lines of [DEC-048](#dec-048-an-admin-may-save-over-an-organizations-workout-and-the-builder-asks-which-every-time).*

- **Another ID, or another account, is another workout.** The save adds it and the one that was
  open stays as it was; the editor then holds the new one, so the next Save can't reach the old. That goes for
  an ID that was cleared and now comes from the title, too. A new title alone changes no ID.
- **Changing an ID is asked for by name:** `Change its ID instead…`, beside `Save as new`, and it
  asks once more, because links with the old ID stop working.
- **The menu says it before the press.** The button names where it goes, the line under it the ID
  it adds and the one that stays. It is drawn again as the text changes.
- **An admin's pick is the prefix in the text**, not a setting next to it: picking an account writes
  its prefix on the `@id` line, and typing or pasting one picks the account. Two places could disagree, and
  the wrong one would publish. Everyone else sees no pick, and their own prefix is written as before.
- **The slug counts only where it changed** since the workout was opened or saved. A text can be
  stored under another ID than it asks for (`-2` for one that is taken, or no slug), and saving it
  again must not add a copy each time. *Corrected the same day:* this first held for the prefix
  too. The builder before it saved `@id <organization>:x` as the admin's own and left that line on screen and in the
  draft, so the prefix hadn't "changed", every save stayed under their own, and the pick jumped back. A stored
  workout always has its owner's prefix, so any other one the user may save to now decides.
  For the same reason the editor shows the stored `@id` line after a save.
- **A prefix that can't be used gets a reason** in the save panel, someone else's or a mistyped one
  included. It is replaced, and used to be without a word. Save opens the panel for it (DEC-060).
- **A new one under an organization is `public`**, the only visibility the rule admits: the view
  rule doesn't know about admins, so a private one would be lost to the admin who made it.
- **The rule** (`1798600000_admin_adds_org_workouts.js`): `users.admin`, for an owner with `users.org`, `public`,
  with an ID, not removed. The hook binds a new row's ID to its owner's handle.
  Until both are live such a save is refused, with nothing changed; it never falls back to changing the ID.
- **Not widened:** removing or hiding an organization's workout, and organizations' movement sets.
- **The logic is `savePlan` in `apps/shared/workout-id.js`**, in `org-save.test.ts`. The rule and hook are
  asked of a real PocketBase in `pb_rules.test.mjs`. The builder's own code was run against one under
  jsdom, with and without the new rule. Not seen in a real browser.

### DEC-052 `make workouts:dump` copies the site's library workouts back into their files
*Status: built 2026-12-28. Chris said yes to "a command that copies live workouts back into your files", since without it the next load overwrites edits made in the builder.*

- **Three texts, not two.** The file and the site differing doesn't say who edited. So each
  load and each dump leaves a note in the folder, `.wdl-synced.json`: per database, per row,
  which file it was in and a hash of the text both had. Compared with that, a change on one
  side only is taken or left without asking. `movements:dump` gets by without one because it
  covers one file, always in git; the Breakfast Club folder is in no repository.
- **Not timestamps.** A file's date moves with a checkout, a copy or an unzip.
- **When both changed, the site's text wins and yours is kept** as `<name>.wdl.old`, which a
  load doesn't read. The command exists so that a load can't undo the site, and the other
  default would leave exactly that trap. Nothing written in a file is lost either way. With no
  note (the first run on a folder) a file that differs counts as changed in both.
- **Matched by record, then by ID.** The note holds the record's own id, so a workout renamed on
  the site renames its file instead of appearing twice after the next load.
- **Gone from the site means out of the folder**, as `.old`, because a load would bring it back.
  A file that was never loaded from there is only listed: it may be new. If the site
  lists none of a library it had, the command stops.
- **It can't put an outside library in this repo** (DEC-047). `outsideRepo` in
  `apps/shared/libraries.js` keeps Breakfast Club out of the plain run, and `--to` refuses any
  folder inside a checkout of this repo, links resolved.
- **It reads as a visitor,** so it needs no sign-in, and a hidden workout counts as gone. A load
  would make it public again.
- **What it doesn't carry:** a title changed in the PocketBase admin UI without changing the
  text's `# Title` line. A load takes the title from the text.
- **Tried against the mock `/api` only**, with the real Breakfast Club folder outside the repo
  too (48 loaded, 48 unchanged after). Not run against the live site: that is Chris's.

### DEC-054 Browsers check for a new version of every file they hold
*Status: active, on Chris's yes, 2026-12-28 ("Yes, write the fix"). Needs `make deploy:db`. Replaces item 19's "accept that as-is; add nothing" in `deploy/README.md` §10.*

- **What went wrong.** A publish replaces every file at once on the server. A browser ages each
  copy by itself, and with no `Cache-Control` may use one for a tenth of the file's age without
  asking. After 8ef5548 went live, returning browsers had the new `board.js` and old core
  modules without the names it imports. A module graph with one missing export doesn't run, so
  the board was an empty page with no message. The builder was open to the same.
- **The fix.** `pb_hooks/wdl_cache.pb.js`: a `routerUse` that sets `no-cache` on every path but
  `/api/` and `/_/`. `no-cache` means ask first, not don't keep, so an unchanged file is a 304
  with no body, the 1.7MB registry included. *Cost:* one small request per file on each load,
  about forty for the board.
- **It is on redirects and on the stand-in front page too.** PocketBase answers a missing file
  with `index.html` and 200, so a page asked for just before it was published would otherwise be
  remembered as the front page. `/apps/sessions/` did that on the day.
- **Not new addresses for the files at each publish** (`board.<hash>.js`). It needs no database
  step, but the page that names the addresses is kept by browsers as well, so an old page would
  ask for files that are gone. It would need this header anyway, and a build step.
- **Not in `check-site.mjs`.** The deploy would then fail and roll back until the hook is on the
  server. A push that changes hooks already carries the "DATABASE CHANGES NOT APPLIED" warning.
- **Copies taken before the hook have no header**, so they last out their tenth. A hard reload
  replaces them at once.
- Tests: `pb_hooks.test.mjs`, by itself and, with `WDL_TEST_POCKETBASE`, against a real server.

### DEC-057 On a phone the board shows one thing at a time, and the steps are the button
*Status: built 2026-12-28. Chris asked for "a really thorough pass" at the board on a phone, "a little claustrophobic or very small", and said "Build it" to a mockup.*

- **What was wrong,** measured at 412×757: the movement was 23px beside clocks of 45, the workout
  14px, the next movement was named nowhere, and the buttons were two rows of equal outlines with
  Reset beside Back.
- **The rule that the board renders the source text still holds.** On a wall it is the display. On
  a phone it is one press away, and it is the whole screen before the start. A phone held at
  arm's length can show the workout or be read, not both.
- **One stylesheet, chosen by one query,** `(max-width: 700px), (max-height: 500px) and (max-width: 1000px)`,
  on its link in `index.html`. `phone.js` reads the query from there. Rules for a phone go in
  `phone.css` and nowhere else, so a change for a phone can't move the board on a wall.
- **The phone has its own buttons, and they call the same functions.** `phone.js` holds no clock,
  cursor or record. Anything it knows about the session comes from `view()`.
- **A tap on the steps is Next** (Chris: "tapping anywhere on the workout steps themselves should
  register as a next on mobile"). Not on a step or a rest that a clock ends, nor while paused:
  there a brush of the hand would cost something, and the button is right under it. A quick pair of
  taps is two moves, as it is on the button, because Back undoes one (Chris: "a double tap is not
  irreversible"). The listener is on the document and wants a real pointer, so a screen reader is not told that text is a button.
- **Full screen is asked for by Start** (Chris: "if it gives more screen real estate"), on a touch
  screen only. Leaving it, by Back or by the browser, changes nothing in the workout. It is given
  back when the workout is over, because the result has a form to type in.
- *Since 2026-12-29 a timed movement can wait to be started, and then a tap on the steps starts it (DEC-063).*
- **Corrected 2026-12-29: a press is judged by the touch, not by `click`.** Chris, after a workout
  with it: "I'm fatigued, I'm running around, I'm quickly trying to tap the screen [...] There might
  be a little movement, but it's going to be roughly a touch or a tap. And it without fail took a
  bunch of times". The first version acted on `click` and allowed 12px. Android sends no click for a
  finger that slid some 15px, was held half a second, or came down beside another one, and with
  `touch-action: manipulation` Chrome took a slide for a scroll with nothing to scroll. The button
  lost presses the same way. Now `press.js` follows each finger from down to up, on the steps and on
  every button under them, and the browser may take a touch only on the list, and only up and down.
- **What is in doubt counts,** because Back undoes a wrong press and nothing undoes a lost one. Still
  no press: the list went more than 16px with the finger, the finger went more than 90px, it rested
  on the steps for 2 seconds, or the step changed under it.
  *Rejected: a larger number in the old check.* The click it waited for would still not have come.
  *Rejected: acting when the finger lands.* Every scroll of the list would begin with a Next.
- **A tap where only the button works is answered** with a ring around the button. Silence there reads
  as a lost tap, and before DEC-063 a whole minute of a hold was such a silence.
- **Whether it gets worse with time is not known.** Chris saw it more on longer movements. Nothing in
  the board changes while a movement goes on except the clocks: no layer over it, no element replaced,
  and the wake lock touches nothing that takes a press. Not to be seen from here: whether Android
  dims the screen and spends the first touch on waking it.
- **No video to keep the screen on.** Chris: it "could interfere with the music I listen to over headphones".
- **Since 2026-12-30 one clock is the large number, over two rows of bars.** Chris: "a double set of
  bars could be used to represent the round that one is on, as well as the movement within a round one
  is on", for the phone and the watch alike. For rounds for time "the main focus is still how much time
  you've spent. Should be the big number. And for AMRAP, it's the time remaining", with "the current
  round and current movement" as the small times. Shown a picture of it: "That looks great. I love it."
  - *Until then the movement was the largest thing there, over a row of three equal clocks and one row of
    bars, which was the movements or the sets and never both.*
  - The rules are a table in `apps/display/README.md`, "On a phone", and the watch follows the same ones.
    Ours: a hold, a rest and an EMOM's minute take the large place while they run; past 20 bars it is one
    that fills; the inner rounds win. The watch has colors of its own, and puts the round's number elsewhere.
  - The count stands beside the name and not over it where that makes the name larger, on a short screen.
  - A tap on the clocks and bars is Next too: they took half the height that used to take one.
  - The time on a movement in an EMOM begins with the minute, as it does in the record.
  - *Not done: the same on larger screens.* The workout as written is the display there, and the bar over
    it says where you are in numbers.
- **Start over is under More** and never beside Back.
- **Nothing is under 15px, and nothing to press is under 44px.** Type is in `rem`, so it follows
  the size set on the phone.
- Words and rules are in `apps/display/glance.js`, tested in `glance.test.ts`; what is a press is in
  `press.js`, tested in `press.test.ts`.

### DEC-062 Start counts down first, and the workout begins when the countdown is out
*Status: built 2026-12-29. Chris: "hitting start should have a countdown. The default should be like a 10-second countdown, and tapping next will skip it", with a place "on the dashboard loading page where one can set a countdown on or off and the length".*

- **The countdown is before the session, not in it.** `state.lead` is the moment it is out, and the
  cursor stays before the first step. So no time, no date and no kept session comes from it, and
  calling it off leaves nothing to put away. `begin()` is the one place a session starts from.
- **The end is a moment and not a count of ticks.** A page out of sight ticks late and a phone may
  sleep; the workout then began when the countdown was out, and its clock says so.
- **The choice is beside Start:** Off, 5, 10, 20 or 30 seconds, 10 until somebody chooses. It is
  about the person and the room, so it is kept on the device (`wdl.countdown`) and is not in the
  link, the account or the record.
- **Next, or space, skips it. Cancel, Back or Reset calls it off,** back to before the start with
  the weights and any "Bring it back" as they were. The chosen division can change under it.
- **On a phone only the button skips it, not a tap on the steps.** That is the rule of DEC-057 for
  anything a clock ends, and here it matters most: these are the seconds in which the phone is
  being put down.
- **A press in the first 0.7 seconds after it is not Next.** The countdown can run out under the
  finger, and that press would have ended the first movement.
- **On a phone the screen is blue while it counts,** as in a rest, so the change of color is the
  start and can be seen from the side.
- **Resume has none,** and a reload during it is back before the start: nothing had begun.
- **It makes no sound.** Chris trains with music over headphones (see DEC-057 on video), so a beep
  is a question for Chris first.
- The choice is in `apps/display/countdown.js`, tested in `countdown.test.ts`; the number in the bar
  comes from `slots` (`lead`), like every other.

### DEC-063 A timed movement waits for a press, unless a clock brought you to it
*Status: built 2026-12-29. Chris: "for movements that are timed. Like, for example, 1 minute dead hang. [...] Jumping immediately to timer means that your movement, or the moving to the station or setup, is eating into the time meant for the exercise. So instead of like tapping at the end of the movement for a timed one, the tap should be at the beginning to initiate the timer." Which timed movements that covers is ours.*

- **One question decides it: did a clock bring you here?** `startsBy()` in `session.js` answers it once,
  when the movement is reached, and the answer is kept with the mark. So a reload waits for what it
  waited for, and a change to the rule never changes a session that has begun.
- **It waits** after work that ends with a press, after a section or another timed movement in a
  workout that has such work, and between sets of the same line, `3x30s Plank`. With no rest written
  there the rest is the person's: with none at all it would be one plank of 90 seconds.
- **It doesn't wait** as the first movement or after a rest, taken or skipped, since that was the
  time to get ready. Nor after another timed movement in a block with nothing but clocks in it.
  *(Since 2027-01-01 it does wait after a round skipped with the button, in any workout: DEC-086.)*
- **Why the block and not only the movement before.** `1min Wall Ball` then `1min Row` in Fight Gone
  Bad is a running clock, and so are two efforts on one bike. The same two lines after a run and
  between burpees, `1min Plank, 1min Wall Sit`, are two places to get to, for someone who is pressing
  anyway. The text of the two is alike and only what is around them tells them apart. The smallest
  block that holds both is asked, so a run before the intervals doesn't stop them.
  *Rejected: every timed movement waits.* Intervals on a bike would need a hand every minute.
  *Rejected: none does after another one.* The second hold would lose what the first no longer does.
- **On a cadence the interval starts it.** Until this, `every 1min: 30s Handstand Hold` began the
  second hold at 0:30, with the board saying "Round starts in 0:30" beside it, and ten minutes were
  over in five.
- **The rest of the workout goes on:** the total, a cap, an AMRAP's window and the round's time.
  A window or a cap can end the workout while it waits.
- **Getting there is a `rest` in the record,** as the wait for the next minute of an EMOM already
  was, so the times add up (DEC-050), a hold of a minute is a minute, and old records and old
  readers need nothing new. A second mark on the same cue, `go`, is where the clock started.
  *Rejected: a word of its own, `setup`.* The format would gain a kind of time that only this board
  writes. Where the session ends before it was started, the hold isn't in the record.
- **Someone who did the hold by their own count and then pressed twice** has the whole time under the
  movement, because a clock that ran under two seconds timed nothing.
- **On a phone a tap on the steps starts it,** and after that only the button, *Skip ahead*, ends it
  early (DEC-057).
- **A press in the first 0.7 seconds is not taken,** as after the countdown (DEC-062): the second half
  of a double tap would start a hold with nobody on the bar, or skip one just started. A key held
  down is one press everywhere on the board.
- **Back** stops the clock and has it ready again, whole. From the movement after, Back does the same.
- **A phone that slept past several timed steps catches up with all of them.** It stopped at the
  first one whose time was all gone and gave it again.
- **Not covered:** `45s Side Plank each side` has one clock of 45 seconds for both sides, as before
  ([known-debts.md](known-debts.md)).

### DEC-068 The watch walks a list WEX prepared, and hands back presses in a link
*Status: written 2026-12-29 as a proof of concept, compiled and run once on a Fenix 7 Solar the same day, with no full workout done yet. Chris: "Let's go straight to our own proof of concept app. I want all of this as an integrated set of tools that are part of WEX." The rest is ours. Plan: [../../garmin_watch_plan.md](../../garmin_watch_plan.md).*

- **The watch reads no WDL.** `planOf()` in `apps/display/watch.js` sends the cue list with the board's
  questions already answered, like what a timed movement waits after (DEC-063). A change to the grammar
  needs no new watch app. *Rejected: a parser in Monkey C,* a second reading of the language.
- **It sends presses, not times.** `sessionOf()` makes the board's marks of them, and `timesOf` makes the
  times (DEC-050), so the rules for what counts as a time stay in one place.
- **The cursor is written twice,** in `board.js` and in `watch/garmin/source/Walk.mc`, since it has to
  move with no phone near. `watch.test.ts` takes the types off `Walk.mc` and runs that very file against
  the rules in `session.js`. So it is written in a plain part of Monkey C, and
  `packages/core/test/monkeyc.ts` refuses the rest. **`board.js` is not in that test:** a change to its
  clocks passes there and leaves the watch behind. The two were compared by a script on 2026-12-29, on
  every workout, and agreed, and again on 2027-01-01 with rounds skipped (DEC-086). The cure is to move the cursor out of `board.js` into a file of its own. *Rejected: a shared file of test cases,* as planned:
  the watch's half would run only where Garmin's tools are.
- **The session comes back as a link,** `/apps/display/?run=…`, that the watch has the phone open. The
  board shows it as if it had been done there, and nothing is saved until its button is pressed. That
  needs no account on the watch, no pairing and no new collection. The workout's text is in the link,
  so the times are put on what was done, whatever the library says by then.
  Not in the `#` part, where a board link has its workout: Garmin documents only the query. So the
  presses and the text reach the server's log.
  *Not settled against:* a token for the watch, once sending without a tap is wanted.
- **The same run is the same session,** by the second it began. Sent again, it opens with the
  weights given to it since, from the device or the account. A save, on the board or on the sessions
  page, says which texts of it that page has shown or sent (`over` in `saveSession`). Where another one
  is in the account, or waits on the device to go there, nothing is changed until a second press.
  *Rejected: asking the account before the save.* A save that waited for a connection went around it.
  *Rejected: counting what waits as seen.* A bare one took the place of weights that never got through
  (found in the third review).
  *Rejected: keeping the version a person was told of.* After a reload the line is gone and one press
  was enough (the fourth). A new one goes public by the
  same press as any other (DEC-065), and one the account had already stays as it is there.
- **Touch is refused,** and the upper right button is read in `onKey`: `onSelect` hears a tap too.
- **One press of the lower left button pauses and shows every way out.** *Until 2026-12-30 the first press
  only paused and a second one asked,* and nothing on the running screen said so. Chris: "no way to bail out
  of a workout and have to finish it". *The cost:* a plain pause has a list over it, with Resume picked.
  *Rejected: Garmin's own `Confirmation` before Discard.* On a Fenix 7 the lower right button closes the whole app
  there (Garmin's bug CIQQA-4730, acknowledged), so a second list asks.
- **The big number is the total, or what is left where a clock runs down,** and the small ones are the round and the
  movement. *Until 2026-12-30 it was the total twice* where nothing ran down, which Chris reported. *Rejected: the
  movement's time big,* which was built first and which Chris turned around on seeing it drawn: the focus of a workout
  for time is the time spent. Two rows of bars say which round and which movement, in place of a line of words.
- **What is done stays green on the bars, and the one you are on is blue** (2027-01-01). Chris: "All previously completed
  segments should stay green, so it's easier to see like how much is really completed", and the same day "the currently active
  movement and rep or round is blue". *Until then only the one you were on was green,* and what was done was gray, close to the
  darker gray of what is ahead. The rest is ours:
  - The blue is Garmin's light one, `COLOR_BLUE`. *Rejected, drawn at the size of the glass:* the darker ones, which are dim on black,
    and a lighter one, cyan, which is close to green. Nothing else on the watch is blue. On the phone's board blue is a rest.
  - It is half as tall again, for whoever doesn't see the two colors apart. It grows away from the other row, up in the rounds and down in the
    movements, so the movement's letters kept their size on all 74 models. *Rejected:* rows further apart for a still taller one, which
    made the movement smaller on one screen in seven.
  - The time of an AMRAP still empties in green, as its number is green. The phone's board keeps white for done and yellow for now: its
    done ones already stand out.
- **The Garmin activity is Cardio.** *It was HIIT for some hours on 2026-12-30,* because Strava has that kind and
  calls Cardio only "Workout". With it Chris's watch gave "an alert and a buzz saying that workout complete" when the
  countdown was over, and then the workout went on. The words are nowhere in our code, and Chris had
  used the app with Cardio and reported nothing like it. So we take it that the watch runs something of its own HIIT
  activity along with the recording. That is inferred: Garmin documents nothing about it.
  Back to Cardio (#68), Chris said the same day: "It's gone", and the longer name and the new fields had stayed.
  *The cost:* Strava says "Workout" again. The kind can be changed by hand in both afterwards. The title
  goes along as the name, but Strava takes no name from Garmin.
- **Not covered:** choosing a division, weights on the watch, and getting back into a session after the
  app was closed. It is stopped there and kept.

### DEC-055 Every edit in the builder is a step, and the draft stays on the device
*Status: built 2026-12-28, part 1 of [the editor redesign](../../editor_redesign_plan.md), which Chris chose whole the same day.*

- **What went wrong.** One press on a block's ✕ deleted the block for good, and a reload or another
  workout opened by mistake took everything unsaved with it. Only the Text tab had undo, the
  browser's, and it was gone after any button.
- **A step is the whole text,** not an inverse for each kind of edit. A workout is a few hundred
  bytes, and an edit nobody has written yet can be undone the day it is. A hundred steps are kept.
- **One way in.** Every edit goes through `change()` in `builder.js` and every document through
  `openDocument()`. A new `lines = …` anywhere else is an edit that can't be undone.
- **Opening another workout is a step too, so a step knows its document.** Undoing back to a workout
  brings back which one Save writes to. Without that, undo and then Save would write one workout
  over another. All steps of a document share one object, because a save or a delete is true of all
  of them. `opened()` replaces the `openWorkout` variable, and holds only for the account that
  opened it.
- **The browser's own undo is replaced in the workout's fields,** not in search boxes, the goal
  rules or dialogs. The rows are redrawn on every edit, and a browser forgets what it knew of a
  field that was replaced.
- **The draft is in two places.** `sessionStorage` has the tab's steps, so a reload and a sign-in
  change nothing. `localStorage['wdl.drafts']` has each tab's unsaved text, ten at most, and a new
  tab takes the newest. One slot for all tabs would let two open tabs write over each other. It
  replaces `wdl.pb-draft`.
- **A draft belongs to the account it was written in** and isn't offered to another one on the same
  device, or to a new tab signed out. Same reasoning as DEC-051.
- **A kept draft is checked against the server before Save may update the saved workout.** If someone
  changed it since, Save makes a copy, because the draft can be days old.
- **Not kept:** steps of a tab that was closed, only its last text. A new tab opened while another
  still has an unsaved draft starts with that same draft, since a page can't tell that the other tab
  is still there; from then on they are two.
- Rules and tests are in `apps/shared/edit-history.js` and `edit-history.test.ts`.

### DEC-056 An edit in the outline is a move in the tree, and it is read back
*Status: built 2026-12-28, part 2 of [the editor redesign](../../editor_redesign_plan.md).*

- **What went wrong.** The outline draws the parsed tree, and its buttons changed indentation. In a
  file written flat, and around an empty block, those are not the same thing: a step fell out of the
  workout, a second block landed inside the first, and ↑ and ↓ stopped at a block's edge.
- **One operation, `put` in `packages/core/src/edit.ts`:** this, in that block, at that place. Move,
  add, drop, copy, "into the block above" and "out of its block" all go through it. Nothing edits
  indentation by itself any more; `shift` and `insertAfter` are gone.
- **The result is read back.** `settle` parses what it wrote and compares it with the tree that was
  asked for. If they differ, the blocks around the edit are written with indentation, then the whole
  file; if that doesn't say it either, nothing changes. A flat file stays flat where flat still
  says it.
- **An empty block can't be written:** it takes in whatever comes next (spec §2). So a new or
  emptied block has one line, `-`. The outline shows it as an empty row, the next thing added takes
  its place, and `validate` says `empty-step`. *Not chosen:* changing the language so an empty block
  stands. That changes how every flat file reads, and this doesn't need it.
- **Corrected on the way:**
  - A drop under a block's header is the top of that block. It was past the whole block, while the
    drop line was drawn directly under the header.
  - Blank lines belong to the place. They used to travel with the thing above them, which put a gap
    in the middle of a block when two steps changed places.
  - ↓ on a block's last step takes it out, and ↑ or ↓ beside a block goes in.
- **Moving there and back isn't always the same file.** It is where both moves are a swap. A step
  that goes into a block and out again stands on the other side of it, and a file that got
  indentation keeps it. Undo is the way back.
- **Tests:** `edit.test.ts` tries every step of every library workout, as written and with its
  indentation taken off: nothing lost, no new parse error, and the thing is where it was put.
- **Until part 3**, ⇥ and ⇤ stay on the row as "Put in the block above" and "Take out of its block".
  Tab in a row moves to the next field like anywhere else.

### DEC-058 One line's tools at a time, and its numbers come from its text
*Status: built 2026-12-28, part 3 of [the editor redesign](../../editor_redesign_plan.md).*

- **What went wrong.** Every row had up to eight buttons. On a phone they wrapped onto a second line
  under each row, which took half the height, and 3½ rows of a workout were in view. Chris, on a
  Pixel 10: "the controls and everything else blow out the lines and things are like double wrapping".
- **One set of tools for the picked line.** `#line-tools` is one element that moves: after the row, or
  into `#dock` at 820 px and under. A picked line stays picked through edits, undo included.
- ***Close* is a word at the end of the picked row** *(since 2027-01-02)*. It was an X beside the line's text, and Chris:
  "it looks more like you want to delete that row". Everywhere else in the builder an X does remove something. Escape
  closes too, and so does a tap on the row on a phone.
- **− and + are read off the text** (`packages/core/src/line-numbers.ts`), not off a list of
  properties, so the "field per property" non-goal in [goals.md](../goals.md) stands: an amount the
  grammar learns tomorrow has its buttons already. The unit only says how big a step is. A number in a
  movement's name, a note or a comment has none.
- **What a line can take** comes from the registry for a step and from the grammar for a header, as
  the » panel did.
- **A mouse starts typing at once, a finger doesn't.** Picking a line on a computer puts the caret in
  its text. On a phone that would open the keyboard over the workout every time.
- **Pointer events and not HTML drag and drop,** which a finger can't start. `apps/builder/row-drag.js`
  aims at gaps: before a thing, or at the end of a block or of the workout. Dragging a movement from
  the movement list into the outline is gone. It had not worked since the list became a dialog, which
  lets nothing under it take a drop.
- **Typing doesn't redraw the rows.** Only the row being typed in changes, and all of them a moment
  after leaving the field, because a redraw under a press loses the press.
- **Gone:** the button strip, the ▾ and » carets, Enter opening the movement list, ⇥ and ⇤. Tab
  still indents in the Text tab.
- **For admins only now:** "Edit movement" and "New movement from this", which everyone saw and only
  admins could use.
- **On a phone the header fits:** the file buttons, the link to the browse page and the account are in
  a More menu, and the page scrolls as one instead of the outline scrolling in half of it.

### DEC-060 The text stands beside the blocks, and on a phone the rest is a drawer
*Status: built 2026-12-29, part 4 of [the editor redesign](../../editor_redesign_plan.md).*

- **What it changes.** Outline and Text were two tabs of one pane since 2026-08-29, because people
  type in only one at a time. They do, but with the text in view they see what an edit did, and pick
  up the syntax. The centred document with a margin (direction C) stays.
- **Three tabs and not a Check tab.** The mockup had Text and Check, with Check holding all of
  Analysis and Reads as. Analysis with its map and goals is long, and Reads as would sit under it.
- **The same line is marked in both.** Picking a line marks it in the text, and the caret in the text
  marks its row. The caret doesn't pick the row, because its tools would open and push the rows about
  at every line.
- **The drawer is Chris's,** 2026-12-28: "a mini version of it in the corner with just the muscle
  groups when collapsed", and a tap takes it to "third or half of the screen". `apps/builder/drawer.js`
  stops at closed, a third and half. The map comes first in it, after anything that is wrong.
- **The number on the small map** counts errors and warnings. The parser's questions are not counted:
  every dumbbell movement asks one, so the number would always be there.
- **One thing at a time at the foot of a phone's screen,** decided in `fitFoot`: the picked line's
  tools, then the keyboard, then the drawer or its map.
- **Save does it at once where it can mean one thing,** and opens a panel where it can't: a workout of
  an organization's, a changed ID, a prefix that can't be honored, and for an admin a new one (DEC-059, whose words and buttons moved
  here from the Workouts menu). The arrow beside it always opens the panel. It is blue while something
  is unsaved and says Saved when nothing is. Ctrl or ⌘ S does the same.
- **Canonicalise is "Tidy up"** and shows with the text, which is what it rewrites. It is off when
  there is nothing to tidy. That replaces the "edited" badge, which read as "unsaved".
- **What is wrong leads to the line.** A press on a problem picks the line it is about.
- **A header menu hangs from the header's edge, not from its button,** up to 1100 px. Part 3 put the More
  menu's right edge at its button's and let it be as wide as what was in it. Signed in, the account row
  made it wider than a phone, and it ran off the left edge (Chris, 2026-12-29). It had been looked at
  only signed out. So look at a header change signed in too, as an admin with a long name.
- **Whether the header folds into More is measured** (`fitHeader`) above 820 px, because the account's
  name and handle decide how much room it takes.

### DEC-064 A block goes around lines, away, or into another type, and its lines stay
*Status: built 2026-12-29, part 6 and the last of [the editor redesign](../../editor_redesign_plan.md).*

- **Three edits in `edit.ts`,** `group`, `ungroup` and `removeAll`, worked out on the tree and read back
  like the others (DEC-056). The tests try them on the library workouts, indented and flat: nothing
  is lost and no new error appears.
- **Lines need not be neighbours.** They come to the first of them, in the order they are written. A
  block picked brings what is in it, and one that is emptied keeps an empty line. The title, a score
  and the variants can't go in a block.
- **In a file nobody indented, the new block is indented.** Written flat it would read right and look
  like it stood beside the block it is in.
- **A block's `score:` stays when the block goes,** and then says how to score what it was in. If that
  has a score, the block's goes with the block.
- **What a block can be made into is in `block-affordances.ts`,** by the grammar's `blockKind_*` names,
  and a test fails when the grammar has a kind that is neither offered nor left out on purpose. Left
  out are the kinds that mean nothing until more is said, like a build or a team.
- **A change of type keeps the rest of the line,** and the count or the time where the new type has one.
  A block that runs for a set time has no cap and isn't scored by the clock, so there a cap becomes the
  time and `for time` goes. The line is written the way `fmt` writes it.
- **The lines inside are not touched.** `10 Push-Up` in a block that becomes 21-15-9 keeps its 10, and
  the tools say so, since taking counts off is a second thing nobody asked for.

### DEC-078 The app in Garmin's store is a listing of its own, and WEX links to it from one setting
*Status: built and submitted 2026-12-30, public since 2026-12-31. Chris: "if it's easy enough to get it in the store, let's do that. So then we can actually have a link to it on the splash page, as well as on the in the places where there's the buttons or the interactions to connect a phone." The rest is ours. How: [watch/garmin/store/](../../../watch/garmin/store/README.md).*

- **An id of its own.** Garmin says that a beta never becomes public, and an id that was used for one is refused. The
  manifest's id is on Chris's watch and for the private beta, so the public one is in `listing.json`, and
  `make watch:store` puts it in the package. *The cost:* the store's app and one that was copied by hand are two apps on a
  watch, each with its own connection.
- **Every model that should pass the check, 74 of them** (2026-12-31; the first run after the merge decides, and one that fails goes). Chris: "it should work on a much larger set without any
  change or minimal changes". Passing is to compile, draw every screen in Garmin's simulator, have the five buttons, and have
  room for a large workout (`wrong` in `scripts/watch-models.mjs`). Which are left out, and why: [the listing's
  README](../../../watch/garmin/store/README.md). *The cost:* only a fēnix 7 has run it on a wrist, and what's new says so.
  Until then it was eight, the fēnix 7 family, because Garmin's rules want only watches that work. A model whose files are missing stops the package, so that a watch never drops out of the listing unseen.
- **It stays WEX** (Chris, 2026-12-30, with the support address that is on the privacy page). The name is in one place, `AppName`, for the watch's list, the title, the description and the wide picture. The
  watch's screens say WEX by themselves, as the site does.
- **The pictures come from the app's own code,** like the front page's, in the watch drawn for that page. Not
  Garmin's: its rules allow no Garmin mark in them.
- **The title and the description sell writing your own workout, not a clock.** Chris chose "{name}: Write Your WOD, Run It on
  Your Watch" on 2026-12-30, and set it at Garmin the same day. The first title, "For Time, AMRAP, EMOM", read like the many
  timers there, and the listing never said "WOD", though Garmin's search looks at both texts. The price, the account and what
  works without one are in the first three paragraphs, which show before "More". *Rejected:* "Your WOD, One Movement at a Time",
  which another app nearly says; "WOD Splits for AMRAP, EMOM, For Time", one more timer; and the names CrossFit and HYROX, which
  aren't ours.
- **The description doesn't say that Garmin has no part in the app.** It did, and Chris: it "does not need to be in the
  description". Garmin's agreement doesn't ask for it. What it does ask for, that the data goes to WEX and not to
  Garmin, is on the privacy page and stays.
- **`WATCH_APP` in `apps/shared/watch-app.js` is the store's address,** and the settings, browse and the board read it.
  Empty, no page says a word about a store. *It was to stay empty until Garmin approved the app.* Chris, on the day it was
  submitted: "Put the app links in now". *The cost:* until the approval, less than a day later, whoever pressed got Garmin's "not
  found". So all four said that Garmin may still be reviewing it. That sentence is gone since 2026-12-31.
- **WEX names no watches, and says that the store's page lists them** (2026-12-31). The front page and the apps said "for the
  fēnix 7 family", which Chris found "overly restrictive": "It's not just the Phoenix 7 family." A list in WEX would also be
  wrong between a merge and the day Garmin takes the version with more of them.
- **The privacy page says what happens and not what is planned,** also that a deleted workout is only hidden. What
  Garmin's agreement asks for came of it: DEC-079, and [a second part](../../deletion_plan.md) for Chris to decide.
- **GitHub makes a release once Chris approves it, and stops before Garmin** (2026-12-31). Chris wanted "a GitHub action that
  publishes to the Garmin store", behind "a manual approve step", with the login as secrets, and after the reasons below
  chose this: "Build it that way". When a build of `main` has a version that has no release yet, and every model passed, the run waits
  in the environment `garmin-store`. The release has that run's app and the texts to paste. Uploading, the agreement and the account are Chris's.
  A workflow that names an environment makes it, open to all, so `scripts/watch-release.mjs` first looks whether it has a reviewer, and
  makes no release where it hasn't. *The cost:* the upload stays a few minutes by hand for each version.
- *Rejected: GitHub uploads it too.* Read on 2026-12-31:
  - Garmin has no key, token or API for it. [A request for one](https://forums.garmin.com/developer/connect-iq/i/bug-reports/connect-iq-upload-applications-updates-to-store-with-the-batch-api)
    from May 2026 is "Acknowledged", with no answer from Garmin to be seen.
  - [Garmin's terms](https://www.garmin.com/en-US/legal/terms-of-use/), which the store's pages link to: "You must not share your account
    credentials with any third party", and as a violation "any process, whether automated or manual, that accesses, copies, or
    scrapes content from the Site through any means not purposely made available through the Site". Garmin can suspend the account,
    and the app with it. That a secret at GitHub and copied calls fall under these is our reading. Only Garmin can say.
  - Others copy the calls of the upload page, with a browser's session that lasts about two weeks, or with the password.
    [One](https://github.com/mauriciabad/sukrara/issues/313) met Garmin's security check again and again when a script held the browser.
  - *What would open it again:* an official way, or Garmin's yes in writing.

### DEC-077 Some of what was sent to the watch always stays there, and no workout has a star
*Status: decided 2026-12-30. Chris: "maybe not favorites, but like it'd be good to have be able to manage the watch", with "favorited workouts that are just always there that I don't have to send every time". The rest is ours. Server: `watch_workouts.keep`, `1798900000_keep_watch_workouts.js`. Apps: *Your watch* in `apps/settings/`, and **Always keep it there** after a workout is sent.*

- **The mark is on what was sent, not on the workout.** So it has the division and the weights it was sent with, and
  nothing else in WEX changes. *Rejected: stars on workouts,* the first idea: the watch would still need to know which
  weights, and who sees a star is a question of its own (FV1).
- **A workout that is changed later stays on the watch as it was sent.** Sent again, it takes the older one's place
  and its mark, as it does without one.
- **Twenty, beside the ten sent last.** A watch has room for about 100 KB, by what its developers say, and Garmin
  gives no number. Half the library's workouts take under 1 KB there and one takes 18. Both numbers are ours.
- **Where the watch has no room, what was sent last makes way first,** and what always stays only for a workout that
  was done and has gone nowhere yet. The one is fetched again; the other is for when there is no phone.
  They make way one at a time. A kept one that fits with none of the others there isn't fetched by itself again
  until the list changes, or the others would go each time. The watch says *not here yet* where only the name came.
- **Which watch isn't asked.** All of a person's watches get the same. Chris wants several "at some point", but "not
  for the moment". One more column on the same rows would say which.

### DEC-076 GitHub compiles the watch app without a login, and builds it for the watch with one
*Status: built 2026-12-30. Chris: "This is something that should actually be automated, and I'd actually like to add a GitHub action for building the app", with the key as a base64 secret. The signed half ran first on 2026-12-30, and Chris's watch runs the file it made. How: `.github/workflows/watch.yaml`, [the README](../../../watch/garmin/README.md).*

- **Two jobs, because Garmin gates one thing and not the other.** The SDK is a download without a login. The
  files of each model are behind one. Without them `monkeyc` still compiles, for no device (`DEVICE=none`), and
  that was tried: it stops at an unknown name, a syntax error and a missing picture. So a pull request is
  checked with no secret, a fork's too. *What it can't see:* anything about one model, like its memory.
- **The key is in the environment `watch`, which only `main` can use,** and not among the repository's
  secrets, which any branch could read by changing the workflow. A workflow that names an environment makes
  it, open to all, so `make watch:secrets` closes it and looks before it stores anything.
- **A Garmin account made for this only,** as two more secrets there. Chris's own would open health data and
  fails with two-step verification. `connect-iq-sdk-manager-cli`, by one person and not by Garmin, signs in and downloads. It is
  pinned, built from source, and has finished before the key is on the machine. Its source was read.
- **Garmin's agreement is accepted by Chris, never by the workflow:** GitHub accepts only the text whose hash
  SDK Manager wrote down on Chris's computer, so a new one stops the build.
- **Garmin's files are never cached or uploaded.** A fork's pull request can read `main`'s caches, and the agreement
  says not to redistribute them or host them on a server. *The cost:* 215 MB downloaded for each job.
- **Every model is tried after a merge, and not before** (2026-12-31). `scripts/watch-models.mjs` compiles the app for each
  and draws the app's screens in Garmin's simulator, on a screen that nobody sees. The files and fonts are behind the same login, so
  it runs on `main` only. *The cost:* a fault of one model shows after the merge, but before anything is uploaded to
  Garmin's store, which Chris does by hand. It is split over six machines (`PART`), after Chris asked "Is there any way to speed this up or
  parallelize it?": of 26 minutes on one, 6 were compiling and 17 drawing 80 models one after another. *The cost:* six sign-ins at
  Garmin in place of one, since the files can't be handed from job to job in a public repo. *Rejected:* several simulators on one machine. Each
  wants the same port and the same folders, and the download and the compiling would take as long as before.
- **Ubuntu's packages get a minute, and then another mirror** (2026-12-31). In the first run on six machines five were done in under 6
  minutes. The sixth took 14, because `apt-get` took nine minutes there for what took 16 to 32 seconds on the others. GitHub's machines
  don't all ask the same mirror first, so the second try leaves out whichever has `priority:1`, and a third has all of them and no limit. Only the download has a limit, since an install that is cut off leaves
  packages half set up. *Tried* on GitHub with the first mirror held down to 60 kB a second: 97 seconds in all.
- *Rejected:* a public image with the device files in it, which the agreement forbids and whose files get old;
  keeping the files ourselves in a private place, for the same reason; a runner on Chris's Mac, which GitHub says to
  almost never do for a public repository; a saved sign-in in place of a password, which runs out after a time
  Garmin doesn't say.

### DEC-075 A watch is connected to an account by a tap on the phone, and has a token of its own
*Status: decided 2026-12-29. Chris: "what's the best seamless way to tie this all together to minimize friction and also properly capture everything", then "build it" to connecting the watch once. The server's side: `pb_hooks/wdl_watch.pb.js`, `1798800000_create_watches.js`. The apps' and the watch's side is written since 2026-12-30. Connecting and getting a sent workout worked on Chris's watch that day. Plan: [../../garmin_watch_plan.md](../../garmin_watch_plan.md).*

- **No code to type and no sign-in on the watch.** Google refuses to sign anybody in inside the page that
  Garmin opens for it. The watch can open WEX in the phone's own browser, though, which worked on Chris's
  watch on 2026-12-29, and there the person is signed in already. *Rejected: a six-digit code typed on
  WEX,* the first plan: more work for the person, and few enough codes to guess.
- **The check number is for a link from somebody else.** Whoever got you to press Connect on *their* watch
  would see what you send to yours and could add sessions to your account. So the page shows a number and
  the watch shows the same one.
- **The token is the watch's, not the person's.** It opens three routes: what the person sent, one of
  those, and adding a run. PocketBase's own routes don't know it. It is stored as a hash, and disconnecting deletes it.
- **A run waits until the sessions page is opened.** The server can't read WDL, so it keeps the presses, and that
  page makes the session of them when it opens, by the code the board uses. *Rejected: a parser on
  the server,* a second one to keep in step.
- **Who can see it is what the owner chose for new sessions,** as on the board. *Until 2026-12-30 it was always
  private,* and Chris, who had chosen public, "had to manually make it public". The choice is asked of the server
  when the sessions page makes the session, so a workout done before a change of it follows the new choice. Only a
  new session becomes public: one that the account had already stays as it is. Where sharing it fails it stays
  private, the page says so, and it isn't tried again. *The cost:* one whose save arrived without its answer, or
  whose page was closed right then, counts as there already the next time, and stays private with nothing said.
- **What is sent carries its weights,** as the start of the session's own record in the `text` of the plan.
  The watch doesn't read that, and hands it back with the presses, so a run needs nothing kept beside it.
- **Send to watch shows for whoever is signed in,** and the press says how to connect where no watch is. *Until
  2026-12-30 it was hidden without a watch,* and Chris, with one not connected yet, looked for it and didn't find
  it. It is on a workout's page in browse too, as written and by the division, since Chris looked there. That page
  still opens without the core, and gets it on the press. *The cost:* people with no Garmin see a button that isn't for them.
- **The watch asks, since nothing can be pushed to it.** It looks when the app opens and when it is back at its
  list. Chris had the list open and had to leave the app to see what was sent, so an open list looks again every
  15 seconds, for 5 minutes, and *Look for new workouts* is on it. Those two numbers are ours.
  *Rejected: looking without an end.* Each look is a message through the phone, and a watch left on the bench would go on.
- **Limits:** ten watches, the ten workouts sent last (32 KB each; and 20 more to keep, DEC-077) and 100 waiting runs a person, and 300 watches waiting to be connected at once. *The
  cost:* somebody who keeps those 300 filled stops others from connecting. Anybody already connected goes on.
- **The server looks at a run only roughly,** so that a newer watch isn't turned away. The sessions page
  shows one it can't read, with a way to delete it.
- **A session in the account is never changed by the watch.** Was it saved, corrected or deleted there, the
  run is dropped.
- **What waits on the watch goes to whoever it is connected to next.** *The cost:* disconnected from one
  person and connected to another, it hands over what the first one did in between. A watch has one owner.

### DEC-073 A workout's text is colored by what each part is, the same everywhere
*Status: active. Chris, 2026-12-29: in place of the color strip at the left of a line, "the text itself is colored, because then it could be applied to both the graphical or GUI editor, the text editor, as well as the workout details view", and "The important thing is picking an appropriate set of colors". Chris picked the second of three schemes in [text_colors_mockup.html](../../text_colors_mockup.html). The rest is ours.*

- **The scheme, "Every part":** how a block runs and how it is scored in violet, amounts in blue, weights
  in olive, rest in green, a movement in the color of the text, and dashes, side notes and comments in
  gray. A section's name is heavy and not colored: it says nothing about how to do the work.
- **A block is the only thing both colored and heavy,** so color is never the only sign: it also has
  its colon and indent, or its box. *Rejected: "Blocks only"*, where a weight looks like any other
  word, *and "Counts and clock"*, where `5 rounds` and `5 Pull-Ups` share a color.
- **Checked by measuring:** 4.5:1 or more on the page, on a panel and on the editor's picked line, in both
  themes. Not red or orange, which mean something is wrong. With red-green color blindness blocks,
  amounts and weights stay apart; rest goes gray. Five of the seven old colors of the text were under
  4.5:1 in the light theme.
- **`apps/shared/workout-parts.js` reads the text a second time, on purpose.** The browse page doesn't
  load the core (see `browse-model.js`), and a line half typed has no parse. *The cost is two readings
  that can drift,* so `workout-parts.test.ts` compares them over every example, every documented form
  and every block in the spec: the movement has to be the same words, and a weight, an amount, a rest
  and a block have to be found where the parser finds one. It decides colors and nothing else. What a
  line *is* in the builder still comes from the parse.
- **The editor and the page can't differ,** since both draw from the same parts and the same style
  sheet. Before, a section with a name of your own was one color in the rows and another in the text.
- **In the text you type in, heavy is drawn with a thicker line** (`-webkit-text-stroke`). Real weight can
  change a letter's width, and then the caret is off the letters.
- **Not on the board.** It is read from across a room, and there light and dark say what is done and
  what is next. *Since 2027-01-02 the box for changing the text there has the colors:* Chris, "the edit the workout in the
  dashboard page doesn't have any syntax highlighting". That is read at a keyboard. The box is the builder's own,
  `coloredText` in `apps/shared/colored-text.js` with `colored-text.css`, a transparent box over the colored text. The
  board is dark in either theme, so `board.css` names the dark colors again, and a test holds the two lists together.

### DEC-061 One sheet adds lines and swaps movements, and Movements is a window of its own
*Status: built 2026-12-29, part 5 of [the editor redesign](../../editor_redesign_plan.md).*

- **What it is.** Add opens a sheet with one box. `20 wall ball 14lb` and Enter adds
  `20 Wall Ball @ 14lb`, and the sheet stays open for the next line. Every offer in its list is the line
  it would write, so nothing is a surprise. Swap, among the picked line's tools, is the same sheet.
- **The grammar reads what is typed,** in `apps/builder/add-line.js`: an amount in front or behind, a
  weight or height without its `@`, a rest, a block with or without its colon. So there is no second
  idea of a unit here to fall behind. A name nobody knows is added as it was written.
- **A block that was just added is where the next line goes.** `5 rounds`, Enter, `10 burpees`, Enter
  writes a workout without touching the rows.
- **The end of the workout is outside its last block.** `add()` with nothing picked went into it. The
  button now says where it adds, "to 5 rounds", "after 10 Push-Up" or "to the workout", and does that.
  *Corrected 2027-01-02: that button was the only way to the end of the workout, and with any row picked
  it said something else, so Chris couldn't find a way to add a top-level line. It also stood at the foot
  of the window, "where no one is ever going to look". Now* + Add to the workout *is a link under the last
  row, level with the edge of the blocks, and goes to the workout itself whatever is picked. Adding after
  a step is* Insert*, among that step's tools. Ctrl or ⌘ K still goes by the row that is picked.*
- **A workout without a name says so** *(2027-01-02, Chris: "people not realize that titles are, you know,
  something to do").* "Name of workout" stands dimmed in the header and above the blocks, and a press on
  either starts typing it. It is a placeholder and never in the text, so it isn't saved or shared. A new
  workout no longer starts as `# New workout`, which hid that it had no name of its own; saved without one
  it is "Untitled workout" in the lists, as any other was. *Rejected:* putting an empty `#` line in the
  text on the press, because it stays there if nothing is typed.
  *Found in review:* `# Day 1:` was read as a block with the whole workout inside it, without an error,
  and deleting that title deleted the workout. An open `{` did the same. The words of a title or an `@`
  line over the workout are now only words (WDL 0.9, `words` in `lines.ts`), also where the workout is
  indented under it, which was lost the same way. A `#` line in the middle of a flat block is still read
  as a line of that block, with an error.
- **A swap keeps the amount, the weight and the notes,** but not what the new movement can't have:
  400 m of Pull-Up, or a count split between the sides of a squat. With nothing typed it offers what
  works the same muscles in the same way.
- **Movement sets and the admin's tools are in a window of their own,** behind Movements in the header
  (in More on a phone), for whoever is signed in. Chris, 2026-12-29: "Own window", over keeping them
  folded in the list for adding. A press on a movement there edits it, for an admin, and adds nothing.
- **A set is added from the sheet,** line by line or all at once, and so the set card's ↧ is gone. A
  set's lines keep their own amounts unless one was typed (DEC-030).

### DEC-084 Anyone signed in can report what is shared, and an admin hides it or blocks the person
*Status: built 2026-12-31. Chris picked it over an email link and over showing only the libraries: "Let's do a report button. That also sends me an email so I know", with "how many people and which people have reported a workout" and "why they're reporting it". The rest is ours. Needs a database step (`1799000000_create_reports.js` and the hooks). Closes MOD1 but for what is left there.*

- **What was there.** An admin could delete a row on PocketBase's own page, and whoever shared it could put it back at once. In
  the apps an admin could do nothing about other people's things. The only address to write to was on the privacy page,
  which only the settings link to.
- **Where a stranger's text shows:** the builder's search, the board by a link, and public sessions, which Browse leads
  to from a library workout too. Each has a Report button. On the board it is there before the start only, and not for
  the library's, which have it on Browse.
- **The movement sets were a hole.** Every signed-in builder lists the public ones as the library's. No app makes one
  public, but the API took one from anybody, so a name of their choosing could be put in everybody's builder. Found by
  reading, before anybody did it. Now the client asks for the libraries' own, and the list rule gives others only an
  organization's. They have no Report button, because nobody can share one.
- **Reporting needs an account,** so that Chris sees who it was and one person counts once. Without one, the dialog offers the sign-in and
  the address. One report a person and thing, ten a day.
  Once an admin has dealt with it the same person can report it again, as the text may have changed. *Corrected in review:*
  that one was first dropped without a word.
- **Nothing hides itself,** however many report it: else five friends could take anything down.
- **One email a day for each thing,** unless it was dealt with and is reported again, and ten a day in all, so a crowd can't fill the mailbox.
  **It has no word that the reporter or the owner wrote,** the title and the handle included: a mail program makes links
  of addresses, and this mail is trusted. It says the reason and links to the page. It goes to the mailbox
  on the privacy page, `wex@androidempathy.com`, whoever is an admin. *Corrected 2027-01-01:* it went to every `users` row with `admin`, at
  the address they sign in with, and Chris looked for the first one in the WEX mailbox. From the sender set in PocketBase's mail settings, or the address on
  the privacy page while that is still PocketBase's example.
  A report is kept whether or not the mail goes out, and the page says where none did.
- **PocketBase sends it itself,** with the server's `sendmail` unless an SMTP server is set. PocketBase advises
  against `sendmail` in production, because such mail is often taken for spam. So Chris was given the settings for DreamHost's
  mail server, in [deploy/README.md](../../../deploy/README.md) §8a. *Corrected 2027-01-01:* whether any mail arrives was not
  known, and now one has, from a report on the live site. Which of the two
  sent it was not checked. PocketBase's own mail, "Login from a new location", spoke of a password nobody has. Chris set other words,
  which are in §8a too.
- **Hidden is not deleted.** The owner still has it, sees that it is hidden and where to ask, and can't undo it. Nor is it
  a visibility, which the owner can change.
- **Blocked is one flag that the rules read,** not a change to each thing: what the person shares later is covered, and
  unblocking brings all of it back as it was. They keep their account and can take their things with them. *The
  cost:* somebody blocked can delete the account and sign up again. Stopping that means keeping something about a
  deleted account, which the privacy page says we don't.
- **An admin sees what is shared and nothing else.** A reported thing that was made private or deleted isn't on the page.
  The page says how many there were this week, since an email may have come.
  *Rejected:* keeping a copy of the text with the report, which would keep what its owner deleted.
- **The apps work before the database step and after it.** Until it has run, an account has no `blocked`, and the
  dialog gives the address to write to in place of the form. So it is one pull request, as DEC-045 was.
- **Copies stay.** Somebody's own copy of a hidden workout, or their session of it, is theirs, and can be reported itself.

### DEC-088 A visitor's address is believed from the proxy alone

*Status: built 2027-01-02, the first half of what was left of MOD1. The hook and the setting that makes it count, which Chris made in the admin UI, are live since that day.*

- **What was wrong.** PocketBase's request limit counts by address, and all that comes through DreamHost's proxy has one: the server's own. So
  every visitor shares one limit, and a few people signing in at once, or one who tries passwords, shut out the rest. Tried on PocketBase 0.40.1 behind Apache and behind nginx:
  after one visitor's two sign-ins, the other's first was refused. On the live server, 2027-01-02: 1416 requests through the proxy, all from the
  server's own address, counted as one visitor (`visitors.mjs`, run by Chris). So the hook will know the proxy.
  Once the setting was on, the admin UI showed Chris's own address, and a made-up one sent through the site was not believed.
- **PocketBase's setting is the fix,** *IP proxy headers*, with the address the proxy added last. What a visitor writes into the header
  stands before it, and isn't read.
- **Alone it would open a hole.** Port 8090 answers the internet too (SEC-5). There nobody adds an address, so whoever goes there names a new one
  with each request and is never limited: every password guess got through on the copy, where without the setting the third was stopped.
- **So a hook takes the header away** from a request that didn't come from this machine, and that one counts by the address it came
  from. The proxy runs on the server and connects over its public address, so what comes through it does come from there.
- **The server's address is asked of the server** (`hostname -I`), at most once a minute, and isn't in this repo, which is public. If it can't be asked, or the
  proxy turns out to be elsewhere, every visitor counts as one again, as before: nobody is let past, and the site stays up.
- **Rejected: refusing what comes straight to port 8090,** which would close SEC-5 as far as PocketBase goes. If the server's address were read wrong, the
  whole site would be down and not only the count wrong. It is one line more in the same hook, and the live log shows that the address is right. In that log nobody had come straight to the port at all.
- **Rejected: setting it in a migration.** Whether DreamHost's proxy sends the header shows only when it is tried, and the admin UI
  shows it on the spot. If it didn't, the setting would have to go off again, because then what a visitor writes would be believed.
- **The rules stay PocketBase's own.** They were meant for one visitor each. A gym on one Wi-Fi still counts as one.
- *Not covered:* somebody with many addresses, as anyone with IPv6 has. Against guessing passwords there is the superuser's own.
