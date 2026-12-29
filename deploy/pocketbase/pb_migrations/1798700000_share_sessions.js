/// <reference path="../pb_data/types.d.ts" />

// Sessions a person has chosen to show to everyone (DEC-065).
//
// `sessions` stays its owner's alone: its list, view, create and delete rules don't
// change. What others get is `public_sessions`, a view with three columns: the
// session's id, its owner's handle, and the text the owner's app wrote for them.
//
//   sessions.shared        what others see of a session, `''` while it is private.
//                          It is a copy with the notes and the time of day left out,
//                          so holding those back is up to the database and not to a
//                          page. One column says both whether and what: a session
//                          can't be marked private and still be readable.
//   users.shareSessions    whether a new session starts out shared. Like the rest of
//                          `users`, readable and writable by the person alone.
//   public_sessions        anyone, signed in or not. Making a session private or
//                          deleting it takes its row away, since a view holds nothing.
//
// The update rule gains one clause: a shared session's record can't be changed without
// saying what others now see, or an app from before this would correct a session and
// leave the old one on show. (That app's save fails, and it keeps the change to send
// again.)
//
// And a second: a private session goes public only in a request that says so in the
// query, `?share=yes`. A correction of a public one brings what others see along with it,
// from what the app last knew, and must not show a session that was made private meanwhile. (A save
// that had been waiting on a device since before the session was deleted is refused in
// pb_hooks/wdl_guards.pb.js, which can look for the deleted row.)
//
// The view has no owner id, no `sessionId` and no `at`, which would tell the time of
// day, and is in the order of the ids, which are random, since the order of saving would
// tell something of it too. Rolling back makes every session private; no session is lost.

const MINE = '@request.auth.id != "" && owner = @request.auth.id';
const UPDATE = MINE + " && (@request.body.owner:isset = false || @request.body.owner = owner)";

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new BoolField({ name: "shareSessions" }));
    app.save(users);

    const sessions = app.findCollectionByNameOrId("sessions");
    sessions.fields.add(new TextField({ name: "shared", max: 200000 }));
    sessions.updateRule = UPDATE
      + ' && (shared = "" || @request.body.source:isset = false || @request.body.shared:isset = true)'
      + ' && (shared != "" || @request.body.shared:isset = false || @request.body.shared = "" || @request.query.share = "yes")';
    app.save(sessions);

    app.save(new Collection({
      type: "view",
      name: "public_sessions",
      listRule: "",
      viewRule: "",
      viewQuery: "SELECT s.id, u.handle, s.shared AS source FROM sessions s JOIN users u ON u.id = s.owner"
        + " WHERE s.shared != '' AND s.deleted = '' AND u.handle != '' ORDER BY s.id",
    }));
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId("public_sessions"));

    const sessions = app.findCollectionByNameOrId("sessions");
    sessions.updateRule = UPDATE;
    sessions.fields.removeByName("shared");
    app.save(sessions);

    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("shareSessions");
    app.save(users);
  },
);
