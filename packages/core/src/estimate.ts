/**
 * Where a time that several movements share most likely falls between them.
 *
 * Somebody who forgets a press leaves `together in 2:50:` over two or three movements
 * (`result.ts`). Nobody saw where one ended, and the other rounds say a lot about it. What
 * comes out of here is a guess and stays one: it is offered to the person, written only
 * once they take it, and then as `about 1:10` under the time that was measured.
 *
 * **The method** is the plainest one that did well on sessions with times taken out
 * (`test/estimate.test.ts`, and the figures in DEC-085):
 *
 * 1. A movement's pace is its time for a rep (a meter, a calorie) in the rounds where it was
 *    timed by itself, and the middle one of those, so that one long break does not move it.
 * 2. The session as a whole slows down, or doesn't, and each pace is taken at the moment
 *    the shared time was.
 * 3. What the movements should have taken is stretched to what they did take. That is why
 *    the parts always add up, and why a pace that is a little off for all of them costs nothing.
 *
 * One movement that was never timed by itself gets what the others leave. Two of them can't
 * be told apart, and then there is no estimate: `untimed` names them.
 *
 * An estimate is never evidence for another one. Only times somebody measured are read.
 */

import { isShared, type resultData, type Result, type ResultTime } from './result.ts';
import type { Unit } from './ast.ts';

export type ResultData = ReturnType<typeof resultData>;
type Done = ResultData['movements'][number];

/** One shared time, and what can be said of how it splits. */
export interface Split {
  /** Which shared time of the record, as `together.group` in `resultData`. */
  group: number;
  seconds: number;
  /** The places of its movements in `data.movements`. */
  items: number[];
  /** Whole seconds for each of them, adding up to `seconds`. Absent where there is too little to go on. */
  parts?: number[];
  /** How many times each was timed by itself elsewhere in the session. */
  timed: number[];
  /** The movement that got what the others left, as nothing else says how long it takes. */
  left?: string;
  /** Without parts: the movements nobody ever timed by themselves. None means the others alone fill the time. */
  untimed?: string[];
  /** What the movements come to at their usual pace, where that is far from what was measured. */
  usually?: number;
  /** The same movements in rounds that were timed, split the same way: how far off a part was, and how many there were. */
  tried?: { off: number; times: number };
}

const METERS: Record<string, number> = { km: 1000, mi: 1609, ft: 0.3, yd: 0.9 };

/** How much of a movement there was, in the unit its pace is counted in. */
function sizeOf(q: Unit | null | undefined): { unit: string; n: number } {
  switch (q?.kind) {
    case 'reps': case 'calories': case 'floor': return { unit: q.kind === 'floor' ? 'reps' : q.kind, n: q.value };
    case 'range': return { unit: 'reps', n: (q.min + q.max) / 2 };
    case 'distance': return { unit: 'm', n: q.value * (METERS[q.unit] ?? 1) };
    case 'duration': return { unit: 's', n: q.seconds };
    default: return { unit: '', n: 1 };
  }
}
const size = (m: Done) => Math.max(sizeOf(m.quantity).n, 1e-6);
/** What a movement is the same as in another round. Calories and meters on one rower have a pace each. */
const keyOf = (m: Done) => (m.kind === 'rest' ? 'rest' : `${m.movement} ${sizeOf(m.quantity).unit}`);
export const nameOf = (m: Done) => (m.kind === 'rest' ? 'Rest' : m.movement ?? m.text);
/** A clock ends it, so it does not slow down. */
const clocked = (m: Done) => m.kind === 'rest' || m.quantity?.kind === 'duration';
/** Measured, by itself and to its end: the only thing an estimate may rest on. */
const measured = (m: Done) => m.seconds !== null && m.finished && !m.skipped;

/** The fastest anybody goes, as `least` in the board's `session.js` has it. */
const least = (m: Done) => (sizeOf(m.quantity).unit === 'reps' || sizeOf(m.quantity).unit === 'calories' ? size(m) / 3
  : sizeOf(m.quantity).unit === 'm' ? size(m) / 20 : 1);

/** How hard the slowing down of a few rounds is believed. Nothing is made of two. */
const DOUBT = 0.3;
/** The least of a shared time that what is left over may be. Under that it is mostly the error in the others. */
const LEFT = 0.15;
/** How far from the usual a shared time has to be before it is worth saying. */
const FAR = 1.5;

const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
const mean = (all: number[]) => sum(all) / all.length;
function middle(all: number[]): number {
  const s = [...all].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
}

/** What each movement would usually take, from the times that `known` lets through. */
function paces(data: ResultData, known: (m: Done, i: number) => boolean) {
  const all = data.movements;
  const at = (i: number) => (i + 0.5) / all.length;
  const seen = new Map<string, { at: number; pace: number }[]>();
  all.forEach((m, i) => {
    if (!known(m, i)) return;
    const list = seen.get(keyOf(m)) ?? [];
    seen.set(keyOf(m), [...list, { at: at(i), pace: Math.log(Math.max(m.seconds!, 0.5) / size(m)) }]);
  });
  // One slope for the whole session, each movement measured against itself.
  let [xy, xx] = [0, DOUBT];
  for (const m of new Map(all.filter((m) => !clocked(m)).map((m) => [keyOf(m), m])).keys()) {
    const list = seen.get(m) ?? [];
    const [x, y] = [mean(list.map((o) => o.at)), mean(list.map((o) => o.pace))];
    for (const o of list) { xy += (o.at - x) * (o.pace - y); xx += (o.at - x) ** 2; }
  }
  const slope = xy / xx;
  return {
    times: (i: number) => seen.get(keyOf(all[i]))?.length ?? 0,
    usual(i: number): number | undefined {
      const list = seen.get(keyOf(all[i]));
      if (!list) return all[i].quantity?.kind === 'duration' ? size(all[i]) : undefined;
      const by = clocked(all[i]) ? 0 : slope;
      return size(all[i]) * Math.exp(middle(list.map((o) => o.pace + by * (at(i) - o.at))));
    },
  };
}

/** Whole seconds in these proportions, adding up to the total, and at least one for each. */
function whole(weights: number[], total: number): number[] {
  const all = sum(weights);
  const exact = weights.map((w) => (all ? (w * total) / all : total / weights.length));
  const out = exact.map(Math.floor);
  const order = out.map((_, i) => i).sort((a, b) => (exact[b] - out[b]) - (exact[a] - out[a]));
  for (let k = 0, over = total - sum(out); k < over; k++) out[order[k]]++;
  for (let none = out.indexOf(0); none >= 0; none = out.indexOf(0)) { out[none]++; out[out.indexOf(Math.max(...out))]--; }
  return out;
}

/** One stretch of movements with one time over them. */
function split(data: ResultData, items: number[], seconds: number, known: (m: Done, i: number) => boolean): Omit<Split, 'group' | 'tried'> {
  const all = data.movements;
  const { usual, times } = paces(data, known);
  const is = { seconds, items, timed: items.map(times) };
  const should = items.map(usual);
  const open = items.filter((_, k) => should[k] === undefined);
  const untimed = [...new Map(open.map((i) => [keyOf(all[i]), nameOf(all[i])])).values()];
  const last = items[items.length - 1];
  const cut = !all[last].finished;
  const rest = sum(should.map((s) => s ?? 0));
  // Work that was cut off is unknown too, whatever its pace: nobody knows how much of it there was.
  const canTell = !open.length || (untimed.length === 1 && rest > 0 && (!cut || (open.length === 1 && open[0] === last)));
  if (!canTell) return { ...is, untimed };
  if (seconds < items.length) return { ...is, untimed: [] };

  let left: string | undefined;
  const weights = should as number[];
  const short = { ...is, untimed: [] };
  if (open.length) {
    const spare = seconds - rest;
    if (spare < LEFT * seconds || spare < sum(open.map((i) => least(all[i])))) return short;
    items.forEach((i, k) => { if (should[k] === undefined) weights[k] = (spare * size(all[i])) / sum(open.map((j) => size(all[j]))); });
    left = untimed[0];
  } else if (cut) {
    // Stopped partway, so its pace says only how long it can have been at the most.
    const spare = seconds - (rest - weights[items.length - 1]);
    if (spare <= 0) return short;
    weights[items.length - 1] = Math.min(weights[items.length - 1], spare);
  }
  const usually = sum(weights);
  const far = Math.max(usually / seconds, seconds / usually) > FAR;
  // What a clock ends takes its time however hard the day was, so the others are stretched without it.
  const byClock = sum(weights.filter((_, k) => clocked(all[items[k]])));
  const stretch = (seconds - byClock) / (usually - byClock);
  const even = byClock === usually || Math.max(stretch, 1 / stretch) > FAR || stretch <= 0;
  const now = even ? weights : weights.map((w, k) => (clocked(all[items[k]]) ? w : w * stretch));
  return { ...is, parts: whole(now, seconds), ...(left ? { left } : {}), ...(far ? { usually: Math.round(usually) } : {}) };
}

/**
 * Every shared time of a record, with the likeliest split where the rest of the session says enough.
 * Work done out of order and stopped partway is left out: nobody knows which of it was done.
 */
export function splitsOf(data: ResultData): Split[] {
  const groups = new Map<number, number[]>();
  data.movements.forEach((m, i) => {
    if (m.together && !m.skipped) groups.set(m.together.group, [...(groups.get(m.together.group) ?? []), i]);
  });
  const cut = (items: number[]) => items.some((i) => data.movements[i].outOfOrder && !data.movements[i].finished);
  return [...groups].filter(([, items]) => items.length > 1 && !cut(items)).map(([group, items]) => {
    const is = { group, ...split(data, items, data.movements[items[0]].together!.seconds, measured) };
    return is.parts && !is.left && data.movements[items[items.length - 1]].finished ? { ...is, ...tried(data, items) } : is;
  });
}

/** The same movements where they were timed one by one, split as if they had not been. */
function tried(data: ResultData, items: number[]): Pick<Split, 'tried'> {
  const all = data.movements;
  const like = items.map((i) => keyOf(all[i])).join('\n');
  const off: number[] = [];
  let times = 0;
  for (let from = 0; from + items.length <= all.length; from++) {
    const at = items.map((_, k) => from + k);
    if (!at.every((i) => measured(all[i])) || at.map((i) => keyOf(all[i])).join('\n') !== like) continue;
    const { parts } = split(data, at, sum(at.map((i) => all[i].seconds!)), (m, i) => measured(m) && !at.includes(i));
    if (!parts) continue;
    times++;
    off.push(...parts.map((p, k) => Math.abs(p - all[at[k]].seconds!)));
  }
  return times ? { tried: { off: Math.max(1, Math.round(mean(off))), times } } : {};
}

/** A movement each time it came round, for its trend. */
export interface TrendTime {
  /** Its place in `data.movements`. */
  at: number;
  text: string;
  /** The round it was in, outermost first. */
  rounds: Done['rounds'];
  /** Measured by itself. Null where it wasn't. */
  seconds: number | null;
  finished: boolean;
  skipped: boolean;
  /** Seconds for a rep, a meter or a calorie are these, over this. */
  size: number;
}

/** The same movement as the one at this place, in order, every time it came round. */
export function trendOf(data: ResultData, place: number): TrendTime[] {
  const key = keyOf(data.movements[place]);
  return data.movements.flatMap((m, at) => (keyOf(m) === key
    ? [{ at, text: m.text, rounds: m.rounds, seconds: m.seconds, finished: m.finished, skipped: m.skipped, size: size(m) }] : []));
}

/**
 * One part changed by hand. The others take up the difference in proportion, the ones in
 * `held` last, because somebody set those too. The sum is the time that was measured, always.
 */
export function adjust(parts: number[], i: number, to: number, held: ReadonlySet<number> = new Set()): number[] {
  const total = sum(parts);
  const others = parts.map((_, k) => k).filter((k) => k !== i);
  let free = others.filter((k) => !held.has(k));
  const stay = (list: number[]) => sum(others.filter((k) => !list.includes(k)).map((k) => parts[k]));
  const fits = (list: number[]) => list.length > 0 && total - stay(list) - to >= list.length;
  if (!fits(free)) free = others;
  const is = Math.min(Math.max(1, Math.round(to)), total - stay(free) - free.length);
  const shares = whole(free.map((k) => parts[k]), total - stay(free) - is);
  return parts.map((p, k) => (k === i ? is : free.includes(k) ? shares[free.indexOf(k)] : p));
}

/** The record with these estimates in it, by the shared time they are of, and no others. */
export function withEstimates(r: Result, parts: ReadonlyMap<number, number[]>): Result {
  let group = 0;
  return { ...r, times: r.times.map((t) => {
    const is = isShared(t) ? parts.get(++group) : undefined;
    return { ...t, work: t.work.map(({ about, ...w }, i) => (is ? { ...w, about: is[i] } : w)) };
  }) };
}

/**
 * Times measured again, with the estimates of every shared time that has stayed what it was. It is
 * found by when it began, since other times may have become one.
 */
export function keepEstimates(was: ResultTime[], now: ResultTime[]): ResultTime[] {
  const began = (times: ResultTime[]) => { let at = 0; return times.map((t) => { at += t.seconds; return at - t.seconds; }); };
  const same = (a: ResultTime, b: ResultTime) => a.seconds === b.seconds && a.work.length === b.work.length
    && a.work.every((w, i) => w.text === b.work[i].text);
  const [from, to] = [began(was), began(now)];
  return now.map((t, i) => {
    const old = was.find((o, k) => from[k] === to[i] && same(o, t));
    // One that was taken out stays out as well.
    return old ? { ...t, work: t.work.map(({ about, ...w }, k) => ({ ...w, ...(old.work[k].about === undefined ? {} : { about: old.work[k].about }) })) } : t;
  });
}
