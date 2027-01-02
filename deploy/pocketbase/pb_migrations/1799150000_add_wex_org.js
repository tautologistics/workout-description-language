/// <reference path="../pb_data/types.d.ts" />

// The fifth library account, `wex`: strength and endurance workouts of no one
// brand, in examples/workouts/wex/. Made the way 1798400000_add_breakfast_club_org.js
// makes the fourth. Nobody signs in as it. The fixed id is the one in
// apps/shared/libraries.js, and the row has to exist before its workouts can be
// loaded, because `workouts.owner` is a relation to it.
//
// If an account already holds the handle, the unique index rejects this row
// and the migration fails with nothing changed.
//
// `down` removes the row, and refuses while the account still owns workouts:
// `workouts.owner` cascades, so deleting it would delete them too.

const ID = "org0wex00000001";
const HANDLE = "wex";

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
