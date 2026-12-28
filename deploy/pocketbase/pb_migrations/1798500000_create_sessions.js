/// <reference path="../pb_data/types.d.ts" />

// Creates the `sessions` collection: what someone did, saved to their account
// (DEC-051). One row is one session, and `source` is the whole record, the same
// `.wdlr` text the board saves to a file (DEC-050). Nothing in it is repeated in a
// column but the time it began, which the list is ordered by.
//
// A session is its owner's alone. There is no `visibility`, so no rule here lets
// anyone else in, admins included. (A PocketBase superuser, and so whoever runs
// the server or holds a backup, can read every collection.)
//
//   list/view:  signed in, the owner, and not deleted
//   create:     signed in, and the row is your own
//   update:     the owner, and `owner` stays as it is (the SEC-3 lesson,
//               1757800000_guard_ownership_rules.js)
//   delete:     the owner. The app sets `deleted` instead (DEC-029)
//
// `sessionId` is made on the device when the session starts. A save that was sent
// and never answered is sent again with the same one, so it can't become two rows:
// unique for each owner, among rows not deleted.

const MINE = '@request.auth.id != "" && owner = @request.auth.id';

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");

    app.save(new Collection({
      type: "base",
      name: "sessions",

      listRule: MINE + " && deleted = null",
      viewRule: MINE + " && deleted = null",
      createRule: MINE,
      updateRule: MINE + " && (@request.body.owner:isset = false || @request.body.owner = owner)",
      deleteRule: MINE,

      fields: [
        { name: "owner", type: "relation", required: true, collectionId: users.id, cascadeDelete: true, maxSelect: 1 },
        { name: "sessionId", type: "text", required: true, max: 100 },
        { name: "at", type: "date", required: true },
        { name: "source", type: "text", required: true, max: 200000 },
        { name: "deleted", type: "date", required: false },
        { name: "created", type: "autodate", onCreate: true, onUpdate: false },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],

      indexes: [
        "CREATE UNIQUE INDEX idx_sessions_owner_session ON sessions (owner, sessionId) WHERE deleted = ''",
        "CREATE INDEX idx_sessions_owner_at ON sessions (owner, at)",
      ],
    }));
  },
  (app) => {
    // Rolling back takes everyone's saved sessions with it.
    app.delete(app.findCollectionByNameOrId("sessions"));
  },
);
