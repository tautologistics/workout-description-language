/// <reference path="../pb_data/types.d.ts" />

// Browsers check for a new version of every page and file they hold (DEC-054).
//
// PocketBase sends the static site with a date and no Cache-Control, so a browser
// may go on using its copy for a tenth of the file's age without asking. After a
// publish that mixed new modules with old ones, and one missing export stops the
// whole page. `no-cache` keeps the copy and has the browser ask first: an unchanged
// file costs a 304 with no body.
//
// Set before the file is served, so it is also on the 304, on the redirect from
// `/apps/display` to `/apps/display/` (a 301 is otherwise kept for good), and on the
// front page PocketBase answers with where a file is missing. The API and the admin
// pages set their own headers and are left alone.
//
// Deployed by `make deploy:db`, like wdl_guards.pb.js.

routerUse((e) => {
  if (!/^\/(api|_)(\/|$)/.test(e.request.url.path)) {
    e.response.header().set("Cache-Control", "no-cache");
  }
  return e.next();
});
