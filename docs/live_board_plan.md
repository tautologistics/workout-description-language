# The board on the phone follows the watch: plan

*Written 2026-12-30 at `013ff1a`. Chris, the same day: "one can have both the watch, but also have the phone showing the same thing", and "What I'm more interested in, though, is reducing that latency", without "very frequent polling, which is not necessarily ideal if we're talking about a widely used application". Then: "Plan it before Strava". Nothing here is built. Queue: LB1 in [context/tasks/current.md](context/tasks/current.md).*

**It can be done, and the page can listen without polling.** Our own part takes milliseconds. The slow part is Garmin's: from the watch over Bluetooth, through Garmin Connect on the phone. One developer measured 1.5 to 2 seconds there and back on a Fenix 7 Pro with Android. So measure that on Chris's watch first, and build after.

## The pick

1. **The watch sends each press at once,** in one small request that holds all presses so far.
2. **The server writes it to one row per person,** and PocketBase sends the change to the board, which holds one connection open. This is what Chris described, with server-sent events in place of a WebSocket.
3. **The phone works out by itself what a clock decides.** The end of a rest, a hold, an EMOM minute or an AMRAP needs no message, so it shows no delay. Only presses do.
4. **The watch is in control.** The phone shows, and saves nothing.

## Stages

| | What | Needs from Chris |
|---|---|---|
| **1. Measure** | A tiny test app for the watch, beside the WEX app. Below. | A yes to write it. Then build it on the Mac from a branch, copy it over, and about ten minutes. No merge, no database step. |
| **2. The server** | One collection, one route for the watch, one for the board, and a sign of life for open connections. | A yes to merge, and one to the database step. |
| **3. The board and the watch** | **Follow my watch** on the board. The watch app sends. | A yes to merge, a new build on the watch, and one workout with both. |
| **4. Later, only if wanted** | A link for others, taking over on the phone, a phone app. | |

**After stage 1:**

| Press to phone | Then |
|---|---|
| About a second or less | Go on. |
| Two or three seconds | Go on if Chris still wants it. The times are right, and the movement changes late. |
| Quick only with Garmin Connect on the screen | The phone can't show both. It would suit a tablet or laptop beside it, or wait for a phone app. |
| Longer, or it often fails | Stop, and think again. |

Stage 3 changes `board.js` and `Board.mc`, so it comes after the open work on the two screens.

## Stage 1: the test

**The host was checked on 2026-12-30, and live updates get through.** On the live site the first message showed while the connection was still open, so DreamHost's proxy doesn't hold it back.

**But a connection with nothing said on it was cut after about 45 seconds,** three times out of three. PocketBase itself would wait 5 minutes. The test browser held another silent request for 50 seconds, so the proxy is the likely one, not proven. A movement often lasts longer than that, so the server has to say something every 20 seconds or so (stage 2).

**What is left is the watch.** The test app has its own ID, so the WEX app and its connection stay as they are. It asks `/api/health`, a public address that PocketBase has already, 10 times with 15 seconds between, because a phone that has gone quiet may need waking. It shows the middle and the longest time, and how many failed.

1. Phone unlocked, the WEX board on the screen. *This is how it would be used.*
2. The same, with Garmin Connect on the screen.
3. Phone locked.

Each takes two and a half minutes, and a photo of the watch is the report. The time is there and back. A press takes about half of it to reach the server, and then a fraction of a second to the board. That last part is timed in stage 3, with the board and the server.

While it runs, `https://wex.androidempathy.com/api/realtime` open in the phone's browser tells whether the 45 seconds hold there: the page stops loading when it is cut.

## What was compared

### Getting it to the page

Measured with PocketBase 0.40.1 on one computer, without a network. The middle of 200 presses, from sending to arriving, with others connected and each following a row of their own:

| | 0 others | 1,000 | 4,000 |
|---|---|---|---|
| **The row's own subscription (the pick)** | 2.0 ms | 2.5 ms | 4.1 ms |
| A message from a hook, nothing written | 1.3 ms | 3.9 ms | 13.1 ms |

- **Leaving out the database gains nothing,** and gets slower as more people listen, because a hook looks through every connection in JavaScript.
- **The board follows its own row by ID,** and not the whole collection. With 1,000 others on the whole collection it took 12 ms, because each press was checked against every one of them. The row's ID is made from the person's, so the board knows it before there is a row.
- **The row brings its own access rule.** Tried: a second account subscribed and got nothing. A hook's message has no rule, and would need one written.
- **It is there for a phone that joins late,** and after a restart of the server.
- *A WebSocket* would save nothing: the slow part is before it, the board only listens, and PocketBase has none.
- *Polling:* no.

### Getting it off the watch

| | Reported | |
|---|---|---|
| **A web request (the pick)** | 1.5 to 3 s there and back on a Forerunner 935, over 7 years ago, and "superfast" with Garmin Connect in front | The app does it already |
| A message to a phone app of ours | 1.5 to 2 s there and back, Fenix 7 Pro, Android 16, 2026 | Goes through Garmin Connect too |
| A Bluetooth link of our own to that app | The same developer's didn't connect until Garmin Connect was stopped | Not to be built on |

These are two developers' forum posts, and not Garmin's figures.

### Corrections to what the chat said first

- *"The server can pass a press to the board first and save it after"* to be quicker. True, and it saves nothing.
- *"A real phone app could hear the watch directly over Bluetooth, with no server in between."* Without a server, yes. Directly, only in theory. It may be no faster, and it is an app to write for each kind of phone.

## How it works

### A press

- **What is sent:** a workout ID that the watch makes up when the countdown starts, a number that goes up with every change, the presses, and the clocks: whether they run, the workout's time, how long it was paused, and the time on this step. The presses are in the form `readRun` in `apps/display/watch.js` reads now, about 40 bytes for Fran and 360 for 60 presses.
- **Why the time on this step:** going Back to a rest that ran out starts it again, and no press says so (`arrived` in `Walk.mc`). Without it the phone would skip the rest.
- **The workout's text goes first,** when the ten-second countdown starts, so it should arrive before the first movement. It goes again until the server has answered. The board asks only for the fields it needs, so the text isn't in every message.
- **What is worth sending:** the countdown and calling it off, the start, Next, Back, pause, resume, the end of a part, the end, and Discard. Not what a clock did.
- **One request on its way at a time.** A press meanwhile waits, and the next request holds it too. If no answer comes for a long time, a second one goes. How long depends on stage 1, since a second one too soon slows the first. Garmin gives no number for how many may wait. A forum answer says three, and that a single one is safer.
- **Nothing on the watch waits for it.** The run is kept and saved as it is today.

### When something goes wrong

| | |
|---|---|
| A press is lost | The next one holds it. If the text was lost, the server says so in its answer, and the watch sends it again. |
| Two arrive in the wrong order | Within one workout the higher number wins, on the server and on the board. PocketBase doesn't promise the order. |
| A new workout starts, or a second watch | Its ID is another one, and the one that began last takes the row. |
| No signal | The watch carries on and tries again at the next press, or after 15 seconds while something is unsent. The phone's clock runs on, and the movement stays. |
| The phone can't tell a long movement from a lost signal | It shows when the last press came. A regular sign of life from the watch would tell, and costs battery, so not at first. |
| The connection is cut, or is 30 minutes old, PocketBase's limit | The board opens a new one and reads the row. |
| The phone's screen was off, or the page was opened midway | The same. The board keeps the screen on while a workout runs, as today. It has to do so while it waits for the watch too, for 15 minutes at most. |
| The watch app is closed, or its battery is empty | The row counts for 4 hours at most. **Stop following** is always there. |

### Clocks

- **The two devices' clocks are never compared.** The watch sends the workout's own time and the time on this step, and the phone counts on from there.
- **The trip is added.** With each press the watch says how long the request before it took there and back. The quickest one sets the phone's clock, with half of its time added, and a slower one doesn't move it. That holds over a pause, because the watch says how long it was. So the phone should be within a few tenths of a second.
- **Joining midway:** the server says how old the row is.
- **Pause** stops the phone's clock at the watch's time. **Back** is a shorter list of presses. **Stop here** shows the end. **Discard** clears the board.
- **At the end** the phone shows the result. Saving stays on the watch, so there is one session and not two.

### Who may listen

- **At first only the owner,** signed in to the same account as the watch. No channel ID and nothing to type. A tablet, a laptop or a TV signed in the same way can follow too.
- **Only the watch's route writes the row.** The watch's token gets this one more thing to do (DEC-075).
- **A link for others** would need a random key of its own that only reads, ends with the workout, and can be taken back. It shows what somebody is doing right now, so it is off until asked for.

### The watch

- **Battery:** one message for each press, 6 in Fran and 60 in twenty rounds of three movements. A switch on the watch turns it off. No figure for the cost was found: compare one workout with and without.
- **Memory:** a few hundred bytes. The Fenix 7 gives an app 768 KB.

### Many users

- **Only boards that follow a watch hold a connection.** Everybody else costs nothing.
- **Memory:** about 50 MB for 1,000 connections in the test above. The server has 1 GB for everything.
- **DreamHost's proxy is the likely limit.** Its help page says Apache. How many connections it allows isn't known, and it isn't ours to set. Find out before this is offered widely. A server of our own in front would be the way out.
- **The sign of life** is one job for everybody. PocketBase's scheduler runs once a minute, so the job sends, waits 20 seconds, and sends again, twice. Tried on one computer: a message every 20 seconds.

### Taps on the phone

WEX can't reach the watch by itself. The watch would learn of a tap in the answer to its next press, or by asking all the time. So a tap on a following board does nothing but say that the watch has the buttons. A phone app could send to the watch, through Garmin Connect. **Take over here**, for a watch that died, is possible without one.

## The same link for later work

Not built for now, and nothing here stands in the way.

- **GC1, a gym that starts everyone at once:** the same connection, with a row for the event that says "starts at this moment". The delay then doesn't matter, as long as the message arrives before the start. The board's countdown already ends at a moment (DEC-062). It also needs each phone's clock set against the server's, and rules for who may listen.
- **GP1, a ghost:** a session done before needs no link. Racing somebody live would be their row, with their yes.

## What Chris decides

1. Whether to write the test app (stage 1).
2. After the numbers: whether to go on.

## Sources

Read 2026-12-30.

- Forum: [Fenix 7 Pro and Android, messages and a Bluetooth link](https://forums.garmin.com/developer/connect-iq/f/discussion/447091/supported-low-latency-companion-transport-alongside-garmin-connect-fenix-7-pro-android), [Forerunner 935](https://forums.garmin.com/developer/connect-iq/f/discussion/8071/communications-bottleneck), [three requests at most](https://forums.garmin.com/developer/connect-iq/f/discussion/256545/communications-makewebrequest-gets-ble_queue_full-on-garmin-fenix-5x-plus)
- Garmin: [Communications](https://developer.garmin.com/connect-iq/api-docs/Toybox/Communications.html)
- PocketBase: [realtime](https://pocketbase.io/docs/api-realtime/), and `apis/realtime.go` of 0.40.1 for its time limits
- DreamHost: [Proxy Server](https://help.dreamhost.com/hc/en-us/articles/217955787-Proxy-Server)
