# pb_migrations/

PocketBase auto-applies every `*.js` file in its `--migrationsDir` on start, in
filename order, once. This directory is that dir: symlink or copy it to
`$PB_DIR/pb_migrations` on the box (the systemd unit and `run-pocketbase.sh`
both pass `--migrationsDir`).

## How the `workouts` schema gets here

The **authoritative** setup is the manual steps in [`../../README.md`](../../README.md)
("The `workouts` collection") — done once in the admin UI, against whatever
PocketBase version is actually installed. The collection API in JS migrations
has changed shape across PocketBase minor versions, so a hand-written migration
is only a starting point.

After the collection exists on the box, export the real snapshot and commit it:

```sh
cd "$PB_DIR"
./pocketbase migrate collections        # writes pb_migrations/<ts>_collections_snapshot.js
```

Copy that generated file back into this directory, commit it, and delete
`1756600000_create_workouts.js` (the hand-written starter below) if the snapshot
supersedes it. From then on the collection schema is reproducible: a fresh
`pb_data` + this dir = the same collections.

## Files

- `1756600000_create_workouts.js` — hand-written starter for the `workouts`
  collection (owner/title/source/visibility + the access rules from item 18).
  Written against the PocketBase v0.23+ JS API. **Verify it applied cleanly**
  (`./pocketbase migrate` output, then check the admin UI); if your version
  rejects it, set the collection up by hand per the runbook and snapshot it as
  above.

- `1756700000_add_users_admin.js` — adds a `bool admin` field to the `users`
  collection (queue task M2), so M1's `movements` write rules can be
  `@request.auth.admin = true`. Edits an *existing* collection
  (`findCollectionByNameOrId` → `fields.add(new Field(...))` → `app.save`),
  verified against the PocketBase v0.40.1 JS API. Checked locally against a real
  v0.40.1 binary + throwaway `pb_data`: `migrate up` applies it and the workouts
  migration cleanly, the `admin` field lands on `users`, `migrate down 1`
  removes it. Still glance at the admin UI on the box after deploy, same as the
  workouts migration. The field defaults to `false`
  for every record, so the migration grants nobody anything — after deploy,
  set Chris's `users` row `admin: true` in the admin UI (see
  [`../../README.md`](../../README.md) §7a).

- `1756800000_create_movements.js` — creates the `movements` collection (queue
  task M1, [DEC-020](../../../docs/context/topics/settled-decisions.md#dec-020-the-curated-movement-layer-lives-in-pocketbase-registrymovementsjson-is-its-committed-dump)):
  one column per per-movement field in `registry/movements.json` (`movementId`
  is the registry `id`; `force`/`mechanic`/`load`/`lateralityAxis`/
  `defaultLaterality` are `select`; every non-scalar field — `aliases`,
  `muscles`, `pattern`, `laterality`, `measures`, `implements`, `equipment`,
  `related`, `sameAs` — is `json`), plus `scope` (`select global|user`,
  required) and `user` (relation → `users`, nullable, for Phase 2). Read rules
  `scope = "global"`; write rules `@request.auth.admin = true`. Unique index on
  `movementId`, plain index on `scope`. Uses the `new Collection({...})` create
  form like the workouts migration; `down` deletes the collection. Verified
  against a real v0.40.1 binary + throwaway `pb_data`: `migrate up` applies all
  three migrations cleanly, the collection and both indexes land, `migrate down
  1` drops it. Glance at the admin UI on the box after deploy, same caveat as
  the workouts migration.

- `1756900000_add_users_handle_and_orgs.js` — adds `bool org` and unique `text
  handle` to `users`, then inserts the three non-interactive org accounts
  (`crossfit` / `hyrox` / `tabata`, fixed ids, no password/OAuth) that own the
  curated public workout sets (queue task L1, the *workout library* epic,
  [DEC-021](../../../docs/context/topics/settled-decisions.md#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it)).
  Edits an *existing* collection the same way `1756700000_add_users_admin.js`
  does, plus a `collection.indexes.push(...)` for the unique index and three
  `new Record(usersCol, {...})` / `app.save(record)` inserts. Verified against a
  real v0.40.1 binary + throwaway `pb_data`: `migrate up` applies all four
  migrations cleanly, `org`/`handle` land on `users` with the unique index, the
  three org rows exist with `org: true`, a duplicate `handle` insert is
  rejected by the index (`UNIQUE constraint failed`), and `migrate down 1`
  removes the rows, the index and both fields cleanly. Glance at the admin UI
  on the box after deploy — [`../../README.md`](../../README.md) §7c.

- `1757000000_add_workouts_wdlid.js` — adds a `wdlId` field (text, `max: 260`,
  nullable) plus a **plain** index `idx_workouts_wdl_id ON workouts (wdlId)` to
  the `workouts` collection (queue task L2, the *workout library* epic,
  [DEC-021](../../../docs/context/topics/settled-decisions.md#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it)).
  `wdlId` mirrors the workout's `@id` (`<owner-handle>:<slug>`) — L3 sets it on
  every save, L4 searches on it, L6's loader sets it for the org rows; existing
  rows stay `null` (no backfill, per DEC-021). No API-rule change. Edits an
  *existing* collection the same way `1756700000_add_users_admin.js` and
  `1756900000_add_users_handle_and_orgs.js` do — `findCollectionByNameOrId` →
  `fields.add(new Field(...))` / `indexes.push(...)` → `app.save`; `down`
  reverses with `indexes.filter(...)` + `fields.removeByName(...)`. Verified
  against a real v0.40.1 (darwin_arm64) binary + throwaway `pb_data`: `migrate
  up` applies all five migrations cleanly, `wdlId` + `idx_workouts_wdl_id` land
  on `workouts` (checked via `sqlite3` against `_collections` / `sqlite_master`),
  `migrate down 1` removes the field and the index together (owner / visibility
  indexes intact), a re-`up` reapplies cleanly. Glance at the admin UI on the
  box after deploy — [`../../README.md`](../../README.md) §7d.

- `1757100000_create_vocab.js` — creates the `equipment` and `patterns`
  collections (queue task V6, the *vocabularies & editor ergonomics* epic,
  [DEC-025](../../../docs/context/topics/settled-decisions.md#dec-025-equipment--movement-patterns-are-a-db-backed-vocabulary-layer-registryequipmentpatternsjson-is-the-committed-dump)):
  one row per vocabulary term, so equipment and movement patterns grow by a DB
  row rather than an edit to `apps/shared/vocab.js`. Both collections share one
  shape, built by a local `vocabCollection(name)` helper so the two cannot
  drift: `termId` (text, required — the registry `id`, *not* `id`, same clash
  `movements.movementId` avoids), `name` (text, required — `registry/muscles.json`
  calls this field `name`, and the committed dumps match that file's entry
  shape), `synonyms` (json), plus `scope` (`select global|user`, required) and
  `user` (relation → `users`, nullable) carried over from `movements`
  unchanged. Read rules `scope = "global"`; write rules
  `@request.auth.admin = true`. Unique index on `termId` and a plain index on
  `scope`, per collection. Uses the `new Collection({...})` create form like the
  movements migration; `down` deletes both collections in reverse creation
  order. Two collections rather than one table with a `kind` column — they are
  independent vocabularies and a shared table would need every read to carry a
  filter a wrong one silently widens. Verified against a real v0.40.1
  (darwin_arm64) binary + throwaway `pb_data`: `migrate up` applies all six
  migrations cleanly, both collections land with all seven fields and all four
  indexes (checked via `sqlite3` against `_collections` / `sqlite_master`), the
  unique index rejects a duplicate `termId` (`UNIQUE constraint failed:
  equipment.termId`), the `user` relation resolves to `users`, `migrate down 1`
  drops both and leaves `movements` / `workouts` / `users` and their indexes
  intact (zero leftover `sqlite_master` rows), and a re-`up` reapplies cleanly.
  The rows themselves are **not** loaded by this migration —
  `registry/{equipment,patterns}.json` is the committed dump and V8's
  `make vocab:load` is what ingests it. Glance at the admin UI on the box after
  deploy, same caveat as the workouts migration.

- `1757200000_create_movement_sets.js` — creates the `movement_sets` collection
  (queue task S1, the *movement-sets database* epic,
  [DEC-027](../../../docs/context/topics/settled-decisions.md#dec-027-movement-sets-are-a-pocketbase-collection-on-the-workouts-pattern-localstoragewdlsets-is-retired)):
  one row per movement set — the builder palette's compose-by-hand repertoire —
  moved off the `localStorage['wdl.sets']` blob. Modelled on `workouts`, **not**
  the vocab collections: `owner` (relation → `users`, required, cascade-delete),
  `name` (text), `setId` (text — `<owner-handle>:<slug(name)>`, the `wdlId`
  analog, **unique index**), `movements` (json — an ordered array of registry
  movement ids), `visibility` (`select private|unlisted|public`, required — the
  `workouts` field verbatim; "default private" is the client contract, no
  schema default, same as `workouts`), `description` (text, optional — carried
  now against a later migration), and the two autodate fields. Rules are the
  `workouts` rules: list/view `owner = @request.auth.id || visibility !=
  "private"`, create/update/delete `@request.auth.id = owner`. There is
  deliberately **no `scope` column** — scope (org-library vs user) is derived
  from `owner` + `visibility`, unlike `equipment` / `patterns`. Unique index
  `idx_movement_sets_set_id` on `setId`, plain `idx_movement_sets_owner` on
  `owner`. Uses the `new Collection({...})` create form; `down` drops the
  collection in one step. Verified against a real v0.40.1 (darwin_arm64) binary
  + throwaway `pb_data`: `migrate up` applies all seven migrations cleanly, the
  collection lands with all eight fields and both indexes (checked via `sqlite3`
  against `_collections` / `sqlite_master`), the unique index rejects a
  duplicate `setId` (`UNIQUE constraint failed: movement_sets.setId`), the
  `owner` relation resolves to `users`, `migrate down 1` drops `movement_sets`
  and leaves `movements` / `workouts` / `users` / `equipment` / `patterns` and
  their indexes intact (zero leftover `sqlite_master` rows), and a re-`up`
  reapplies cleanly. No rows are loaded — sets are created by users through the
  app (S2), there is no committed dump or loader. **Not yet applied on the
  box** — `make deploy:db` lands it at S4 (or whenever Chris next deploys).
  Glance at the admin UI on the box after deploy, same caveat as the workouts
  migration.

- `1757300000_create_goals.js` — creates the `goals` collection (queue task G1,
  the *goals database* epic,
  [DEC-028](../../../docs/context/topics/settled-decisions.md#dec-028-goals-are-a-pocketbase-collection-on-the-vocab-scope-model-localstoragewdlgoals-is-retired)):
  one row per saved goal ruleset — a "Saved" entry in the builder's Analysis-tab
  Goals block — moved off the `localStorage['wdl.goals']` blob. Modelled on the
  vocab collections (`equipment` / `patterns`), **not** `workouts` /
  `movement_sets`: `title` (text, required — the `.wdlg` title), `goalId` (text,
  required — `wdl:<slug>` global / `<owner-handle>:<slug(title)>` user, the
  `wdlId` / `setId` analog, **unique index**), `source` (text, required —
  `max: 200000`, the raw `.wdlg` verbatim, the `workouts.source` shape), `scope`
  (`select global|user`, required — the vocab model, *with* an explicit column,
  no `org-library` tier), `user` (relation → `users`, **nullable**,
  cascade-delete — the vocab nullable-relation style, *not* `movement_sets`'s
  required `owner`), and the two autodate fields. Rules: read
  `scope = "global" || user = @request.auth.id`; create/update/delete
  `(scope = "user" && user = @request.auth.id) || @request.auth.admin = true`
  (a user owns their rows, an admin may write the `global` tier). Unique index
  `idx_goals_goal_id` on `goalId`, plain `idx_goals_scope` on `scope`. Uses the
  `new Collection({...})` create form; `down` drops the collection in one step.
  Verified against a real v0.40.1 (darwin_arm64) binary + throwaway `pb_data`:
  `migrate up` applies all eight migrations cleanly, the collection lands with
  all seven fields and both indexes (checked via `sqlite3` against
  `_collections` / `sqlite_master`), the unique index rejects a duplicate
  `goalId` (`UNIQUE constraint failed: goals.goalId`), the `user` relation
  resolves to `users` and is nullable (a `scope: "global"` row with no `user`
  inserts fine), `migrate down 1` drops `goals` and leaves `movements` /
  `workouts` / `users` / `movement_sets` / `equipment` / `patterns` and their
  indexes intact (zero leftover `sqlite_master` rows), and a re-`up` reapplies
  cleanly. No rows are loaded — `examples/goals/*.wdlg` is the committed `global`
  source and G3's `make goals:load` ingests it. Applied on the box at G4
  (2026-09-03) — `goals` live on the prod API, 3 `global` rows loaded. Glance at
  the admin UI on the box after deploy, same caveat as the workouts migration.

- `1757400000_harden_goals_rules.js` — a follow-up to `create_goals.js`, found
  while verifying G4's prod deploy. G1's rules had no `@request.auth.id != ""`
  guard, and `goals.user` is a *nullable* relation, so an unauthenticated `POST`
  of `{ scope: "user" }` with no `user` field satisfied
  `scope = "user" && user = @request.auth.id` (`"" = ""`) and landed an ownerless
  `user`-scoped row; the list/view rule had the same hole for reads. Narrow —
  an anonymous `scope: "global"` write, or one attributing a `user` row to a
  real uid, was still rejected — so collection spam, not privilege escalation,
  but a gap `movement_sets` / `workouts` do not have (their create rule guards
  with `@request.auth.id != ""`, and their read rule's owner clause is safe only
  because `owner` there is *required*, which `goals.user` is not). This edits the
  *existing* collection (the `add_users_admin.js` idiom — assign the `*Rule`
  strings, `app.save`) to:
  list/view `scope = "global" || (@request.auth.id != "" && user = @request.auth.id)`;
  create/update/delete
  `@request.auth.id != "" && ((scope = "user" && user = @request.auth.id) || @request.auth.admin = true)`.
  A superuser bypasses rules, so `make goals:load` is unaffected; a `users` admin
  row is authenticated, so the `global`-tier admin write still works. `down`
  restores G1's five rule strings verbatim. Verified up / down / up against a
  real v0.40.1 (darwin_arm64) binary + throwaway `pb_data`: `migrate up` applies
  all nine migrations cleanly, the five `goals` rules read back as the guarded
  forms (`sqlite3` against `_collections`), `migrate down 1` restores the exact
  G1 strings with every collection/index intact, a re-`up` reapplies. Applied on
  the box 2026-09-03 (`make deploy:db`) — the five live `goals` rules read back
  as the guarded forms, an anonymous `POST` of an ownerless `{ scope: "user" }`
  row is now rejected (was 200 + a row), the 3 `global` rows unaffected. Glance
  at the admin UI on the box after deploy, same caveat as the workouts
  migration.

- `1757500000_add_soft_delete.js` — adds soft delete to the four user-facing
  record collections — `workouts`, `movements`, `movement_sets`, `goals` (queue
  task D1, the *Soft delete across records* epic,
  [DEC-029](../../../docs/context/topics/settled-decisions.md#dec-029-soft-delete-is-a-nullable-deleted-timestamp-hidden-by-server-rules-hard-delete-is-retired)).
  Three things, all schema / config (no app code, no `packages/core`): (1) a
  `deleted` field on each — `date`, nullable, no default; `null`/empty = live, an
  ISO-8601 timestamp = soft-deleted and *when* — added by one helper over the
  collection list so the four cannot drift; (2) `&& deleted = null` ANDed onto
  the **list and view** rules of all four (create/update/delete left untouched so
  the owner still `PATCH`es `deleted` set→timestamp and back); (3) the three
  unique natural-key indexes `idx_movement_sets_set_id` / `idx_goals_goal_id` /
  `idx_movements_movement_id` rebuilt **partial** so a soft-deleted row releases
  its key. **Correction to DEC-029's letter:** the decision says
  `WHERE deleted IS NULL`, but PocketBase stores an unset `date` as `''` under a
  `NOT NULL` column, so `IS NULL` would match nothing — the working predicate is
  `WHERE deleted = ''` (also the form PocketBase emits for optional unique
  fields). `workouts.wdlId` is already plain non-unique — untouched. Edits
  *existing* collections the `add_users_admin.js` / `add_workouts_wdlid.js` idiom
  (`findCollectionByNameOrId` → `fields.add` / assign `*Rule` / rewrite
  `indexes` → `app.save`); `down` is the exact inverse (restore plain indexes
  first, then rules + drop the field). Verified up / down / up against a real
  v0.40.1 (darwin_arm64) binary + throwaway `pb_data`: `migrate up` applies all
  ten migrations cleanly, `deleted` lands on all four (`sqlite3` against
  `_collections` / `PRAGMA table_info`, empty for fresh rows), the four list /
  view rules read back with the `&& deleted = null` clause, the three indexes
  read back with the `WHERE deleted = ''` predicate, a second live row with a
  duplicate natural key is rejected (`UNIQUE constraint failed`) while the same
  key inserts fine once the first row is tombstoned (proven for all three
  collections), `migrate down 1` drops the field, restores the plain unique
  indexes and the original rule strings with zero leftover `sqlite_master` rows,
  a re-`up` reapplies cleanly. `make test` 2064/2064, unchanged. **Not yet
  applied on the box** — `make deploy:db` lands it at D6. Glance at the admin UI
  on the box after deploy, same caveat as the workouts migration.

- `1757600000_lock_users_rules.js` — puts the `users` collection's five API
  rules under version control and makes `admin`/`org` client-unwritable (queue
  task SEC-1, security audit C-1). list/view/delete: `id = @request.auth.id`.
  create: `@request.body.admin != true && @request.body.org != true` (not
  `null`, so Google sign-up keeps working). update: self only, and only if the
  body leaves `admin`/`org` unset or unchanged. `down` restores PocketBase's
  stock auth rules. Verified up / down / up against a real v0.40.1
  (darwin_arm64) binary and a throwaway `pb_data`, with exploit probes before
  and after. See the file header.
- `1757700000_partial_users_handle_index.js` — rebuilds `idx_users_handle` as
  partial (`... WHERE \`handle\` != ''`), so handle-less accounts no longer
  collide. Before this, once one account had an empty handle, every new
  sign-up failed with `handle: validation_not_unique`. The old index is dropped
  by name. `down` restores the plain index, and fails, by design, while two or
  more accounts lack a handle. Verified up / down / up against a real v0.40.1
  binary, with probes before and after. See the file header.
- `1757800000_guard_ownership_rules.js` — security audit M-1 / L-1 (SEC-3,
  SEC-6). The update rules of `workouts`, `movement_sets` and `goals` now
  require the body to leave `owner` (and, on `goals`, `scope` and `user`)
  unset or unchanged. An admin may still change a goal's scope.
  `movement_sets.createRule` gains `@request.auth.id != ""`. `down` restores
  the exact previous strings.

**`../pb_hooks/` (SEC-2, SEC-4)** isn't a migration. It's PocketBase JS hooks,
synced by `make deploy:db` into `~/pb/pb_hooks`, which PocketBase loads by
default. `wdl_guards.pb.js` (with `lib/guards.js`) rejects a non-superuser
write that sets a namespaced key (`wdlId` / `setId` / a `user` goal's
`goalId`) not starting with the writer's `<handle>:`. It also rejects a
`users.handle` failing `validateHandle()`'s rules. Superusers are exempt.

**Verified 2026-11-21** against a real v0.40.1 (darwin_arm64) binary and a
throwaway `pb_data`, with every migration, the hooks, and the `--origins`
flag. *Before* the fix, four exploits reproduced: saving `crossfit:fran` on
your own row, handing a workout to the `crossfit` org, flipping a `user` goal
to `global`, and claiming the handle `admin`. This also settled SEC-3's open
question: a rule's plain field names are the pre-write record. *After*: 38/38
probes passed. Those probes check:
- spoofed and prefix-trick keys rejected on create and rename; your own keys,
  empty keys and soft-delete PATCHes accepted
- `movement_sets` and `goals` keys bound the same way
- admin global goals and superuser org rows exempt
- owner/scope/user reassignment rejected, while ordinary edits and echoing
  the owner back still work
- anonymous `movement_sets` create rejected
- bad handles rejected (`admin`, `api`, too short, uppercase, `:`, leading
  hyphen, all digits, clearing a set handle); a handle-less Google-style
  sign-up accepted
- `--origins` withholding `Access-Control-Allow-Origin` from a foreign origin
- `migrate down 1` restoring the old rules, and a re-`up` reapplying them

Binary and data discarded.

- `1788125462_updated_users.js` — written by PocketBase's automigrate on the box,
  committed 2026-11-29. Sets only `oauth2.enabled` on `users`; no API rule. Keep
  the filename (already applied there). The Google client id and secret are set
  in the admin UI, not by this file. Checked on a throwaway v0.40.1 instance:
  applies last on a fresh `pb_data`, the `users` rules survive, `down 1` / `up`
  is clean.

- `1788200000_users_oauth_only.js` — `users` signs in through OAuth2 only:
  password auth off, and the create rule also requires
  `@request.context = "oauth2"`. `_superusers` is unaffected. Checked on a
  throwaway v0.40.1 instance with a fake OAuth2 provider, including `down 1` /
  `up`. Real Google sign-up is checked by hand after deploy.

- `1798300000_list_public_only.js` — `workouts` and `movement_sets` list your own
  and `public` rows only; the view rule is unchanged, so an `unlisted` row still
  opens by its record id (DEC-045). Applied on the box 2026-12-26. Checked on a throwaway v0.40.1
  instance: list, lookup by name and fetch by id, for each visibility and a
  soft-deleted row, as the owner, another user and a guest, on both
  collections; `down 1` brings the old rules back and `up` reapplies. (`serve`
  applies pending migrations on start, so take the file away before looking at
  the state after a `down`.)

- `1798400000_add_breakfast_club_org.js` — the fourth library account, an `org` row in
  `users` (DEC-047). Checked on a throwaway v0.40.1 instance: without it a load for that
  library is rejected (`owner` finds no record), with it the workouts load and list signed
  out, the other rows are unchanged, and `down 1` refuses while the account owns workouts.

- `1798420000_admin_edits_org_workouts.js` — an admin may update an organization's workout:
  title, text and ID, not `owner`, `visibility` or `deleted` (DEC-048). Goes with
  `boundHandle` in `../pb_hooks/lib/guards.js`, which keeps the ID under the row's
  owner's handle. Checked on a throwaway v0.40.1 instance with the hooks, 68 direct API calls:
  an admin saves an organization's row and can't re-prefix, reassign, hide, remove or restore it,
  by plain field, `owner+` / `owner-` modifier, array or form; an admin gets nothing on other people's
  rows; a user, a guest and a bad token get nothing new; own rows, movement sets and goals behave as before.
  With the previous rule and hook the same calls leave organizations' rows untouched. `down 1` / `up` is clean.

- `1798500000_create_sessions.js` — the `sessions` collection: what someone did, saved from
  the board, one `.wdlr` a row (DEC-051). Checked on a throwaway v0.40.1 instance, with this
  directory alone and with `1798420000_admin_edits_org_workouts.js` and its hooks added: 58
  probes each, all as meant. The owner saves, lists, opens, changes and soft-deletes a session.
  Another user, an admin and a guest can't list, open, change or delete it, save one in the
  owner's name, or reach it by a filter on `@collection.sessions` or by expanding the owner.
  `owner` can't be reassigned, by plain field, `owner+` / `owner-` or array. A second row with the same `sessionId` is refused (the error names
  both `owner` and `sessionId`), another owner may use the same one, and it is free again after a
  delete. The apps' own client saves one session from four requests at once as one row and lists
  past a page. Deleting an account deletes its sessions, and a copy of `data.db` made the way the
  nightly backup makes it holds them. `down 1` drops the collection **and every saved session**;
  `up` makes it again, empty.

- `1798600000_admin_adds_org_workouts.js` — an admin may add a `public` workout, with an ID, to an
  organization (DEC-059). Goes with the create guard in `../pb_hooks/wdl_guards.pb.js`, which takes the
  handle from the new row's owner. Checked on a throwaway v0.40.1 instance by `../pb_rules.test.mjs`: an
  admin can't add a private, unlisted, removed or ID-less one, use another prefix, or add for another
  person; a user, a guest and a bad token can't add to an organization; own workouts and movement sets
  behave as before. Without the migration, or without the hook, the test fails. `down 1` / `up` is clean.

- `1798700000_share_sessions.js` — a session's owner can show it to everyone (DEC-065): `sessions.shared`,
  the view `public_sessions`, and `users.shareSessions`. Checked on a throwaway v0.40.1 instance by
  `../pb_rules.test.mjs`, as the owner, another user, an admin, a guest and a bad token. The view gives an
  id, a handle and the shared text and nothing else; the private row still opens for nobody but its
  owner, shared or not; a filter or a sort on the owner, their email, the time, or another collection is
  refused; a session made private or deleted is gone from the list and by its id at once; and a shared
  session's record can't be changed without saying what others now see. The apps were run against that
  server with the migration and without it. `down 1` / `up` is clean: down makes every session private
  and loses none.

- `1798800000_create_watches.js` — `watches`, `watch_workouts` and `watch_runs`, for a Garmin watch connected
  to an account (DEC-075). Goes with `../pb_hooks/wdl_watch.pb.js`, whose routes are all that a watch's token
  opens. Checked on a throwaway v0.40.1 instance by `../pb_rules.test.mjs`, as the owner, another user, an
  admin, a guest and a watch: a code works once and for ten minutes, a token opens its owner's rows alone and
  none of PocketBase's own routes, a run sent twice is one row, and a disconnected watch is refused at once.
  `down 1` / `up` is clean: down disconnects every watch and loses the runs that WEX hasn't saved yet.

- `1798900000_keep_watch_workouts.js` — `watch_workouts.keep`, for a workout that always stays on the watch
  (DEC-077). Goes with `../pb_hooks/lib/watch.js`, which leaves those out of the ten newest and stops at 20.
  Checked on a throwaway v0.40.1 instance by `../pb_rules.test.mjs`: the owner changes `keep` and nothing else,
  nobody else changes anything, one that is let go is an ordinary old one again, and what an app sends
  without `keep` behaves as before. `down 1` / `up` is clean, and down loses no row until the next one is sent.

- `1799000000_create_reports.js` — `reports`, `workouts.hidden`, `sessions.hidden` and `users.blocked` (DEC-084), and only an
  organization's movement sets in everyone's list. Goes with `../pb_hooks/wdl_reports.pb.js`, whose routes are
  the only way to the reports. Checked on a throwaway v0.40.1 instance by `../pb_rules.test.mjs`, with a mail server of
  its own: who may report what, one report a person and thing, the limits, what the email says and to whom, that nobody
  but an admin reads or changes anything, and that neither an owner nor somebody blocked can undo it. Another test
  rolls it back and compares every collection with one that never had it. `down` loses the reports, and **what was hidden
  or blocked can be seen again**.

- `1799100000_add_workout_facts.js` — `workouts.facts`, one JSON column for the format and the movements the browse page
  filters by (DEC-087). No rule changes. It is empty until `make workouts:describe` has run, and the page then has no such filters.
  Checked on a throwaway v0.40.1 instance by `../pb_rules.test.mjs`, and the loaders and that script were run against one with
  the column and one without: without it, a save and a load work as before and the script says what is missing. `down 1` / `up` is
  clean, and down loses only what the script can write again.

- `1799150000_add_wex_org.js` — the fifth library account, `wex`, an `org` row in `users` (DEC-089). No collection or rule changes. Checked
  on a throwaway v0.40.1 instance: the 42 workouts load with `make workouts:load`, a second load changes nothing, a guest lists them,
  and `down 1` refuses while the account owns workouts. `../pb_rules.test.mjs` asks for the row, an add to it and a guest's list.
