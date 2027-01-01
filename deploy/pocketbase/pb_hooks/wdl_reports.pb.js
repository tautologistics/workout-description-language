/// <reference path="../pb_data/types.d.ts" />

// Reporting what somebody shares, and dealing with it (DEC-084).
//
// Anyone signed in may report a public or unlisted workout, or a public session, once. An
// email goes to the WEX mailbox. An admin sees who reported what and why, and hides it, leaves it,
// or blocks the person. Whoever shared it is never told who reported it.
//
// Routes and not PocketBase's own, because what may be reported is what the reporter can see
// in another collection, and because the list is put together from three.
//
// What they do is in lib/reports.js: each handler runs in a context of its own.

routerAdd("POST", "/api/reports", (e) => {
  const { report, tell } = require(`${__hooks}/lib/reports.js`);
  const row = report(e.app, e.auth, e.requestInfo().body);
  // After the report is kept, so that a mail that can't be sent loses nothing.
  if (row) tell(e.app, row);
  return e.json(200, { reported: true });
}, $apis.requireAuth("users"), $apis.bodyLimit(5000));

routerAdd("GET", "/api/reports", (e) => {
  const { list, adminOnly } = require(`${__hooks}/lib/reports.js`);
  adminOnly(e.auth);
  return e.json(200, list(e.app));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/reports/{act}", (e) => {
  const { act, adminOnly } = require(`${__hooks}/lib/reports.js`);
  adminOnly(e.auth);
  act(e.app, e.request.pathValue("act"), e.requestInfo().body);
  return e.json(200, { done: true });
}, $apis.requireAuth("users"), $apis.bodyLimit(1000));
