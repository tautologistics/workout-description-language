/// <reference path="../pb_data/types.d.ts" />

// What a Garmin watch may ask of WEX (DEC-075). A watch can't sign in with Google, so it
// gets a token of its own:
//
//   1. The watch asks to be connected, and gets the token, a code and a check number.
//   2. It has the phone open WEX with the code in the address. Whoever is signed in there
//      sees the check number, compares it with the one on the watch, and presses Connect.
//   3. From then on the token stands for that person in the three routes at the end, and
//      nowhere else: PocketBase's own routes don't know it.
//
// The check number is there because a link can come from anybody. Connecting somebody
// else's watch would show them the workouts sent, and let them add sessions.
//
// A code works once and for ten minutes. The token is stored as a hash. Deleting the row
// in `watches` ends it.
//
// Each handler runs in a context of its own, so what they share is in lib/watch.js.

// The watch. No token yet, and nobody to ask, so what waits is limited in number.
routerAdd("POST", "/api/watch/pair", (e) => {
  const { startPairing } = require(`${__hooks}/lib/watch.js`);
  return e.json(200, startPairing(e.app, e.requestInfo().body["name"]));
}, $apis.bodyLimit(1000));

// The phone, signed in: the number to compare, and which watch it says it is.
routerAdd("GET", "/api/watch/pair/{code}", (e) => {
  const { waitingFor } = require(`${__hooks}/lib/watch.js`);
  const watch = waitingFor(e.app, e.request.pathValue("code"));
  return e.json(200, { check: watch.getString("check"), name: watch.getString("name") });
}, $apis.requireAuth("users"));

// The phone, signed in: Connect.
routerAdd("POST", "/api/watch/pair/{code}", (e) => {
  const { connect } = require(`${__hooks}/lib/watch.js`);
  connect(e.app, e.request.pathValue("code"), e.auth.id);
  return e.json(200, { connected: true });
}, $apis.requireAuth("users"), $apis.bodyLimit(1000));

// The watch: what its person sent, newest first, and then what always stays there. Until somebody pressed Connect this says
// so, and the watch asks again. 401 is that it isn't connected any more.
routerAdd("GET", "/api/watch/workouts", (e) => {
  const { watchOf, sentTo } = require(`${__hooks}/lib/watch.js`);
  const watch = watchOf(e);
  if (watch.getString("owner") === "") return e.json(200, { connected: false });
  return e.json(200, { connected: true, workouts: sentTo(e.app, watch) });
});

routerAdd("GET", "/api/watch/workouts/{id}", (e) => {
  const { watchOf, planFor } = require(`${__hooks}/lib/watch.js`);
  return e.json(200, planFor(e.app, watchOf(e), e.request.pathValue("id")));
});

// The watch: a workout done. Sent again where the answer got lost, it is the same one.
routerAdd("POST", "/api/watch/runs", (e) => {
  const { watchOf, keepRun } = require(`${__hooks}/lib/watch.js`);
  keepRun(e.app, watchOf(e), e.requestInfo().body["run"]);
  return e.json(200, { kept: true });
}, $apis.bodyLimit(110000));

// The apps add to `watch_workouts` and mark one to keep by PocketBase's own routes. A watch is
// told of the ten newest and of those to keep, so the rest go.
onRecordCreateRequest((e) => {
  const { roomToKeep, keepNewest } = require(`${__hooks}/lib/watch.js`);
  roomToKeep(e.app, e.record);
  e.next();
  keepNewest(e.app, e.record.getString("owner"));
}, "watch_workouts");
onRecordUpdateRequest((e) => {
  const { roomToKeep, keepNewest } = require(`${__hooks}/lib/watch.js`);
  roomToKeep(e.app, e.record);
  e.next();
  keepNewest(e.app, e.record.getString("owner"));
}, "watch_workouts");
