# Layout

Where everything lives. Read before touching a file, or when deciding where
something new belongs.

```
packages/core/src/     the whole language and analysis. Portable — relative imports only.
packages/core/src/parse.ts  phase 2. Matches spec/grammar.ohm and walks it; what is
                       left here is dispatch and the assembly across lines.
packages/core/src/loads.ts  the `loads:` line: which step takes which entry, and the
                       workout with them on its steps (DEC-090). What a size is, and
                       which implement a name means, is sizes.ts.
packages/core/src/rests.ts  the rest between sets: which places take the one said for all,
                       where a rest on a step's line goes, and the lengths given before the
                       start (DEC-094). `compile()` calls `withRests`.
packages/core/src/estimate.ts  how a time that several movements share likely splits, by
                       the rounds where each was timed. An offer, never a measurement.
packages/core/src/choices.ts  which alternative of `A or B` was picked, each time round: the
                       record's `choices:`, and the workout as it is done with them.
packages/core/src/grammar/  what the .ohm grammar *means*: one module per area of the
                       language, plus parser.ts, which compiles the grammar and puts
                       all of them on one semantics object.
packages/core/src/grammar/vendor/  ohm-js 17.5.0, checked in. Imported by path, not installed.
packages/core/node.ts  the Node host: reads the data files and hands them to src/.
packages/core/node/    the parts that genuinely need a filesystem.
packages/core/bin/     the `wdl` CLI.
apps/home/             the front page. deploy-web.mjs copies its index.html to `/`; img/ comes from scripts/home-shots.mjs, the watch's screens through home-watch.mjs.
apps/browse/           find a workout: the public library, no account needed. What its filters go by is in apps/shared/facts.js, from describe.ts in the core. `/` sends people who have used the apps here.
apps/builder/          write a workout: palette, outline, text, live goal feedback.
apps/display/          the board: a workout as written, with a marker for where you are,
                       and the result it writes down when the session ends. `phone.css`,
                       `phone.js`, `glance.js` and `press.js` are the same board on a phone.
                       `skip.js` is for what wasn't done: what one press skips, and the times with it.
                       `rows.js` is the workout's rows: a line each, and one for a rest that is said on a line.
apps/sessions/         what you did: the sessions saved to your account, and each time a
                       workout was done side by side.
apps/people/           what people share: public sessions, by person or by workout, no account needed.
apps/settings/         your handle, who can see your new sessions, your watch, and your account.
apps/reports/          what people reported, for an admin (DEC-084).
apps/privacy/          what WEX keeps about people. Garmin's store links to it, so its address stays.
apps/shared/           ES modules both apps import by relative path (no bundler): body-map.js
                       (the SVG figure), pocketbase.js (hand-rolled ~8-call fetch client for
                       Google sign-in + the workouts collection — item 20), colored-text.js (a box to
                       type a workout in, in its colors: the builder's and the board's),
                       logo.svg (the logo, for every page's `<use>`).
watch/garmin/          the board on a Garmin watch, in Monkey C. Built by `make watch:build` or watch.yaml;
                       never published with the site. Its README has the steps. store/ is the listing in
                       Garmin's store: words, pictures (scripts/store-pictures.mjs), watches and id (DEC-078).
registry/              movements, muscles, workouts; not-movements.json lists source entries the build drops. Rebuilt by scripts/build-canonical.ts,
                       which is the whole pipeline. movements.json is the curated layer and the
                       only file edited by hand; everything else there is generated.
scripts/               the registry pipeline (build-canonical.ts runs all of it, in order),
                       the web build, the server, and deploy-web.mjs (builds + rsyncs
                       the static apps into the VPS PocketBase's pb_public/ — item 19).
                       check-site.mjs links every module and page of a staged site, and
                       compares a served one with it.
                       check-aliases.mjs and find-duplicates.mjs are run-on-demand
                       reports, not build steps, and write no committed file: contended
                       names / who wins, and likely cross-source duplicate pairs to triage.
examples/              corpus (190 workouts), goals, programs, templates, results.
spec/                  spec.md (the format), goals.md (the rules),
                       results.md (what was done),
                       grammar.ohm (normative, every phase-2 line kind, no actions —
                       and the file the parser runs, handed to src/ by a host),
                       versions.md (what each version added; generated by `make versions`).
.agents/skills/        agent skills (open Agent Skills format), one folder each; .claude/skills/
                       holds symlinks to them. See docs/agent-skills.md.
.claude-plugin/        marketplace.json: the Claude Code marketplace "wdl". Its one plugin
                       is .agents/ itself (.agents/.claude-plugin/plugin.json); npx skills
                       reads the same files.
docs/syntax-gaps/      inbox of syntax-gap reports: workouts WDL cannot yet say cleanly.
docs/context/          this directory: the project's memory. Start at README.md.
docs/                  product_vision_and_roadmap.md, prior art, design notes.
                       browse_page_plan.md and browse_page_mockup.html: the browse page, stage by stage.
                       text_colors_mockup.html: the three color schemes of DEC-073, with a page to try them on.
                       garmin_watch_plan.md: the watch app, stage by stage (GW1).
                       deletion_plan.md: what deleting does and should do, in two parts, the first built (DL1).
                       live_board_plan.md: the board on the phone follows the watch, stage by stage (LB1).
                       syntax_versioning_plan.md: version numbers for the syntax (SV1, built).
deploy/                hosting the public instance: the PocketBase process unit (user
                       systemd — pocketbase.user.service — plus a system unit and a
                       cron keepalive as alternatives), the workouts collection as a
                       pb_migrations/ JS migration, pb_hooks/ server-side write guards (SEC-2/4),
                       a watch's routes (DEC-075) and the site's cache header (DEC-054), nginx/wdl.conf (reference only —
                       DreamHost's panel proxies instead), and README.md, the runbook
                       (its "## 10. Static apps" covers item 19's pb_public/ deploy).
                       dreamhost/deploy.sh publishes origin/main on the VPS, called by
                       .github/workflows/deploy.yaml on a push to main (README §11);
                       dreamhost/database.sh beside it applies migrations and hooks when a
                       person runs that workflow with "database" ticked.
                       pocketbase/backup-to-s3.mjs encrypts the nightly snapshot and copies it
                       to Wasabi and Backblaze B2 (README §9).
                       No secrets: *.env / pb_data / the binary are gitignored.
```

That `src/` is portable and is handed its data is a settled decision enforced by
a test — see [settled-decisions.md](settled-decisions.md) before adding an
import to it.
