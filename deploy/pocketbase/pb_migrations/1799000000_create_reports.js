/// <reference path="../pb_data/types.d.ts" />

// Reporting a workout or a session that somebody shares, and what an admin does about it (DEC-084).
//
//   reports            one row for each person and thing. No rule lets anyone at it: the routes in
//                      pb_hooks/wdl_reports.pb.js add one, and show them to an admin. `by` is who
//                      reported and `about` whose it is, and a report goes with either account.
//                      `item` is the id of a row in `workouts` or `sessions`, as `kind` says.
//                      `at` is when, the last time. `settled` is when an admin dealt with it, and
//                      `mailed` when an email went out about it.
//   workouts.hidden    an admin took it off: its owner still has it, and nobody else sees it,
//   sessions.hidden    by its link either.
//   users.blocked      nothing this person shares is seen by others, what they share later included.
//                      They keep their account and everything in it.
//
// The three can't be set from a client. Somebody blocked can tell, because their own `users` row
// says so, and a hidden row of theirs does too.
//
// `movement_sets` gets a narrower list rule. Every signed-in builder lists the public sets, as the
// library's. No app can make one public, but a request to the API could, and put its name in
// everybody's builder. So a list holds your own and an organization's.
//
// `down` restores the rules as they were, and everything hidden or blocked can be seen again.

const unchanged = (field) => `(@request.body.${field}:isset = false || @request.body.${field} = ${field})`;
const MINE = '@request.auth.id != "" && owner = @request.auth.id';
const SHOWN = "hidden = false && owner.blocked = false";

const RULES = {
  workouts: {
    listRule: [
      '(owner = @request.auth.id || visibility = "public") && deleted = null',
      `(owner = @request.auth.id || (visibility = "public" && ${SHOWN})) && deleted = null`,
    ],
    viewRule: [
      '(owner = @request.auth.id || visibility != "private") && deleted = null',
      `(owner = @request.auth.id || (visibility != "private" && ${SHOWN})) && deleted = null`,
    ],
  },
  movement_sets: {
    listRule: [
      '(owner = @request.auth.id || visibility = "public") && deleted = null',
      '(owner = @request.auth.id || (visibility = "public" && owner.org = true)) && deleted = null',
    ],
  },
};

// 1798420000_admin_edits_org_workouts.js
const WORKOUTS_UPDATE = "(owner = @request.auth.id || ("
  + "@request.auth.admin = true && owner.org = true && deleted = null"
  + ` && ${unchanged("visibility")} && ${unchanged("deleted")}`
  + ")) && " + unchanged("owner");
// 1798700000_share_sessions.js
const SESSIONS_UPDATE = MINE + " && (@request.body.owner:isset = false || @request.body.owner = owner)"
  + ' && (shared = "" || @request.body.source:isset = false || @request.body.shared:isset = true)'
  + ' && (shared != "" || @request.body.shared:isset = false || @request.body.shared = "" || @request.query.share = "yes")';
// 1788200000_users_oauth_only.js and 1757600000_lock_users_rules.js
const USERS_CREATE = '@request.context = "oauth2" && @request.body.admin != true && @request.body.org != true';
const USERS_UPDATE = `id = @request.auth.id && ${unchanged("admin")} && ${unchanged("org")}`;

const PUBLIC_SESSIONS = (shown) => "SELECT s.id, u.handle, s.shared AS source FROM sessions s JOIN users u ON u.id = s.owner"
  + ` WHERE s.shared != '' AND s.deleted = '' AND u.handle != ''${shown} ORDER BY s.id`;

function view(app, shown) {
  const sessions = app.findCollectionByNameOrId("public_sessions");
  sessions.viewQuery = PUBLIC_SESSIONS(shown);
  app.save(sessions);
}

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new BoolField({ name: "blocked" }));
    users.createRule = `${USERS_CREATE} && @request.body.blocked != true`;
    users.updateRule = `${USERS_UPDATE} && ${unchanged("blocked")}`;
    app.save(users);

    for (const [name, rule] of [["workouts", WORKOUTS_UPDATE], ["sessions", SESSIONS_UPDATE]]) {
      const col = app.findCollectionByNameOrId(name);
      col.fields.add(new BoolField({ name: "hidden" }));
      col.updateRule = `${rule} && ${unchanged("hidden")}`;
      app.save(col);
    }
    for (const name in RULES) {
      const col = app.findCollectionByNameOrId(name);
      for (const rule in RULES[name]) col[rule] = RULES[name][rule][1];
      app.save(col);
    }
    view(app, " AND s.hidden = FALSE AND u.blocked = FALSE");

    const person = (name) => ({ name, type: "relation", required: true, collectionId: users.id, cascadeDelete: true, maxSelect: 1 });
    app.save(new Collection({
      type: "base",
      name: "reports",
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        person("by"),
        person("about"),
        { name: "kind", type: "select", required: true, maxSelect: 1, values: ["workout", "session"] },
        { name: "item", type: "text", required: true, max: 15 },
        { name: "reason", type: "select", required: true, maxSelect: 1, values: ["offensive", "unsafe", "spam", "copied", "other"] },
        { name: "note", type: "text", required: false, max: 500 },
        { name: "at", type: "date", required: true },
        { name: "settled", type: "date", required: false },
        { name: "mailed", type: "date", required: false },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_reports_once ON reports (`by`, kind, item)",
        "CREATE INDEX idx_reports_item ON reports (kind, item)",
      ],
    }));
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("reports"));
    view(app, "");
    for (const name in RULES) {
      const col = app.findCollectionByNameOrId(name);
      for (const rule in RULES[name]) col[rule] = RULES[name][rule][0];
      app.save(col);
    }
    for (const [name, rule] of [["workouts", WORKOUTS_UPDATE], ["sessions", SESSIONS_UPDATE]]) {
      const col = app.findCollectionByNameOrId(name);
      col.updateRule = rule;
      col.fields.removeByName("hidden");
      app.save(col);
    }
    const users = app.findCollectionByNameOrId("users");
    users.createRule = USERS_CREATE;
    users.updateRule = USERS_UPDATE;
    users.fields.removeByName("blocked");
    app.save(users);
  },
);
