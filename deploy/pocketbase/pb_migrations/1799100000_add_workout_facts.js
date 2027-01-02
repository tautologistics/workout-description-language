/// <reference path="../pb_data/types.d.ts" />

// A workout's format and movements, beside its text (DEC-087), for the browse page to
// filter by. One JSON column, `facts`:
//
//   { "v": 1, "of": "1x2y3z-120", "format": "for-time", "moves": [["Thruster"], ["Run", "Row"]] }
//
// `describe()` in the core works it out, and apps/shared/facts.js says what `of` is for. It is
// derived from `source`, so it can be made again at any time with `make workouts:describe`,
// and it is empty until then.
//
// No rule changes: whoever may read or write a workout may read or write this. So people could
// store facts that aren't so beside a workout of their own. Nothing shows those: the page lists
// the library accounts' workouts only, which admins alone can write.
//
// `down` drops the column.

migrate(
  (app) => {
    const workouts = app.findCollectionByNameOrId("workouts");
    workouts.fields.add(new Field({ name: "facts", type: "json", required: false }));
    app.save(workouts);
  },
  (app) => {
    const workouts = app.findCollectionByNameOrId("workouts");
    workouts.fields.removeByName("facts");
    app.save(workouts);
  },
);
