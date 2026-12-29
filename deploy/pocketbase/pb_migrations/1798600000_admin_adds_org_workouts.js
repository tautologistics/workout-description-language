/// <reference path="../pb_data/types.d.ts" />

// An admin may add a workout to an organization (DEC-059).
//
// Until now everyone could create workouts of their own only, admins included, so
// an organization got a new one through the loader or the PocketBase admin UI. This
// adds one case to the `workouts` create rule: the writer has `users.admin` and the
// new row's owner has `users.org`. Neither flag can be set from a client
// (1757600000_lock_users_rules.js).
//
// The new case admits what the builder sends and no more: a `public` row with an ID,
// not removed. The view rule doesn't know about admins, so the admin who made a
// private one could never open it again.
//
// Nothing changes for anyone's own workouts, and the list, view, update and delete
// rules are untouched, and so is `movement_sets`.
//
// The ID has to be under the organization's handle: pb_hooks/wdl_guards.pb.js.
//
// `down` restores the previous rule (1756600000_create_workouts.js).

const OLD = '@request.auth.id != "" && owner = @request.auth.id';

const NEW =
  '@request.auth.id != "" && (owner = @request.auth.id || (' +
  '@request.auth.admin = true && owner.org = true && visibility = "public" && wdlId != "" && deleted = null' +
  "))";

function apply(app, createRule) {
  const workouts = app.findCollectionByNameOrId("workouts");
  workouts.createRule = createRule;
  app.save(workouts);
}

migrate(
  (app) => apply(app, NEW),
  (app) => apply(app, OLD), // rollback
);
