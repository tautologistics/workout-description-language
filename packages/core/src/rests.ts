/**
 * The rest between sets, where it is said once or left open (spec §6.1).
 *
 *     rest 2min between sets
 *     - 5x5 Back Squat @ 225lb
 *     - 3x10 Bent-Over Row @ 95lb
 *     superset x3:
 *       - 10 Curl @ 30lb
 *       - 10 Dip
 *
 * `withRests` writes it into the sets that take it, as `withLoads` does for a weight, so a
 * cue, a total, an export and the watch read ordinary rests and none of them knows of the
 * line. What a person gives for a rest with no length goes in the same way (`giveRests`).
 *
 * **Between sets, and nowhere else** (Chris, 2027-01-02): not between one exercise and the
 * next, and in a superset after each round of it and not between the exercises in it. Sets
 * are these, where no clock is on them:
 *
 * - a line with a set count, `5x5 Back Squat`;
 * - a block of `sets`, `superset x3`, attempts, or a rep scheme. And of `rounds`, where all
 *   that is in them is counted in reps, since that is the other word for it;
 * - lines under each other with one movement, which is how `5/3/1` is written.
 *
 * `5 rounds for time`, an AMRAP and an EMOM are no such thing, nor is a warm-up.
 */

import type { Block, Node, Rest, Step, Workout } from './ast.ts';
import { alternatives, mapAlternatives } from './options.ts';
import { depluralize, fold } from './fold.ts';
import { wdl } from './grammar/parser.ts';

/** One exercise, or one round of several, with sets to rest between. */
export interface RestPlace {
  /** The line of the workout it begins on. */
  line: number;
  /** What is done in it: `Back Squat`, `Curl + Dip`. */
  of: string;
  /** What the workout says: a length, `as needed`, or a rest with no length. Nothing where it says nothing. */
  rest?: Rest;
}

/** What somebody gave before the start, as the record writes it: for one place, or for all with no `of`. */
export interface ResultRest { of?: string; value: string; line: number }

/** Whether it says how long, in any way a rest can. */
const bounded = (r: Rest | undefined): boolean => !!r && !!(r.duration || r.dynamic || r.active || r.unknown);
/** Whether there is a length left to give: none is said, or `2-3min` leaves some room. */
export const isOpen = ({ rest }: RestPlace): boolean => !bounded(rest) || rest!.atLeast !== undefined;

const COUNTED = new Set(['reps', 'floor', 'range', 'max', 'maxEffort']);
const setsOf = (s: Step) => Math.max(1, ...alternatives(s).map((a) => a.sets ?? 1));
const stepsIn = (nodes: Node[]): Step[] => nodes.flatMap((n) => (n.node === 'step' ? [n] : n.node === 'block' ? stepsIn(n.children) : []));
const nameOf = (s: Step) => alternatives(s).map((a) => a.movement).join(' or ');
/** Where the last of it is written. */
const lastLine = (nodes: Node[]): number => Math.max(...nodes.map((n) => Math.max(n.line, ...(n.node === 'block' ? [lastLine(n.children)] : []))));
/** One exercise on two lines. The other arm of it is no other set. */
const keyOf = (s: Step) => `${alternatives(s).map((a) => depluralize(fold(a.movement))).join('|')} ${s.side ?? ''}`;

const isRepeat = (b: Block) => (b.type === 'repeat' || b.type === 'attempts' ? (b.count ?? 1) > 1 : b.type === 'ladder' && (b.scheme?.length ?? 1) > 1);
/** Whether there are sets in it: a line with a set count, or rounds. */
export const hasSets = (n: Node): boolean => (n.node === 'step' ? setsOf(n) > 1 : n.node === 'block' && (isRepeat(n) || n.children.some(hasSets)));
/** Blocks whose work is on a clock, or against one, or is no order to rest in. */
const UNFIT = new Set(['amrap', 'clock', 'work', 'cycleEntry', 'team', 'partnerRotation', 'tally', 'build', 'superset', 'complex']);
const isUnfit = (b: Block) => UNFIT.has(b.type) || b.score?.primary === 'time' || b.untilFailure
  || (b.type === 'section' && /^(?:warm|cool)[ -]?(?:up|down)\b/i.test(b.name ?? ''));
/** Whether a round of it is a set, and not one of a conditioning workout. */
const isSets = (b: Block) => b.type !== 'repeat' || b.flags.includes('sets')
  || stepsIn(b.children).every((s) => COUNTED.has(s.quantity.kind));

/** `superset:` over `3x10 Bench Press` and `3x10 Row` is three rounds of the two. */
function asRounds(b: Block): Block {
  const steps = b.children.filter((c) => c.node === 'step');
  const [first] = steps;
  const sets = first && setsOf(first);
  const last = b.children[b.children.length - 1];
  if (b.type !== 'superset' || steps.length < 2 || !(sets! > 1)
    || !b.children.every((c) => c.node === 'step' || (c.node === 'rest' && c === last))
    || !steps.every((s) => alternatives(s).every((a) => a.sets === sets))) return b;
  // A rest on the last line is the one after the round. One on an earlier line says what a superset isn't.
  if (steps.slice(0, -1).some((s) => s.rest)) return b;
  const final = steps[steps.length - 1];
  const rest = final.rest;
  if (rest && last.node === 'rest') return b;
  const once = (s: Step): Step => mapAlternatives(s, ({ sets: _, rest: __, ...a }) => a as Step);
  return {
    ...b, type: 'repeat', count: sets, flags: [...b.flags, 'sets', 'superset'],
    children: [...b.children.map((c) => (c.node === 'step' ? once(c) : c)), ...(rest ? [{ ...rest, line: final.line, under: final.line }] : [])],
  };
}

/** Every `superset:` with the sets on its lines as the rounds it is, for who reads the tree and not what `compile` makes of it. */
export function supersetsAsRounds(w: Workout): Workout {
  const walk = (n: Node): Node => (n.node === 'block' ? asRounds({ ...n, children: n.children.map(walk) }) : n);
  return { ...w, body: w.body.map(walk) };
}

/** The rest on a line with no sets for it to go between. */
function after(s: Step): Rest | undefined {
  const alts = alternatives(s);
  return alts.some((a) => (a.sets ?? 1) > 1) ? undefined : alts.find((a) => a.rest)?.rest;
}

/**
 * The workout with its sets and rests where they are done, in place of where they are said.
 *
 * A `superset:` with the sets on its lines is rounds of them. And `10 Back Squat, rest 3min`
 * with no sets is the squats and then the rest, as if `rest 3min` were the next line. So at
 * the end of a round it goes between the rounds, and after the last work of all there is
 * none. Where a line of its own follows, `rest 2min` under the last exercise of a superset,
 * that one is the rest there.
 */
function settled(w: Workout): Workout {
  const walk = (nodes: Node[], ends: boolean): Node[] => nodes.flatMap((n, i): Node[] => {
    const final = ends && i === nodes.length - 1;
    if (n.node === 'interrupt') return [{ ...n, body: walk(n.body, false) }];
    if (n.node === 'block') return [asRounds({ ...n, children: walk(n.children, final && !isRepeat(n) && !UNFIT.has(n.type)) })];
    if (n.node === 'rest' && n.under !== undefined && final) return [];
    const rest = n.node === 'step' ? after(n) : undefined;
    if (n.node !== 'step' || !rest) return [n];
    const work = mapAlternatives(n, ({ rest: _, ...a }) => a as Step);
    return final || nodes[i + 1]?.node === 'rest' ? [work] : [work, { ...rest, line: n.line, under: n.line, comments: [] }];
  });
  return { ...w, body: walk(w.body, true) };
}

/** `shared` is what the nearest line says of all sets, and `free` whether sets here are such sets. */
interface Scope { shared?: Rest; free: boolean }

/**
 * The workout with a rest at each place that has one. `give` is asked for each place where
 * sets follow each other, in order, and answers with the rest there, or none.
 */
function fill(w: Workout, give: (at: RestPlace) => Rest | undefined, pass: (b: Block) => void = () => {}): Workout {
  /** What is said there: its own, and the length of the one for all where its own has none. */
  const said = (own: Rest | undefined, { shared, free }: Scope) =>
    (own && (bounded(own) || !free || !shared) ? own : free && shared ? { ...shared, afterLast: own?.afterLast ?? false } : own);
  const put = (r: Rest | undefined, line: number, under = line): Rest | undefined => r && { ...r, line, under, comments: [] };

  const step = (s: Step, scope: Scope, run?: { rest?: Rest }): Step => {
    if (setsOf(s) < 2) return s;
    const own = alternatives(s).find((a) => a.rest)?.rest;
    if (!own && !scope.free) return s;
    const rest = run && !own ? run.rest : give({ line: s.line, of: nameOf(s), rest: said(own, scope) });
    return rest ? mapAlternatives(s, (a) => ((a.sets ?? 1) > 1 ? { ...a, rest: put(rest, s.line) } : a)) : s;
  };

  const walk = (nodes: Node[], scope: Scope, again: boolean): Node[] => {
    const out: Node[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.node === 'block') { out.push(block(n, scope, again)); continue; }
      if (n.node !== 'step') { out.push(n); continue; }
      // `5 Back Squat @ 65% TM` and `5 Back Squat @ 75% TM` under it are two sets.
      let end = i + 1;
      const isNext = (m: Node | undefined): m is Step => m?.node === 'step' && keyOf(m) === keyOf(n) && COUNTED.has(m.quantity.kind);
      if (scope.free && !again && isNext(n)) while (isNext(nodes[end])) end++;
      if (end === i + 1) { out.push(step(n, scope)); continue; }
      const run = { rest: give({ line: n.line, of: nameOf(n), rest: scope.shared }) };
      for (const s of nodes.slice(i, end) as Step[]) {
        const before = out[out.length - 1];
        if (s !== n && run.rest) out.push(put(run.rest, before.line)!);
        out.push(step(s, scope, run));
      }
      i = end - 1;
    }
    return out;
  };

  const block = (b: Block, scope: Scope, again: boolean): Block => {
    const free = scope.free && !isUnfit(b);
    const inside: Scope = { shared: b.rests ?? scope.shared, free };
    const rounds = isRepeat(b);
    const interval = b.children.some((c) => c.node === 'block' && c.type === 'work');
    if (!rounds || interval) return { ...b, children: walk(b.children, inside, again || rounds) };
    /** Sets inside it are the sets, and a round of it is not another one. */
    const within = b.children.some(hasSets);
    const last = b.children[b.children.length - 1];
    const own = last?.node === 'rest' ? last : undefined;
    const children = walk(own ? b.children.slice(0, -1) : b.children, inside, true);
    if (!own && free && scope.shared && !within && !isSets(b)) pass(b);
    if (!own && (!free || within || !isSets(b) || b.children.some((c) => c.node === 'rest') || !children.length)) return { ...b, children };
    const names = [...new Set(stepsIn(b.children).map(nameOf))];
    const rest = give({ line: b.line, of: names.join(' + '), rest: said(own, { shared: scope.shared, free }) });
    return { ...b, children: rest ? [...children, own ? { ...rest, line: own.line, under: own.under, comments: own.comments } : put(rest, b.line, lastLine(children))!] : children };
  };

  return { ...w, body: walk(w.body, { shared: w.rests, free: w.score?.primary !== 'time' }, false) };
}

/** Every place where sets follow each other, with the rest the workout gives it. */
export function restPlaces(w: Workout): RestPlace[] {
  const out: RestPlace[] = [];
  fill(settled(w), (at) => { out.push(at); return at.rest; });
  return out;
}

/** The lines that say a rest for all sets and have some, and the rounds such a line went past. */
export function restsTaken(w: Workout): { taken: number[]; passed: Block[] } {
  const passed: Block[] = [];
  const taken: number[] = [];
  fill(settled(w), (at) => { if (at.rest) taken.push(at.rest.line); return at.rest; }, (b) => passed.push(b));
  return { taken, passed };
}

/** The workout with the rest that is said of every set written in each of them. */
export const withRests = (w: Workout): Workout => fill(settled(w), (at) => at.rest);

// --- given before the start --------------------------------------------------

/** A length as somebody typed it, `2min` or `1:30`, or nothing where it is none. */
export function readRest(value: string): Rest | undefined {
  const got = wdl().tryRest(`rest ${value}`);
  return got.ok && bounded(got.value) ? got.value : undefined;
}

const spelled = (of: string) => of.split(/ or | \+ /i).map((n) => depluralize(fold(n))).join('|');

/**
 * Which entry a place takes: the one with its name, else the one for all. Where several
 * places have one name, as many entries go to them in order, and one entry to all of them.
 */
export function restFor(places: RestPlace[], given: ResultRest[]): (ResultRest | undefined)[] {
  const all = given.find((g) => g.of === undefined);
  return places.map((p, i) => {
    if (!isOpen(p)) return undefined;
    const named = given.filter((g) => g.of !== undefined && spelled(g.of) === spelled(p.of));
    const nth = places.slice(0, i).filter((x) => isOpen(x) && spelled(x.of) === spelled(p.of)).length;
    return (named.length > 1 ? named[nth] : named[0]) ?? all;
  });
}

/**
 * The workout with what was given where it leaves a rest open. What it says itself stays,
 * so a length given for all sets is for those that have none.
 */
export function giveRests(w: Workout, given: ResultRest[]): Workout {
  if (!given.length) return w;
  const entries = restFor(restPlaces(w), given);
  let n = 0;
  return fill(settled(w), (at) => {
    const entry = entries[n++];
    const rest = entry && readRest(entry.value);
    return rest ? { ...rest, afterLast: at.rest?.afterLast ?? false } : at.rest;
  });
}
