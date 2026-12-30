/// <reference path="../pb_data/types.d.ts" />

// Workouts that always stay on a Garmin watch (DEC-077).
//
// `watch_workouts` holds what a person sent, and only the ten newest. One with `keep` stays
// beside those until its owner says otherwise. pb_hooks/lib/watch.js counts the two apart
// and has the limits.
//
// Its owner may change `keep` and nothing else: the plan is what was sent, and a watch that
// has it doesn't ask for it again.
//
// Rolling back keeps every row. The next workout that is sent then leaves only the ten newest.

const MINE = '@request.auth.id != "" && owner = @request.auth.id';

migrate(
  (app) => {
    const sent = app.findCollectionByNameOrId("watch_workouts");
    sent.fields.add(new BoolField({ name: "keep" }));
    sent.updateRule = MINE + ["owner", "title", "plan"].map((name) => ` && @request.body.${name}:isset = false`).join("");
    app.save(sent);
  },
  (app) => {
    const sent = app.findCollectionByNameOrId("watch_workouts");
    sent.updateRule = null;
    sent.fields.removeByName("keep");
    app.save(sent);
  },
);
