# Garmin watch app: feasibility and build plan

*Written 2026-12-29 at `30f1541`. Chris chose the same day: "Let's go straight to our own proof of concept app. I want all of this as an integrated set of tools that are part of WEX." So stage 0 is written, in [../watch/garmin/](../watch/garmin/README.md), and the existing apps are off the table. The later stages are proposals. Serves the third goal in [context/goals.md](context/goals.md), guiding a person through a workout and logging it.*

**It can be done on a Fenix, and every part Chris named works on paper.** Garmin's documentation rules nothing out. WEX prepares the workout, the watch walks through it and records button presses, and WEX turns the presses into a session with the code the board already uses.

Two things make it awkward:

1. **Only Chris can build and install it.** Compiling needs Garmin's SDK, whose licence is Chris's to accept, and its device files, which need a Garmin sign-in. A cloud session can write the code. Whether the button, the buzz and the screen feel right can only be judged on the wrist.
2. **Two existing apps come close.** Eat Train Feel already does nearly all of it, free. What it lacks is WDL workouts and WEX sessions. *Those are the point, so it is no substitute (Chris).*

## Verdict, part by part

*Doc* is Garmin's documentation. *Forum* is developers' reports, unconfirmed by Garmin unless it says so. *Measured* is this repo, on the 233 files in `examples/workouts` and `examples/corpus`.

| Part | Verdict | Basis |
|---|---|---|
| Install without a store listing | Yes, two ways. Copy the file over USB, or upload it as a *beta app*, which only the uploader's account can see. | Doc for beta apps. USB copy to `GARMIN/APPS` is Forum, and works on a Fenix 8. A Mac needs a file-transfer app for it. |
| Upper right button is Next | Yes. It reaches an app as `KEY_ENTER`. | Doc: Fenix 7 and 8 47mm list the buttons enter, up, menu, down, esc. |
| Show the next movement | Yes | Ordinary drawing. |
| Same times as the board | Yes, by reusing its code | Measured: presses and the workout's text went through `timesOf` and `formatResult` without a page, and gave a valid `.wdlr` for Fran and Cindy. |
| Weights | Not on the watch at first. Add them on WEX afterwards. | A choice, not a limit. |
| Send it back to WEX | Yes, through the phone. Garmin Connect relays the request. | Doc |
| No phone or signal | Works. The workout and the run stay on the watch and are sent later. | Doc: app storage takes values up to 32 KB each. |
| Heart rate, laps, a Garmin activity | Yes, a lap for each movement | Doc |
| Garmin's own strength sets (exercise, reps, weight) | **No.** Apps can't write them, so it is saved as Cardio. | Doc: the recording API has laps and custom fields, no sets. Forum and a published review of Everpace agree. |
| Memory | No problem: 768 KB for an app on a Fenix 7 and an 8 47mm | Doc |
| Size of a download | No problem. The largest prepared workout is 15.1 KB written plainly (measured again 2026-12-29), and the server takes 32 KB. | Measured. Garmin publishes no limit; developers report 32 to 44 KB on a Fenix 7 Pro and Epix Pro. |

**Not checked:** the memory and button pages of the Fenix 5, 6, E and 9, and Chris's model, which isn't known yet. The Venu and vívoactive lines have fewer buttons, so Next would need a tap or another button there.

## The choices that shape it

### WEX prepares the workout; the watch never reads WDL

A parser on the watch would be a second implementation of the grammar, in another language, plus the movement registry. `run()` already lays a workout out as ordered cues, so the site sends that list.

| | Raw WDL | Prepared list |
|---|---|---|
| Code on the watch | Parser, compiler, registry | A list walker |
| A syntax change | Needs a new watch app | Needs nothing on the watch |
| Size | Median 0.1 KB | Median 0.3 KB packed |

The browser prepares it, when **Send to watch** is pressed. The server has no parser today and doesn't need one.

### The watch sends presses, not times

It sends what `trail()` in `apps/display/session.js` holds: which cue, which pass, at what moment, and whether a press or the clock did it. A timed movement that waits for its press (DEC-063, pull request 35) has a second mark, `go`, where its clock started, and its first mark keeps what it waited for (`starts`). `timesOf` needs both to write the time before the hold as a rest. The rules for what counts as a time (joining presses that came too close, a rest inside an EMOM) stay in one place, and DEC-050 stands: one record, written by one piece of code.

The cursor is the one thing written twice: when a timed step ends, when a section loops, when a waiting hold starts, when a cap stops everything. *Built another way:* the core suite runs the watch's own file against the rules in `session.js` (DEC-068). Whether a timed movement waits is worked out on WEX by `startsBy()` and sent with the prepared list, for each way of reaching it, so the watch only looks it up.

### Connect with a tap on the phone, not with Google

*Changed 2026-12-29, [DEC-075](context/topics/settled-decisions.md#dec-075-a-watch-is-connected-to-an-account-by-a-tap-on-the-phone-and-has-a-token-of-its-own). The first plan had a six-digit code to type.*

Garmin's sign-in opens a web view on the phone, and Google refuses to run in one (Forum: Garmin's bug report is closed with no fix described). So:

1. The watch opens WEX on the phone, as it does with a finished session, and shows a number.
2. WEX, already signed in, shows the same number and **Connect**.
3. The watch has a token of its own from then on.

The token can fetch the workouts its person sent (every watch of theirs gets the same ones) and add runs, and nothing else. It is stored hashed, and it can be revoked. A code lasts ten minutes and works once.

### Buttons

| Button | During a workout |
|---|---|
| Upper right | Next. Before the start, Start. During the countdown, skip it. On a timed movement that waits, start its clock. Paused, resume. |
| Lower right | Back, which undoes a press. It never leaves the app mid-workout. With nothing to undo, the same list as lower left, and the clock goes on. |
| Lower left | Pause, and at once a list: Resume, End this part, Stop here, Discard, which asks once more. During the countdown, back to the workouts. *Since 2026-12-30. The first press only paused, and Chris found "no way to bail out of a workout".* |
| Middle left | The movement, or the clocks with the time of day. Held: the menu, with End this part as well. |
| Touch | Ignored, so sweat and sleeves can't press Next |

- **This is the reverse of Garmin's own workouts,** where the lower right button moves on and the upper right one pauses. It is what Chris asked for, and it matches the board.
- Read the button in `onKey`, not `onSelect`, because a tap on the screen also arrives as `onSelect` (Doc). An app can't switch touch off (Forum, a Garmin employee).

### The screen

```
          <3 142
           1:39        v
           total
      ==== ====   ====      rounds
      ======= -------       movements of this one
     15 Thrusters @ 95lb
     next: 15 Pull-Ups
 ||   round 2  movement
        0:24    0:24
```

The big number is the total, or in green what is left where a clock runs down: an AMRAP, a hold, a rest, the minute of an EMOM. The small ones are the round and the movement, or the total where the big one says that already (in an AMRAP, what is left of it). *Chris, 2026-12-30, after a first drawing that had the movement's time big: "if it's rounds for time, I think the main focus is still how much time you've spent. Should be the big number. And for AMRAP, it's the time remaining", "that times at the bottom should be the current round and current movement", and at the top "a little heart symbol and the heart rate".* The bars are Chris's too, "a double set of bars", from the board on a phone; what they do with more than 20, and with rounds inside rounds, is ours. The big number was larger in the first drawings, and Chris had it made smaller, "to give a little bit more space between the heart rate and the label below it".

The two bars at the left are the sign for a pause, beside its button. At the upper right one is a green check mark, asked for by Chris the same day ("to show that that's the thing that checks off the movement or the next step"), and a play sign where the press starts a hold, the workout or the clock.

Labels run to 50 characters at most, and in 95% of files to 34 or fewer, so two lines hold nearly all of them. It buzzes when a timed step or a rest ends, because nobody watches the screen then.

### A Garmin activity, and Strava

- Saved as Cardio, which Strava shows as "Workout". HIIT, for a few hours on 2026-12-30, seems to have made the watch say "workout complete" at the start. Which field shows where is in [the README](../watch/garmin/README.md). Only one recording can run on the watch at a time, so this takes the place of starting Garmin's own activity.
- If Garmin Connect is linked to Strava, it is uploaded there like any other activity. Only the user's own link controls that, not the app. Strava takes the kind, the time, the heart rate and the laps, and neither the name nor an app's own fields.
- A `.wdlr` has no place for heart rate, so it stays in the Garmin activity.
- **Known bug, acknowledged by Garmin:** Fenix 8 firmware has applied auto-pause to app recordings, in one disc golf app's reports. WEX times come from the app's own clock and wouldn't be affected. The Garmin activity could come out short.

## What exists already

| | Next on each movement | Workouts from | Results go to | Price |
|---|---|---|---|---|
| **Eat Train Feel** | Yes, lower right button | Its own web app | Its own log, and Garmin as Cardio with a lap for each exercise | Free, by invitation |
| **Everpace** | Each set. In an AMRAP, each round. | Text pasted into its phone app | Its own phone app, and Garmin | Free, with a paid tier |
| **MyWodScore, HIIT & WOD Timer, others** | No, rounds only | Presets and custom timers | Garmin | Mixed |

From their store pages, forum posts and one review. None was tried, and none of those pages describes an export that WEX could read.

*Trying one of them first was the suggestion here. Chris declined it for an app that is part of WEX.*

### The export route WEX has now

`exportGarminConnect()` turns a workout into Garmin's own format, which runs in the watch's built-in workout screen. It is a partial answer, and not a cheap one.

- **It loses the formats that matter here.** Of 233 files, 134 export with no warning. 33 have an AMRAP that becomes one open step. Weights survive only on strength workouts.
- **Delivery takes an application.** Garmin's official way in, the Training API, needs an approved developer application, with a public website and a privacy policy. Individual developers may apply. Garmin's personal key needs no approval but is read-only. The other ways are an unofficial library that signs in with the Garmin password, or a FIT file copied by USB.
- **Nothing comes back to WEX,** and Next is the lower right button.

It stays useful for plain intervals and straight sets.

## Stages

Each stage is one pull request or two, and each ends in something Chris can use or refuse.

### 0. Proof of concept

*Written 2026-12-29, compiled and run once on a Fenix 7 Solar the same day.* Fran, Cindy, Barbara and Tabata built in, by `make watch:plans`, which takes any `.wdl` file.

- `watch/garmin/`. Not under `apps/`, because `deploy-web.mjs` publishes that folder. The signing key never enters the repo. It is public.
- **It hands the session to WEX already,** which this plan had left for stage 1. The watch asks the phone to open the board with the presses in the address (`openWebPage`, Doc), and the board shows the session with its Save button. No pairing, no migration and no new route: the person signed in on the phone is the one who saves. The price is a tap on the phone, and that the phone is near.
- Steps to install it, and what to look for: [../watch/garmin/README.md](../watch/garmin/README.md).

| Question it answers | How |
|---|---|
| Does the upper right button always register, sweaty and with touch on? | One real Fran |
| On an AMOLED model, does the screen dim, and does the first press then wake it or count? | Same |
| Is the text readable at arm's length mid-set? | Same |
| Is one buzz enough to notice? | A rest in a timed workout |
| Does Garmin Connect show a lap for each movement? What does Strava do with it? | After syncing |

**Done when** Chris has done one workout with it and says whether to go on.

### 1. The server

*Written 2026-12-29:* the three collections and the watch's routes (DEC-075). Applied on the live site on 2026-12-30, before the next stage was merged.

### 2. Connected

*Written 2026-12-29. On 2026-12-30 Chris's watch was connected and got a workout sent to it.*

- **Connect:** the page the watch opens, and the connected watches in the settings, each with Disconnect.
- **Send to watch** on the board, with its division and the weights put down there, and on a workout's page in browse, as written. Shown to whoever is signed in.
- **The watch** fetches what was sent when the app opens and while its list is on the screen, and keeps it, so a gym with no signal is fine. A finished run is written to storage first and sent then, or the next time the app is open with the phone near.
- **What always stays:** up to 20 workouts that were sent, marked in the settings or right after sending (DEC-077).
- **WEX** makes sessions of the runs that wait when the sessions page opens, public or private as new sessions are in the settings. Where the account has the session already, that one stays.
- If a run's text no longer lays out as it did when it was sent, it is kept and said, rather than put times on the wrong movements.
- **The Garmin activity** is named after the workout, and each lap has its movement, reps and weight as fields of the app's own. Garmin shows those only for an app that came from its store, a private *beta app* included (Doc, Forum). By two forum posts the phone app shows words in a lap; by one of them the website then shows [no laps at all](https://forums.garmin.com/apps-software/mobile-apps-web/f/garmin-connect-web/432521/garmin-connect-web-bug-custom-fit-field-on-a-lap-results-in-no-laps-data). Untested here.
- *Not needed any more:* the public app does both since 2026-12-31 (DEC-078). Uploading the beta app is Chris's to do. After it, updates come through Garmin Connect without a cable.

**Done when** a workout sent from the board is done on the watch with the phone out of reach, and its session shows on WEX once the phone is back.

### 3. Later, only if wanted

- A public store listing. *Done: in the store since 2026-12-31 (DEC-078).* It needs Garmin's review, a privacy policy and somewhere to ask for help. **It is the only easy way for Breakfast Club to use the app,** since a beta app installs on Chris's account alone.
- Changing weights on the watch, browsing the library from it, Wi-Fi sync, watches without five buttons.
- Heart rate for each movement in the WEX session. It needs a field in the `.wdlr`, which is a new version of the language.

## What the first version leaves out

Reading WDL on the watch. Editing. Weights and the reps of an unfinished round (both typed on WEX). Muscle map. Groups. Heart rate in the WEX record. Apple and Wear OS watches: the prepared list and the routes would serve them, but the app would be written again.

## Tools

- **Language:** Monkey C, Garmin's own. It runs nowhere else.
- **SDK:** 9.3.1, for Windows, Mac and Linux, with a VS Code extension.
- **Cost:** the only fee found is for selling apps.
- **Simulator covers:** layout on each model, the button logic, unit tests, web requests, a recorded activity file.
- **Only a watch covers:** touch and sweat, the screen dimming, the buzz, the real download limit, sending through a phone, auto-pause, what Connect and Strava show. Developers report that the simulator and the watch disagree on download limits and touch.
- **Cloud sessions** can't reach Garmin's site from their shell, so building there needs the network setting changed and a Garmin sign-in stored as a secret. Building on Chris's computer is simpler. *Since 2026-12-30 GitHub compiles it on every pull request without a sign-in, and `make watch:build` builds it on Chris's computer ([DEC-076](context/topics/settled-decisions.md#dec-076-github-compiles-the-watch-app-without-a-login-and-builds-it-for-the-watch-with-one)).*

## What Chris decides

1. ~~Whether to build the trial, stage 0.~~ Yes, 2026-12-29.
2. ~~Whether WEX's side goes ahead.~~ Yes, 2026-12-29, after the first try on the watch.
3. Much later: private for good, or listed so Breakfast Club can use it.

## Sources

Read 2026-12-29. Some are copies stored in the weeks before.

- Garmin: [Communications](https://developer.garmin.com/connect-iq/api-docs/Toybox/Communications.html), [web requests](https://developer.garmin.com/connect-iq/core-topics/https/), [button behaviors](https://developer.garmin.com/connect-iq/api-docs/Toybox/WatchUi/BehaviorDelegate.html), [activity recording](https://developer.garmin.com/connect-iq/core-topics/activity-recording/), [Session](https://developer.garmin.com/connect-iq/api-docs/Toybox/ActivityRecording/Session.html), [Storage](https://developer.garmin.com/connect-iq/api-docs/Toybox/Application/Storage.html), [Background](https://developer.garmin.com/connect-iq/api-docs/Toybox/Background.html), [Authentication](https://developer.garmin.com/connect-iq/api-docs/Toybox/Authentication.html), [beta apps](https://developer.garmin.com/connect-iq/core-topics/beta-apps/), [review guidelines](https://developer.garmin.com/connect-iq/app-review-guidelines/), [SDK agreement](https://developer.garmin.com/downloads/connect-iq/sdks/agreement.html), [Fenix 7](https://developer.garmin.com/connect-iq/device-reference/fenix7/), [Fenix 8 47mm](https://developer.garmin.com/connect-iq/device-reference/fenix847mm/), [developer program tiers](https://developer.garmin.com/gc-developer-program/overview)
- Forum: [download size](https://forums.garmin.com/developer/connect-iq/f/discussion/414966/understanding--402-response-limit-for-makewebrequest), [Fenix 8 USB install](https://forums.garmin.com/developer/connect-iq/f/discussion/431942/fenix-8-developer-mode), [touch](https://forums.garmin.com/developer/connect-iq/f/discussion/284079/disable-touch-programmatically/1373632), [Google sign-in](https://forums.garmin.com/developer/connect-iq/i/bug-reports/disallowed_useragent-on-oauth-flow-for-google-services), [strength sets](https://forums.garmin.com/developer/connect-iq/f/discussion/441539/has-anyone-been-able-to-map-strength-exercises-to-garmin-connect/2052054), [auto-pause bug](https://forums.garmin.com/developer/connect-iq/i/bug-reports/firmware-applies-auto-pause-to-a-ciq-activityrecording-session-fenix-8-sw-22-41-forerunner-570-sw-17-33), [Strava](https://forums.garmin.com/developer/connect-iq/f/discussion/209048/strava-compatibility)
- Other apps: [Eat Train Feel](https://forums.garmin.com/developer/connect-iq/f/showcase/445382/app-eat-train-feel-amrap-and-rounds-workouts-on-your-watch-a-lap-for-every-exercise-free), [Everpace review](https://the5krunner.com/2026/12/05/everpace-garmin-gym-workout-set-by-set/), [personal key](https://the5krunner.com/2026/10/22/garmin-personal-api/)
