/**
 * What is said of an estimate (`estimates.js`): which rounds it is about, what it rests on,
 * and why there is none. No DOM and no core, so `packages/core/test/estimate.test.ts` runs it.
 *
 *   split   one of `splitsOf` in the core's `estimate.ts`
 *   data    what `resultData` made of the record
 */
import { cap, clock, nameOf, roundName } from '../shared/times-view.js';

/** `A`, `A and B`, `A, B and C`. */
export const listed = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`);

/** Which rounds a shared time was in: `Round 4`, `Rounds 2 and 3`. Nothing for work in no round. */
export function whereOf(split, data) {
  const rounds = [...new Map(split.items.flatMap((i) => data.movements[i].rounds.slice(0, 1)).map((r) => [r.index, r])).values()];
  if (rounds.length < 2) return rounds.length ? roundName(rounds[0]) : '';
  const [first, last] = [rounds[0], rounds[rounds.length - 1]];
  if (first.name !== last.name) return `${roundName(first)} and ${roundName(last)}`;
  return `${cap(first.name)}s ${first.round} ${rounds.length > 2 ? 'to' : 'and'} ${last.round}`;
}

/** What an estimate rests on, in words, a sentence for each thing worth knowing. */
export function restsOn(split, data) {
  const names = [...new Map(split.items.map((i, k) => [nameOf(data.movements[i]), split.timed[k]]))];
  const timed = names.filter(([, n]) => n);
  const out = [];
  if (new Set(timed.map(([, n]) => n)).size > 1) {
    out.push(`Goes by the times each was timed alone: ${timed.map(([name, n]) => `${name} ${n}`).join(', ')}.`);
  } else if (timed.length) {
    const [[name, n]] = timed;
    out.push(`Goes by the ${n === 1 ? 'one time' : `${n} times`} ${names.length > 1 && timed.length === names.length ? 'each' : listed(timed.map(([x]) => x)) || name} was timed alone${n === 1 ? ', so it is rough' : ''}.`);
  }
  for (const [name, n] of names) if (!n && name !== split.left) out.push(`${name} gets the time the workout gives it.`);
  if (split.left) out.push(`${split.left} was never timed alone, so it gets what is left. That is a rougher guess.`);
  if (split.tried) {
    out.push(`Tried on the ${split.tried.times === 1 ? 'one other time' : `${split.tried.times} other times`} you did these, it was off by about ${clock(split.tried.off)} each.`);
  }
  if (split.usually) {
    out.push(`At that pace they come to ${clock(split.usually)}, and here they took ${clock(split.seconds)}. ${split.usually < split.seconds
      ? 'If there was a break in it, nobody knows where.' : 'So take it with care.'}`);
  }
  return out;
}

/** Why some shared times can't be split: a line for each reason, with how many it goes for. */
export function cannot(splits, data) {
  const why = new Map();
  for (const s of splits) {
    if (s.parts) continue;
    const text = s.untimed.length ? `${listed(s.untimed)} ${s.untimed.length > 1 ? 'were' : 'was'} never timed alone`
      : 'at their usual pace they would have taken longer than that';
    const where = whereOf(s, data);
    why.set(text, [...(why.get(text) ?? []), where ? where[0].toLowerCase() + where.slice(1) : `the ${clock(s.seconds)} together`]);
  }
  return [...why].map(([text, where]) => `Too little to go on for ${where.length > 3 ? `${where.length} shared times` : listed(where)}: ${text}.`);
}
