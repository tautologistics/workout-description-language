/**
 * For somebody who skipped around: work that was done in another order than it is written.
 *
 * The board moves down the workout as written, so a press times the movement the marker was
 * on, and not the one that was done. Where the person says that they went another way, those
 * times are of nobody knows what. The time over all of them was measured, and that is what
 * is kept: one time that they share, with `out of order` on each of them in the record.
 *
 * What a mark covers is the smallest block round the marker with more than one movement in
 * it, one time through: a round, mostly. A workout with no rounds is a block too. So is
 * `any order:`, and so is a list of lifts, where the sets of one of them have no order to be
 * out of.
 *
 * Pure, like `session.js`, which applies the marks. A mark is `{ from, to, lap }`: places in
 * the list of cues, `to` not included, and the pass of a section that repeats, where it is
 * of one pass.
 */
import { cueOn, onPass } from './stats.js';

/** The mark for where the marker stands, or nothing where there is only one movement to do. */
export function blockAt(cues, cycles, at, lap) {
  for (const id of [...cues[at]?.within ?? []].reverse()) {
    const inside = cues.map((_, i) => i).filter((i) => cues[i].within.includes(id));
    if (new Set(inside.filter((i) => cues[i].kind === 'step').map((i) => cues[i].line)).size < 2) continue;
    const [from, to] = [inside[0], inside[inside.length - 1] + 1];
    const one = cycles.some((c) => from >= c.from && to <= (c.to ?? cues.length));
    return { from, to, ...(one ? { lap } : {}) };
  }
  return undefined;
}

export const sameBlock = (a, b) => a.from === b.from && a.to === b.to && a.lap === b.lap;
/** Whether a place in the workout is in it. */
export const covers = (block, { cue, lap }) => cue >= block.from && cue < block.to && (block.lap === undefined || block.lap === lap);

/** What to call it: the round it is, where it is one, or from which movement to which. */
export function blockName({ from, to, lap = 0 }, cues, levels) {
  if (from === 0 && to === cues.length && !levels[0].some((l) => l.loops)) return 'The whole workout';
  const first = onPass(levels[from], lap);
  const last = onPass(levels[to - 1], lap);
  const shared = first.filter((l, i) => l.key === last[i]?.key);
  const rounds = shared.map((l, i) => `${i ? l.word.toLowerCase() : l.word} ${l.round}`).join(', ');
  const inner = shared[shared.length - 1];
  const goesOn = (i) => !inner || (levels[i] ? onPass(levels[i], lap) : []).some((l) => l.key === inner.key);
  if (!goesOn(from - 1) && !goesOn(to)) return rounds;
  const steps = cues.slice(from, to).filter((c) => c.kind === 'step').map((c) => cueOn(c, lap).work);
  return `${rounds ? `${rounds}, ` : ''}${steps[0]} to ${steps[steps.length - 1]}`;
}

/**
 * Every block of a session that could be marked, by name, in the order they were done, and
 * whether it is. One in another that is marked goes without saying.
 *
 *   laid   the workout as it was done: `{ cues, cycles, levels }`
 *   done   the work of its record, `{ work, cue, lap }` each
 */
export function blockRows({ cues, cycles, levels }, done) {
  const rows = [];
  for (const { cue, lap } of done) {
    const block = blockAt(cues, cycles, cue, lap);
    if (!block || rows.some((r) => sameBlock(r.block, block))) continue;
    const inside = done.filter((d) => covers(block, d));
    rows.push({ block, name: blockName(block, cues, levels), on: inside.every((d) => d.work.outOfOrder) });
  }
  return rows.filter((r) => !rows.some((x) => x !== r && x.on && within(r.block, x.block)));
}

/** Whether one block is all in another. */
export const within = (a, b) => a.from >= b.from && a.to <= b.to && (b.lap === undefined || b.lap === a.lap);

/**
 * The times of a record with these blocks marked. From the first movement of one to its last
 * everything becomes one time, rests between them too. What came before and after keeps its own.
 *
 *   placeOf(work)   where a piece of work stands in the workout, `{ cue, lap }`, or nothing
 */
export function outOfOrder(times, blocks, placeOf) {
  let out = times;
  const was = new Map();
  const place = (w) => placeOf(was.get(w) ?? w);
  for (const block of blocks) {
    const marked = (w) => w.text !== 'rest' && !!place(w) && covers(block, place(w));
    const is = (t) => t.work.some(marked);
    const [first, last] = [out.findIndex(is), out.findLastIndex(is)];
    if (first < 0) continue;
    const all = out.slice(first, last + 1);
    // How a time was split by an estimate stands only while it is the same time.
    const alone = all.length === 1;
    out = [...out.slice(0, first), {
      seconds: all.reduce((n, t) => n + t.seconds, 0),
      work: all.flatMap((t) => t.work).map((w) => {
        const { about, ...rest } = w;
        const now = { ...(alone ? w : rest), ...(marked(w) ? { outOfOrder: true } : {}) };
        was.set(now, was.get(w) ?? w);
        return now;
      }),
      ...(all.some((t) => t.unfinished) ? { unfinished: true } : {}),
      ...(all.every((t) => t.skipped) ? { skipped: true } : {}),
    }, ...out.slice(last + 1)];
  }
  return out;
}

/** The same with the mark taken off. The time stays shared: where one ended was not kept. */
export const inOrder = (times, block, placeOf) => times.map((t) => ({
  ...t, work: t.work.map((w) => {
    const at = placeOf(w);
    if (!w.outOfOrder || !at || !covers(block, at)) return w;
    const { outOfOrder: _, ...rest } = w;
    return rest;
  }),
}));
