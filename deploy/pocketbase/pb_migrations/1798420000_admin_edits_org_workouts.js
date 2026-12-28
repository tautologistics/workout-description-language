/// <reference path="../pb_data/types.d.ts" />

// An admin may save an edit to an organization's workout (DEC-048).
//
// Until now only a workout's owner could update it, and nobody signs in as an
// organization, so a library workout changed only through the loader or the
// PocketBase admin UI. This adds one case to the `workouts` update rule: the
// writer has `users.admin` and the row's owner has `users.org`. Neither flag can
// be set from a client (1757600000_lock_users_rules.js), so nobody can make
// their own account an organization or themselves an admin.
//
// The new case covers what Save sends (`title`, `source`, `wdlId`) and nothing
// that decides whose the row is or who sees it: `visibility` and `deleted` must
// be left alone, and a removed row stays closed. A private or removed row would
// also disappear from the admin who did it, because the view rule doesn't know
// about admins. `owner` can't change for anyone, as before.
//
// Other people's workouts are untouched, public ones included. So are the
// list, view, create and delete rules, and `movement_sets`.
//
// The ID stays under the organization's handle: pb_hooks/wdl_guards.pb.js.
//
// `down` restores the previous rule (1757800000_guard_ownership_rules.js).

const unchanged = (field) => `(@request.body.${field}:isset = false || @request.body.${field} = ${field})`;

const OLD = "owner = @request.auth.id && " + unchanged("owner");

const NEW =
  "(owner = @request.auth.id || (" +
  "@request.auth.admin = true && owner.org = true && deleted = null" +
  ` && ${unchanged("visibility")} && ${unchanged("deleted")}` +
  ")) && " + unchanged("owner");

function apply(app, updateRule) {
  const workouts = app.findCollectionByNameOrId("workouts");
  workouts.updateRule = updateRule;
  app.save(workouts);
}

migrate(
  (app) => apply(app, NEW),
  (app) => apply(app, OLD), // rollback
);
