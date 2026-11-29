/// <reference path="../pb_data/types.d.ts" />

// `users` signs in through OAuth2 only (follow-up to SEC-1).
//
// Password sign-up never proved the caller controlled the address: anyone could
// create an account under any email, and nothing required it to be verified.
// So password auth goes off, and the create rule now admits only records made
// by the OAuth2 flow (`@request.context`), since turning password auth off does
// not by itself stop an anonymous `POST users/records`. The admin/org guard
// from 1757600000 stays.
//
// `_superusers` is a separate collection and keeps password auth: the admin UI
// and the `make *:load` scripts sign in there. Superusers bypass the create
// rule. Existing `users` rows are not touched.

const GUARD = "@request.body.admin != true && @request.body.org != true";

function apply(app, passwordEnabled, createRule) {
  const users = app.findCollectionByNameOrId("users");
  unmarshal({ passwordAuth: { enabled: passwordEnabled } }, users);
  users.createRule = createRule;
  app.save(users);
}

migrate(
  (app) => apply(app, false, '@request.context = "oauth2" && ' + GUARD),
  (app) => apply(app, true, GUARD),
);
