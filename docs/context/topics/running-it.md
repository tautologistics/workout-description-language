# Running it

The routine actions have a **root `Makefile`** as their single surface — run
`make` (or `make help`) for the list. It is thin wrappers over the `node
scripts/*` commands below, which still run directly; the Makefile is
discoverability, not new build logic. Choice recorded in
[settled-decisions.md](settled-decisions.md); a Makefile (not a root
`package.json`) because the repo is install-free and a `package.json` invites a
lockfile.

```bash
make test        # npm --prefix packages/core test — ~2064 tests, 0 pending, ~10s
make build       # node scripts/build-web.mjs — emit the core as browser modules
make serve       # build, then node scripts/serve.mjs 8081  (override PORT=NNNN; WDL_MOCK_API=0 to disable the mock /api)
make registry    # node scripts/build-canonical.ts — rebuild registry/ from its sources
make goldens     # regenerate the golden files, then show what moved
make aliases     # node scripts/check-aliases.mjs — names two records answer to, and who wins
make watch:plans # node scripts/watch-plans.mjs — the workouts built into watch/garmin/ (FILES="a.wdl b.wdl", or the usual four)
make corpora     # node scripts/describe-corpora.mjs — are SOURCES.json/.md still right
make curation:sheet          # export-movement-curation.mjs curation-sheet.csv — the modifier hand-pass sheet
make curation:check CSV=x.csv  # import-movement-curation.mjs x.csv — dry-run report, nothing written
make curation:apply CSV=x.csv  # import-movement-curation.mjs x.csv --apply — land it into registry/movements.json
make movements:load  # movements-to-db.mjs — idempotent upsert of registry/movements.json into the movements collection over /api
make movements:load:dry  # the same, --dry-run: counts created / updated / unchanged, writes nothing. Reads .env through make, so no export step
make movements:dump  # movements-from-db.mjs — dump the movements collection back to registry/movements.json (ARGS=--dry-run / --check)
make workouts:load   # workouts-to-db.mjs — idempotent upsert of examples/workouts/**/*.wdl into the workouts collection over /api + regenerate fixtures (ARGS=--dry-run)
                     # ARGS="--from <folder> --library breakfast-club" loads a library kept outside the repo, no fixtures (DEC-047)
make workouts:dump   # workouts-from-db.mjs — the way back: run it before a load, or the load undoes edits made in the builder (ARGS=--dry-run)
                     # ARGS="--to <folder> --library breakfast-club" for the library kept outside the repo (DEC-052)
make vocab:load      # vocab-to-db.mjs — idempotent upsert of registry/{equipment,patterns}.json into the equipment + patterns collections over /api (ARGS=--dry-run)
make deploy      # node scripts/deploy-web.mjs — static apps into pb_public/  (WDL_DEPLOY_SSH defaults to <ssh-alias> — see "## Hosting")
make deploy:dry  # same, rsync with -n
make deploy:db   # rsync deploy/pocketbase/pb_migrations/*.js and pb_hooks/ to the VPS + restart PocketBase to apply
make test:deploy # the two scripts that run on the VPS, deploy.sh and backup-to-s3.mjs, against a pretend one, and the cache hook (Linux, with age installed; ~30s). WDL_TEST_POCKETBASE=<binary> also asks a real PocketBase about the hook
make deploy:unit # install deploy/pocketbase/pocketbase.user.service on the VPS, daemon-reload, restart (since 2026-11-21, SEC-7)
make backups:pull  # rsync the VPS DB backups off the box into db-backups/ (WDL_BACKUP_DIR; no --delete)
make backups:check # is a downloaded snapshot fit to restore? FILE=path, default the newest in db-backups/
make clean       # rm -rf build pairs.json curation-sheet.csv
make install     # prints "nothing to install" — the repo is install-free, on purpose
```

Multi-word targets use a `:` namespace separator (`curation:sheet`,
`movements:load`, `workouts:load`, `vocab:load`, `deploy:dry`, `deploy:db`, `backups:pull`) — GNU Make needs it
backslash-escaped in the `Makefile` (`curation\:sheet:`), typed plain on the
command line (`make curation:sheet`). Single-word targets (`test`, `build`,
`serve`, `deploy`, …) are unchanged.

**A `.env` feeds the database + deploy targets** *(since 2026-09-02)*. The
Makefile does `include .env` inside an `ifneq (,$(wildcard ./.env))` guard (so
a missing file is silent — no behaviour change) then a bare `export`, so any
`WDL_PB_URL` / `WDL_PB_ADMIN_TOKEN` /
`WDL_PB_ADMIN_EMAIL` / `WDL_PB_ADMIN_PASSWORD` / `WDL_PB_ADMIN_COLLECTION` /
`WDL_DEPLOY_SSH` / `WDL_DEPLOY_DIR` / `WDL_BACKUP_DIR` set there reaches the
`node scripts/*` recipe environment with no inline `VAR=… make …` prefix. Copy
**`.env.example`** (committed, all keys commented with guidance) to **`.env`**
(git-ignored — `/.env` in the root `.gitignore`) and fill in what a run needs.
GNU Make parses the file, so values take **no quotes, no `#` mid-value, no
`$`**. Precedence: `make VAR=x <target>` (a make argument) overrides `.env`;
`.env` overrides the Makefile's `?=` defaults and a `VAR=x make` shell prefix.
Nothing about running against the local mock changes — leave `.env` absent, or
leave `WDL_PB_URL` unset in it, and the scripts still default to
`http://localhost:8081`.

Not wrapped (situational, take arguments): `node scripts/find-duplicates.mjs >
pairs.json` (cross-source dup pairs to triage) and the `wdl` CLI itself
(below). `import-movement-curation.mjs` is wrapped as `make curation:check
CSV=…` / `make curation:apply CSV=…` — both refuse to run without `CSV=`.

`build-canonical.ts` is the whole registry pipeline and the only way to run any
step of it — `mark-core.mjs` last, because it scores from what the earlier steps
produced. Never run a step by hand: each rewrites the file from the one before,
so a step run alone is erased by the next rebuild. See *Every pipeline step must
be in the pipeline* in [lessons-learned.md](lessons-learned.md).

**Nothing to install.** *Corrected 2026-08-15: for one day this said to run
`npm --prefix packages/core install` first, which was true while `ohm-js` was a
dependency.* It is now vendored into `packages/core/src/grammar/vendor/` and
imported by relative path, because a dependency the core is allowed is still one
the browser cannot resolve — see [settled-decisions.md](settled-decisions.md).
There is no `package-lock.json` and no `node_modules` again.

The CLI: `wdl fmt | check | timeline | export | goals | generate | program | result`.
`--variant <name>` on the first four reads the file as one division — an rx split
or a `variants:` entry, whichever way it was written (spec §10.1). The board asks
the same question through a picker in its footer, and a division chosen there
rides in the URL: `#<workout>&division=women`.

`wdl result <file.wdlr>` checks a result against the snapshot it carries;
`--goals` reads the records as one series, in date order, which is the only way
a `progress` rule about load can be asked. The board writes a `.wdlr` when a
session ends.

The server must be rooted at the repository — the apps reach `build/` and
`registry/` from there.

**`make serve` answers `/api` from a mock** *(since 2026-08-31, queue task M7,
DEC-020)*. There is no PocketBase behind the dev server, so `scripts/serve.mjs`
intercepts `/api/*` before static handling and delegates to
`scripts/mock-api.mjs` — a no-deps mock of the endpoints
`apps/shared/pocketbase.js` calls: auth (short-circuits the Google redirect via
a local `/api/_mock/oauth` stub — sign-in "just works" as one fixture user with
`admin: true`), `users/records` (list/filter + a `handle`-setting `PATCH`, task
L1 — see below), `workouts/records` CRUD (seeded from committed
`fixtures/workouts.json`, runtime writes persisted to the git-ignored
`fixtures/workouts.local.json` — delete that file to reset), and
`movements/records` from `registry/movements.json` in PocketBase's list envelope
(reads open; writes accepted with any `Authorization` header since M3, persisted
git-ignored to `fixtures/movements.local.json`), and *since 2026-09-02 (task
V7)* `equipment/records` + `patterns/records` the same way — derived from
`registry/{equipment,patterns}.json` at boot (no committed
`fixtures/{equipment,patterns}.json`), reads open, writes behind the same
`Authorization` gate, overlay persisted git-ignored to
`fixtures/{equipment,patterns}.local.json` — so a bare `make serve` serves the
equipment and pattern vocabulary the editor reads. *Since 2026-09-02 (N1 / V9)*
an admin's **"＋ new term"** in the editor's picker `POST`s here too; **delete
`fixtures/{equipment,patterns}.local.json` to drop terms added that way** and
fall back to the `registry/*.json` seed. **On by default**;
**`WDL_MOCK_API=0 make serve`** opts out and
`/api/*` falls through to the old behaviour (404 / static). Sample data lives in
`fixtures/` (`users.json`, `workouts.json` committed; `*.local.json`
git-ignored). Nothing here touches `packages/core`, the grammar, the spec or the
PocketBase migrations, and the mock never runs in production.

*Since 2026-09-05 (D2 + D3, DEC-029)* the four record collections carry a
nullable `deleted` timestamp. `apps/shared/pocketbase.js` ANDs `deleted = null`
onto every record read and its `remove` / `removeSet` / `removeGoal` now
`PATCH { deleted: <ISO now> }` instead of issuing a `DELETE` (hard delete is
retired — no `purge*`); the mock's filter matcher understands the unquoted
`deleted = null` / `deleted != null` atom, drops a tombstoned row from every
list, 404s it on a direct-id / natural-key fetch, and lets its freed `setId` /
`goalId` be minted again. This is unrelated to the mock's internal
`mvDeleted` / `setsDeleted` / `goalsDeleted` hard-tombstone arrays.

**The mock user starts with no `handle`** *(since 2026-09-01, task L1,
DEC-021)*. `fixtures/users.json`'s signed-in mock user is committed without a
`handle` on purpose, so a fresh `make serve` + first sign-in exercises
`apps/shared/pocketbase.js`'s random `adjective-noun` assignment path the same
way a brand-new real account would; the assigned handle (and any later edit
through the builder header's handle editor) persists to git-ignored
`fixtures/users.local.json` — **delete that file to go back to a handle-less
mock user and see the assignment run again**. `fixtures/users.json` also
carries the three `org: true` rows (`crossfit` / `hyrox` / `tabata`, fixed ids
matching `1756900000_add_users_handle_and_orgs.js`), so editing your handle to
one of those and getting rejected is exercisable locally too. Unlike real
PocketBase — whose `users` list/view rule is `id = @request.auth.id`, so a
client can only ever confirm *its own* handle — the mock's
`filter=handle="…"` is open, so the free-handle pre-check is fully accurate
against it.

**Ingesting `registry/movements.json` into the DB** *(since 2026-09-01, queue
task M3, DEC-020)*. `make movements:load` (`scripts/movements-to-db.mjs`, no
deps) upserts every entry into the `movements` collection over
`/api/collections/movements/records` — **idempotent**, keyed on the `movementId`
unique index: it `POST`s the absent, `PATCH`es only the columns that differ, and
a re-run writes nothing (prints a `created`/`updated`/`unchanged` tally;
`--dry-run` reports without writing). A field the entry lacks is cleared on the
row (json→`null`, scalar→`""`), so the M4 dump round-trips.

- **Target** — `--api <base>` or `WDL_PB_URL`, default `http://localhost:8081`
  (matches `make serve`).
- **Local round-trip** — with `make serve` running (mock `/api` on by default),
  a bare `make movements:load` in another terminal works: the mock now accepts
  authorized `movements` writes, and with no `WDL_PB_ADMIN_*` set the script
  authenticates through the mock's stubbed OAuth. Runtime writes land in
  git-ignored `fixtures/movements.local.json` — delete it to reset. Since the
  mock already serves all of `registry/movements.json` on read, a first
  `movements:load` against a fresh mock reports *all unchanged* (the diff
  matches); `curl -X DELETE .../records/<id> -H 'authorization: x'` then a
  `movements:load` is how to see it create.
- **Against prod PocketBase** — needs admin auth: `WDL_PB_ADMIN_TOKEN`, or
  `WDL_PB_ADMIN_EMAIL` + `WDL_PB_ADMIN_PASSWORD` (+ optional
  `WDL_PB_ADMIN_COLLECTION`, default `users` — the row needs `admin: true`,
  `deploy/README.md` §7a) exchanged at
  `POST /api/collections/<c>/auth-with-password`. Run it once after M1/M2 are
  applied on the box — **done for prod 2026-09-02, `movements` holds 972 rows**.
  Since 2026-09-02 the creds can live in `.env` (see the `.env` paragraph near
  the top). Without creds against a real PocketBase the script exits with the
  list of what to set.

**Dumping the DB back to `registry/movements.json`** *(since 2026-09-01, queue
task M4, DEC-020)*. `make movements:dump` (`scripts/movements-from-db.mjs`, no
deps) is the egress half. It reads every live `scope = "global"` row over
`/api/collections/movements/records`
(`filter=scope="global" && deleted = null&perPage=500&sort=movementId`, paged) —
**no auth step**, the collection's list/view rule is
`scope = "global" && deleted = null` — and rewrites
`registry/movements.json` in its **current formatting**:
`JSON.stringify(obj, null, 1) + "\n"`, each entry's keys walked in the order that
entry already uses on disk, a column empty on the row (json→`null`/`[]`/`{}`,
scalar→`""`) omitted — the inverse of M3 clearing an absent field. So a dump of
an unmutated `make movements:load` reproduces the file byte-for-byte, and a real
edit shows up as exactly the changed fields. `$comment` / `version` / `$sources`
are copied from disk untouched; `scope` / `user` / the record `id` / `created` /
`updated` are never written. Existing entries keep file order; a movement in the
DB but not the file is appended at the end sorted by `id`; a movement gone from
the DB — or soft-deleted (DEC-029) — is dropped (the diff shows the removal).
The explicit `&& deleted = null` in the fetch filter (added D4) is defence for a
future *authenticated* dump where the list rule is bypassed: `packages/core`
must never see a soft-deleted movement.

- **Target** — `--api <base>` or `WDL_PB_URL`, default `http://localhost:8081`
  (matches `make serve`); `--api` also lets a dump be taken from prod.
- **Flags** — `make movements:dump ARGS=--dry-run` reports the tally + a
  `git diff --stat` preview and writes nothing; `ARGS=--check` writes then exits
  non-zero if the file moved — for the round-trip test and a future pre-commit
  hook (DEC-020 leaves the cadence open; **no hook is shipped**, just the flag).
- **Round-trip check** — from a clean `registry/movements.json` (and no
  `fixtures/movements.local.json`), with `make serve` running:
  `make movements:load` then `make movements:dump`, then
  `git diff --stat registry/movements.json` — **must be empty**. This is the
  check DEC-020 requires; it now passes.

**Ingesting the workout library into the DB** *(since 2026-09-01, queue task L6,
DEC-021)*. `make workouts:load` (`scripts/workouts-to-db.mjs`, no deps —
`node:fs` + global `fetch`) is the `workouts` twin of `movements:load`. It reads
`examples/workouts/<org>/<slug>.wdl` (the 43 authored files, L5), and for each:
resolves `<org>` from the path to the org `users` row's **fixed id** as `owner`
(`crossfit`→`org0crossfit001`, `hyrox`→`org0hyrox000001`,
`tabata`→`org0tabata00001`), forces `@id` / `wdlId` to `<orghandle>:<slug>`
(slug from the file's own `@id`; a port of `apps/shared/pocketbase.js`'s slug
helper — a no-op on the already-canonical authored files), takes `title` from
the `# Title` line and `source` from the file body, and sets
`visibility: "public"`.

- **Upsert, idempotent on `wdlId`** — bulk-fetches the collection
  (`?perPage=500`, paged, keyed on `wdlId`), `POST`s a file whose `wdlId` is
  absent, `PATCH`es one whose `title` / `source` / `visibility` / `owner`
  changed, and a re-run with nothing changed **writes nothing** and says so
  (prints a `created` / `updated` / `unchanged` tally).
- **It overwrites edits made in the builder.** An admin can save over an organization's
  workout (DEC-048), and a load puts the file's version back. Run `make workouts:dump` first.
- **`--dry-run`** (`make workouts:load ARGS=--dry-run`) reports the planned
  POSTs/PATCHes and writes **nothing** — no HTTP mutation and **no fixture
  rewrite** (`git status` stays clean).
- **The same run regenerates the committed fixtures** (unless `--dry-run`):
  `fixtures/workouts.json` — the 43 library rows (deterministic 15-char ids
  derived from `wdlId`) plus every pre-existing **non-org-owned** row preserved
  (the mock signed-in user's own seed workouts, which populate the builder's
  *My workouts* list from a fresh `make serve`); the old hand-added
  `crossfit:helen` row is replaced by the generated one (same `wdlId`).
  `fixtures/users.json` — the three `org: true` rows (same fixed
  ids/handles L1 commits) plus the mock user row kept verbatim (no `handle`, on
  purpose). Each file is rewritten only when its content changes. So a fresh
  `make serve` (and a fresh prod box, after the run) shows the whole library
  with no manual step — `registry/movements.json`-as-committed-fixture is the
  precedent.
- **Target** — `--api <base>` or `WDL_PB_URL`, default `http://localhost:8081`
  (matches `make serve`).
- **Against the mock** (`make serve`) — writes need no auth; a bare
  `make workouts:load` in another terminal just works. Runtime writes land in
  git-ignored `fixtures/workouts.local.json` — delete it to reset to the
  regenerated seed.
- **Against prod PocketBase** — writes need **superuser** auth, because the
  `workouts` write rule is owner-only (unlike `movements:load`, where a
  `users` `admin: true` row satisfies the movements rule): set
  `WDL_PB_ADMIN_TOKEN`, or `WDL_PB_ADMIN_EMAIL` + `WDL_PB_ADMIN_PASSWORD` with
  `WDL_PB_ADMIN_COLLECTION` (defaults to `_superusers` here) exchanged at
  `POST /api/collections/<c>/auth-with-password`. Without creds against a real
  PocketBase the script exits with the list of what to set.

**Copying the site's library workouts back into the files** *(since 2026-12-28,
[DEC-052](settled-decisions.md#dec-052-make-workoutsdump-copies-the-sites-library-workouts-back-into-their-files))*. `make workouts:dump` (`scripts/workouts-from-db.mjs`)
reads `/api` as a visitor would, so it needs no credentials, and never writes to the database.
Target as for the load (`--api` / `WDL_PB_URL`).

- `make workouts:dump`: `examples/workouts/{crossfit,hyrox,tabata}/`, then `fixtures/workouts.json`
  to match. The git diff is the review.
- `make workouts:dump ARGS="--to <folder> --library breakfast-club"`: the library kept outside.
  Refuses a folder inside a checkout of this repo.
- `--dry-run` lists what would change and writes nothing.
- It prints a line for every file it doesn't leave as it was, or that differs from the site.
  `<name>.wdl.old` is your text where the site's replaced it, or a workout gone from the site.
- **After it, `workouts:load` sends only what you changed in the files.** If it reports workouts
  you meant to delete as `added`, delete them on the site before the next load, not just the files.

**Ingesting the equipment + pattern vocabularies into the DB** *(since
2026-09-02, queue task V8, DEC-025)*. `make vocab:load`
(`scripts/vocab-to-db.mjs`, no deps — `node:fs` + global `fetch`) is the vocab
twin of `movements:load`. One run upserts **both** `registry/equipment.json` →
the `equipment` collection **and** `registry/patterns.json` → the `patterns`
collection over `/api/collections/<name>/records` — **idempotent**, keyed on the
registry `id` → the `termId` unique index: it `POST`s the absent term, `PATCH`es
only the columns that differ (`name`, `synonyms`), and a re-run writes nothing.
Prints a per-collection `created` / `updated` / `unchanged` tally then a
combined total; `--dry-run` (or `make vocab:load ARGS=--dry-run`) reports
without writing. Every row is written `scope: "global"`, `user` unset.

- **Target** — `--api <base>` or `WDL_PB_URL`, default `http://localhost:8081`
  (matches `make serve`).
- **Local round-trip** — with `make serve` running (mock `/api` on by default),
  a bare `make vocab:load` works: the mock accepts authorized vocab writes, and
  with no `WDL_PB_ADMIN_*` set the script authenticates through the mock's
  stubbed OAuth. Since the mock already serves all of
  `registry/{equipment,patterns}.json` on read, a first `vocab:load` against a
  fresh mock reports **all `unchanged`** (40 terms; the diff matches — same as a
  first `movements:load`); `curl -X DELETE .../equipment/records/<termId> -H
  'authorization: x'` then a `vocab:load` is how to see it create. Runtime writes
  land in git-ignored `fixtures/{equipment,patterns}.local.json` — delete them to
  reset.
- **Against prod PocketBase** — needs admin auth, exactly as `movements:load`:
  `WDL_PB_ADMIN_TOKEN`, or `WDL_PB_ADMIN_EMAIL` + `WDL_PB_ADMIN_PASSWORD` (+
  optional `WDL_PB_ADMIN_COLLECTION`, default `users` — the row needs
  `admin: true`; the vocab write rule is `@request.auth.admin = true`, the same
  rule `movements` carries). Run it once after `make deploy:db` applies the V6
  migration on the box — **done for prod 2026-09-02, `equipment` holds 29 rows
  and `patterns` 11**. The creds can live in `.env` (see the `.env` paragraph
  near the top). Without creds against a real PocketBase the script exits with
  the list of what to set.
- **No egress twin.** `make vocab:dump` was considered and not built — the two
  registry files are small enough to edit directly, so the
  `dump → load → dump` round-trip guarantee movements needed does not earn its
  keep here.

**Exercising the movement editor** *(since 2026-09-01, queue task M5)*. No `make`
target — it is app code. Drive the builder against `make serve` (mock `/api` on
by default): sign in (the mock's faked Google sign-in hands every caller an
`admin: true` fixture user, so writes are allowed), then open the movement editor
from `＋ new movement` in the palette modal, the `✎` on a palette card, or "Edit
… its curated fields" in a step row's `»` panel. Saves `POST` / `PATCH` a
`scope: "global"` row over `/api`; the mock persists them to git-ignored
`fixtures/movements.local.json` (an overlay merged over `registry/movements.json`
on read) — delete that file to reset. Check a save with
`curl 'http://localhost:8081/api/collections/movements/records?filter=movementId=%22<id>%22'`.
Signed out, a write `403`s and the form shows the message.

A change to the apps needs `build-web.mjs` before the browser sees it, and the
board and builder are verified by driving them, not only by the suite — see
*Tests do not read* in [lessons-learned.md](lessons-learned.md).

**Curated modifier data (laterality — including `lateralityAxis`, the
`arm|leg|side|hand|direction` a per-side count runs across, since queue item
13a-curation — measures, load, force, mechanic, equipment) lands via
`import-movement-curation.mjs`, from a CSV of the audit sheet, not by hand.**
`make curation:sheet` (`export-movement-curation.mjs`) writes
`curation-sheet.csv` at the repo root (git-ignored — a working artifact): 32
columns in three blocks — IDENTITY, a CURRENT block showing what
`registry/movements.json` holds today (reference only, never read back), and a
blank CURATE block to fill in. `lateralityAxis` sits in *both* the CURRENT and
CURATE blocks (added 2026-08-31), so a curator sees the current axis beside the
blank. Chris reviews the sheet in a spreadsheet and exports it back to CSV in
chunks; `import-movement-curation.mjs` reads only the CURATE cells, per-cell
rather than per-group — a blank cell means "not reviewed" and never touches the
registry, a filled one is an assertion and does. The two scripts share the
column layout by position (two columns are named "Laterality: both"), so a
sheet re-saved with a column moved/renamed/removed fails the header check
loud. Contradictory cells (both Load booleans TRUE, all three laterality modes
FALSE, a `Default laterality` naming a mode not also marked TRUE) are reported
and that one field is left untouched rather than guessed at; everything else in
the same run still applies. `make curation:check CSV=<chunk>.csv` is the
dry-run report (nothing written); `make curation:apply CSV=<chunk>.csv` writes.
Run the check before and after each chunk the same way — the report before
applying is the whole safety mechanism.

This CSV flow is the **bulk** path — wide sweeps across many movements. For
one-at-a-time create/edit while building a workout, an in-app movement GUI is
the intended surface (unscheduled — see
[builder-ux.md](builder-ux.md) "Accounts, IDs and layout").

**A change to the registry is checked by regenerating the goldens, like every
other change.** `node packages/core/test/golden/generate.ts`, then read the
diff: the digest holds each file's muscle attribution as well as its shape,
pacing and volume, so a merge that moves which record a name points at moves
`interpretations.json` and says so. *Corrected 2026-08-23: for one day this
paragraph gave a by-hand recipe — attribute all 190 files twice, once against
each `registry/movements.canonical.json`, and diff — because attribution was in
no digest and "the goldens regenerated clean" was true and meaningless after a
merge. That gap is closed; the [lessons-learned.md](lessons-learned.md) entry
keeps the case, because the reflex it teaches outlives the recipe.*

**The parser is an Ohm grammar as of 2026-08-15, and it is slower.** Measured on
the day of the swap: parsing all 190 corpus files went from **3.1ms to 172ms**
(55×), the suite from **5.9s to 9.9s**, and `wdl check` on one file from
**0.16s to 0.22s** — the last of those being what anyone actually waits for, and
most of the difference is a one-off 107ms grammar compile rather than the parsing.
Nothing here parses in a loop, so the 55× is a number and not yet a cost; if it
becomes one, keeping a compiled grammar across processes is the known fix.

Anything that calls `parse` outside the CLI must be handed the grammar first —
`import '../node.ts'` on Node, a fetch in a browser. The regenerators in
`test/golden/` do this; `required('grammar')` throws by name if something new
forgets.

## Claude review

*Since 2026-12-29, when Chris asked for a review of every pull request and every update to one.*
`.github/workflows/claude-review.yaml` runs when a pull request opens, reopens or is pushed to.
`scripts/claude-review.mjs` lays out the diff in `.review/`, Claude reads it with the rules in
this directory and answers in JSON, and the script writes that on the pull request.

- **One comment for each pull request, edited in place.** A hidden marker in it holds the last
  commit read and the points made. The next push is read against that commit, and each earlier
  point becomes fixed, open or withdrawn. A push that only merges `main` is not read. The
  ready-made review skill was no use here: it skips a pull request that has a comment from Claude.
- **To drop a point,** say why in a comment on the pull request. The next push takes it into
  account. Only comments by people with access to the repo are read.
- **It is advice.** Don't make it a required check: a run that finds the plan's usage spent fails,
  and would then block every merge.
- **The secret is `CLAUDE_CODE_OAUTH_TOKEN`,** made with `claude setup-token`, so a review uses
  Chris's plan. Without it, the run says so and passes. The job that holds it can only read, and
  Claude gets no shell and no web there. A pull request from a fork starts no review.
- **Limits:** 20 minutes, 60 turns, and an estimated $5 of use. `--model` and `--effort` in the
  workflow decide what a review takes. Each run's log gives its `total_cost_usd`, an estimate.
  The first one, on the 440 lines that added the review itself, took a minute and $0.39.
- **An open pull request that has had no review** gets one from any push. GitHub's Update branch
  button is enough, and it starts CodeQL too, which also waits for a push.
- **What it looks for** is the `prompt` in the workflow. Test the script with
  `node --test scripts/claude-review.test.mjs`, as the workflow itself does.

CodeQL is separate: it is GitHub's own scan, switched on in the repository's settings, not a file here.

The tests are separate too: `.github/workflows/test.yaml` runs on every pull request, and
`deploy.yaml` calls the same file before it publishes, so the two can't drift apart.

## Hosting / deployment

**A push to `main` publishes the static apps** *(since 2026-12-26,
[DEC-044](settled-decisions.md#dec-044-a-push-to-main-publishes-the-static-apps),
once Chris has set the `DEPLOY_HOST` secret)*. `.github/workflows/deploy.yaml`
runs the tests, then `deploy/dreamhost/deploy.sh` on the VPS builds, swaps,
checks, and rolls back on failure. Setup and troubleshooting:
[`deploy/README.md`](../../../deploy/README.md) §11. So landing on `main` is
publishing, and unfinished work belongs on a branch. Migrations, hooks and data
loads are not part of it, and the rule below still holds for them and for every
other way of touching prod. *Corrected 2026-12-26: "landing" used to stop short of
the site for code as well, as the next paragraph says.*

**A session does not deploy to prod — not code, not migrations, not data
loads.** *Recorded 2026-09-06, after Chris found sessions running `make deploy`
/ `make deploy:db` / the `*:load` targets against the VPS on their own
initiative, as the closing step of landed work (the soft-delete epic's D6 among
them).* "Landing" a task means committed, merged and **pushed to `origin/main`**
— nothing further. Whether and when `origin/main` goes to
`wex.androidempathy.com` is Chris's call, made explicitly in the session that
does it: `make deploy`, `make deploy:dry`, `make deploy:db`, `make backups:pull`,
and `make movements:load` / `make workouts:load` / `make vocab:load` /
`make goals:load` pointed at a prod `WDL_PB_URL` are all his to run. The
commands and their prod-auth setup are written up below so **Chris** can run
them, not so a session can. (Local `make serve` + the mock `/api`, and the
`*:load` round-trips against that mock, are unaffected — those never touch
prod.)

*Since 2026-08-30 (queue items 18–19).* There is a public instance at
**`https://wex.androidempathy.com`**, on the DreamHost VPS. **PocketBase**
(v0.40.1) is the backend — Google sign-in and a `workouts` collection — and it
runs as a **per-user systemd service** on that box (`systemctl --user … pocketbase`,
linger enabled so it survives a reboot), fronted by the DreamHost panel's Proxy
Server + panel Let's Encrypt. The panel proxy sends the **whole domain** to
PocketBase, so **the static builder + board are served from PocketBase's own
`pb_public/` directory** (`~/pb/pb_public/` on the VPS) — `apis.Static` serves
that tree at `/` for every path that is not `/api/…` or `/_/…`. `/` redirects
to `/apps/builder/`. Item 20 adds the frontend that calls `/api/…`.

Deploy the static apps by hand (needs SSH to the VPS):

```bash
make deploy       # static apps into pb_public/. WDL_DEPLOY_SSH defaults to <ssh-alias> (Chris's ~/.ssh/config alias)
make deploy:dry   # no-write rsync -n
make deploy:db    # rsync deploy/pocketbase/pb_migrations/*.js to the VPS, then restart PocketBase to apply
make backups:pull # rsync the VPS ~/pb/pb_backups/ off the box into db-backups/ (WDL_BACKUP_DIR; no --delete, so history accrues)
# From another box, override the alias:
WDL_DEPLOY_SSH=<ssh-user>@<vps-host> make deploy
# Raw form (bypasses the Makefile default):
# node scripts/deploy-web.mjs [--ssh …] [--dry-run] [--stage-only] [--skip-tests]
```

`make deploy` is web-only (`--delete` rsync into `pb_public/`); the DB side is
separate — `make deploy:db` copies migrations **without** `--delete` (the box
also holds admin-UI-generated snapshot migrations that are not in the repo) and
restarts PocketBase so any new migration applies. A migration already applied is
a harmless no-op on restart.

The `Makefile` sets `export WDL_DEPLOY_SSH ?= <ssh-alias>`, so a bare
`make deploy` works on Chris's box; `?=` still defers to the environment when
it is set, and the value is safe in the repo — it is an SSH-config alias, no
host / user / secret in it. The raw `node scripts/deploy-web.mjs` form does
**not** get the default; pass `--ssh` or set the env var yourself.

`scripts/deploy-web.mjs` runs the core suite (bails on red), runs
`build-web.mjs`, assembles a repo-shaped tree under `build/deploy/pb_public/`
(the apps fetch by relative path, so the served tree mirrors the repo — `apps/`,
`build/web/core/`, `spec/grammar-0.1.ohm`, `registry/{movements,movements.canonical,muscles}.json`,
`examples/goals/`, plus a generated `index.html`), then `rsync -az --delete` it
to `~/pb/pb_public/`. No PocketBase restart needed. Flags: `--dry-run`,
`--stage-only`, `--ssh`/`WDL_DEPLOY_SSH`, `--remote-dir`/`WDL_DEPLOY_DIR`. Full
detail — the MIME finding (`.ohm`/`.wdlg` land as `text/plain`, and are
`fetch().text()`d anyway) and the cache decision (PocketBase sends
`Last-Modified` only; accepted as-is) — is in
[`deploy/README.md`](../../../deploy/README.md) "## 10. Static apps".

- **Admin UI:** `https://wex.androidempathy.com/_/` (superuser `<superuser-email>`,
  password in Chris's password manager — not the repo).
- **Runbook:** [`deploy/README.md`](../../../deploy/README.md) — install, the
  panel proxy setup, PocketBase upgrade, SQLite backup/restore, and the
  "port 8090 exposure" known issue (open DreamHost firewall ticket).
- **Migrations onto the box:** `make deploy:db` — `rsync` of
  `deploy/pocketbase/pb_migrations/*.js` to `~/pb/pb_migrations/` (no `--delete`)
  then a PocketBase restart so any new migration applies. Run it whenever a
  migration is added; `deploy/README.md` §3 / §7a–b. **All ten repo migrations
  are applied on the box as of 2026-09-06** (verified by hitting the live API).
  The box also holds an admin-UI-generated snapshot migration
  (`1788125462_updated_users.js`) that is not in the repo — expected, `make
  deploy:db` uses no `--delete`. *Since 2026-11-29 that file is in the repo; it
  only enables OAuth2 on `users`.* *Corrected over time: this bullet has said "six"
  (through 2026-09-02, V6 `1757100000_create_vocab.js`), then implicitly "eight"
  (S1 `1757200000_create_movement_sets.js` + G1 `1757300000_create_goals.js`,
  2026-09-03), then "nine" (G4's `1757400000_harden_goals_rules.js`); D6
  (2026-09-06) added `1757500000_add_soft_delete.js`
  ([DEC-029](settled-decisions.md#dec-029-soft-delete-is-a-nullable-deleted-timestamp-hidden-by-server-rules-hard-delete-is-retired))
  — ten. The count is what keeps going stale; the reflex is `make deploy:db`
  after every migration, then check the live API.*
- **Prod data + app state, 2026-09-06** (checked against the live API):
  `movements` **972 rows**, `workouts` **45**, `equipment` **29**, `patterns`
  **11**, `goals` **3**, `movement_sets` **0** — `make movements:load` /
  `make workouts:load` / `make vocab:load` / `make goals:load` have all been run
  against prod (movement sets ship no seed content). **D6 (2026-09-06): the D1
  soft-delete migration is on the box** — the four record collections read back a
  `deleted` `date` column (`""` for every live row), their list/view rules carry
  `&& deleted = null`, and the three natural-key unique indexes are partial
  (`WHERE deleted = ''`); a superuser soft-delete round-trip on prod behaves per
  DEC-029 (`PATCH { deleted }` → row leaves the list, direct-id 404, freed key
  re-mints). The **D2 + D5 static apps are deployed** — the served
  `apps/shared/*.js` and `apps/builder/*.{js,css}` are byte-identical to
  `origin/main`. **V8 remains fully live** (`listEquipment()` /
  `listPatterns()` — `?filter=scope="global"&sort=termId&perPage=1000` — return
  29 / 11 on prod), so the editor reads the DB vocab with the bundled literals
  as the offline fallback.
- **DB backup / restore:** [`deploy/README.md`](../../../deploy/README.md) §9
  "Back up (SQLite)" is the runbook — *since 2026-09-01 (task M6)* a nightly
  `sqlite3 .backup` cron line in
  [`deploy/pocketbase/crontab.fragment`](../../../deploy/pocketbase/crontab.fragment)
  (03:17 UTC, 30-day prune) plus **`make backups:pull`** — an off-box `rsync`
  **pull** into the repo-relative **`db-backups/`** (`WDL_BACKUP_DIR` default;
  contents git-ignored, `db-backups/README.md` tracked; no `--delete`) over the
  `<ssh-alias>` alias, with PocketBase's built-in *Settings → Backups* as
  the fallback and aligned restore steps. **Installed, running, and pulled
  off-box as of 2026-09-02** — cron wrote `~/pb/pb_backups/data-2026-09-02.db`
  at 03:17 UTC (`backup.log` clean) and `make backups:pull` copied both
  snapshots into `db-backups/`, verified. *Since 2026-12-26* a nightly encrypted
  copy to Wasabi and Backblaze B2 is built but not switched on: task BK1, `deploy/README.md` §9.
- **Config templates** committed under `deploy/`; secrets are gitignored.
- No new local commands. The apps' test/build/serve commands above are
  unchanged; a production static deploy is item 19's `deploy/` script.
- **Item 20 (accounts / sharing) — live since 2026-08-30.** The apps also call
  the co-located PocketBase at **`/api/…`** (same origin, no CORS) through
  `apps/shared/pocketbase.js` — a hand-rolled `fetch` client, no SDK, no new
  dependency. Nothing to install or run locally; against a dev server with no
  `/api` the sign-in and *My workouts* controls simply report the call failed.
  Google sign-in uses a second redirect URI
  (`…/apps/builder/auth-callback.html`) registered alongside PocketBase's own —
  see [`deploy/README.md`](../../../deploy/README.md) §8 and "## 10".
