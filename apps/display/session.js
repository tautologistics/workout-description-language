/**
 * What happened, move by move: the marks a session leaves, and the times they
 * come to.
 *
 * Pure, like `stats.js`, so it can be tested without a browser. `board.js` moves
 * the cursor and says so here; what comes back is the `times` of a result record.
 *
 * **A mark is a move of the cursor**: which cue it reached, on which pass, at what
 * second of the workout's own clock, and how: a `press`, the `clock` of a timed cue
 * that ran its length, or a `cut`, where a section ended with this still being done.
 * Reaching a timed cue and starting its clock can be two moves (`startsBy`), and then
 * there are two marks, the second one a `go`: what is between them is setting up.
 * A movement's time is the gap between two marks, so nothing is timed twice and the
 * times always add up to the session. A pause stops that clock and so needs no
 * case here.
 *
 * **Back takes the last mark away.** It is how a tap too many is undone, so the
 * record reads as if the tap had not happened, rather than showing a movement
 * visited twice. Pressing Back is a slip too, sometimes: forward again straight
 * away puts the mark back where it was, unless that mark was the slip, ending a
 * movement sooner than anyone could have done it.
 *
 * **Not every gap is a time.** Someone who does three movements and then presses
 * Next three times leaves gaps of 2:50, 0:01 and 0:01. None of those is how long
 * anything took. What *is* known is that the three took 2:51 together, and that is
 * what is recorded. See `timesOf`.
 */

import { covers, outOfOrder } from './order.js';
import { cueOn, onPass } from './stats.js';

/** Shorter than this and a move is the marker being caught up: work can be one quick rep, a rest cannot. */
const SETTLE = { work: 1, rest: 2 };

/** Back and then forward again inside this many seconds, and Back was the slip. */
const REDO = 3;

/** The least a movement could take, in seconds: far quicker than anybody, so only the impossible is refused. */
export function least(cue) {
  const q = cue.quantity;
  const work = cue.kind === 'rest' || !q ? 0
    : q.kind === 'reps' || q.kind === 'calories' ? q.value / 3
    : q.kind === 'distance' ? (q.value * ({ km: 1000, mi: 1609, ft: 0.3, yd: 0.9 }[q.unit] ?? 1)) / 20
    : 0;
  return Math.max(cue.kind === 'rest' || q?.kind === 'duration' ? SETTLE.rest : SETTLE.work, work);
}

/** Whether a movement could have been done in this many seconds. */
export const couldBe = (cue, seconds) => seconds >= least(cue);

/** Whether forward again so soon after Back means that Back was the slip. */
export const soon = (seconds) => seconds < REDO;

/** Whether a cue's own clock ends it. */
export const timed = (cue) => cue?.pacing === 'timed' && cue.seconds !== undefined;

/** Every movement as it came round, once: a `go` is a second mark on the same one. */
export const visits = (marks) => marks.filter((m) => m.by !== 'go');

/**
 * What starts the clock of the cue the last mark reached: `press`, a second of the
 * workout, or undefined where it starts as it is reached.
 *
 * A minute of dead hang is a minute on the bar, and getting there is not part of it
 * (Chris, 2026-12-29). So a timed movement waits for a press, unless a clock already
 * gave the time to get there or runs the changeover:
 *
 * - it is the first, after Start or its countdown, or it follows a rest;
 * - its round is on a cadence. Then it starts with its interval, and one reached
 *   early waits for that;
 * - it follows another timed movement in a block with nothing but clocks in it.
 *   Fight Gone Bad and intervals on a bike go on by themselves. Where the block has
 *   work that ends with a press too, the person is at the board anyway.
 *
 * The same line again, `3x30s Plank`, waits even there: the rest between the sets is
 * the person's, since with none they would be one long set.
 */
export function startsBy({ marks, cues, levels }) {
  const i = marks.length - 1;
  const { cue, lap, at } = marks[i];
  if (!timed(cues[cue]) || cues[cue].kind === 'rest' || i === 0) return undefined;
  if (onPass(levels[cue], lap).some((l) => l.every)) {
    const due = dueAt(marks, i, levels);
    return due > at ? due : undefined;
  }
  const was = marks[i - 1].cue;
  if (cues[was].kind === 'rest') return undefined;
  if (cues[was].line === cues[cue].line && cues[was].label === cues[cue].label) return 'press';
  return allClocked(was, cue, cues, levels) ? undefined : 'press';
}

/** Whether a clock ends every cue of the smallest block that holds both of these. */
function allClocked(a, b, cues, levels) {
  let depth = 0;
  while (levels[a][depth] && levels[a][depth].block === levels[b][depth]?.block) depth++;
  const block = levels[b][depth - 1]?.block;
  return cues.every((c, i) => c.seconds !== undefined || (block && levels[i][depth - 1]?.block !== block));
}

/** `cueOf(i)` is a cue by its place, for how long its work takes at the least. */
export function trail(cueOf) {
  let marks = [];
  // Moves taken back, newest last, in case taking them back was the slip.
  let undone = [];
  let touched = 0;
  const last = () => marks[marks.length - 1];
  return {
    get marks() { return marks; },
    get last() { return last(); },
    clear() { marks = []; undone = []; },
    /**
     * Never earlier than the mark before it: a deadline is put where it fell, not where it was noticed.
     * `starts` is what `startsBy` said of it, kept with the mark so that a session picked up
     * after a reload waits for what it waited for. A clock started again is started whole.
     */
    add(cue, lap, at, by, starts) {
      const back = undone.pop();
      if (back && by !== 'go' && back.cue === cue && back.lap === lap && soon(at - touched)
        && (back.by !== 'press' || couldBe(cueOf(last().cue), back.at - last().at))) {
        marks.push(back);
        touched = at;
        return;
      }
      undone = [];
      marks.push({ cue, lap, at: Math.max(at, last()?.at ?? 0), by, ...(starts === undefined ? {} : { starts }) });
    },
    /** Undo the last move, and say where that leaves the cursor. Nothing to undo at the start. */
    undo(at) {
      if (marks.length < 2) return undefined;
      undone.push(marks.pop());
      touched = at;
      return last();
    },
  };
}

/**
 * The stay in a section that repeats, the last one: when it began, when it was
 * left if it has been, and on which pass. Read off the marks, so its clock and its
 * count follow a Back the way every other time does.
 */
export function stay(section, marks) {
  const inside = (mark) => mark.cue >= section.from && mark.cue < (section.to ?? Infinity);
  const last = marks.findLastIndex(inside);
  if (last < 0) return undefined;
  let first = last;
  while (first > 0 && inside(marks[first - 1])) first--;
  return { from: marks[first].at, to: marks[last + 1]?.at, lap: marks[last].lap };
}

/**
 * How many rounds have closed: how often the cursor has come back to a line it
 * was already on since the last time it did, and the one the finish closes.
 *
 * For a workout scored by rounds with no section that repeats, where nothing
 * counts passes. One rule covers a ladder's tiers, `5 sets:` and an AMRAP alike.
 */
export function roundsClosed(marks, cues, ended) {
  let closed = 0;
  let seen = new Set();
  for (const { cue } of visits(marks)) {
    const line = cues[cue]?.line;
    if (line === undefined) continue;
    if (seen.has(line)) { closed++; seen = new Set(); }
    seen.add(line);
  }
  return closed + (ended ? 1 : 0);
}

/** A mark in whole seconds, as `fmt` in stats.js shows them. */
const seen = (at) => Math.max(0, Math.floor(at + 0.001));

/**
 * The marks as measured times.
 *
 *   marks     from `trail`
 *   end       `{ at, how }`: the second it stopped, and `done` (the last movement
 *             was finished) or `cut` (time ran out, or it was put down partway)
 *   cues      from `run`
 *   levels    from `levels`, the rounds each cue is in
 *   blocks    the marks of `order.js`: what the person did out of order
 *
 * A gap too short for the work it holds was the marker being caught up, so that
 * work is joined to what came before it, whose own end was then not observed
 * either. Two things stop a join going backwards: an end the clock made, and a
 * rest that was really taken. Then it joins what follows, and where there is
 * nothing to join it is marked skipped. Nor does a join leave a block that was done out
 * of order, which is one time anyway.
 */
export function timesOf({ marks, end, cues, levels, blocks = [] }) {
  const named = new Map();
  const rounds = (mark) => onPass(levels[mark.cue], mark.lap).map((level) => {
    if (!named.has(level.key)) {
      named.set(level.key, { word: level.word.toLowerCase(), round: level.round, ...(level.of ? { of: level.of } : {}) });
    }
    return named.get(level.key);
  });
  const places = new Map();

  const gaps = marks.flatMap((mark, i) => {
    if (mark.by === 'go') return [];
    const go = marks[i + 1]?.by === 'go' ? marks[i + 1] : undefined;
    const next = marks[i + (go ? 2 : 1)];
    const cue = cueOn(cues[mark.cue], mark.lap);
    const gap = {
      cue, by: mark.by, from: mark.at, to: next?.at ?? Math.max(mark.at, end.at),
      ends: next?.by ?? end.how, work: { text: cue.work, rounds: rounds(mark) },
    };
    // `+1 each round` in an AMRAP: the count of the round it was done in.
    if (cue.workAt) gap.work.text = cue.workAt(gap.work.rounds[gap.work.rounds.length - 1]?.round ?? 1);
    places.set(gap.work, mark);
    const before = { ...gap, cue: { kind: 'rest' }, work: { text: 'rest', rounds: gap.work.rounds } };
    // Its clock was never started, so nobody saw it done.
    if (mark.starts !== undefined && !go && gap.ends === 'cut') return [before];
    // Started and passed over at once: it was done with the board still waiting.
    const ran = go && (gap.ends !== 'press' || gap.to - go.at >= least(cue));
    const wait = !go ? waited(marks, i, gap, levels)
      : ran && seen(go.at) > seen(mark.at) ? go.at : undefined;
    return wait === undefined ? [gap]
      : [{ ...before, to: wait, ends: 'clock' }, { ...gap, from: wait, by: 'clock' }];
  });

  const cutOff = (g) => g.ends === 'cut';
  // Somebody who skips around passes a movement on purpose. Where the time of the block is enough
  // for all of it, a quick press in it is no sign that what came before went on into it.
  const moved = new Set(blocks.flatMap((block) => {
    const inside = gaps.filter((g) => g.cue.kind !== 'rest' && covers(block, places.get(g.work)));
    const sum = (of) => inside.reduce((n, g) => n + of(g), 0);
    return sum((g) => g.to - g.from) >= sum((g) => least(g.cue)) ? inside : [];
  }));
  const real = (g) => moved.has(g) || g.ends === 'clock' || cutOff(g) || g.to - g.from >= least(g.cue);
  /** Whether work caught up right after this may have been done in this one's time. */
  const open = (group) => group && !group.skipped && !(group.gaps.length === 1 && group.gaps[0].cue.kind === 'rest');

  const out = [];
  let early;   // caught up, with nothing behind it to join
  for (const gap of gaps) {
    if (early && gap.cue.kind === 'rest' && real(gap)) { out.push({ gaps: early, skipped: true }); early = undefined; }
    if (real(gap)) {
      out.push({ gaps: [...(early ?? []), gap] });
      early = undefined;
    } else if (!early && gap.by === 'press' && open(out[out.length - 1])) {
      out[out.length - 1].gaps.push(gap);
    } else {
      early = [...(early ?? []), gap];
    }
  }
  if (early) out.push({ gaps: early, skipped: true });

  const times = out.map(({ gaps: g, skipped }) => {
    const [first, last] = [g[0], g[g.length - 1]];
    const short = last.cue.seconds === undefined || last.to - last.from < last.cue.seconds - 0.5;
    return {
      // Each mark is read once, as the clock on the board showed it, so whole seconds
      // add up to the total and the total is the one that was on the screen.
      seconds: seen(last.to) - seen(first.from),
      work: g.map((x) => x.work),
      ...(cutOff(last) && last.cue.kind !== 'rest' && short ? { unfinished: true } : {}),
      ...(skipped ? { skipped: true } : {}),
    };
  });
  return blocks.length ? outOfOrder(times, blocks, (w) => places.get(w)) : times;
}

/** On a cadence, the second the interval of this round starts, for the mark that opens one after the first. */
function dueAt(marks, i, levels) {
  const at = (k) => onPass(levels[marks[k].cue], marks[k].lap);
  const level = at(i).findLast((l) => l.every);
  if (!level || level.round === 1 || (i > 0 && at(i - 1).some((l) => l.key === level.key))) return undefined;
  const first = marks.findIndex((_, k) => at(k).some((l) => l.block === level.block));
  return marks[first].at + (level.round - 1) * level.every;
}

/**
 * On a cadence, when the work of this round could begin, for a round the cursor
 * reached early.
 *
 * The board is moved on when the work is done, so in an EMOM the next round's cue
 * is up while the athlete rests, and its gap holds that rest and then the work.
 */
function waited(marks, i, gap, levels) {
  if (gap.cue.kind === 'rest') return undefined;
  const due = dueAt(marks, i, levels);
  return gap.from + SETTLE.rest <= due && due < gap.to ? due : undefined;
}
