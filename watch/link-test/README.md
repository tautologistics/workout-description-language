# How long a press takes to reach the server

Stage 1 of [the live board plan](../../docs/live_board_plan.md). A small app of its own for the fēnix 7, beside the
WEX app. It stays on its branch and isn't merged.

It asks the public `/api/health` 10 times, 15 seconds after each answer, and shows how long each took there and back.
Each request is as large as one with 60 presses. A run takes about three minutes, and the watch buzzes at the end.

`make watch:link-test` builds `watch/link-test/bin/LINKTEST.prg`. Copy it to `GARMIN/APPS` on the watch.

1. **WEX board:** on the phone, a workout running on the board, so that the screen stays on.
2. **Garmin Connect:** open on the phone. Touch the screen now and then so it stays on.
3. **Phone locked.**

UP and DOWN choose, START begins, BACK twice within two seconds stops. The first request leaves after 15 seconds, so
there is time to set the phone.

At the end all ten times stay on the screen, in seconds, until START is pressed. The list then shows the middle and the
longest of each run, and how many were lost. A number in brackets is a request that failed: Garmin's own error,
-9999 for no answer in a minute, or -10000 less the server's status, so -10503 is a 503.
