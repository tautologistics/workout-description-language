# WEX on a Garmin watch

A proof of concept: the board, stripped down to one screen, with the upper right button for Next.
Connect it to your WEX account once. Then workouts go to it from the board, with your weights, and what
you do on it goes to your sessions by itself.

**Hardly tried.** On a Fenix 7 Solar, a short test's session opened on WEX (2026-12-29), and the watch was
connected to an account and got a workout that was sent to it (2026-12-30). A workout of a
minute was saved to the sessions the same day. No full one has been done with it yet, and nobody has looked at the
pause button or what the laps say.
On 2027-01-02 *Skip round* showed there, with the app from the store.
No other watch has been tried on a wrist. GitHub tries the 74 models of the listing in Garmin's simulator ([which, and which not](store/README.md)).

## Get it from Garmin

[WEX in Garmin's store](https://apps.garmin.com/apps/dfa38503-06b5-4a5f-a8a2-185a27a8adc3), for the watches that its page lists.
It is there for everybody since 2026-12-31. An app that was copied to the watch by hand is another one, and never updates: delete
`WEX.prg` from `GARMIN/APPS`, and connect the new one. **Something new isn't on the watch?** Take WEX off it, in the Connect IQ Store app or as above,
and install it from the store. What was sent to the watch comes back once it is connected.

## Build it yourself

Once, on a computer. The licence and the sign-in are yours to accept.

1. Install Garmin's [SDK Manager](https://developer.garmin.com/connect-iq/sdk/). In it, sign in, get the newest SDK, and get the device files for your watch.
2. Install VS Code, Java 11 or later, and Garmin's *Monkey C* extension.
3. In VS Code, run **Monkey C: Generate a Developer Key**. Save the key outside this repository, which is public.

Then, each time:

1. Open the folder `watch/garmin` in VS Code. It has to be that folder and not the repository.
2. To try it on the screen first, run **Run Without Debugging** and pick your model.
3. Plug the watch in. Run **Monkey C: Build for Device**, pick your model, and choose a folder.
4. Copy the `.prg` file to `GARMIN/APPS` on the watch. A Mac needs a file-transfer app for that.
5. Unplug it. WEX is in the list behind the upper right button.

If your model isn't offered, add a line for it in `manifest.xml`.

**On a Mac,** Finder doesn't show the watch. Quit Garmin Express, then copy with
[OpenMTP](https://openmtp.ganeshrvel.com).

**Without VS Code,** once there is a key and the device files are here:

```bash
make watch:build                # for the fēnix 7, or DEVICE=fr965 for another
```

It makes `watch/garmin/bin/WEX.prg`, with the SDK that is current in SDK Manager. It looks for the key in
`wex-key/developer_key.der`, in SDK Manager's own folder (on a Mac, `~/Library/Application
Support/Garmin/ConnectIQ`). For one kept elsewhere, put `WDL_WATCH_KEY=` and its whole path in `.env`.

## On GitHub

[The workflow](../../.github/workflows/watch.yaml) runs when the app changes.

- **Every pull request:** does it compile? That needs no login and no secret. It compiles for no watch in
  particular, so a fault that only one model has gets through until the merge.
- **After a merge:** the file for the fēnix 7, signed with your key, under **Artifacts** on the run's page for
  30 days. Anybody signed in to GitHub can download it. It needs the setup below, and until then the run says so.
  Beside it is **for-garmins-store**, what [the public listing](store/README.md) takes.
- **After a merge, too: every model.** The app is compiled for each, and draws its screens in Garmin's simulator. Six machines share them, and a table
  for each on the run's page says which models pass, and how much memory a large workout takes. The run is
  red when one that the store lists doesn't pass. What it can't show is a real watch: the buttons, the buzz, the phone, and how
  a screen dims.
- **When all of that is green, and the store's version is a new one:** the run waits for you to approve it, and then makes
  [a release with the app and the texts to paste](store/README.md#an-update). That has a small setup of its own.

**Setup, once,** on the computer with the key, with GitHub's [`gh`](https://cli.github.com) signed in:

```bash
make watch:secrets
```

It stores the key where only a build of `main` can use it, and prints none of it. Then it asks for a Garmin
account, because Garmin gives the files of a model to nobody who isn't signed in. Make one for this only,
with no watch and no two-step verification, or press Enter to leave that for later.

**Without `gh`:** on GitHub, Settings → Environments → New environment, named `watch`. Under *Deployment
branches and tags* choose *Selected branches and tags* and add `main`. **Do that before adding a secret.** Then
add the secret `GARMIN_DEVELOPER_KEY`. On a Mac this copies its value without showing it:

```bash
base64 -i "$HOME/Library/Application Support/Garmin/ConnectIQ/wex-key/developer_key.der" | tr -d '\n' | pbcopy
```

For the account, add the secrets `GARMIN_USERNAME` and `GARMIN_PASSWORD`, and the variable `GARMIN_AGREEMENT`:
what is after `agreement-hash=` in `sdkmanager-config.ini`, in SDK Manager's folder.

## Use it

| Button | Choosing | In a workout | Afterwards |
|---|---|---|---|
| Upper right (START) | Begin, after 10 seconds | Next. Skips the countdown, starts a hold, ends a pause. | Save |
| Lower right (BACK) | Leave the app | Undo the last press. With none to undo, the list below. | Undo the finish |
| Lower left (DOWN) | Another workout | Pause, skip a round, and the way out. | Discard |
| Middle left (UP) | Another workout | The movement, or the clocks. Held, the same list with the clock going. | |

**To stop before the end,** press the lower left button. The clock stops at once, and a list asks what now:

- **Resume** is first, so the upper right button goes on with the workout.
- **Skip round 3** goes on with the round after it, as below.
- **Skip movement** goes on with the next one in the round.
- **End this part** goes on to what follows, in a workout with parts that go round.
- **Stop here** ends it and keeps what is done.
- **Discard** keeps nothing, and asks once more.

BACK closes the list and leaves the workout paused.
In the 10 seconds before the start the same button goes back to the list of workouts.

**To skip a round,** press DOWN twice and then START: pause, *Skip round 3*, go. The workout goes on with the next round and its clock runs
again. BACK takes it back, whole.

- It skips what is left of the round you are in, and what you did of it stays done. During a rest it is the round after it. Where there are no rounds it is
  *Skip movement*, with the movement under it.
- **To skip one movement of a round,** pick the line after it: DOWN three times and then START. The round goes on with the next one. It isn't there where the
  round has only that movement.
- It isn't there in an AMRAP, and where skipping would leave nothing to do.
- A hold or a timed movement after it waits for START, or for its interval. One in the same interval starts at once, as after Next.
- The session on WEX says *skipped*, as one from the board does, and doesn't count the round. So do the screen at the end and the lap in the Garmin activity.
- It works for the workouts that were on the watch before it could do this.

**The signs at the edge** say what a button does now. At the upper right one a green check mark checks off the movement,
and a play sign starts something: the workout, a hold, or the clock after a pause. At the lower left one an orange
pause sign shows while the clock runs.

**The big number** is the total, in white. Where a clock runs down it is what is left of that, in green: an AMRAP, a
hold, a rest or the minute of an EMOM. The words under it say which. The two small ones at the bottom are this round,
with its number, and this movement. Where the big one is one of those already, the total takes its place, or what is
left of an AMRAP. Your heart rate is at the top. The time of day is on the clocks, middle left.

**The bars** are the rounds, and under them the movements of this round: green is done, blue and taller is now, dark is ahead or was
skipped. A round that was partly skipped is half green. In
an AMRAP the upper one is the time left. More than 20 are one bar that fills up, with a blue tip. Of rounds inside rounds they show the
inner one, but an AMRAP's own passes where the rounds are in an AMRAP, and a workout with no rounds has one row for
all of it.

Touch does nothing. A short buzz says a press was taken, and a long one that a clock moved you on.

**Connect it once.** *Connect to WEX* is the first on the list until that is done. Press START. Your phone shows a notice from Garmin Connect. Tap it, sign in to WEX if you have to, check that the number is
the one on the watch, and press **Connect**. The settings page of WEX has a list of your watches, each
with **Disconnect**.

**Send a workout** from WEX, on a phone or a computer, signed in. **Send to watch** is on each workout's page in
Browse, for the workout as it is written. It is on the board too, beside Weights, for one with the division
and the weights you set there. After that you can close the page.

It is at the top of the watch's list when WEX is open there with the phone near, and stays, so a gym with no
signal is fine. The list looks for new ones by itself, every 15 seconds for the first 5 minutes, and buzzes when
one comes. To look at once, press Up on the first workout, then START on *Look for new workouts*. The ten sent
last are kept.

**Always on the watch.** Press **Always keep it there** once a workout is sent, or **Keep** beside it under *Your
watch* in the settings of WEX. Twenty can stay for good, with the weights they were sent with. They come after the
ten sent last, by title, and need no phone once they are there. *Your watch* also takes one off. Sent again with
other weights, a workout takes its old place.

**Afterwards** press START to save. The watch leaves the session with your account, now or the next time
it is open with the phone near, and it is on your sessions page with your weights. Who can see it is what you chose in the settings for new sessions. The reps
of an unfinished round are yours to add there. Once you have changed or deleted a session, the watch doesn't change it back.

**Not connected,** the phone shows a notice instead. Tap it and the board opens with your times. Add the
weights and press **Save to your account**. The last five that your phone was shown stay on the watch and
can be sent again. One that has gone nowhere yet always stays.

**The Garmin activity** is saved as Cardio. A press taken back leaves its lap there, and
the times on WEX don't have it. What it holds, and where that shows:

| | Garmin Connect | Strava |
|---|---|---|
| Kind | Cardio. You can change it to HIIT there afterwards. | Workout. You can change it there too. |
| Name: the workout's, up to 40 letters | On the website and in the app, once *Display Preferences* on the website has *Activity Name* at "Location & Device Activity Name". For activities from then on. | No. Strava gives a name of its own, like "Morning Workout". |
| Time, heart rate, calories, a lap for each movement | Yes | Yes. The laps have no names. |
| Workout, Result, Division, and the workout in one line | Only with the app from Garmin's store | No |
| On each lap: amount, movement, weight, round, and the round's time on its last lap | Only with the app from Garmin's store | No |

Everything is in the activity's file either way, and Garmin's website can export that. What Connect shows is from
Garmin's documentation and its forums, and Strava's part from activities of ours. Only the names and the fields
of an app from the store haven't been seen yet.

## The private beta

Only for trying a version from the store before everybody gets it. Garmin shows an app's own fields only when the app
came from its store, and [the public one](#get-it-from-garmin) does that too. A beta is seen and installed by one
account, the one that uploaded it, and isn't reviewed. It has to be the account your watch is on.

1. `make watch:package` makes `watch/garmin/bin/WEX.iq`, for the models whose files are on this computer.
2. Open the [developer dashboard](https://apps.garmin.com/developer/dashboard), sign in with the account of your watch,
   and accept the developer agreement if it asks.
3. Upload `WEX.iq`, and tick **Beta App** on that first page. It can't be made public later: the public WEX has an
   `id` of its own, in [store/listing.json](store/README.md).
4. Fill in what it asks for, like a title, a description and a version (`0.1`, say), and send it. It can stay at "pending". That does no harm.
5. Open the app's page from the dashboard, and copy its address to the phone. It has to start with
   `https://apps.garmin.com/`, or the phone doesn't open the Connect IQ app. Install it there.
6. If the watch now has WEX twice, or an old one, delete `WEX.prg` from `GARMIN/APPS`. Connect it to WEX again if it asks.

After that a new version is steps 1 and 3, as an update of the same app, with a version number that wasn't used before.
It comes to the watch by itself.

## Other workouts

Four are built in: Fran, Cindy, Barbara and Tabata. To have others built in, give all the ones you want, then build again:

```bash
make watch:plans FILES="examples/workouts/crossfit/helen.wdl my-own.wdl"
```

This replaces the four, in files that are part of this public repository. Don't commit workouts of
your own. `make watch:plans` without a list puts the four back, and the tests fail until then.

## What to look for the first time

- Pressing through a workout to try it leaves no times: WEX keeps none that is faster than 3 reps a
  second, so 21 Thrusters need at least 7 seconds. Wait 10 seconds before each press in Fran or
  Cindy, and 20 in Barbara.
- Does the button always register, sweaty? Does the first press on a dimmed screen count, or only wake it?
- Skip a round with DOWN, DOWN, START. Is the list quick enough with sweaty hands, and does *Skip round 3* fit on its line?
- Can you read it at arm's length? Is the long buzz enough to notice?
- Does a swipe to the right undo a press? On some watches Garmin reports it as the lower right button.
- Does the notice show on the phone, and does it open the right browser?
- Does a session show on WEX with nothing else to press? Does a workout sent while the list is open arrive by itself?
- Does the whole name of a workout with a long title show in Garmin Connect? Garmin advises 15 letters, and WEX sends up to 40.
- What do Garmin Connect and Strava make of the laps? Garmin's website [may show no laps at
  all](https://forums.garmin.com/apps-software/mobile-apps-web/f/garmin-connect-web/432521/garmin-connect-web-bug-custom-fit-field-on-a-lap-results-in-no-laps-data)
  where a lap has words in it. The phone app does show them, by the same report.

## How it is made

| File | What it is |
|---|---|
| `source/Walk.mc` | The cursor, by the rules of the board. No screen, no Garmin calls. |
| `source/Board.mc` | The clock, the buzz, the Garmin activity |
| `source/BoardView.mc`, `source/Buttons.mc` | What it shows, and what is pressed |
| `source/Link.mc` | The way to your account: connecting, what was sent, what was done |
| `source/Runs.mc` | The sessions kept, and the link for a watch that isn't connected |
| `resources/fit/` | The names of what the Garmin activity and its laps say |
| `source/Plans.mc`, `resources/plans/` | The workouts, made by `make watch:plans` |

The watch reads no WDL and works out no times. WEX prepares the list of movements, and WEX turns the
presses into times: both are in `apps/display/watch.js`. Why is in
[DEC-068](../../docs/context/topics/settled-decisions.md#dec-068-the-watch-walks-a-list-wex-prepared-and-hands-back-presses-in-a-link),
and how it is connected in
[DEC-075](../../docs/context/topics/settled-decisions.md#dec-075-a-watch-is-connected-to-an-account-by-a-tap-on-the-phone-and-has-a-token-of-its-own).

**What is checked,** in `packages/core/test/watch.test.ts`: `Walk.mc` itself, run as JavaScript on every
workout in the repository, goes where the rules in `session.js` say and waits where they say. Its
clocks are checked on a few workouts, and what a skip goes past on every one. So are the bars, as `BoardView.mc` draws them. **What is not:** `board.js`, which has the same clocks again. The
two were compared by a script, on 2026-12-29 and with skipped rounds on 2027-01-01, and agreed, so a change there has to be made here by hand. Nor
are the rest of the screen, the buttons, the recording and the link through Garmin Connect. Only a
watch can show those.
