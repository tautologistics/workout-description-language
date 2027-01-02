# Board

The workout as written, with a marker for where you are.

```bash
node scripts/build-web.mjs      # emit the core as browser modules
node scripts/serve.mjs 8081
open http://localhost:8081/          # or go straight to /apps/display/
```

Drop a `.wdl` on it, paste one in, or pick a sample. The URL carries the
workout in its fragment, so a board is a link — paste one over the address bar
of a board already running and it switches.

## What it does and does not do

**It renders the source text, line for line.** Not the parsed structure, not a
generated layout. Rendering the cue list would be easier and would quietly
assert that what you wrote was not good enough to read. If the format only works
once a program has reformatted it, the format has failed.

Everything the runtime knows sits outside the text: a marker in the left gutter,
and a bar above. On the left of the bar is what you are doing, the current cue.
On the right is where you are: the round, the time in it, and the workout's clock. The gutter is a
fixed width so the text never shifts when the marker moves — a line that jogs
sideways as the cursor arrives is unreadable at a glance.

**The stats are one group, and each keeps its place.** `stats.js` decides what they
say and `board.js` puts them on the screen. The workout's clock is always last:
time left for work that runs until a clock stops (an AMRAP, an EMOM, fully timed
intervals), time taken for work done for time, with what is left of a cap under
it. An AMRAP's round has a number and no total. A slot that means nothing is left
out: a buy-in has no round, so it shows the time on the step instead. Every
number keeps room for its widest reading, so nothing moves as it ticks.

**Time in a round runs from the mark the round began on.** Every move of the cursor
leaves a mark at a second of the workout's own clock, so a pause stops it. Back takes
the last mark away, as if the tap had not happened, and Back followed at once by
Next puts it where it was, unless that tap was itself too soon to be real. Back out of a
finish pressed too soon carries on with the clock, for a minute after it.

**Start counts down first**, ten seconds unless another length or Off is chosen beside it
(`countdown.js`; the device remembers). The bar shows the first movement and *Starts in*, and
the workout's clock begins when it is out: no time in the record includes it. Next or `space`
starts at once, and Cancel, Back or Reset goes back to before the start. Resuming has no
countdown, and it makes no sound.

**The screen stays on while the clock runs.** `awake.js` asks the browser for that, from
Start, countdown included, to a pause or the end, and asks again when the page comes back. Where the browser
refuses, as on low battery, the footer says that the screen may go to sleep. If it does, the clock
has gone on when it wakes (`clock.js`).

**A line dims only when nothing still to come points at it.** In `21-15-9` the
pull-up is behind you three times and finished only the last. Dimming it after
the first round would say the workout is nearly over with a third of it left.

**A timed cue counts down and advances itself; everything else waits.** That
distinction is `run`'s, not this app's — the core already decides which cues end
by themselves. *When it starts* is the board's (`startsBy` in `session.js`): after work that ended
with a press, a timed movement shows its whole time and waits for one more, so that getting to the
bar doesn't come off the hang. The first movement, one after a rest, one in a block that is all
clocks and one on a cadence start by themselves. A timed cue that overruns keeps counting, in red, rather than
sitting at zero pretending you finished.

**An AMRAP loops rather than being expanded.** `run` emits one pass and reports
the cue range that comes round again; the board counts the passes. Expanding it
would mean inventing a number of rounds.

**A section loops, not the whole board.** A buy-in, an AMRAP and a buy-out is
one workout with one part that repeats: the run happens once, the middle comes
round until its clock stops it, and the row waits its turn. The board loops the
range `run` names, so the buy-in dims behind you while nothing inside the AMRAP
ever does.

**The section's clock ends the section where you stand.** It is the outer
deadline, so it is checked before the cue's own — the last row of a 20-minute
AMRAP does not get its three minutes because it started at 19:00. A section with
no clock ends when the athlete says so, which is what `End section` is for.
Stepping back into a section does not restart its clock; that is how a mis-tap
is undone, not a way to buy another twenty minutes.

**When it is over, the board writes down what happened.** It held the clock and it
held the cursor, so it is the only thing in this project that can. The Result panel
shows the time of every movement in every round, each round and the whole, takes the
weights, a score and notes, and saves it as JSON or as a `.wdlr`. There is one record
behind all of it (`record-panel.js`): the table, the form, the text and both files are
drawn from the same `Result`, and editing the text edits the record.

It records **only what it observed**. What no clock can see, the reps in the last
partial round, is left to be typed.

**Movement times need Next at the end of each movement.** Three presses at once after
three movements say when the three were over and not how long each took, so they are
recorded as one time, *together*. A second is the least that counts as a time. The rules are in `session.js` and
[results.md](../../spec/results.md), "Times".

**Skipped a round? *Skip round 3* goes on to the next one** (`skip.js`, DEC-086), and Back takes the whole of it back.
It skips what is left of the innermost round (at the start of an outer one, that one), during a rest the round that comes next, and where there are no rounds the
one movement. The record says `, skipped` of each, and nothing counts it. Inside an AMRAP there is nothing to skip. The panel
can mark any round or movement afterwards: the mark is on the presses, so taking it off brings the times back.

**For a press that was forgotten, the panel can estimate** (`estimates.js`, DEC-085), once the clock has
stopped: it shows each movement's times over the rounds and how the shared one likely split, and says what
that goes by. Nothing is changed until it is taken, and then it is `about 0:47` beside the measured time.

**The weights are asked for when a workout is opened**, before Start, if any movement has one
to put down. *Skip for now*, or Start, puts the question away for that session. A reload during
a session doesn't ask, and **Weights** opens the same panel at any time. The workout that the front
page opens (`?try`) goes straight to Start: not asked until it is started over. `try` leaves the address
at once, so a link passed on asks.

**They are offered and not assumed.** Every movement with something to pick up, a box
or a band has a row, before the start behind **Weights** and afterwards in the result.
What the file asks for stands in the empty field, and *Used the weights as written*
takes it. One weight, or one for each round. `packages/core/src/weights.ts` decides who
gets a row: equipment in either registry, a load the registry counts, the movement's own
name, or a weight in the file. A movement with none of those can be given one.

**A session outlives the page.** The board keeps itself on the device as it goes
(`keep.js`). A reload within two hours stands where it stood, with the clock held at the
last second it was seen, and the time away counts as a pause. Reset puts the session
away and offers it back.

**It can go to your account.** The button in the result signs you in first if it has to
(`account.js`), and a save that fails waits on the device. What was saved is on the
[sessions page](../sessions/README.md).

## Changing the text

**Edit this workout** is there for every workout, wherever it came from: in the footer, and on a phone under
the workout before the start and under More after it. The text takes the screen (`edit-text.js`), says which
line can't be read, and Done puts it on the board. A session that has begun is paused, and Done puts it away
like Reset does. Weights that were set before the start go along, for a movement that asks for the same.

The text has its colors while you type, as in the builder (`../shared/colored-text.js`).

It changes the board and nothing that is saved. The link under the text opens it in the builder, where it can
be saved: over the saved workout, if it is one of yours, the link was used before Done and it hasn't changed
since the board got it, and else as a new one.

Back closes the text, or after Done shows the workout as it was, with its session. A session on the board at that
moment is put away in its place, and offered. Changes that weren't used can be gone on with,
and a reload opens the text as it stood (DEC-082).

## The way to the workout

A saved workout has **Workout page ↗** beside its title, in a tab of its own: to see it, edit it or give its link (DEC-095).
The button with the two squares gives the board itself.

## On a phone

A phone has no room for the whole workout at a size you can read from standing, so it is
laid out on its own: `phone.css` for how it looks, `phone.js` for what fills it, and
`glance.js` for the words, and `press.js` for what counts as a press. The query on the stylesheet's link in `index.html` is the one
place that says what a phone is, either way up. Nothing here has a clock or a cursor: every
button calls what the big board's buttons call.

**One thing fills the screen.** Before the start it is the workout, whole, with Start under
it. During, it is one clock, and the movement you are on, as large as its space allows, with the one
after it named below. After, it is the result. **Workout** shows the text as written with the line
marked, and the choice is remembered.

**One clock is large** (`largest` in `glance.js`): the time so far for work done for time, the time
left for an AMRAP. A clock that moves you on before that one takes its place: the countdown before
the start, a hold, a rest, the minute of an EMOM. The others are small, in a row: the round, the time
in it, the time on this movement, and the workout's own clock where it isn't the large one. What is left
of a cap stands over the large one, whichever that is. Where the movement would have too little room, as
on a small phone with large type, the clock and the buttons give up some of theirs (`makeRoom` in `phone.js`).

**Two rows of bars are between them** (`bars`): the rounds on top, the movements of this one below,
white for done and yellow for now.

| Workout | Top row | Bottom row |
|---|---|---|
| Rounds, tiers, sets, an EMOM | a bar for each round | a bar for each movement and rest of this round |
| An AMRAP | one orange bar, the time left on its clock or on the cap. None if neither | the same |
| A round that is one movement, with a rest or without | as above | none |
| No rounds | none | the whole workout |
| Rounds inside rounds | the inner ones | the movements of the inner round |
| In a round, outside the rounds in it | the outer ones | a block with rounds of its own is one bar |
| Before or after the rounds | none | the parts of the workout, a block with rounds as one |
| More than 20 in a row | one bar that fills up | the same |

**Three colors mean something.** Yellow is the step you are on and the button that is waiting
for you. Orange is the time an AMRAP has left. A blue screen is time that is not work: a rest, or the countdown before the start. Where a clock moves the board on, the button is an outline.

**A tap on the steps is Next**, anywhere on the movement, the one after it, the list, or the clocks and bars, and it
starts a timed movement that waits. Only while the board waits for a press: a rest, a clock that is
running down, the countdown and a paused workout need the button, and a tap on a step then puts a
ring around it. To a screen reader and a keyboard the button is the only way, so nothing is
announced as pressable that is only text.

**A rough press counts, on the steps and on the buttons.** During a workout a finger may slide up
to 90px, stay long, or land with a palm beside it. `press.js` judges the touch itself, because the
browser's `click` forgives none of those. It is no press when the list went more than 16px with the
finger, when the finger crossed the screen, or when it rested on the steps for two seconds. A press
that began on one step is not spent on the next, and fingers that are down together are one press.
The steps and the button flash when Next was taken. Start is still a click, since a browser gives
the whole screen only to a press it recognizes.
For the first 0.4 seconds a new screen takes no press, because the second half of a double tap
would land on a weight's plus button.

**Start asks for the whole screen**, which a browser gives only to a press. It may refuse, and
Back leaves it: the board fits either way and the workout goes on. **More** has it too, with Stop
here, the weights, the division and Start over. Start over is there so that no stray press finds it.

**In the result** a weight has less and more beside it, the reps of an AMRAP's last round are
counted with two buttons, and the times are a bar for each round (`rounds-view.js`) that
opens into its movements.

## On a watch

`watch/garmin/` is this board on a Garmin watch, with a button for Next. `watch.js` prepares a workout
for it and reads the session that comes back: the watch has the phone open `/apps/display/?run=…`, and
the board shows that session as if it had been done here, with its times, the weights to give and the
button that saves it (DEC-068). A watch connected to the account gets a workout by **Send to watch**, here with
its weights or from its page in browse (`to-watch.js`, DEC-075).

**A change to when the board moves on is a change to `watch/garmin/source/Walk.mc` too.**
`watch.test.ts` runs that file against `session.js` and `stats.js`. It doesn't see `board.js`, so a
change to the clocks there has to be carried over by hand.

## Where the work actually happens

Nothing here parses or compiles anything. `@wdl/core` does that, and this file
holds the two things the core deliberately does not have: a clock, and a
position in the cue list. Keeping those out means the same run script drives a
screen, a watch and a test.

The core is handed its data rather than fetching it, so the registry arrives by
`fetch` here and by `readFileSync` on Node. The board still runs without it —
validation hints go quiet and it says so in the console.

## Keys

| | |
|---|---|
| `space` | start, or skip the countdown; then advance an athlete-paced cue, start a timed one that waits, or pause one that runs (a rest too; the second half of a double press doesn't) |
| `→` `←` | next, back |
| `e` | end the section you are in, when one repeats |
| `r` | reset |

The result panel opens by itself when a session ends, and by the **Result**
button at any point after it has begun — a workout you stopped halfway still
happened, and `Reset` is right there waiting to erase it.
