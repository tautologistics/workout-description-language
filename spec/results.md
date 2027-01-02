# Results

A result record says what one person did on one day. It is a separate artifact
from the workout, referencing one, and nothing in it ever appears in a `.wdl`.

That separation is the design, and it is the same one goals are built on. A
workout file is the **class** — what the session is, the same for everyone who
does it, the thing on the whiteboard. A result is an **instantiation**: one
athlete, one date, the weight that was actually on the bar and what the clock
said at the end. One workout has as many results as it has been done.

The split is not bookkeeping. It is what makes "ramp the squat load week over
week" a question anything can answer: the weight a person lifts is a fact about
an execution, so a series of *executions* is what a `progress` rule has to read.
Reps, distance, calories and seconds are properties of the class and are
analysed from the file; load is not, and never was.

## Shape

The same indentation-and-colon shape as a workout, a goals file and a program,
read by the same phase-1 line reader. Extension `.wdlr`.

```
result: crossfit:fran
date: 2026-08-21
athlete: chris
division: women
score: 8:42
splits: 2:50, 3:01, 2:51
notes: grip gave out in round 3

loads:
  - Thruster @ 65lb

snapshot:
  # Fran
  @id crossfit:fran

  for time:
    21-15-9:
      - Thrusters @ 95lb
      - Pull-Ups
```

`//` starts a comment, as everywhere else.

What the board writes has the times in it as well, and one weight for each round
where the weight changed:

```
result: crossfit:dt
date: 2026-12-27 18:05
score: 10:00

loads:
  - Deadlift @ 155lb
  - Hang Power Clean @ 155lb, 155lb, 135lb

times:  // 10:00 in all
  round 1 of 5:  // 1:46
    - 12 Deadlifts in 0:41
    - 9 Hang Power Cleans in 0:38
    - 6 Push Jerks in 0:27
  round 2 of 5:  // 2:00
    …
```

**One spelling for the id, and it is on the head.** `goals:` and `program:` head their
files with a title; a result has no title worth writing, because the workout
already has one, and the fact you want at the top of a log entry is which
workout it is. Fields may also be written indented under the head, and that is
not a courtesy — a `result:` naming no id ends in a colon, so §2 opens a
container and everything after it is inside it.

## Fields

| Field | Means |
|---|---|
| `result:` | the workout id (§1). Optional |
| `date:` | `YYYY-MM-DD`, or `YYYY-MM-DD HH:MM` where two sessions share a day |
| `athlete:` | who did it |
| `division:` | which division was read (§10.1) — the same question `--variant` asks |
| `slot:` | the recurring session this was an instance of. Defaults to the workout id |
| `score:` | what was scored, in the shape the workout declares (§9) |
| `paused:` | how long the clock stood still, which the times leave out |
| `splits:` | per-round times, comma separated, for a record kept by hand |
| `choices:` | which movement was done, where the workout offers several |
| `loads:` | what was actually lifted, one `- <movement> @ <load>` per line |
| `rests:` | the rest between sets that was given before the start, where the workout leaves it open |
| `times:` | how long each movement took, each time it came round |
| `notes:` | free text, one line each |
| `wdl:` | the WDL version that read the workout. The board writes it, and `wdl result` says when something in the language has come to mean something else since |
| `snapshot:` | the workout text as it was, indented, held verbatim |

An absent field is absent. Nothing here is defaulted into a claim about somebody
who did not make it.

### Identity

A workout id is any unique string, with an optional namespace prefix separated
by a colon: `crossfit:fran`, `hyrox:open-2026`, or a bare `fran`. Uniqueness is
required only within the repository holding it. **An id is never derived from
content** (§1, roadmap §3.2.1) — a content hash breaks every historical
reference the first time the formatter changes, which is the entire reason this
rule exists.

The id is optional. A workout you wrote this morning has no `@id` and you still
did it: the snapshot is what makes the record self-contained, and the id is what
makes it findable. A record with neither is not a result of anything and is
refused.

### The snapshot

The workout text as it was on the day, indented under `snapshot:` and held
**verbatim** — comments, blank lines and the author's own indentation included.

Verbatim is the point. A snapshot that has been through a parser and a formatter
is a copy of what the formatter thinks *today*, which is exactly the reference
§3.2.1 rejected. It makes the record survive the file being edited, deleted or
unreachable, and it doubles as the version record, which is why nothing in this
format is numbered by revision.

### Choices

```
choices:
  - Run or Row or Ski Erg or Bike: Ski Erg, Run, Row, Bike
  - Pull-Up or Ring Row: Ring Row
```

Where the workout offers several movements for one step (spec, "Pick one of"), the one that
was done. The alternatives are named as the workout has them, in any order, and what was
picked follows the colon.

**A pick that changed is written once for each time that step came round**, in order, with
commas between. The last one holds for every round after it, as in `loads:`. `?` is a round
nobody said anything of, and a choice with no entry is the same for all of them: nothing is
assumed, and the first alternative is not a default here. An AMRAP that is done more than
once (`3 rounds:` around `AMRAP 3min:`) has one value for each AMRAP, for all its rounds:
how many rounds one had is not known before it is over, so a list could not be counted on
into the next.

Where several lines of the workout offer the same choice, as many entries go line by line,
so a buy-in and a buy-out each have their own. One entry speaks for all of them.

Two alternatives with one movement are named with their amount, `1:00 Bike or 2:00 Bike`,
or with their weight where that is all that differs.

`times:` and `loads:` then name the movement that was done: `400m Ski Erg in 1:35`. An entry
or a pick that names nothing in the workout is reported and kept.

### Rests

```
rests: 2:00
  - Back Squat: 3:00
```

What was given before the start for the rests the workout leaves open (spec §6.1): one for all
of them, one for an exercise, or both, where the one with a name wins. Either may be there
alone. The exercise is named as the workout has it, and a superset by all of its
(`Curl + Dip`). Where several open places have one name, as many entries go to them in order.

It is for `rest between sets` with no length, `, rest` on a line, a range (`rest 2-3min`) and
sets that say no rest at all. A length that the workout itself gives stands. These are the
rests that were counted down, and `times:` has how long each one took.

### Loads

```
loads:
  - Back Squat @ 102.5kg
  - Wall Ball @ 6kg to 9ft
```

Written in the step's own spelling, because `@` is where this language already
puts a load on a movement. The value is a load, or a load and a height — the
same pair a `variants:` entry may carry (§10.1), read by the same code.

**A weight that changed is written once for each time the movement came round**, in
order, with commas between: `Back Squat @ 60kg, 80kg, 100kg`. The last one holds for
every round after it, so ten rounds with a drop after the third are four values. Read
against the workout, a list with a value for every line that names the movement goes
line by line. Otherwise one line was done several times and has room for one weight,
and it is the heaviest, which is what `measure: load` asks of a session.

A band has no weight, so `green band` is a size in words. It is recorded, and it is
nothing to an analysis.

Matched to steps **by movement, through the registry**, so `Thruster` finds a
step written `21 Thrusters`. A load naming a movement the workout does not
contain is reported and kept; a value that reads as neither a load nor a height
is reported and not applied.

**A movement swap is not read here.** One the workout offers goes in `choices:`. What a division prescribes is part of the
class, because the author wrote it into the file; what somebody substituted on
the day is a modification, and whether modifications want structure or free text
is still open (roadmap §3.2). Until it is settled, a swap goes in `notes:`.

### Times

```
times:
  - 400m Run in 1:30
  round 1 of 3:
    - 21 Thrusters in 1:35
    - rest in 0:20
  together in 4:16:
    round 1 of 3:
      - 21 Pull-Ups
    round 2 of 3:
      - 15 Thrusters
      - 15 Pull-Ups
  round 3 of 3:
    - 9 Thrusters in 0:40
    - 9 Pull-Ups in 0:07, unfinished
```

One line for each movement as it was done: what it was, `in`, and how long. The amount
and the movement are written and the weight the file prescribes is not, because a line
in a log that says `@ 95lb` says somebody lifted it. That belongs in `loads:`.

**The times follow each other with no gap.** Each begins where the one before it ended,
on a clock that stops while the session is paused. So a round's time and the total are
sums. They are not fields, and a record has no second place to disagree with itself.
What is written after `//` on a heading is that sum, for whoever is reading, and a
reader of the format drops it with every other comment.

**A round is a heading**, `round 2 of 5:`, or `round 2:` where the workout does not say
how many. `set` and `attempt` are written the same way. Rounds inside rounds nest.

**`together` is for work whose own times nobody knows.** The board times a movement from
the press that begins it to the press that ends it. Someone who does three movements and
then presses three times has told it when the three were over, and nothing about where
one ended and the next began. The time is recorded once, over all of them. It may run
over the end of a round, and then neither of those rounds has a time.

**Somebody may put down afterwards how that time likely fell**, as `about` after the
movement:

```
  together in 1:19:
    - 9 Hang Power Cleans, about 0:47
    - 6 Push Jerks, about 0:32
```

That is an estimate and never a measurement. It stands only under `together`, whose own time
is the one that was measured and stays. No sum is made of it: a round that a shared time
runs across still has no time. Estimates that come to another time than the one over them
are reported.

| After the time | Means |
|---|---|
| `, unfinished` | the clock or the athlete stopped the session, or its section, partway through this |
| `, skipped` | it was not done: the athlete skipped it, or the board was moved past it sooner than it could be done. The time is what went by, mostly `0:00`, and not how long it took |

**When the board joins them.** A stay shorter than one second is the marker being caught
up (two seconds, for a rest or a timed step), and so is one too short for the work: under
a third of a second a rep, or faster than 20 metres a second. Joined work goes with what came before it, whose own end was
not observed either. It goes with what follows where nothing came before, or where what
came before ended by the clock or was a rest that was really taken.

**Skipped work joins nothing.** A round that was skipped is its movements, each with the mark:

```
  round 2 of 5:
    - 12 Deadlifts in 0:03, skipped
    - 9 Hang Power Cleans in 0:00, skipped
    - 6 Push Jerks in 0:00, skipped
```

In the middle of a time that the work before and after it share, it is listed there and says so,
`- 9 Hang Power Cleans, skipped`, and the time is of the others. `- 15 Pull-Ups, skipped` by itself, with
no time, is read as `0:00` and written back with it. A rest in a skipped round is left out, unless it was taken.

On a cadence, the time between finishing a round early and the start of the next one is
a `rest`, and it is written in the round the board had already moved to.

A timed movement may wait on the board until its clock is started, so that a minute of
dead hang is a minute on the bar. The time until then is a `rest` in front of it, and the
movement's own time runs from the start of its clock. If the session or its section ended
before that, only the `rest` is written.

## What the record means, applied

Reading a result against its snapshot produces the **instantiation**: the
workout as this execution ran it. Four layers, in order:

1. the **division**, resolved exactly as `wdl check --variant` resolves it — this
   is reading the file, since the author wrote both weights into it;
2. the **rests**, where the workout leaves them open: the sets and rounds are laid out with them;
3. the **choices**, which are in the file as well: each step that offered several is the one
   that was done. Where that changed, a step right inside a block whose rounds are counted is
   each round's own movement. Anywhere else one line has room for one, and it is the one
   picked most often;
4. the **loads**, written over whatever the division prescribed — the file says
   145lb, you did 125lb, and the record of what you did is the one that is true
   of you.

Everything downstream — the timeline, the muscle attribution, the volume, the
goal rules — then reads an ordinary workout and never has to know which layer a
number came from.

## As data

The board saves the same record as JSON, `"format": "wdl-result/1"`. It is written from
the record each time and never read back, so there is one account of a session and the
file is a print of it.

| Field | Holds |
|---|---|
| `workout`, `title`, `date`, `athlete`, `division`, `slot`, `score`, `notes`, `splits`, `wdl`, `snapshot` | the fields above. `date` is local time, `2026-12-27T18:05` |
| `totalSeconds`, `pausedSeconds` | the sum of the times, and what was left out of it |
| `movements` | one entry for each movement and rest, in order: `text`, `movement` by its registry name, `quantity`, the `rounds` it was in, `startsAt`, `seconds`, `estimatedSeconds`, `finished`, `skipped`, and `used`, the weight or size of that round |
| `rounds` | every round: `name`, `round`, `of`, the rounds it is `within`, `seconds`, `finished`, and `skipped` where none of it was done |
| `choices` | the `choices:`, each with the alternatives it is `of` and what was `picked`, `null` where nobody said |
| `rests` | the `rests:`, each with the `movement` it is for, `null` for all of them, and its `text` |
| `used` | the `loads:`, each value with its `weight`, `unit`, `count` and total `kilograms`, or its `height` |

**`seconds` is `null` wherever nobody timed it**: a movement in a `together`, a round one
of those runs across, and work that was skipped. The time that is known is in the
movement's `together`, `{ "group": 1, "startsAt": 95, "seconds": 256 }`, the same for
everything that shares it. A program adding up `seconds` never adds a number that was
not measured. What somebody estimated, `about 0:47`, is in `estimatedSeconds`, a field of its own
that is `null` everywhere else. A round's `index` is its place in `rounds`, since two blocks may each
have a round 1.

## Checking

```bash
wdl result r1.wdlr r2.wdlr                          # each against its own snapshot
wdl result --goals ramp.wdlg r1.wdlr r2.wdlr        # and the series, in date order
```

Per record:

| Reported | Severity |
|---|---|
| the snapshot will not parse | error |
| a `division:` the snapshot does not offer | error |
| an id that disagrees with the snapshot's `@id` | warning |
| a `loads:` entry naming a movement the workout does not contain | warning |
| a `rests:` entry for sets the workout does not have, or whose rest it gives itself | warning |
| a `choices:` entry the workout does not offer, or a pick that is not in it | warning |
| a `score:` whose shape is not what the workout declares | warning |
| a `loads:` value that is neither a load nor a height | note |
| a time `score:` that is not what the `times:` add up to | note |
| estimates under a `together` that don't come to its time | note |
| both `splits:` and `times:`, which say one thing twice | note |
| no snapshot, no date, or no score where one was declared | note |

A score is checked against the primary the workout declares, and against its
`on cap:` where it has one — a capped for-time may honestly be recorded either
way (§9.5). A primary this project has not modelled is not checked at all: an
unmodelled score is a gap here, not a fault in somebody's log. A `tonnage` score reads as a weight: a number, with an optional mass unit (`lb`, `kg`) and thousands commas (spec §9.7).

Across the series, `progress` is the rule that needs results. Records are read
in **date order**, grouped by `slot:` — an ISO date sorts as text, so nothing
constructs a clock and no timezone is involved.

## `measure: load`

The dimension results exist for. See [goals.md](goals.md); the essentials:

- It is counted in **kilograms**, converted once, because two loads written in
  different units cannot be compared.
- It is **the heaviest, not the total**, and rounds never multiply it. Three sets
  at 100kg is not 300kg of anything, and §9.1 already reads `score: load` as
  "heaviest successful".
- A **percentage** load contributes nothing: `85% 1RM` is a load only once an
  athlete profile says what the 1RM is (§8.2). So does an unlabelled magnitude —
  `(105/65)` is a real prescription on a whiteboard and not a quantity anywhere
  else.
- A `progress` rule that finds **no load anywhere** in the series says so rather
  than passing, because two zeroes satisfy any ramp.

## Deliberately absent

**A leaderboard.** Ranking results against each other is a platform concern.
This format is what one person writes down.

**Structured modifications.** A movement the workout does not offer. See `loads:` above.

**Anything the board could measure and did not.** The board writes the record it
observed — the clock, the time in each movement and round, the passes of a section
that repeats — and leaves what no clock can see to be typed. The weight the file
prescribes is offered beside an empty field and recorded only when somebody says it is
what they used. A plausible number invented there
would be software making something up about somebody's training.
