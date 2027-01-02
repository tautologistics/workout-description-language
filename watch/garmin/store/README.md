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

**The watches** are 74 models with the five buttons that the app needs. Garmin's names for them stretch further, like the
quatix, the tactix and the Enduro 2. `make watch:models` tries each in Garmin's simulator, and after a merge GitHub does. A
model may be in `listing.json` when it compiles there, draws every screen, has the buttons, and has room for a large workout.
**Send a version in only when that run is green.** Only a fēnix 7 has run the app on a wrist.

That run fails on an error, and not on letters that run over the edge. For those it prints the size of each model's letters, in the
lines with `FOR HOME-WATCH`. A script laid all 74 over the round glass on 2026-12-31, on 25 screens each. One small
clock was moved for it. What is left is on the three fēnix 5 Plus models: late in a long round a clock goes 2 dots over the edge, and
the connect screen cuts off the word "number".

| Left out | Why |
|---|---|
| fēnix 6 and 6S that aren't Pro, the first Enduro, Forerunner 55 and 245 | They give an app 128 KB. A usual workout fits, but by what the simulator says, one of 175 movements runs out of memory on the way, and the app closes. |
| Instinct Crossover AMOLED | It passes, but its hands stand over the screen. |
| Instinct in two colors | A small window is cut out of its screen, so it needs a screen of its own. |
| Venu, vívoactive | Two or three buttons. Next, back and pause would need touch, which the app refuses because of sweat. |

**AMOLED screens** go dark after some seconds in an app, unless the wearer has Always On Display on for activities. The app
can't change that, so the listing says it. The screens light under 10 % of the dots, mostly in letters that change.

## Send it in

All of it is Chris's: the account, the agreement and the upload.

1. **Have the files.** After a merge that changes the app, GitHub makes them: Actions, *Watch app*, the newest run on
   `main`, **for-garmins-store** under Artifacts. On a computer with the SDK and all of its models, `make watch:store` makes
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
None of them names a watch: they say that the store's page lists them, so nothing in WEX changes with `listing.json`.

## An update

Raise `version` in `listing.json`, say what is new in `listing.md`, and merge. Each version number works once at Garmin.
**1.2.1 is used and has no release here:** Chris uploaded the 1.2.0 build again under that number on 2027-01-02. Then:

1. GitHub builds the app and tries every model, and then the run waits for you to approve the release. GitHub mails you about that, if your notifications there are on. The run's page, under Actions, *Watch app*,
   shows the version, the texts and the models. Press **Review deployments**, tick *garmin-store*, then **Approve and deploy**. GitHub makes
   [a release](https://github.com/tautologistics/workout-description-language/releases) with the app and the texts to paste.
2. Download `WEX.iq` from the release. On the [developer dashboard](https://apps.garmin.com/developer/dashboard) open WEX and upload it as its next version.
3. Type the version. Right after the upload, paste what's new, and the description over the old one, and submit: other developers say that the
   new version is up from the first page on, before the texts. New pictures aren't in the release: they are in this folder.

**You are asked once for each version.** With **Reject** nothing is made, and the run turns red. The next build of that version asks again.
A new build also takes the place of one that still waits, so the one you approve is the newest. After 30 days without an answer GitHub
gives up. *Run workflow* on the page of *Watch app* builds and asks again.
**The release is public,** like the repository, and its text names the commit that was built. To make one again, delete the release and its tag. Nothing goes to Garmin before you upload it.

### The approval, once

Until this is done, the run says that nobody is set to approve it, and makes no release.

1. On GitHub, in the repository, open Settings, then Environments, and press **New environment**. Name it `garmin-store`.
2. Tick **Required reviewers**, add yourself, and leave *Prevent self-review* unticked, or you can't approve your own merges.
3. Press **Save protection rules**.
4. Under *Deployment branches and tags* choose *Selected branches and tags*, and add `main`.
5. In Actions, open *Watch app* and press **Run workflow**. A build from before the setup doesn't ask.

It takes no secret, and no Garmin login. GitHub doesn't upload, because Garmin's terms are against it:
[DEC-078](../../../docs/context/topics/settled-decisions.md#dec-078-the-app-in-garmins-store-is-a-listing-of-its-own-and-wex-links-to-it-from-one-setting).
