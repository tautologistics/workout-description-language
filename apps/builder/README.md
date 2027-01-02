# Builder

Parse, modify, generate — over one document.

```bash
node scripts/build-web.mjs
node scripts/serve.mjs 8081
open http://localhost:8081/          # or go straight to /apps/builder/
```

Open a `.wdl`, drop one on it, or type. The workout shows as blocks and as text,
side by side, with what it trains, what it reads as, and whether it satisfies the
goals you picked in tabs next to the text. On a phone the blocks and the text take
turns, and the rest is in a drawer behind the small body map in the corner. See
DEC-060.

**A text in the address** is opened, `/apps/builder/#<source>`, written as the board writes its own. The front
page's *Edit this workout* and the board's link come that way. With `?w=<id>` before it, it is that saved
workout with changes, and Save updates it if it is yours. It is an unsaved draft like any other from then on,
and out of the address. See DEC-082.

## What is deliberately not here

**A field per property.** Reps here, load there, a dropdown for laterality. It
would always lag the grammar, and the grammar is the interesting part —
`21-15-9`, `each arm`, `@ 85% 1RM`, `reversed`, `+2 each round` would each need
a widget, and the day the spec grows another the builder silently cannot express
it.

So the outline gives you **shape**: order, nesting, copies, deletion, because
those are genuinely fiddly to do by hand in a text file. Everything a line *says*
stays a line you type, with the movement registry as autocomplete and the parser
reporting what it made of it. What there is to press beside it is read off the
line, the registry and the grammar, never off a list of properties.

## Changing a line

Pick a line and its tools open: under it on a computer, at the foot of the screen
on a phone. They hold the line as text, − and + for every number in it, what else
the line can take, and Swap, Up, Down, Copy, Insert, Group and Delete. *Close*, at the end of
the picked row, puts them away, and so does Escape. See DEC-058.

A workout without a name shows "Name of workout" in the header and above its blocks. Press
either and type it. Until then that is only a hint, and not in the text.

A row drags by its dots, with a finger or a mouse, and a mouse can take it
anywhere. The mark shows the gap it will land in, and the block it will land in
is outlined.

With a keyboard: ↑ and ↓ go from line to line, Enter starts and ends typing,
Alt with ↑ or ↓ moves the line, Delete deletes it, and Escape closes the tools.

## Blocks

**Group** puts lines in a block. The dots turn into boxes: tick the lines that go together, blocks
among them, and press what to put them in. They need not stand next to each other. Delete takes all
of them out.

A block's tools have a row that says what it is (rounds, AMRAP, EMOM, for time, a ladder, a superset,
any order, a named part), and a press makes it another. The count or the time stays where the new
type has one, and so does everything else the line says. **Ungroup** takes the block away and keeps
its lines. See DEC-064.

## Undo, and the draft

Every edit can be undone, and so can opening another workout: undo brings back both the text and which
saved workout it belongs to. Undo, redo and Ctrl or ⌘ Z work the same in the outline and the text.

What you haven't saved stays on this device. A reload or a sign-in brings back the tab as it was, and
a new tab picks up the last unsaved draft of a closed one. **New** starts over. See DEC-055.

## Adding and swapping

**Add** is under every block, and **Add to the workout** is under the last one and always
adds a line of the workout's own. **Insert**, among a step's tools, adds right after that
step, and Ctrl or ⌘ K adds where you are. Type the line the way you would say it, `20 wall ball 14lb` or
`row 400m`, and Enter adds the first match. The list shows each line as it would be
written. The sheet stays open for the next one, and after a block (`5 rounds`,
`AMRAP 12`) the next line goes into that block. A movement the registry doesn't have
is added as you wrote it.

**Swap**, among a line's tools, puts another movement in and keeps the count, the
weight and the notes, unless you type new ones. Before you type, it offers movements
that do the same work.

Without anything typed the list is what the workout has already and the core set, not
all three thousand: the long tail is machine variants and rehab work nobody writes
into a workout. Typing reaches the whole registry, and matches on pattern, equipment
and muscle as well as name, so `kettlebell` and `squat` and `lats` all find things.

**Muscles** filter by what a movement works, and picking more than one is an
`and`. Selecting a filter should always show you less, so a muscle narrows whatever
scope you are in rather than widening to the whole registry. Matched against primary
movers only, the same reading `level: primary` has everywhere else, because counting
a muscle a movement merely assists makes "hits the lats" true of anything you can
hang from.

See DEC-061.

## Movements

For whoever is signed in, a window behind **Movements** in the header, or in More on a
phone. It has your **sets**: movements, or whole lines, saved under a name, to add
from later. A set is a working preference, not something a workout depends on, so it
has no file format of its own beyond a plain export (DEC-027, DEC-030). An admin can
also edit, copy and start movements there.

## Against your goals

The third pane also asks whether the workout does what you wanted, continuously
rather than when you remember to. Pick a goals file and every edit is checked:

```
no repeat: Push-Up is followed by Burpee; both work chest
no repeat: Burpee is followed by Air Squat; both work quads
cover: core: 1 movements, at least 2 required
```

The rules are the ones from [`spec/goals.md`](../../spec/goals.md),
checked by the same `check()` the CLI runs. The builder holds no opinion of its
own about what a good workout is; it only asks the question more often.

**Write your own.** `Edit rules` opens the rules themselves, and typing in them
re-checks as you go — which is the fastest way to find out whether a constraint
says what you meant. `Open…` takes a `.wdlg` file, `Save as…` keeps it under a
name, and `.wdlg` writes it back out.

Drafts live in `localStorage`: a
set of rules you are still shaping is a working document, and making it a file
in the repository before it settles means committing drafts. The file the
download writes is the one `wdl goals --goals` reads, so nothing here is a
private format — it is the same artifact, earlier.

A rule that will not parse is reported by line, and **the rules that did parse
are still checked**. Refusing to answer because one line is wrong hides the
answer to a question you already asked correctly.

Unresolved movements and open-ended workouts are reported alongside, because a
movement with no muscle data is invisible to every rule and an AMRAP makes every
amount a floor. Without the muscle data loaded it says so rather than showing an
empty list that looks like approval.

## The round trip

The text is the document. Structural operations splice the lines in place rather
than regenerating from the AST, so comments, blank lines and your own spacing
survive being dragged around. Canonicalising is a button, not a side effect of
clicking something else — reformatting as you edit moves the caret and rewrites
lines you did not touch, which is how a builder earns a reputation for fighting
you.

The rules about what a thing owns live in [`@wdl/core`'s `edit.ts`](../../packages/core/src/edit.ts),
not here, because they are subtle enough to be worth testing against the whole
corpus:

- A block owns everything indented under it.
- It owns the comments written above it. Moving a block without its comment
  leaves the comment describing whatever landed there instead — worse than
  losing it, because it now says something false.
- Blank lines belong to the place, not to the thing, so the spacing stays where
  it is when two things change places.
- A wrapped inline `{ … }` block is one logical line however many physical lines
  it spans. Writing an edit back to only the first silently drops the rest.
- Dropping a thing into its own subtree is not a move. The naive splice for it
  deletes the block.
- Under a block's own line is the top of the block. After the whole block is
  before the next thing, or the end of the workout.
- A block is never left empty: an empty one takes in whatever comes next. It
  keeps a line with only `-` on it, which the next thing you add replaces.
- What is written reads back as what was meant. A file written flat gets
  indentation where an edit would otherwise mean something else (DEC-056).

Checked over all 190 corpus workouts: touching every line changes nothing about
what any of them means, and moving the first block down and back restores the
file byte for byte.

## What it reads as

The third pane is the honest half. A builder that only shows what you typed is a
text editor; the value is in showing what it *means* — the cue list once rep
schemes are expanded, how long it will take or that it cannot be known, and
every diagnostic the validator has.

Without the movement registry it says so rather than looking clean because half
the checks never ran.
