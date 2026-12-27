/// <reference path="../pb_data/types.d.ts" />

// The fourth library account, `breakfast-club` (DEC-047): a non-interactive
// `org` row in `users`, made the way 1756900000_add_users_handle_and_orgs.js
// makes the first three. Nobody signs in as it. The fixed id is the one in
// apps/shared/libraries.js, and the row has to exist before its workouts can be
// loaded, because `workouts.owner` is a relation to it.
//
// If an account already holds the handle, the unique index rejects this row
// and the migration fails with nothing changed.
//
// `down` removes the row, and refuses while the account still owns workouts:
// `workouts.owner` cascades, so deleting it would delete them for good, and
// they have no copy in this repo.

const ID = "org0breakfast01";
const HANDLE = "breakfast-club";

migrate(
  (app) => {
    const rec = new Record(app.findCollectionByNameOrId("users"));
    rec.id = ID;
    rec.set("handle", HANDLE);
    rec.set("org", true);
    rec.set("email", `${HANDLE}@orgs.wdl.invalid`);
    rec.set("emailVisibility", false);
    rec.set("verified", true);
    rec.set("name", HANDLE);
    rec.setPassword($security.randomString(40)); // unusable: an auth row needs one
    app.save(rec);
  },
  (app) => {
    // rollback
    const owned = app.countRecords("workouts", $dbx.hashExp({ owner: ID }));
    if (owned > 0) throw new Error(`${HANDLE} still owns ${owned} workout(s); delete them first`);
    app.delete(app.findRecordById("users", ID));
  },
);
