/**
 * What a phone shows during the work: the movement you are on, the one after it,
 * and how far through the round you are.
 *
 * Pure, like `stats.js`, and tested without a browser. `phone.js` puts it on the
 * screen. A phone lies on the floor or against a bottle, so it says one thing at a
 * size that is read from standing, where the board on a wall can show the whole
 * workout and mark a line in it.
 */

import { onPass } from './stats.js';

/** `9`, `8-12`, `3+`, `1:30`, `400m`, `21cal`, `max`: the amount a label opens with. */
const AMOUNT = /^(max|\d[\d.:+-]*)(km|mi|m|ft|yd|in|cal|s)?\s+(.+)$/;

/**
 * A cue taken apart for reading: how much, of what, and with what.
 *
 * `run` makes a label by saying what is prescribed after the work itself, so what
 * is left once the work is taken off is the weight, the side or the target. Where
 * the count changes each round of an AMRAP it is this round's, and not the first's.
 */
export function parts(cue, round = 1) {
  if (cue.kind === 'rest') return { amount: '', unit: '', name: 'Rest', load: '' };
  const work = cue.work ?? cue.label;
  const said = cue.workAt?.(round) ?? work;
  const [, amount = '', unit = '', name = said] = AMOUNT.exec(said) ?? [];
  let load = cue.label.startsWith(work) ? cue.label.slice(work.length) : '';
  if (cue.workAt) load = load.replace(/,? \+\S+ each round/, '');
  return { amount, unit, name, load: load.replace(/^[\s,]+/, '') };
}

/** The same on one line, for what comes after. */
export function said(cue, round) {
  const p = parts(cue, round);
  if (cue.kind === 'rest') return cue.label.replace(/^r/, 'R');
  return `${p.amount}${p.unit} ${p.name} ${p.load}`.trim();
}

/** The round a changing count is read by: the innermost, as the record has it. */
export const roundOf = (rounds) => rounds[rounds.length - 1]?.round ?? 1;

const cycleAt = (cycles, i, end) => cycles.find((c) => i >= c.from && i < (c.to ?? end));

/**
 * The cue that comes after this one, and the round it opens, by name, when it opens
 * one. Undefined after the last. A section that repeats comes round to its own start
 * for as long as nobody has ended it.
 */
export function coming({ cues, cycles, levels, at, lap }) {
  const cycle = cycleAt(cycles, at, cues.length);
  const around = cycle && at + 1 >= (cycle.to ?? cues.length);
  const to = around ? cycle.from : at + 1;
  if (to >= cues.length) return undefined;
  const on = around ? lap + 1 : cycleAt(cycles, to, cues.length) === cycle ? lap : 0;
  const here = onPass(levels[at], lap);
  const there = onPass(levels[to], on);
  // The outermost round that is a new one: that is the news.
  const depth = there.findIndex((level, i) => level.key !== here[i]?.key);
  const { word, round } = there[depth] ?? {};
  const inner = depth > 0 && word === there[0].word;
  return {
    cue: cues[to], round: roundOf(there),
    opens: word && `${inner ? `inner ${word.toLowerCase()}` : word.toLowerCase()} ${round}`,
  };
}

/**
 * Whether a clock moves the board on from here: a step or a rest with a length, or
 * a round of an EMOM that has not begun (`early`). Anything else waits for a press,
 * a rest `as needed` too.
 */
export const byItself = (cue, early = false) => cue.seconds !== undefined || early;

/** Further than this, in px, and a finger was dragging and not tapping. */
const STILL = 12;

/** Whether a press that went down at `from` and came up at `to`, both `{ x, y }`, was a tap. */
export const tapped = (from, to) => !!from && Math.hypot(to.x - from.x, to.y - from.y) <= STILL;

/** More marks than this in a row are too fine to count at a glance. */
const MOST = 20;

/**
 * One mark for each step of the round, as `done`, `now` or `ahead`.
 *
 * Of the outermost round with no more than `MOST` steps in it, since that says the
 * most and can still be counted. `5 sets: 5 Back Squat, rest` has one movement in
 * each, so there every set is a mark. A workout with no rounds is marked whole; a
 * step outside the rounds of one that has them, a buy-in, is part of nothing.
 */
export function marks({ cues, levels, at }) {
  const all = levels.map((_, i) => i);
  const here = levels[at] ?? [];
  const say = (list, on) => (list.length > 1 && list.length <= MOST
    ? list.map((x, i) => (i < on ? 'done' : i === on ? 'now' : 'ahead')) : undefined);
  if (!here.length) return (!levels.some((l) => l.length) && say(all, at)) || [];

  for (const [depth, level] of here.entries()) {
    const block = all.filter((i) => levels[i][depth]?.block === level.block);
    const rounds = [...new Set(block.map((i) => levels[i][depth].key))];
    const steps = (key) => block.filter((i) => levels[i][depth].key === key);
    const single = rounds.every((key) => steps(key).filter((i) => cues[i].kind !== 'rest').length < 2);
    const found = single ? say(rounds, rounds.indexOf(level.key))
      : say(steps(level.key), steps(level.key).indexOf(at));
    if (found) return found;
  }
  return [];
}
