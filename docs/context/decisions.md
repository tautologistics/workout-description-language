# Decisions

The structurally significant decisions, indexed here with a one-line summary
and a link to the full reasoning. **Every** settled decision — including
narrower ones not indexed below (data-modelling calls, resolver tie-breaks,
formatter spellings) — is recorded in full, with its rationale and
consequences, in [topics/settled-decisions.md](topics/settled-decisions.md);
read this file to find the one you need, then follow the link for the
argument behind it. Reopening any of them needs a reason better than "it
would be tidier".

What was *tried* and turned out wrong is in
[topics/lessons-learned.md](topics/lessons-learned.md); what is not built on
purpose is in [topics/deliberately-not-done.md](topics/deliberately-not-done.md).

## DEC-001 — Intent lives outside the workout
Status: active.
Goals are a separate artifact from the workout — the same workout is good
against one intent and bad against another.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-001-intent-lives-outside-the-workout)

## DEC-002 — Two-phase parse
Status: active.
`readLines` turns indentation into a tree with no WDL knowledge; phase 2 is an
ordinary line grammar over it — reused for workouts, goals and programs.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-002-two-phase-parse)

## DEC-003 — `src/` is portable and is handed its data
Status: active. Sharpened 2026-08-15.
`packages/core/src/` imports by relative path and no other way, enforced by a
test that reads every specifier in a file.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-003-src-is-portable-and-is-handed-its-data)

## DEC-004 — The dependency rule binds the shipped core, not the repository
Status: active. Recorded 2026-08-14.
"Zero dependencies" describes `packages/core/src/`, which ships into a
server, a browser and a mobile app at once — not the toolchain that builds it.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-004-the-dependency-rule-binds-the-shipped-core-not-the-repository)

## DEC-005 — The text is the document
Status: active.
Structural edits splice lines in place rather than regenerating from the AST,
so comments and spacing survive; canonicalising is a button, never a side
effect.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-005-the-text-is-the-document)

## DEC-006 — The grammar is written in PEG, notation carries no actions
Status: active. Settled 2026-08-14.
PEG rather than EBNF because WDL's rules are inherently ordered; the grammar
file holds no semantic actions, so it stays readable as a contract.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-006-the-grammar-is-written-in-peg-notation-carries-no-actions)

## DEC-007 — The grammar is an Ohm grammar, semantics in a separate file
Status: active.
Ohm *completely separates* grammars from semantic actions, so the grammar
file is the normative spec and the thing the parser runs, with nothing to
drift between them.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-007-the-grammar-is-an-ohm-grammar-semantics-in-a-separate-file)

## DEC-008 — `ohm-js` is vendored, imported by relative path
Status: active. Settled 2026-08-15.
Vendored into `packages/core/src/grammar/vendor/` rather than left as an npm
dependency, because a browser emit that resolves no modules cannot reach a
bare specifier.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-008-ohm-js-is-vendored-imported-by-relative-path)

## DEC-009 — The grammar is the parser, reaches the core like data
Status: active. Settled 2026-08-15 by queue item 0a.
`parse.ts` matches `spec/grammar.ohm` and walks it; the grammar text is a
`CoreData` key beside the movement registry, handed over by `provide()`.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-009-the-grammar-is-the-parser-reaches-the-core-like-data)

## DEC-010 — Unknown text is held, inert, and said out loud as a `note`
Status: active. Settled 2026-08-15 by queue item 0d.
A modifier no rule reads is kept verbatim, round-trips, reaches nothing that
derives meaning, and is reported at a fourth diagnostic severity that claims
nothing.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-010-unknown-text-is-held-inert-and-said-out-loud-as-a-note)

## DEC-011 — An rx split lowers into the variant resolver, not the `variants:` table
Status: active. Settled 2026-08-18, closing queue item 1.
A `variants:` entry is keyed by movement and a split belongs to a step, so
rewriting a split into a table entry would silently collapse two steps at
different splits.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-011-an-rx-split-lowers-into-the-variant-resolver-not-the-variants-table)

## DEC-012 — A workout is a class; an execution is an instantiation
Status: active. Settled 2026-08-19 with Chris.
Load lives on the instantiation, not the class — reps, distance, calories and
seconds are properties of the class; what weight went on the bar is a fact
about a particular session.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-012-a-workout-is-a-class-an-execution-is-an-instantiation)

## DEC-013 — The generation pool is a judgement, not a score
Status: active. Settled 2026-08-23, closing queue item 4.
`core` is the union of three signals that are somebody's judgement (corpus,
curator, vendor 1RM) rather than a threshold on catalogue agreement.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-013-the-generation-pool-is-a-judgement-not-a-score)

## DEC-014 — An explicit alias outranks a record's own id
Status: active. Settled 2026-08-23, closing queue item 8.
A curator's alias answers the exact question a contested name asks; an
imported record's id is only an accident of upstream naming.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-014-an-explicit-alias-outranks-a-records-own-id)

## DEC-015 — Two records are one movement only when a curator says so (`sameAs`)
Status: active. Settled 2026-08-23, closing queue item 8's residue.
`sameAs` on a curated record names the ids it is one movement with; reading an
existing alias as a merge signal was rejected because an alias is a much
weaker claim.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-015-two-records-are-one-movement-only-when-a-curator-says-so-sameas)

## DEC-016 — A hosted instance on the DreamHost VPS, with PocketBase for auth and storage
Status: active. Settled 2026-08-30, opening queue items 18-20; reverses the
"Sharing, accounts, a platform" Non-Goal (see [goals.md](goals.md) "## Pivots").
Deploy the static apps to a public URL on the VPS Chris already pays for; run
PocketBase (one Go binary: SQLite, built-in Google OAuth2, REST API) beside
them for accounts and saved/shared workouts. Managed backends (Supabase,
Firebase) rejected on idle-pause / cold-start and a SaaS dependency; a
hand-rolled Express + Passport backend rejected as the wheel not worth
reinventing; hosted auth (Auth0/Clerk) rejected because it still needs a
database behind it. No bundler and no npm runtime dep is added. `packages/core`,
the grammar and the spec are untouched -- a stored workout is its `.wdl` source
text in a column.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-016-a-hosted-instance-with-pocketbase-for-auth-and-storage)

## DEC-017 — A root Makefile is the task surface, not a root `package.json`
Status: active. Settled 2026-08-31, closing queue item 21. The routine
dev-lifecycle actions (test, build, serve, registry rebuild, golden regen,
deploy, …) get one `make <target>` each — thin wrappers over the existing
`node scripts/*` commands, with `make` alone printing the list. A root
`package.json` `scripts` block was the idiomatic alternative but rejected: this
repo is install-free on purpose (DEC-003 / DEC-008 — no `node_modules`, no
lockfile, `ohm-js` vendored) and a root `package.json` invites `npm install`
and a `package-lock.json`. `make` adds nothing to install. Targets may not add
a dependency; the registry pipeline stays one atomic target.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-017-a-root-makefile-is-the-task-surface-not-a-root-packagejson)

## DEC-018 — A bare-label block header is a section, not an error
Status: active. Settled 2026-08-31, closing queue item 11; makes spec §2's "or
any custom label" true. A header whose label (before the first `,` or `@`) is
all letters, spaces and hyphens, with no digit and not opening with a kind-word,
parses as `type: 'section'` — the inert labelled container the fixed eight
section words produce — for any label. It is read **and** reported at the `note`
severity (`validate.ts` `custom-section`, per DEC-010): a coined heading could be
a typo, where the fixed eight are silent because they are a closed vocabulary.
Case is preserved verbatim (the fixed eight stay lower-cased). A digit anywhere,
or a leading kind-word missing its parameter (`RFT:`, `every:`, `build:`), keeps
it the reported error spec §5.2 / §11.1 make it — the miss loses how the block
executes, which is the line DEC-010 draws. Implemented as a grammar production
(`customSection` + `kindLead`), not a `parse.ts` reclassification, so the grammar
still owns what exists (DEC-006 / DEC-007).
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-018-a-bare-label-block-header-is-a-section)

## DEC-019 — The per-side laterality form is parenthesised: `(each arm)`
Status: active. Settled 2026-08-31, closing queue item 13b; reverses spec §4's
bare `each arm` spelling. All four laterality modes are now parenthesised —
`(split)` / `(both)` / `(total)` name how the count is performed, `(each <axis>)`
names that plus the axis it is performed across. `axis` is `arm | leg | side |
hand | direction`; `direction` is new (a rotation performed once each way, e.g.
`Around The Worlds (each direction)`). The parser also *reads* the parenthesised
per-side form now — before, `(each direction)` fell to `unreadableParen` and was
held as unknown text. Bare `each arm` / `per leg` still parse (input tolerance),
`total` still maps to `(split)`, `(both)` stays distinct; canonical output is the
parens. Cost: 9 corpus `.wdl` files reformatted, moving only the `text` field of
those 9 in `workouts.canonical.json` — no AST or summary changed. Side selectors
(`first arm`) and team words (`shared`) stay bare — a laterality-only change.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-019-the-per-side-laterality-form-is-parenthesised-each-arm)

## DEC-020 — The curated movement layer lives in PocketBase; `registry/movements.json` is its committed dump
Status: active. Settled 2026-08-31, opening the *Movements in the database —
Phase 1* epic (M0).
The ~972-entry curated movement layer (`laterality` / `defaultLaterality` /
`lateralityAxis` / `load` / `implements` / `measures` / `force` / `mechanic` /
`equipment` / `aliases` / `muscles` / `pattern`) is edited in a PocketBase
`movements` collection, not by hand-editing JSON. `registry/movements.json`
stays in the repo as the reviewable dump of that collection (`make
movements:dump`, M4) and remains the unchanged, offline, install-free file
`packages/core`, its tests and `build-canonical.ts` read. Production apps read
movements via `/api/collections/movements/records` (same-origin PocketBase);
local `make serve` answers `/api` from a mock (M7) with `registry/movements.json`
as the movements fixture. `packages/core`, the grammar and the spec are
untouched.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-020-the-curated-movement-layer-lives-in-pocketbase-registrymovementsjson-is-its-committed-dump)

## DEC-021 — An account's handle is the `@id` namespace, forced onto every workout on save; `workouts.wdlId` mirrors it
Status: active. Recorded 2026-09-01, opening the *workout library* epic (L0).
Curated public sets are owned by flagged `users` rows (`org: true`, fixed ids
from a migration, no OAuth, workouts `visibility: "public"`) — no new
collection. A new unique `users.handle` (`[a-z0-9-]+`, user-editable, random
`adjective-noun` default from committed `apps/shared/` word lists) is the `@id`
namespace prefix for **every** account. Every save writes/rewrites the workout's
`@id` line to `<owner-handle>:<slug>` (slug from an existing `@id`, else the
title; same-owner collision → deterministic suffix) — so there is no
un-namespaced saved workout and no mismatch state; copy→save re-namespaces
naturally; the L6 loader applies the same rule non-interactively to org
workouts. `workouts.wdlId` is set from the same value, indexed; `getByAnyId`
resolves a `:`-bearing `wdlId` or a 15-char record id to the same row, and the
board's `?w=` uses it. `packages/core`, the grammar and spec *semantics* are
untouched — the namespace rule is a hosting convention, with one flagged note
added beside spec §2's `@id` bullet. Deferred: handle-rename strands saved
`@id`s / share links ([topics/known-debts.md](topics/known-debts.md)); a
*platform* stays a Non-Goal.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it)

## DEC-022 — A unitless load magnitude is pounds; `wdl fmt` writes the unit in
Status: active. Settled 2026-09-01 (`6829052`), closing the "what a target
with no unit means" holding answer.
`@ <number>` with no unit reads as `<number>lb` — `parseTarget` fills `unit:
'lb'` for a bare magnitude, so the AST carries a real `load` and `wdl fmt`
rewrites `@ 95` → `@ 95lb`. Pound is the dominant convention for a load that
omits its unit, so it is a documented default (design rule 3), not a guess —
this overrides the earlier "a default is an invention" holding answer, recorded
as a correction in [topics/known-debts.md](topics/known-debts.md). Distance
still requires its unit; the unlabelled rx split is unaffected. No corpus file
uses a unitless load, so `interpretations.json` is unmoved. A unitless magnitude
on a load-less calorie machine (`15 Row`) is rule 2 — a builder-only diagnostic,
not a parse default (spec §7.1).
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-022-a-unitless-load-magnitude-is-pounds-wdl-fmt-writes-the-unit-in)

## DEC-023 — `measures` on a movement is a capability set, not a choice
Status: active. Settled 2026-09-02 (`77bff40`), withdrawing queue item V3 after
the implementation disproved its premise. No code shipped.
A registry entry's `measures` is the set of output units the movement *can* be
prescribed in, not the one it is — all four subsets are meaningful, and **both**
is correct for the three ergometers (`bike` / `row` / `skierg`). So the movement
editor **keeps its two checkboxes**; the proposed 3-way segmented control had no
meaningless state to prevent. The spec agrees (§9.3) and
`import-movement-curation.mjs` maintains the field as a per-mode independent set.
Single-select would have silently narrowed those three rows on save, switching
off `calorieUnitHints()` (rule 2 of
[DEC-022](topics/settled-decisions.md#dec-022-a-unitless-load-magnitude-is-pounds-wdl-fmt-writes-the-unit-in))
and dropping a `»` modifier pick. The rest of the epic is unaffected.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-023-measures-on-a-movement-is-a-capability-set-not-a-choice)

## DEC-024 — The token input is one composition: chips + type-ahead + a filter/select picker
Status: active. Settled 2026-09-02 with queue items V4 + V5 (`10a2b8a`).
A list-of-strings field is edited by one widget — `apps/shared/token-input.js` —
that always renders removable chips, a type-ahead entry, and a filter box over a
bounded scrolling checklist. **No count threshold and no size-driven variants**:
the review's "vocab tray for short lists, show-15-then-More for long ones" was
dropped because a filterable, `max-height`ed picker reads the same at 11 terms
and at 1100, so a second layout costs a reader for nothing. The only thing that
varies is a vocabulary's *absence* (no vocab → chips + free text, as `aliases`).
`allowCustom` is per field — open for equipment / patterns / aliases / related /
same-as, **closed for muscles** (the body map has one path per id and the
registry build fails on anything else), and a refused token stays visible in the
box rather than being cleared. Both popups sit in normal flow so neither can
overflow a hosting modal. Vocabulary is `string[]` or a (possibly async)
function, which is what lets V8 swap in a `/api` fetch and lets a host pass a
list it already holds.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-024-the-token-input-is-one-composition-chips--type-ahead--a-filterselect-picker)

## DEC-025 — Equipment & movement patterns are a DB-backed vocabulary layer; `registry/{equipment,patterns}.json` is the committed dump
Status: active. Settled 2026-09-02 with queue item V6 (`370b2d0`), opening
Stage C. The move [DEC-020](#dec-020--the-curated-movement-layer-lives-in-pocketbase-registrymovementsjson-is-its-committed-dump)
made for movements, applied to the two **open** vocabularies the movement editor
offers: `equipment` and `patterns` PocketBase collections, one row per term
(`termId` / `name` / `synonyms` / `scope` / nullable `user`), with
`registry/equipment.json` (29) and `registry/patterns.json` (11) as the
committed dump *and* the offline fallback V8's fetch falls back to. The
alternative was a hardcoded list edited in JS — **literally what V5 shipped as
the interim** (`apps/shared/vocab.js`) — which is wrong for a field whose
`allowCustom` is true: a curator's new term lands in the movement but never in
the picker, so the next curator types it again, differently. **Muscles stays a
file**: a closed 19-term set whose real limit is the body-map SVG's one
hand-drawn path per id, so a new muscle is a code change either way. The rule is
*open vocabularies go in the database, closed ones stay files*. Entry shape is
`{ id, name, synonyms }` matched to `registry/muscles.json` — **not** the
`label` the queue note asked for — and a pure case variant is not a synonym.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-025-equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump)

## DEC-026 — The inline "＋ new term" slugs by lowercase + trim + collapse whitespace, keeping typed hyphens
Status: active. Settled 2026-09-02 with queue item N1 / V9 (`2a534b6`). A
curator's typed term becomes a `termId` of `text.trim().toLowerCase()` with
internal whitespace collapsed to one space — **spaces are not hyphenated**.
`registry/equipment.json` keeps spaces (`medicine ball`) and
`registry/patterns.json` uses hyphenated compounds (`elbow-flexion`); no single
transform is the house form for both, and the curator is filtering the existing
list as they type, so preserving what they type follows the convention in front
of them. The row is *withheld* when the text folds (case / space / hyphen /
underscore stripped) to an existing term, so the looser slug only ever governs
what is written, not whether writing is offered; the `termId` unique index is
the real guard.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-026-the-inline--new-term-slugs-by-lowercase--trim--collapse-whitespace-keeping-typed-hyphens)

## DEC-027 — Movement sets are a PocketBase collection on the workouts pattern; `localStorage['wdl.sets']` is retired
Status: active. Settled 2026-09-02 with the movement-sets database epic (S0).
The builder's compose-by-hand movement **sets** — a flat `{name: [ids]}` map in
`localStorage['wdl.sets']`, written only by `saveSets()` in `builder.js` — become
a `movement_sets` PocketBase collection built on the `workouts` pattern, not the
vocab pattern: `owner` (relation, required, cascade), `name`, `setId` (text,
unique index — the `<owner-handle>:<slug(name)>` namespaced key, the
`workouts.wdlId` analog), `movements` (ordered json array of registry ids, the
value the `text/wdl-movement-id` drag payload carries), `visibility`
(`private|unlisted|public`, default `private`), an optional `description` column
carried now against a later migration, the two autodates; rules are the
`workouts` rules (list/view `owner = @request.auth.id || visibility != "private"`,
owner-only writes), `down` drops the collection. **Two scopes only —
`org-library` and `user` — and no `scope` column:** scope is derived from the
owner (an L1 org row vs a person) plus `visibility`, exactly as for `workouts`.
There is no `global` tier, the one place this differs from
[DEC-025](#dec-025--equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump):
a vocabulary term is applied everywhere by default and needs an ownerless
first-party row, whereas a set is always a named list attributable to its maker,
so nothing is ownerless. `setId` is forced on every create *and* update like
`workouts.wdlId` ([DEC-021](#dec-021--an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it)),
with a `-2`/`-3` suffix on a same-owner clash, and — Chris's explicit call — is
**re-slugged on rename** rather than frozen at create; a set therefore inherits
the handle-rename staleness debt DEC-021 already carries for workout `@id`s
([topics/known-debts.md](topics/known-debts.md)). **Nothing ships at v1:** no
committed `registry/movement-sets.json`, no `make sets:load` loader, no authored
first-party sets — a repertoire is reference you compose from, so the
whiteboard-at-rest constraint does not bind it and the registry-dump machinery
is built only if first-party sets ever appear. `localStorage['wdl.sets']` is
retired with no migration (zero rows to carry); sets become signed-in-only, the
palette modal's "Sets" section hidden when signed out, no `localStorage`
fallback. The `movement-sets.json` export/import carrier stays — this decision
**reopens** the "file format for palette 'sets'" Non-Goal
([topics/deliberately-not-done.md](topics/deliberately-not-done.md)) in full, the
way DEC-020 / 021 / 025 recorded their reversals. The goals epic (DEC-028,
G0–G4) promotes `localStorage['wdl.goals']` on the parallel vocab pattern with a
`global` scope — a sibling decision, not this one.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-027-movement-sets-are-a-pocketbase-collection-on-the-workouts-pattern-localstoragewdlsets-is-retired)

## DEC-028 — Goals are a PocketBase collection on the vocab scope model; `localStorage['wdl.goals']` is retired
Status: active. Settled 2026-09-03 with the goals database epic (G0),
opening tasks G0–G4. Docs-only; no code shipped.
Saved goal rulesets move from `localStorage['wdl.goals']` (a flat
`{name: source}` map in `builder.js`) to a `goals` PocketBase collection on the
[DEC-025](#dec-025--equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump)
vocabulary model — `title` / `goalId` (unique) / `source` / `scope` / nullable
`user` / autodates. **Two scopes, `global` and `user`, with a real `scope`
column** — unlike its sibling
[DEC-027](#dec-027--movement-sets-are-a-pocketbase-collection-on-the-workouts-pattern-localstoragewdlsets-is-retired):
a `global` ruleset is applied by default everywhere, so it needs ownerless
first-party rows; there is no `org-library` tier (Chris: Hyrox / CrossFit have
no given rules to enforce). `examples/goals/*.wdlg` stay the committed `global`
source, ingested byte-identical by `make goals:load` (the L5/L6 loader shape);
`rotate-muscles.wdlg` is preserved verbatim. `goalId` is `wdl:<slug>` for
`global`, `<owner-handle>:<slug(title)>` for `user` (re-slugged on rename, so
`user` rows inherit the handle-rename staleness debt). `localStorage['wdl.goals']`
is retired with no migration; saved rulesets become signed-in-only. No Non-Goal
reversal — `.wdlg` was always a real format; nothing in `packages/core`, the
grammar or the spec moves.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-028-goals-are-a-pocketbase-collection-on-the-vocab-scope-model-localstoragewdlgoals-is-retired)

## DEC-029 — Soft delete is a nullable `deleted` timestamp, hidden by server rules; hard delete is retired
Status: active. Settled 2026-09-05 (`ae6c469`), opening the *Soft delete across
records* epic (queue task D0). Docs-only; no code shipped.
`workouts` / `movements` / `movement_sets` / `goals` each get a nullable
`deleted` `date` (`null` = live, a timestamp = when it was soft-deleted). The
four collections' **list/view rules** AND in `deleted = null` so a tombstone is
invisible to every reader — Chris's call over a client-only filter; create /
update / delete rules are untouched so the owner can set and clear `deleted`.
Hard `DELETE` is retired — `remove*` and the new movements delete path become
`PATCH { deleted }`, no `purge*`. The dump (`scripts/movements-from-db.mjs`)
must exclude `deleted != null` so `packages/core` never sees a soft-deleted
movement. `movement_sets.setId` / `goals.goalId` / `movements.movementId` unique
indexes become **partial** (`WHERE deleted IS NULL`) so a deleted row frees its
natural key; `workouts.wdlId` is already non-unique. `equipment` / `patterns`
deferred. D1–D6 implement it.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-029-soft-delete-is-a-nullable-deleted-timestamp-hidden-by-server-rules-hard-delete-is-retired)

## DEC-084 — Anyone signed in can report what is shared, and an admin hides it or blocks the person
Status: built 2026-12-31 on Chris's pick. Needs a database step.
A Report button where somebody's workout or session shows, one report a person and thing, with a reason. The WEX
mailbox gets one email for each thing, and an admin a page with who reported and why. Nothing hides itself. Only an organization's movement
sets are listed for everyone.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-084-anyone-signed-in-can-report-what-is-shared-and-an-admin-hides-it-or-blocks-the-person)

## DEC-088 — A visitor's address is believed from the proxy alone
Status: live since 2027-01-02, the hook and the setting.
Behind DreamHost's proxy PocketBase's request limit counts every visitor as one. Trusting the proxy's `X-Forwarded-For` tells them apart,
and a hook takes that header from requests that come straight to port 8090, where anybody could make one up.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-088-a-visitors-address-is-believed-from-the-proxy-alone)

## DEC-082 — A workout's text can be changed wherever it is shown, and goes along as text
Status: built 2026-12-31 on Chris's ask.
The front page's box opens in the builder, and the board changes any workout's text in place: Done, and it is
ready to run. Nothing saved is touched by either. The builder takes a text in its address, `#<source>`, as the board does.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-082-a-workouts-text-can-be-changed-wherever-it-is-shown-and-goes-along-as-text)

## DEC-081 — A Tabata is read into the blocks it stands for, one for each movement
Status: built 2026-12-30 on Chris's ask, WDL 0.4.
`Tabata` over movements, or `Tabata Row` on one line, is 8 rounds of `work 20s` and `rest 10s` for each
movement, or with the times and rounds that are written. `fmt` writes the blocks. `RFT 4` is `4 RFT`.
--> [topics/settled-decisions.md](topics/settled-decisions.md#dec-081-a-tabata-is-read-into-the-blocks-it-stands-for-one-for-each-movement)

## DEC-080 — A block header may leave its colon out where its words can be nothing else
Status: built 2026-12-30 on Chris's ask, WDL 0.3.
`AMRAP 12`, `21-15-9` or `Strength` with work under it reads exactly as with the colon, and `fmt` writes it.
A dash still says step, so no formatted text can come to read differently. What could be work stays a step,
and the checker says so.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-080-a-block-header-may-leave-its-colon-out-where-its-words-can-be-nothing-else)

## DEC-079 — An account can be deleted for good, and a deleted session is emptied
Status: built 2026-12-30 on Chris's yes. The first of two steps, without a database step.
*Delete my account* in the settings erases the account and all it owns. A session that is deleted keeps its row, so that a
device that still has it waiting is refused, and nothing of what was in it. Workouts, sets and goals are still only hidden.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-079-an-account-can-be-deleted-for-good-and-a-deleted-session-is-emptied)

## DEC-065 — A session is private until its owner shares it, and others get a copy written for them
Status: built 2026-12-29 on Chris's ask.
The `sessions` rows stay their owner's alone. `sessions.shared` holds what others may see, without the
notes and the time of day, and the view `public_sessions` shows it. A setting says what new sessions
start as, private unless changed. A page for each person, `apps/people/`, and for settings.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-065-a-session-is-private-until-its-owner-shares-it-and-others-get-a-copy-written-for-them)

## DEC-074 — A front page for people who don't know the app, and Browse for those who do
Status: built 2026-12-29 on Chris's pick.
`/` is `apps/home/`, with pictures of the real apps and a workout to run without an account. A browser
that has used the apps goes on to Browse, and `/?home` shows the page anyway. Replaces Browse at `/`.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-074-a-front-page-for-people-who-dont-know-the-app-and-browse-for-those-who-do)

## DEC-070 — A workout's public sessions are found by the first line of what is shared
Status: built 2026-12-29 on Chris's ask.
A workout's page says how many public sessions there are and by how many people, and links to them,
newest day first, at `apps/people/?w=<id>`. Asked of `public_sessions` as it was: no database change.
Private sessions aren't counted.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-070-a-workouts-public-sessions-are-found-by-the-first-line-of-what-is-shared)

## DEC-051 — A session saved to an account is its owner's alone, and is kept on the device until the server answers
Status: active. Chris asked for saving to an account and progress over time, 2026-12-27; the shape is ours.
A `sessions` collection holds one `.wdlr` a row. No one else can read it. Showing one to others is DEC-065.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-051-a-session-saved-to-an-account-is-its-owners-alone-and-is-kept-on-the-device-until-the-server-answers)

## DEC-050 — One record of a session: the times are in the `.wdlr`, and JSON is printed from it
Status: active. Chris asked for every timing, the weights and a JSON file, 2026-12-27; the shape is ours.
`times:` holds how long each movement took each time it came round, totals are sums and
never stored, and a time nobody observed is recorded over the movements that share it.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-050-one-record-of-a-session-the-times-are-in-the-wdlr-and-json-is-printed-from-it)

## DEC-083 — A pick is a reading of the workout, given before the start and kept in the record
Status: built 2026-12-31 on Chris's ask.
Where a workout says `Run or Row`, the panel that asks for the weights asks which, for every round or
for each. The board, the watch and the times then name that one. `choices:` in a result, WDL 0.5.
Nothing is added to press during a workout.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-083-a-pick-is-a-reading-of-the-workout-given-before-the-start-and-kept-in-the-record)

## DEC-085 — A forgotten press gets an estimate that the person takes, beside the time that was measured
Status: built 2027-01-01 on Chris's ask.
Where several movements share one time, editing the session shows each one's trend and how the time likely splits,
by their pace in the rounds that were timed. Taken, it is `, about 0:47` under `together`, WDL 0.6, and in no sum.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-085-a-forgotten-press-gets-an-estimate-that-the-person-takes-beside-the-time-that-was-measured)

## DEC-086 — One press skips a round, and the record says it wasn't done
Status: built 2027-01-01 on Chris's ask. The watch app doesn't have it.
*Skip round 3* on the board goes on to the next round, and Back takes it back. Each movement of it is `, skipped` in the record, which no sum,
trend or estimate counts. Any round or movement can be marked afterwards. First built for doing things out of order, which isn't what Chris meant.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-086-one-press-skips-a-round-and-the-record-says-it-wasnt-done)

## DEC-087 — What a workout is filtered by is worked out once, and stored beside its text
Status: built 2027-01-02, stage 2 of the browse plan.
`describe()` in the core gives the format and the movements, and every save stores them in one JSON column, `facts`, with a mark of the text they are of.
Facts of another text count as none. A movement stands for all with its words in the name, except Row. *Without Run* keeps `Run or Row`. No duration.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-087-what-a-workout-is-filtered-by-is-worked-out-once-and-stored-beside-its-text)

## DEC-092 — A rest with a dash is the same rest as without one
Status: built 2027-01-02, on Chris's report. WDL 0.10.
`- rest 3min`, `3min rest` and `- 3min rest` are `rest 3min`, and `fmt` writes that. They were a timed movement called "rest", which waited for a press and came after the last round too.
Space pauses a rest, but not with the second half of a double press.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-092-a-rest-with-a-dash-is-the-same-rest-as-without-one)

## DEC-091 — The browse page opens on one org, and the org and the type are one pill each
Status: built 2027-01-02, after Chris found the filters of DEC-087 hard to discover.
*Org* on CrossFit and *Type* on All, one row, each a pill that opens its list. `START` in `browse-model.js` sets the two. A search looks in every org. The best known come first.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-091-the-browse-page-opens-on-one-org-and-the-org-and-the-type-are-one-pill-each)

## DEC-096 — The logo's E is the watch's three bars: done, now and ahead
Status: built 2027-01-02, on Chris's picks. May be temporary.
Green, blue and gray, as on the watch. `apps/shared/logo.svg`, above the headline on the front page with "Workout EXchange" under it, and in the other pages' headers. In the browser tab, a W over the same bars.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-096-the-logos-e-is-the-watchs-three-bars-done-now-and-ahead)

## DEC-094 — The rest between sets: on the line, once for all of them, or given before the start
Status: built 2027-01-02 on Chris's ask. WDL 0.11.
`rest 2min between sets`, for the workout or a block; with no length it is asked for before the start. After each round of a superset (`superset x3:`), and not in work for time or on a clock.
`- 10 Back Squat, rest 3min` with no sets rests after the step, which reverses a part of DEC-042. The board gives such a rest a row of its own, and says when something isn't acted on.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-094-the-rest-between-sets-on-the-line-once-for-all-of-them-or-given-before-the-start)

## DEC-093 — Sets, reps and weight in one go, and a weight is known by its unit
Status: built 2027-01-02 on Chris's ask. WDL 0.11.
`5x5x225lb Back Squat`. Sets first, always. `21 Thrusters 95lb` needs no `@`. `fmt` writes it.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-093-sets-reps-and-weight-in-one-go-and-a-weight-is-known-by-its-unit)

## DEC-090 — A weight for each implement is said once, on a line of its own
Status: built 2027-01-02, on Chris's pick of the notation. WDL 0.8.
`loads: KB 50lb, DB (women 35lb / men 50lb), box 24in`, for the workout or for a block. By the implement in the name, then by the movement list.
Where two fit, or the movement is done without one too, the step has no weight and `check` asks. A step's own weight wins. `fmt` keeps the line.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-090-a-weight-for-each-implement-is-said-once-on-a-line-of-its-own)

## DEC-089 — The WEX library holds strength and endurance workouts, and lifting is found under Strength
Status: built 2027-01-02, the first part of stage 3 of the browse plan; Chris approved the list of 42.
A fifth library account, `wex`, with its files in this repo. Sets of reps and a percentage of a max read as *Strength*, and a repeated distance with a rest as *Intervals*.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-089-the-wex-library-holds-strength-and-endurance-workouts-and-lifting-is-found-under-strength)

## DEC-040 — A set count goes in front of any amount, and a unit is one word however it is attached
Status: active. Settled 2026-12-26.
`3x8-12`, `3x30s`, `4 x 500m`, `3 sets of 10` and `3xmax` are one rule: a set
count, then an amount. Units have one vocabulary and one duration rule across
steps, headers, rests and caps, so `5k Run`, `30-second Plank` and
`AMRAP 20 min:` read. The tree is unchanged, and canonical output still writes the
trailing `x3`.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-040-a-set-count-goes-in-front-of-any-amount-and-a-unit-is-one-word-however-it-is-attached)

## DEC-041 — An amount after the movement is read, and written back in front of it
Status: active. Chris's call, 2026-12-26.
`Back Squat 5x5`, `Plank 3x30s` and `Run 5k` read as `5x5 Back Squat` and the rest
do, and `fmt` writes the amount first. It takes a set count or a unit; a bare
number at the end stays in the name.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-041-an-amount-after-the-movement-is-read-and-written-back-in-front-of-it)

## DEC-042 — A rest on a sets line is the rest between the sets
Status: active. Chris's call, 2026-12-26.
`5x5 Back Squat, rest 3min` is the block `5 sets:` over the step and the rest:
same cues, total and export. Without a set count it was held and reported until DEC-094.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-042-a-rest-on-a-sets-line-is-the-rest-between-the-sets)

## DEC-049 — A run on a step, `8..1 Burpee`, is ±1 each round with a stated end
Status: active. Chris, 2026-12-27.
One mechanism, `perRound`, with the run's end kept beside it. `fmt` keeps the spelling
that was written, and a run whose length is not the number of rounds is an error.
Listed here with the other step-line decisions.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-049-a-run-on-a-step-81-burpee-is-1-each-round-with-a-stated-end)

## DEC-053 — In `A or B`, what follows the last alternative is said of all of them
Status: active, 2026-12-28.
Unless an earlier alternative says that thing for itself. An alternative with no amount
takes the first one's whole amount. Each line of a `choice:` block is about that line.
`packages/core/src/options.ts` is the only place that decides it.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-053-in-a-or-b-what-follows-the-last-alternative-is-said-of-all-of-them)

## DEC-043 — GitHub is the primary repository
Status: active. Chris's call, 2026-12-26.
`tautologistics/workout-description-language` on GitHub is where `main` lives and
what `origin` means. The Gitea repo it used to mirror is archived and the mirror
is gone, so a push to GitHub stays.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-043-github-is-the-primary-repository)

## DEC-044 — A push to `main` publishes the static apps
Status: active, and running since 2026-12-26. Chris's ask (the pattern Talespinner
uses).
Tests on GitHub, then one SSH call: the VPS builds the tested commit, swaps it in
with one rename, checks it, and rolls back on failure. Landing on `main` is
therefore publishing. Migrations and hooks are not part of it (DEC-069), and a
run names the ones that are waiting.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-044-a-push-to-main-publishes-the-static-apps)

## DEC-069 — Database changes are applied from the Deploy workflow, on Chris's word, with a way back
Status: built 2026-12-29 on Chris's ask.
The Deploy workflow run by hand with "database" ticked: rehearse on a copy, stop, snapshot,
apply, check, and put everything back if a step fails. A push can't start it. `make deploy:db`
stays as the way without GitHub.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-069-database-changes-are-applied-from-the-deploy-workflow-on-chriss-word-with-a-way-back)

## DEC-067 — The session that opens a pull request has a subagent review it
Status: active, Chris's rule, 2026-12-29.
The session starts a fresh reviewer, then goes through what it found and acts on it. A review on
GitHub did this for under two hours and was taken out, because it used credits Chris needs elsewhere.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-067-the-session-that-opens-a-pull-request-has-a-subagent-review-it)

## DEC-054 — Browsers check for a new version of every file they hold
Status: built 2026-12-28 on Chris's yes; needs `make deploy:db`.
A PocketBase hook sends `Cache-Control: no-cache` on the site's files, so a publish can't leave
a browser with new modules beside old ones. Listed here with the publishing it completes.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-054-browsers-check-for-a-new-version-of-every-file-they-hold)

## DEC-058 — One line's tools at a time, and its numbers come from its text
Status: built 2026-12-28, part 3 of the editor redesign.
Rows are plain text on one line each. Picking one opens its tools, under it or docked at the foot of
a phone's screen: the text, − and + on every number in it, what it can take, and where it goes.
Rows drag by their dots with pointer events, so a finger works.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-058-one-lines-tools-at-a-time-and-its-numbers-come-from-its-text)

## DEC-057 — On a phone the board shows one thing at a time, and the steps are the button
Status: built 2026-12-28 on Chris's yes to a mockup.
The movement you are on and one clock fill the screen, with the next movement named under them and two
rows of bars for the round and the movement in it (2026-12-30). A tap anywhere
on the steps is Next, unless a clock moves the board on or it is paused. Start asks for the whole
screen. Larger screens keep the workout as written, with a marker.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-057-on-a-phone-the-board-shows-one-thing-at-a-time-and-the-steps-are-the-button)

## DEC-062 — Start counts down first, and the workout begins when the countdown is out
Status: built 2026-12-29 on Chris's ask.
Ten seconds unless another length, or Off, is chosen beside Start; the device remembers it. Next
skips it and Cancel calls it off. No time in the record includes it. No sound, and none when
resuming.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-062-start-counts-down-first-and-the-workout-begins-when-the-countdown-is-out)

## DEC-063 — A timed movement waits for a press, unless a clock brought you to it
Status: built 2026-12-29 on Chris's ask.
Its time is for the movement and not for getting there. The board shows the whole of it and starts it
on a press, and goes on by itself when it is out. No wait after the start or a rest, in a block that
is all clocks, or on a cadence, where the interval starts it. Getting there is recorded as a rest.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-063-a-timed-movement-waits-for-a-press-unless-a-clock-brought-you-to-it)

## DEC-055 — Every edit in the builder is a step, and the draft stays on the device
Status: built 2026-12-28, part 1 of the editor redesign Chris chose that day.
Undo covers every edit and every workout opened, and brings back what Save writes to. An unsaved
draft survives a reload, a sign-in and a closed tab, for the account that wrote it.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-055-every-edit-in-the-builder-is-a-step-and-the-draft-stays-on-the-device)

## DEC-056 — An edit in the outline is a move in the tree, and it is read back
Status: built 2026-12-28, part 2 of the editor redesign.
Moving, adding, dropping, copying and deleting are one operation in `edit.ts`: put this in that block
at this place. The result is parsed again, and gets indentation where it would mean something else.
An emptied block keeps a `-` line.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-056-an-edit-in-the-outline-is-a-move-in-the-tree-and-it-is-read-back)

## DEC-045 — `public` is listed, `unlisted` opens by its link
Status: active. Chris agreed, 2026-12-26, and applied it with `make deploy:db` the same day.
A list or search holds your own rows and `public` ones; a record id also opens an
`unlisted` one. `linkKey()` picks the key a link carries. Same for movement sets.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-045-public-is-listed-unlisted-opens-by-its-link)

## DEC-046 — The VPS pushes each night's snapshot to Wasabi and Backblaze B2, with keys that can only add
Status: built 2026-12-26 on Chris's ask and run by hand from the VPS, not switched on at night yet. He chose the two services and
encryption; the choices still open in `deploy/README.md` §9 are his.
One cron line for each service checks tonight's snapshot, encrypts it with age to a
public key, and uploads it. The private key is never on the VPS, and nothing is sent
unencrypted. A run knows one service, so neither can stop the other. The keys can add files and the
services do the expiring. Chris wants no monitoring service, so a failed run shows only in
`s3.log`.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-046-the-vps-pushes-each-nights-snapshot-to-wasabi-and-backblaze-b2-with-keys-that-can-only-add)

## DEC-047 — Breakfast Club is a library account whose workouts are only in the database
Status: active. Chris, 2026-12-27.
The fourth library account is in the code and the migrations; its workouts are public on
the site and never in this repo. `make workouts:load` takes `--from <folder> --library <handle>`.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-047-breakfast-club-is-a-library-account-whose-workouts-are-only-in-the-database)

## DEC-048 — An admin may save over an organization's workout, and the builder asks which every time
Status: built 2026-12-27 on Chris's ask; needs `make deploy:db`.
With an organization's workout open, an admin has two save buttons: one updates it and
keeps its ID under the organization's handle, one makes a copy of their own, as before.
The server allows the first for `users.admin` on rows whose owner is an `org`, and only
for the title, text and ID. `make workouts:load` still overwrites such an edit unless
`make workouts:dump` is run first (DEC-052).
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-048-an-admin-may-save-over-an-organizations-workout-and-the-builder-asks-which-every-time)

## DEC-068 — The watch walks a list WEX prepared, and hands back presses in a link
Status: written 2026-12-29 as a proof of concept, compiled and run once on a Fenix 7 Solar the same day, with no full workout done yet.
The Garmin app in `watch/garmin/` reads no WDL and works out no times. It gets a prepared list, and has
the phone open the board with the presses in the address, where the session is saved as any other. A test
runs the watch's own cursor against the rules in `session.js`.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-068-the-watch-walks-a-list-wex-prepared-and-hands-back-presses-in-a-link)

## DEC-071 — One number for the language, and a record that is measured
Status: active, 2026-12-29. Both parts of the plan are built.
`packages/core/src/version.ts` holds it. It goes up in the pull request that changes the language, and
the suite fails if a reading moves without it. `make versions` asks the earlier parsers which version
first read each form. Workouts carry no version line; a saved session does. A file that names an older
version is read by the current parser and told what changed, and one from a newer version is never written over.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-071-one-number-for-the-language-and-a-record-that-is-measured)

## DEC-072 — One small button beside the title copies the link
Status: built 2026-12-29 on Chris's ask.
Two overlapping squares, the same on every page that shows something others can open, from
`apps/shared/copy-link.js`. The link works for whoever gets it, so where nobody else could open
the thing there is no button.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-072-one-small-button-beside-the-title-copies-the-link)

## DEC-095 — Every saved workout has a page, and that is the link to give
Status: built 2027-01-02 on Chris's ask.
`apps/browse/?w=` opens any workout that the server gives whoever asks, and not the libraries' alone. The builder's copy button gives
that page, and the board links to it beside the title. The board's own copy button goes on giving the board.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-095-every-saved-workout-has-a-page-and-that-is-the-link-to-give)

## DEC-066 — After a bare number, `fmt` writes a set count behind a comma
Status: active. Built 2026-12-29 on Chris's yes to fixing the lost sets.
`5x5 Back Squat @ RPE 8` comes out as `5 Back Squats @ RPE 8, 5 sets`. `@ RPE 8 x5` came out before,
and read back as eight sets of five. After RPE, RIR, zone, level and tempo, text already written that
way reads as five sets again.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-066-after-a-bare-number-fmt-writes-a-set-count-behind-a-comma)

## DEC-064 — A block goes around lines, away, or into another type, and its lines stay
Status: built 2026-12-29, part 6 and the last of the editor redesign.
Group puts any picked lines in a block where the first of them stands. Ungroup takes the block away.
What a block can be made into comes from the grammar's kinds, and the change keeps what the line says
besides.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-064-a-block-goes-around-lines-away-or-into-another-type-and-its-lines-stay)

## DEC-077 — Some of what was sent to the watch always stays there, and no workout has a star
Status: built 2026-12-30 on Chris's words.
A workout sent to the watch can be marked to stay, up to 20, beside the ten sent last. It is a mark on what was
sent, with its weights, and not on the workout in WEX.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-077-some-of-what-was-sent-to-the-watch-always-stays-there-and-no-workout-has-a-star)

## DEC-078 — The app in Garmin's store is a listing of its own, and WEX links to it from one setting
Status: built 2026-12-30 on Chris's ask to have it in the store; submitted the same day, and public since 2026-12-31.
The listing's words, pictures, watches and id are in the repo, and one command packs them. It is for 74
models, each tried in Garmin's simulator. Four pages link to it, all with the address in `WATCH_APP`. Once Chris approves a version, GitHub
makes a release with the app and the texts to paste. It never uploads: Garmin's terms are against that.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-078-the-app-in-garmins-store-is-a-listing-of-its-own-and-wex-links-to-it-from-one-setting)

## DEC-076 — GitHub compiles the watch app without a login, and builds it for the watch with one
Status: built 2026-12-30 on Chris's ask; the signed build has run, and its file is on Chris's watch.
Pull requests are compiled with no secret in reach. Only `main` can use the key, and Garmin's files are
never cached or uploaded, because the repo is public and the agreement forbids passing them on.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-076-github-compiles-the-watch-app-without-a-login-and-builds-it-for-the-watch-with-one)

## DEC-075 — A watch is connected to an account by a tap on the phone, and has a token of its own
Status: decided 2026-12-29 on Chris's yes; built 2026-12-30, and it connected Chris's watch that day.
The watch opens WEX on the phone, and whoever is signed in there compares a number and presses Connect. The
token it gets fetches the workouts the person sent and adds the ones done, and opens nothing else.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-075-a-watch-is-connected-to-an-account-by-a-tap-on-the-phone-and-has-a-token-of-its-own)

## DEC-073 — A workout's text is colored by what each part is, the same everywhere
Status: built 2026-12-29 on Chris's ask; the colors are Chris's pick of three.
Blocks, amounts, weights and rest each have a color, in the builder's rows and text and wherever a
workout is shown, but not on the board. The parts come from the text alone, without the core, and a
test holds them to the parser.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-073-a-workouts-text-is-colored-by-what-each-part-is-the-same-everywhere)

## DEC-061 — One sheet adds lines and swaps movements, and Movements is a window of its own
Status: built 2026-12-29, part 5 of the editor redesign.
Type `20 wall ball 14lb`, press Enter, and go on with the next line. Swap uses the same sheet and
keeps the count and the weight. Movement sets and the admin's movement tools moved to their own
window, Chris's pick. Since 2027-01-02 the workout's own Add is a link under the last block, and a
workout without a name shows a placeholder for one.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-061-one-sheet-adds-lines-and-swaps-movements-and-movements-is-a-window-of-its-own)

## DEC-060 — The text stands beside the blocks, and on a phone the rest is a drawer
Status: built 2026-12-29, part 4 of the editor redesign.
On a computer the margin has the tabs Text, Analysis and Reads as, next to the blocks. On a phone
Blocks and Text take turns, and Analysis and Reads as are in a drawer that a small body map in the
corner opens. Save is a button in the header.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-060-the-text-stands-beside-the-blocks-and-on-a-phone-the-rest-is-a-drawer)

## DEC-059 — An ID is which workout it is, so another ID saves a new one, and the `@id` line says whose
Status: built 2026-12-29 on Chris's ask; needs `make deploy:db`.
Saving under a changed ID adds a workout and leaves the one that was open alone; changing an ID is
an action of its own. An admin picks where a save goes, their own workouts or an organization, and the
prefix on the `@id` line is that pick. A new one under an organization is public.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-059-an-id-is-which-workout-it-is-so-another-id-saves-a-new-one-and-the-id-line-says-whose)

## DEC-052 — `make workouts:dump` copies the site's library workouts back into their files
Status: built 2026-12-28 on Chris's yes.
Run it before a load, and edits made in the builder are in the files. A note in each folder says
what both sides last agreed on; when both changed, the site's text wins and yours is kept as
`.wdl.old`. It can't write the outside library into this repo.
-> [topics/settled-decisions.md](topics/settled-decisions.md#dec-052-make-workoutsdump-copies-the-sites-library-workouts-back-into-their-files)
