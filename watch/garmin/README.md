# WEX on a Garmin watch

A proof of concept: the board, stripped down to one screen, with the upper right button for Next.
The finished session opens on WEX, on your phone, ready for weights and Save.

**Tried once.** It compiled for the fēnix 7 (SDK 9.3.1) and ran on a Fenix 7 Solar on 2026-12-29, and its
session opened on WEX. No full workout has been done with it yet. No other watch has been tried.

## Put it on your watch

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
  particular, so a fault that only one model has gets through.
- **After a merge:** the file for the fēnix 7, signed with your key, under **Artifacts** on the run's page for
  30 days. Anybody signed in to GitHub can download it. It needs the setup below, and until then the run says so.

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
| Upper right (START) | Begin, after 10 seconds | Next. Skips the countdown, starts a hold, ends a pause. | Save, and send |
| Lower right (BACK) | Leave the app | Undo the last press | Undo the finish |
| Up, down | Another workout | The movement, or the clocks | |
| Up, held | | Pause, End this part, Stop here, Discard | Discard |

Touch does nothing. A short buzz says a press was taken, and a long one that a clock moved you on.

**Afterwards** the phone shows a notice from Garmin Connect. Tap it and the board opens with your
times. Add the weights and press **Save to your account**. The last five sessions stay on the watch,
at the end of the list, and can be sent again. The same one never becomes two: if it is in your
account already, WEX shows what you saved.

The Garmin activity is saved as Cardio, with a lap for each movement. A press taken back leaves its
lap there. The times on WEX don't have it.

## Other workouts

Four are built in: Fran, Cindy, Barbara and Tabata. For others, give all the ones you want, then build again:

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
- Can you read it at arm's length? Is the long buzz enough to notice?
- Does a swipe to the right undo a press? On some watches Garmin reports it as the lower right button.
- Does the notice show on the phone, and does it open the right browser?
- What do Garmin Connect and Strava make of the laps?

## How it is made

| File | What it is |
|---|---|
| `source/Walk.mc` | The cursor, by the rules of the board. No screen, no Garmin calls. |
| `source/Board.mc` | The clock, the buzz, the Garmin activity |
| `source/BoardView.mc`, `source/Buttons.mc` | What it shows, and what is pressed |
| `source/Runs.mc` | The sessions kept, and the link to WEX |
| `source/Plans.mc`, `resources/plans/` | The workouts, made by `make watch:plans` |

The watch reads no WDL and works out no times. WEX prepares the list of movements, and WEX turns the
presses into times: both are in `apps/display/watch.js`. Why is in
[DEC-068](../../docs/context/topics/settled-decisions.md#dec-068-the-watch-walks-a-list-wex-prepared-and-hands-back-presses-in-a-link).

**What is checked,** in `packages/core/test/watch.test.ts`: `Walk.mc` itself, run as JavaScript on every
workout in the repository, goes where the rules in `session.js` say and waits where they say. Its
clocks are checked on a few workouts. **What is not:** `board.js`, which has the same clocks again. The
two were compared once, by a script, and agreed, so a change there has to be made here by hand. Nor
are the screen, the buttons, the recording and the link through Garmin Connect. Only a
watch can show those.
