/// <reference path="../pb_data/types.d.ts" />

// A Garmin watch connected to an account (DEC-075). Three collections, each row its
// owner's alone. The watch itself never signs in: it has a token of its own, and the
// routes in pb_hooks/wdl_watch.pb.js are all that token opens.
//
//   watches         one row a watch. Made by the watch with no owner, for ten minutes, and
//                   given one when somebody signed in presses Connect. The token is kept
//                   as a hash, and `hidden` keeps that, the code and the check number out
//                   of every answer and every filter. Deleting the row disconnects it.
//                   `name` is the model, as the watch gives it.
//   watch_workouts  what a person sent to their watch: a title, and the list of movements
//                   that `planOf` in apps/display/watch.js made of a workout. The size is
//                   what a watch can keep in one piece. Only the newest are kept
//                   (wdl_watch.pb.js).
//   watch_runs      a workout done on the watch, as the presses it was made of, until an
//                   app of WEX reads it, saves the session and deletes the row. Only the
//                   server adds one.
//
// Rolling back disconnects every watch and loses the runs nobody has opened WEX since.

const MINE = '@request.auth.id != "" && owner = @request.auth.id';

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    const owner = (required) => ({ name: "owner", type: "relation", required, collectionId: users.id, cascadeDelete: true, maxSelect: 1 });
    const created = { name: "created", type: "autodate", onCreate: true, onUpdate: false };

    app.save(new Collection({
      type: "base",
      name: "watches",
      listRule: MINE,
      viewRule: MINE,
      createRule: null,
      updateRule: null,
      deleteRule: MINE,
      fields: [
        owner(false),
        { name: "tokenHash", type: "text", required: true, max: 64, hidden: true },
        { name: "code", type: "text", required: false, max: 40, hidden: true },
        { name: "check", type: "text", required: false, max: 4, hidden: true },
        { name: "name", type: "text", required: false, max: 40 },
        { name: "seen", type: "date", required: false },
        created,
      ],
      indexes: [
        "CREATE UNIQUE INDEX idx_watches_token ON watches (tokenHash)",
        "CREATE UNIQUE INDEX idx_watches_code ON watches (code) WHERE code != ''",
        "CREATE INDEX idx_watches_owner ON watches (owner)",
      ],
    }));

    app.save(new Collection({
      type: "base",
      name: "watch_workouts",
      listRule: MINE,
      viewRule: MINE,
      createRule: MINE,
      updateRule: null,
      deleteRule: MINE,
      fields: [
        owner(true),
        { name: "title", type: "text", required: true, max: 200 },
        { name: "plan", type: "text", required: true, max: 32000 },
        created,
      ],
      indexes: ["CREATE INDEX idx_watch_workouts_owner ON watch_workouts (owner, created)"],
    }));

    app.save(new Collection({
      type: "base",
      name: "watch_runs",
      listRule: MINE,
      viewRule: MINE,
      createRule: null,
      updateRule: null,
      deleteRule: MINE,
      fields: [
        owner(true),
        { name: "began", type: "text", required: true, max: 10 },
        { name: "run", type: "text", required: true, max: 100000 },
        created,
      ],
      indexes: ["CREATE UNIQUE INDEX idx_watch_runs_owner_began ON watch_runs (owner, began)"],
    }));
  },
  (app) => {
    for (const name of ["watch_runs", "watch_workouts", "watches"]) app.delete(app.findCollectionByNameOrId(name));
  },
);
