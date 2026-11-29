/// <reference path="../pb_data/types.d.ts" />

// Switches OAuth2 sign-in on for `users`. PocketBase's automigrate wrote this on
// the box when Google sign-in was enabled in the admin UI (deploy/README.md §8);
// committed 2026-11-29 so the repo can rebuild the schema (SEC-1).
//
// Keep the filename: the box has already recorded it as applied. It sorts after
// the repo's 1757… migrations, which is safe because it sets only
// `oauth2.enabled` and no API rule. The Google client id and secret are not
// here; set them in the admin UI on a new instance.

migrate((app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update collection data
  unmarshal({
    "oauth2": {
      "enabled": true
    }
  }, collection)

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update collection data
  unmarshal({
    "oauth2": {
      "enabled": false
    }
  }, collection)

  return app.save(collection)
})
