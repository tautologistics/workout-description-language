# Browse page: build plan

*Written 2026-12-26 at `07a9cd8`. Chris approved it the same day, with all four choices as recommended. Stages 0 and 1 are live since that day, and stage 2's filters were built 2027-01-02. Serves the second goal in [context/goals.md](context/goals.md): "a place where people can create, share, and discover new workouts (web and mobile)".*

**Build a read-only page first, at `/apps/browse/`, over the 43 public library workouts.** It needs no database column, no sign-in and no moderation, because nobody outside can add to it. Filters come second and need stored facts about each workout. Letting other people publish into it comes last.

The layout is in [browse_page_mockup.html](browse_page_mockup.html). Open it in a browser: it has the first version and the version with filters, at desktop and phone widths. It is a reference for layout and wording, not code to copy.

## What was measured

| Fact | Consequence |
|---|---|
| `searchWorkouts()` already works signed out over public rows. The text of all 43 workouts is 5.9 KB. | One request can load the whole library, and the page can search it without the server. |
| Analysing a workout in the browser needs the core, the grammar and the registry: about 435 KB gzipped, against 6 KB of workouts. | The browse page must not load the core. Facts have to arrive with the row. |
| All 41 movements in the library resolve. | A movement filter works from the first day. |
| 37 of 43 state no overall clock. | A duration filter would hide most of the library, so there isn't one. |
| 33 of 43 work both upper and lower body. | A body-region filter would barely narrow anything. Show the body map, don't filter by it. |
| 19 of the 41 movements, `deadlift`, `thruster` and `wall-ball` among them, list no equipment in `registry/movements.json`. The merged registry over-reports it. | An equipment filter today would call Grace equipment-free. It waits for stage 3. |

## What the visitor gets

- **List.** Each card is the workout as written, up to eight lines, with its title and library. That text is the point of the format, so it leads. From stage 2 a card also shows its format, its clock if the text states one, and a small body map.
- **Search** matches title, library and the workout's own text, so "pull-up" finds Fran.
- **Filters** (stage 2): library, format, has a movement, leaves out a movement. A rail on desktop, a panel behind one button on a phone, with the same markup. Each option shows how many workouts it would leave. Filters in use appear as removable buttons. *Changed 2027-01-02 ([DEC-091](context/topics/settled-decisions.md#dec-091-the-browse-page-opens-on-one-org-and-the-org-and-the-type-are-one-pill-each)): the library, now "Org", and the format, "Type", are one pill each in plain sight, and the page opens on CrossFit.*
- **Opening a workout** shows it whole at its own address, `/apps/browse/?w=crossfit:fran`, with **Start on the board**, **Edit a copy** and **Copy link**. The first two exist already: `/apps/display/?w=` and `/apps/builder/?w=`. Back returns to the same place in the list.
- **Order** is by title, either way, or by when a workout was added, either way (Chris, 2026-12-29). Title is the plain list's *(until 2027-01-02: now the best known come first, DEC-091)*. The order is in the address with the filters, so `?lib=breakfast-club&sort=newest` can be bookmarked. *Corrected: this said "Newest" waits for stage 4, because `updated` changes whenever the loader touches a row. `created` doesn't, and a library workout is public from the day it is made.* What one load wrote counts as added together and goes by title, or it would read as the alphabet backwards.

## Stages

Each stage is one pull request and is useful by itself. Merging publishes the apps. Where the apps depend on a stage's migration, the migration goes first, in a pull request of its own, and is applied before the apps are merged, as [AGENTS.md](../AGENTS.md) asks.

### 0. Match the access rules to the labels (live)

*Live since 2026-12-26: pull request 6, and Chris ran `make deploy:db`. The apps work under the old rules and the new, so the migration could run before or after the merge.*

`public` means listed and `unlisted` means it opens by its link.

- Migration: `workouts` and `movement_sets` get `listRule` `(owner = @request.auth.id || visibility = "public") && deleted = null`. `viewRule` stays as it is.
- `listPublicSets()` filters on `visibility="public"`.
- **Copy link** already uses the record id, which goes through `viewRule`, so shared links keep working. A hand-made `?w=<handle>:<slug>` link to someone else's unlisted workout stops working, because that lookup is a list request.
- The board's **Edit in builder** key must therefore be the record id unless the row is public (`editKey` in `apps/display/board.js`).
- `scripts/mock-api.mjs` applies the same rules, for lists and for single records.

**Tests:** on a throwaway PocketBase v0.40.1, the method in `deploy/pocketbase/pb_migrations/README.md`: list and view, for each visibility, as owner, as another user and signed out, on both collections. Then `migrate down` and up again.

### 1. The read-only page (live)

- `apps/browse/index.html`, `browse.css`, `browse.js`. No core import. `deploy-web.mjs` ships `apps/` whole, so nothing there changes.
- `apps/shared/libraries.js`: the three library accounts (handle, label, owner id), moved out of `builder.js` and `workouts-to-db.mjs`, which import it.
- `listLibrary()` in `apps/shared/pocketbase.js`: public rows owned by those accounts, `fields=id,owner,wdlId,title,source,created`, 200 a page, reading pages until none are left. Filtering by owner is what keeps other people's public workouts off the page for now.
- `apps/shared/browse-model.js`: search, filter, counts and URL state as pure functions with no DOM.
- The search and filters live in the query string (`?q=&lib=`), so a filtered view can be shared.
- `/` opens the browse page. The builder's header and the empty board link to it.
- States: loading, no match (with one button that clears everything), and could not load (with retry). A `?w=` that isn't found says so and shows the list.

**Tests:** `browse-model.js` in the core suite, the way `set-fragments.test.ts` tests a shared module: matching, counts, URL round trip, a workout with no title. `check-site.mjs` already links the new page's modules. Then the checklist below.

**Done when** a signed-out person on a phone finds Fran and starts it on the board.

### 2. Facts and filters (the filters are built)

*Built 2027-01-02, with changes that [DEC-087](context/topics/settled-decisions.md#dec-087-what-a-workout-is-filtered-by-is-worked-out-once-and-stored-beside-its-text) gives the reasons for: one JSON column `facts` in place of the six below, a format "Not timed", a workout with no facts left out of the filters' answers and not counted as `other`, and a movement that stands for its variations. Still open: the clock and the body map. What follows is the plan as it was written.*

- `describe(source)` in `packages/core/src/describe.ts` is the only place a fact is worked out. The builder, the loader and the backfill all call it.
- Migration, new columns on `workouts`:

| Column | Holds |
|---|---|
| `format` | `for-time`, `amrap`, `intervals`, `strength` or `other`; indexed |
| `clockSeconds`, `capSeconds` | what the text states, 0 when it doesn't; a cap is never shown as a duration |
| `movements` | registry ids as `\|pull-up\|thruster\|` |
| `muscles`, `musclesAlso` | primary and secondary ids, same form |
| `factsVersion` | the version of `describe()` that wrote the row |

  The delimiters let the browser and PocketBase's `~` match a whole id the same way.
- The builder sends the facts with each save. `make workouts:load` sends them for the library. A new `make workouts:describe` rewrites rows with an old `factsVersion`, with a dry run. Chris runs both against the live database.
- Format, first match wins: an AMRAP block at the top; a time score; an every-N block, a `work` block or a computed total; attempts, a build or a strength section; otherwise `other`.
- A row without facts still shows as text and counts as `other`.
- The body map is drawn once as SVG symbols and coloured per card with CSS variables, so 200 cards don't carry 200 copies of the paths. Its text alternative names the muscles.

**Tests:** golden facts for all 43 library files (33 for time, 4 AMRAP, 5 intervals, 1 strength); every corpus file describes without throwing; saving in the builder and loading by script give the same facts for the same text.

**Known gap:** `run()` gives no total for `work 20s: max …`, so the three Tabata files show no clock although their text states one. Fix it in the core or leave it blank; don't special-case it here.

### 3. More to find, and equipment

*The first point was built 2027-01-02 with 42 workouts ([DEC-089](context/topics/settled-decisions.md#dec-089-the-wex-library-holds-strength-and-endurance-workouts-and-lifting-is-found-under-strength)). Equipment isn't.*

- A house account, `wex`, holding strength, running, rowing, cycling and swimming workouts chosen from `examples/corpus`: 158 of its 190 aren't in the library already. Start with about 40. 13 corpus files have no title and need one.
- Equipment for the movements the library uses. A session drafts the values and Chris approves them, as with earlier curation. The field needs one stated meaning first: **any one of the listed items will do**. `step-up` lists box, bodyweight and dumbbell today, which can't be read that way.
- Then `equipment` as another facts column, including anything the workout says is worn (Murph's vest), and a "What I have" filter.

**Tests:** no movement used in the library has an empty `equipment` list; Grace needs a barbell; Cindy needs a pull-up bar.

### 4. Other people's workouts

Until this stage, a stranger's public workout opens by its link and in the builder's signed-in search, as it does now, but isn't on the browse page. Before it is:

- `listed`, a true/false column that only a superuser can set, and `listedAt`. The page shows `listed` rows, library or not. A change to `title` or `source` by the owner clears `listed`, so an approved workout can't be swapped for something else.
- ~~A report button that writes to a `reports` collection only a superuser can read.~~ *Built 2026-12-31 (DEC-084): admins read it, in the apps.*
- PocketBase's rate limiter, on record creation and on the list. Set its trusted proxy header first and check it on the VPS: requests arrive through DreamHost's proxy, so without it every visitor may count as one address. *Checked 2027-01-02 on a copy (DEC-088): they do. Switched on that day, on the server too ([deploy/README.md](../deploy/README.md) §5).*
- A decision on handle renames ([known debt](context/topics/known-debts.md)), because the author's name on a card comes from the `wdlId` prefix. The `users` collection stays unreadable to others.
- "Newest" on `listedAt` in place of `created`: someone's workout can be years old on the day it is listed.

**Tests:** on a throwaway PocketBase: a user can't set `listed` on create or update, an edit clears it, a report can be created and not read, and the limiter counts two addresses separately.

## Keeping it quick

- Up to about 500 workouts, load them all and filter in the browser. At that size the rows are roughly 200 KB before compression.
- Past 500, move filtering to PocketBase: 48 a page with a **Show more** button. The columns and the URL stay the same, so only `listLibrary()` and the counts change.
- No infinite scroll. It breaks the back button and keyboard use.

## Accessibility checklist, every stage

- Works at 360 px wide and at 200% zoom with no sideways scroll. Targets are at least 44 px high.
- Text at 4.5:1 and control borders at 3:1, in both themes. The builder's `--accent` on `--page` is 4.48:1 in the light theme, so don't use it for body text.
- One link per card, on its title. Opening a workout moves focus to its heading, and going back returns focus to the card.
- The number of results is announced politely after a search or filter.
- Native controls: checkboxes, selects and buttons. The filter button carries `aria-expanded`.
- Checked by hand with a keyboard alone, with VoiceOver on a phone, and with NVDA or VoiceOver on a desktop.

## Choices for Chris

Settled 2026-12-26: all four as recommended.

| Choice | Recommendation | If the other way |
|---|---|---|
| What opens at `/` | Browse, with the builder one click away. *Changed by Chris 2026-12-29: a front page, and Browse for people who have used the apps (DEC-074)* | The builder stays the front door, and visitors need a link to find browse |
| Who appears on the page at first | Only the library accounts | Stage 4 has to come before stage 1 |
| Workouts that state no time (37 of 43) | Say nothing | Estimates allow a "20 minutes or less" filter, but the page would show times nobody wrote |
| What to add after CrossFit, HYROX and Tabata | About 40 strength and endurance workouts under a `wex` account | The page launches as a CrossFit library |

## Not in this plan

*Stars, featured workouts and sorting by most popular are wanted later (FV1 in [the queue](context/tasks/current.md)).*

Comments, follows, collections, a balance rating, credit on copies, and importing other sites' workout libraries.
