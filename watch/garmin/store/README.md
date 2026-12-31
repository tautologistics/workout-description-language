# The listing in Garmin's store

Everything that Garmin's form asks for, so that the app can be in the Connect IQ store for everybody. Garmin's rules
here were read on 2026-12-30: [publishing](https://developer.garmin.com/connect-iq/core-topics/publishing-to-the-store/),
[review](https://developer.garmin.com/connect-iq/app-review-guidelines/),
[agreement](https://developer.garmin.com/downloads/connect-iq/sdks/agreement.html).
The private beta is something else, with an app id of its own: [../README.md](../README.md#the-private-beta).

| File | What it is |
|---|---|
| `listing.md` | Title, description and what's new. `{name}` is `AppName` in `../resources/strings/strings.xml`. |
| `listing.json` | The app's id in the store, the version, and the watches it is for |
| `icon.png`, `wide.png`, `screen-1.png` to `screen-5.png` | The pictures. `scripts/store-pictures.mjs` makes them again, from the app's own drawing code. |

**Never change the `id`** once the app is up: the store would take it for another app. It isn't the one in `manifest.xml`,
because an id that was used for a beta can't be used for a public app.

**The watches** are the eight models of the fēnix 7 family, which Garmin's names for them stretch to the quatix 7, tactix 7 and
Enduro 2 with the same screen. Only the fēnix 7 has run the app. The three sizes were looked at in a drawing, with the sizes
of letters from Garmin's reference: `SIZES=/tmp/sizes node scripts/store-pictures.mjs`. The rest of `manifest.xml` can follow
in an update, once somebody has tried them. AMOLED screens need a look first, because a still picture can burn in there.

## Send it in

All of it is Chris's: the account, the agreement and the upload.

1. **Have the files.** After a merge that changes the app, GitHub makes them: Actions, *Watch app*, the newest run on
   `main`, **for-garmins-store** under Artifacts. On a computer with the SDK and all eight models, `make watch:store` makes
   the same in `watch/garmin/bin/store/`.
2. **Keep the key safe.** The app can only be updated with the key it was signed with, and Garmin has no copy. GitHub's
   can't be read back.
3. Open the [developer dashboard](https://apps.garmin.com/developer/dashboard) and press **Upload an App**.
   Choose the `.iq` file. **Leave Beta App unticked.**
4. Fill in the form from the files. Title, description and what's new are text files.
   - **Version:** the one in `listing.json`.
   - **Category:** Strength Training. Under Health & Fitness, only the subcategory Other would fit.
   - **User data:** yes, it collects some, and the privacy policy says what.
   - **Icon:** `icon.png`. **Hero image:** `wide.png`. **Screens:** `screen-1.png` to `screen-5.png`, in that order.
   - **Privacy policy:** `https://wex.androidempathy.com/apps/privacy/`. Open it first: it has to be there.
   - **Contact:** the same address as on that page.
   - **Payment:** none. The app is free and asks for no tips.
5. Submit it. Garmin says up to three days, and in October 2026 people reported up to two weeks. Version 1.0.0 took less than a day. A refusal comes by
   mail with the reasons. You can install it yourself while it waits.

**To be seen in Europe** a new developer has to register with Garmin too. Signed-in people there then see the support address
and your city, state and country.

## The links in WEX

[The app's page](https://apps.garmin.com/apps/dfa38503-06b5-4a5f-a8a2-185a27a8adc3) is open to everybody since 2026-12-31.
`WATCH_APP` in `apps/shared/watch-app.js` is the address, for *Your watch* in the settings and
for **Send to watch** in browse and on the board, when no watch is connected. The front page has it in its own text.
Both name the watches it is for: `WATCH_APP_FOR` beside the address, and `apps/home/index.html`. Change them with
`listing.json`.

## An update

Raise `version` in `listing.json`, say what is new in `listing.md`, merge, and upload the new `.iq` to the same app.
