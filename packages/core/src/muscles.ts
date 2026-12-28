/**
 * What a workout works, and in what order.
 *
 * This is the layer the goal rules stand on. "Don't hit the same muscle twice
 * in a row" and "ramp the pulling volume week over week" are both questions
 * about muscles, and neither the AST nor the timeline knows anything about
 * muscles — they know movement names. Here is where a name becomes a set of
 * muscles, and where a timeline becomes something a constraint can be checked
 * against.
 *
 * Two honest limits, stated here because every number below inherits them:
 *
 * 1. Attribution is editorial, not measured. It comes from exercise catalogues
 *    that assigned muscles by inspection. `support` says how many independently
 *    agreed, which is the closest thing to a confidence figure available, and
 *    `minSupport` lets a caller demand more than one opinion.
 *
 * 2. Volume is not comparable across movements. A rep of a deadlift and a rep
 *    of a sit-up both count as one, so per-muscle totals are useful for trend
 *    and balance within a similar workout and misleading between dissimilar
 *    ones. Nothing here converts reps to load; that would need a 1RM and a
 *    physiological model, and inventing one would make the numbers look more
 *    authoritative than they are.
 */

import type { Unit } from './ast.ts';
import {
  cycleLength, timesRun, type Timeline, type TimelineGroup, type TimelineItem, type TimelineStep,
} from './timeline.ts';
import type { Registry } from './fold.ts';
import { canonicalRegistry } from './registry.ts';
import { stepVolume, type MovementVolume } from './volume.ts';
import { loadKilograms } from './units.ts';
import { required, type MuscleRecord } from './env.ts';

export type Muscle = MuscleRecord;

let vocab: Map<string, Muscle> | undefined;
let vocabFrom: unknown;

/** The closed muscle set, in the order the host declared it. */
export function muscles(): Map<string, Muscle> {
  const data = required('muscles');
  if (!vocab || vocabFrom !== data) {
    vocab = new Map(data.map((m) => [m.id, { id: m.id, name: m.name, region: m.region }]));
    vocabFrom = data;
  }
  return vocab;
}

export interface Attribution {
  /** Muscles the movement is for. */
  primary: string[];
  /** Muscles it also demands. */
  secondary: string[];
}

export interface AttributionOptions {
  registry?: Registry;
  /**
   * Discard muscles fewer than this many sources named. The default of 1 keeps
   * everything; 2 keeps only what two catalogues independently agreed on, which
   * cuts the long tail of single-source claims — a movement listed as working
   * nine muscles usually has one source to thank for six of them.
   *
   * Clamped to the number of sources that said anything about the movement, so
   * asking for corroboration does not delete the movements with none to give.
   * Most of the CrossFit and strongman vocabulary appears in one catalogue only.
   */
  minSupport?: number;
}

/** The muscles a movement works, or undefined when the name resolves to nothing. */
export function musclesFor(movement: string, opts: AttributionOptions = {}): Attribution | undefined {
  const reg = opts.registry ?? canonicalRegistry();
  const res = reg.resolve(movement);
  if (res.status !== 'ok') return undefined;
  const m = res.entry.muscles;
  if (!m) return undefined;

  const min = Math.min(opts.minSupport ?? 1, m.sources ?? 1);
  const known = muscles();
  const keep = (xs: string[] | undefined) => (xs ?? []).filter((id) => {
    if (!known.has(id)) return false;
    if (min <= 1) return true;
    // No support record means the claim predates the counting, not that it has
    // none — treat it as a single source rather than discarding it silently.
    const s = m.support?.[id];
    return (s ? s[0] + s[1] : 1) >= min;
  });

  const primary = keep(m.primary);
  const secondary = keep(m.secondary);
  if (!primary.length && !secondary.length) return undefined;
  return { primary, secondary };
}

/**
 * One step's worth of muscle work, in the order the workout is written.
 *
 * `path` is the chain of group indices that reach the step, so two exposures
 * sharing a prefix are in the same block. `cycle` names the innermost enclosing
 * group that repeats: within it, the last exposure runs immediately before the
 * first again, which is an adjacency a straight reading of the list misses.
 */
export interface Exposure {
  index: number;
  movement: string;
  quantity: Unit;
  primary: string[];
  secondary: string[];
  path: number[];
  cycle?: { path: number[]; rounds?: number };
  /**
   * The outermost enclosing group whose items have no prescribed order, if any.
   * Two exposures sharing one are not before or after each other at all.
   */
  unordered?: number[];
  /** How many times this step runs: enclosing bounded repeats multiplied out. */
  rounds: number;
  /** This step's work, once. Multiply by `rounds` for the total. */
  volume: MovementVolume;
  /**
   * What was on the bar, in kilograms — the heaviest absolute load the step
   * carries, or absent where there is none the language can convert.
   *
   * **Not part of `volume`, and that is the point.** Everything in
   * `MovementVolume` is work done and adds up: two rounds of ten is twenty reps.
   * A load does not — three sets at 100kg is not 300kg of anything — so it is a
   * property of the exposure rather than a quantity of it, and `rounds` never
   * multiplies it. See `amountFor` in `goals.ts`, which maxes this where it sums
   * everything else.
   *
   * On a workout this is the prescribed load; on an execution it is what the
   * athlete used, because a result writes its loads onto the steps before
   * anything is compiled (`instantiate` in `result.ts`). That difference is the
   * class/instantiation split, settled 2026-08-19, and neither layer has to know
   * which it is looking at.
   */
  load?: number;
  /** True when the amount is open-ended, so any total containing it is a floor. */
  open: boolean;
  /** True when the step resolved to no muscle data at all. */
  unattributed: boolean;
}

export interface Exposures {
  list: Exposure[];
  /** Movement names that resolved to nothing, once each. Every total below is short by these. */
  unresolved: string[];
}

/** Groups whose contents run more than once, so their end abuts their start. */
const REPEATING = new Set(['repeat', 'amrap', 'clock', 'attempts', 'build']);

/**
 * How many times a group comes round to its own start. For `min 1:` / `min 2:`
 * under an EMOM that is passes through the cycle and not intervals: three minutes
 * of three entries end where they end, and nothing follows the last.
 */
const passes = (g: TimelineGroup): number | undefined =>
  g.rounds === undefined ? undefined : Math.ceil(g.rounds / (cycleLength(g) ?? 1));

export function exposures(t: Timeline, opts: AttributionOptions = {}): Exposures {
  const list: Exposure[] = [];
  const unresolved = new Set<string>();

  const walk = (
    item: TimelineItem, path: number[],
    cycle: Exposure['cycle'], unordered: number[] | undefined, rounds: number,
  ) => {
    if (item.kind === 'rest') return;
    if (item.kind === 'step') {
      const a = musclesFor(item.movement, opts);
      if (!a && item.movement) unresolved.add(item.movement);
      const { volume, open } = stepVolume(item);
      list.push({
        index: list.length,
        movement: item.movement,
        quantity: item.quantity,
        primary: a?.primary ?? [],
        secondary: a?.secondary ?? [],
        path,
        cycle,
        unordered,
        rounds,
        volume,
        load: heaviest(item),
        open,
        unattributed: !a,
      });
      return;
    }
    // A tally block has no prescribed order, so nothing inside it is "before"
    // anything else and adjacency questions do not apply. It still contributes
    // volume; it just cannot be sequenced. The outermost such group wins: once
    // you are inside an unordered region, order below it is moot.
    const nowUnordered = item.freeOrder ? unordered ?? path : unordered;
    const inner = item.freeOrder ? undefined
      : REPEATING.has(item.type) ? { path, rounds: passes(item) }
      : cycle;
    const bounded = item.rounds !== undefined && !item.untilFailure
      && (item.type === 'repeat' || item.type === 'attempts' || item.type === 'clock');
    const factor = bounded ? rounds * item.rounds! : rounds;
    item.items.forEach((c, i) =>
      walk(c, [...path, i], inner, nowUnordered, bounded ? rounds * timesRun(item, c) : rounds));
    (item.interrupt?.items ?? []).forEach((c, i) => walk(c, [...path, -1 - i], inner, nowUnordered, factor));
  };

  walk(t.root, [], undefined, undefined, 1);
  return { list, unresolved: [...unresolved] };
}

/**
 * The heaviest load a step states, in kilograms.
 *
 * Heaviest rather than first because a step may carry more than one load target
 * only by having been given one — a division's, then an execution's — and
 * `withTargets` replaces by kind, so in practice there is one. Taking a maximum
 * rather than trusting that is one line and cannot be wrong.
 */
function heaviest(step: TimelineStep): number | undefined {
  let kg: number | undefined;
  for (const t of step.targets) {
    if (t.kind !== 'load') continue;
    const v = loadKilograms(t.load);
    if (v !== undefined) kg = Math.max(kg ?? 0, v);
  }
  return kg;
}

const inside = (e: Exposure, p: number[]) =>
  e.cycle !== undefined && p.length <= e.cycle.path.length
    && p.every((v, i) => v === e.cycle!.path[i]);

/**
 * Ordered pairs no more than `gap` exposures apart, including the wrap from the
 * end of a repeating group back to its start.
 *
 * The wrap is the whole point. Without it, "no muscle twice in a row" passes a
 * round that ends and begins on the same muscle — which, since the round runs
 * again immediately, is exactly the case the rule exists to catch. A group's
 * exposures are contiguous in the list, so the linear pass covers everything
 * except the pairs that cross the seam, and those are added on the ring.
 */
export function within(list: Exposure[], gap = 1): [Exposure, Exposure][] {
  const pairs: [Exposure, Exposure][] = [];
  const seenPair = new Set<string>();
  // Two exposures inside the same unordered group are not before or after each
  // other, so no rule about what follows what can speak to them.
  const comparable = (a: Exposure, b: Exposure) =>
    !(a.unordered && b.unordered && a.unordered.join() === b.unordered.join());
  const push = (a: Exposure, b: Exposure) => {
    const key = `${a.index}>${b.index}`;
    if (a === b || seenPair.has(key) || !comparable(a, b)) return;
    seenPair.add(key);
    pairs.push([a, b]);
  };

  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j <= i + gap && j < list.length; j++) push(list[i], list[j]);
  }

  const seenGroup = new Set<string>();
  for (const e of list) {
    if (!e.cycle || e.cycle.rounds === 1) continue;
    const key = e.cycle.path.join(',');
    if (seenGroup.has(key)) continue;
    seenGroup.add(key);
    const members = list.filter((x) => inside(x, e.cycle!.path));
    const n = members.length;
    if (n < 2) continue;
    for (let i = 0; i < n; i++) {
      for (let d = 1; d <= gap; d++) {
        const j = (i + d) % n;
        if (j > i) continue;   // the linear pass already had this one
        push(members[i], members[j]);
      }
    }
  }
  return pairs;
}

/** Consecutive pairs. `within(list, 1)`, which is the common case by far. */
export function adjacent(list: Exposure[]): [Exposure, Exposure][] {
  return within(list, 1);
}

export interface MuscleLoad {
  muscle: string;
  region: Muscle['region'];
  /** Work from steps where this muscle is a primary mover. */
  primary: MovementVolume;
  /** Work from steps where it assists. */
  secondary: MovementVolume;
  /** How many steps involved it at either level. */
  exposures: number;
}

export interface MuscleLoadReport {
  byMuscle: Record<string, MuscleLoad>;
  byRegion: Record<string, MovementVolume>;
  /** True when some part of the workout has no fixed amount, so totals are floors. */
  unbounded: boolean;
  unresolved: string[];
}

const zero = (): MovementVolume => ({ reps: 0, distanceM: 0, calories: 0, seconds: 0 });
const addInto = (a: MovementVolume, b: MovementVolume, times = 1) => {
  a.reps += b.reps * times;
  a.distanceM += b.distanceM * times;
  a.calories += b.calories * times;
  a.seconds += b.seconds * times;
};

/**
 * Work attributed to each muscle, with rounds counted.
 *
 * Primary and secondary are reported apart rather than combined behind a
 * weighting, because any weight would be a guess. A caller that wants one
 * number can pick its own.
 */
export function muscleLoad(t: Timeline, opts: AttributionOptions = {}): MuscleLoadReport {
  const known = muscles();
  const byMuscle: Record<string, MuscleLoad> = {};
  const byRegion: Record<string, MovementVolume> = {};
  const unresolved = new Set<string>();
  let unbounded = false;

  const slot = (id: string): MuscleLoad => (byMuscle[id] ??= {
    muscle: id, region: known.get(id)!.region, primary: zero(), secondary: zero(), exposures: 0,
  });

  const step = (s: TimelineStep, times: number) => {
    const a = musclesFor(s.movement, opts);
    if (!a) { if (s.movement) unresolved.add(s.movement); return; }
    const { volume: v, open } = stepVolume(s);
    if (open) unbounded = true;
    for (const [ids, level] of [[a.primary, 'primary'], [a.secondary, 'secondary']] as const) {
      for (const id of ids) {
        const m = slot(id);
        addInto(m[level], v, times);
        m.exposures += times;
        addInto(byRegion[known.get(id)!.region] ??= zero(), v, times);
      }
    }
  };

  const walk = (item: TimelineItem, times: number) => {
    if (item.kind === 'rest') return;
    if (item.kind === 'step') return step(item, times);

    let repeats = false;
    switch (item.type) {
      case 'repeat':
      case 'attempts':
      case 'clock':
        // An unbounded repeat still exposes its muscles; it just cannot say how
        // many times. Counting the contents once keeps the balance question
        // answerable and makes the total a floor, which `unbounded` announces.
        if (item.rounds === undefined || (item.type === 'clock' && item.untilFailure)) unbounded = true;
        else repeats = true;
        break;
      case 'amrap':
      case 'build':
        unbounded = true;
        break;
    }
    for (const c of item.items) walk(c, repeats ? times * timesRun(item, c) : times);
    for (const c of item.interrupt?.items ?? []) walk(c, repeats ? times * item.rounds! : times);
  };

  walk(t.root, 1);
  return { byMuscle, byRegion, unbounded, unresolved: [...unresolved] };
}
