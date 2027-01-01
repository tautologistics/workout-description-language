/**
 * What a phone shows during the work: the movement you are on, the one after it,
 * and how far through the round you are.
 *
 * Pure, like `stats.js`, and tested without a browser. `phone.js` puts it on the
 * screen. A phone lies on the floor or against a bottle, so it says one thing at a
 * size that is read from standing, where the board on a wall can show the whole
 * workout and mark a line in it.
 */

import { cueOn, onPass } from './stats.js';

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

/** How much of what: `20s Air Squat`, where no count stands apart from the name. */
export const together = ({ amount, unit, name }) => `${amount}${unit} ${name}`.trim();

/** The same on one line, for what comes after. */
export function said(cue, round) {
  const p = parts(cue, round);
  if (cue.kind === 'rest') return cue.label.replace(/^r/, 'R');
  return `${together(p)} ${p.load}`.trim();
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
    cue: cueOn(cues[to], on), round: roundOf(there),
    opens: word && `${inner ? `inner ${word.toLowerCase()}` : word.toLowerCase()} ${round}`,
  };
}

/**
 * Whether a clock moves the board on from here: a step or a rest with a length, or
 * a round of an EMOM that has not begun (`early`). Anything else waits for a press,
 * a rest `as needed` too.
 */
export const byItself = (cue, early = false) => cue.seconds !== undefined || early;

/** More bars than this in a row are too fine to count at a glance, so they become one that fills up. */
const MOST = 20;

/**
 * The two rows of bars: which round you are on, and under it which movement of that round.
 *
 *   round   `{ at, of }`, from 0; or `'left'`, for a section that repeats until a clock stops
 *           it: that has no number of rounds, and what takes their place is the time left
 *   step    `{ at, of }`, from 0
 *
 * With `skipped`, the cues that were, either has `not`, the places in it that were skipped, and
 * `partly`, those where some of it was.
 *
 * A row that has nothing to say is left out: the rounds of a workout without any, and the
 * movements of a round that is one movement, with a rest after it or not.
 *
 * With rounds inside rounds it is the inner ones, since those are what is being counted. Seen
 * from outside them, a block with rounds of its own is one bar. That goes for the whole
 * workout too, so a run before an AMRAP is the first of its parts.
 */
export function bars({ cues, levels, at, skipped = new Set() }) {
  const here = levels[at] ?? [];
  const depth = here.length;
  const level = here[depth - 1];
  const inside = levels.map((_, i) => i).filter((i) => !level || levels[i][depth - 1]?.key === level.key);
  const steps = [];
  for (const i of inside) {
    const key = levels[i][depth]?.block ?? i;
    if (steps[steps.length - 1]?.key !== key) steps.push({ key, works: false });
    const step = steps[steps.length - 1];
    step.works ||= cues[i].kind !== 'rest';
    step.on ||= i === at;
    if (cues[i].kind !== 'rest') (step.cues ??= []).push(i);
  }
  /** Of parts, each a list of cues, the places of those with something skipped in them: all of it, and some. */
  const not = (parts) => {
    if (!skipped.size) return {};
    const is = parts.map((list = []) => list.filter((i) => skipped.has(i)).length / (list.length || 1));
    const at = (fits) => is.flatMap((n, i) => (fits(n) ? [i] : []));
    return { not: at((n) => n === 1), partly: at((n) => n > 0 && n < 1) };
  };
  const rounds = level && !level.loops && skipped.size ? Array.from({ length: level.of }, (_, n) => levels.map((_, i) => i)
    .filter((i) => cues[i].kind !== 'rest' && levels[i].some((l) => l.block === level.block && l.round === n + 1))) : [];
  return {
    round: level?.loops ? 'left' : level && { at: level.round - 1, of: level.of, ...not(rounds) },
    step: steps.filter((s) => s.works).length > 1
      ? { at: steps.findIndex((s) => s.on), of: steps.length, ...not(steps.map((s) => s.cues)) } : undefined,
  };
}

/** A row as its bars, `done`, `skipped`, `partly` done, `now` or `ahead`; nothing when there are too many to count. */
export const row = ({ at, of, not = [], partly = [] }) => (of > MOST ? undefined
  : Array.from({ length: of }, (_, i) => (i === at ? 'now' : i > at ? 'ahead' : not.includes(i) ? 'skipped' : partly.includes(i) ? 'partly' : 'done')));

/**
 * Which of the board's numbers is the large one, by its id in `slots`.
 *
 * The workout's own clock: the time so far for work done for time, what is left for an AMRAP.
 * Except where a clock moves you on before that one does, and then it is that clock: the
 * countdown before the start, a hold, a rest, the minute of an EMOM. `early` is a round of an
 * EMOM that has not begun.
 */
export function largest({ phase, cue, rounds }, early = false) {
  if (phase === 'lead') return 'step';
  if (phase !== 'work' || !cue) return 'total';
  if (early) return 'lap';
  if (cue.seconds !== undefined) return 'step';
  return rounds.some((l) => l.every) ? 'lap' : 'total';
}
