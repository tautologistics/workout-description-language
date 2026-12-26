/// <reference path="../pb_data/types.d.ts" />

// `public` is listed, `unlisted` opens by its link (DEC-045).
//
// PocketBase applies `listRule` to a list or search request and `viewRule` to
// one record fetched by its id. `workouts` and `movement_sets` used the same
// expression for both. Now the list rule admits your own rows and `public`
// ones, and the view rule still admits any row that isn't `private`, so a
// shared `?w=<record id>` link keeps working.
//
// A lookup by `<handle>:<slug>` is a list request with a filter, so it finds
// someone else's row only when that row is `public`.
//
// `movements` and `goals` have no `visibility` and are untouched. `down`
// restores the previous list rules exactly (1757500000_add_soft_delete.js).

const OLD = '(owner = @request.auth.id || visibility != "private") && deleted = null';
const NEW = '(owner = @request.auth.id || visibility = "public") && deleted = null';

function apply(app, listRule) {
  for (const name of ["workouts", "movement_sets"]) {
    const col = app.findCollectionByNameOrId(name);
    col.listRule = listRule;
    app.save(col);
  }
}

migrate(
  (app) => apply(app, NEW),
  (app) => apply(app, OLD), // rollback
);
