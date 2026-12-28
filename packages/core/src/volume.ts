/**
 * Total work in a compiled workout.
 *
 * This exists to be checked against the outside world. Round-tripping proves
 * the parser and formatter agree with each other, and validation proves no rule
 * of mine fires — neither says the interpretation is *right*. But how many
 * thrusters are in Fran is a fact that exists independently of this codebase,
 * so totals derived here can be compared against it.
 *
 * A misread rep scheme, an off-by-one in a ladder, a `reversed` step taking the
 * wrong tier, or a repeat count applied at the wrong level all change a total.
 */

import { timesRun, type Timeline, type TimelineItem, type TimelineStep } from './timeline.ts';
import { fold, depluralize } from './fold.ts';
import { loadKilograms } from './units.ts';

export interface MovementVolume {
  reps: number;
  distanceM: number;
  calories: number;
  seconds: number;
}

export interface Volume {
  /** Per movement, keyed by the name as written. */
  byMovement: Record<string, MovementVolume>;
  totals: MovementVolume;
  /** True when some part has no fixed amount — AMRAP, until-failure, max effort. */
  unbounded: boolean;
}

const TO_METRES: Record<string, number> = { m: 1, km: 1000, mi: 1609.344, ft: 0.3048, yd: 0.9144 };

const zero = (): MovementVolume => ({ reps: 0, distanceM: 0, calories: 0, seconds: 0 });

function addInto(target: MovementVolume, src: MovementVolume, times: number) {
  target.reps += src.reps * times;
  target.distanceM += src.distanceM * times;
  target.calories += src.calories * times;
  target.seconds += src.seconds * times;
}

/**
 * Optional filter, so a caller can ask a narrower question — "only work at or
 * above 50% of a 1RM", which is how powerlifting counts its number of lifts.
 * Without one, everything counts.
 */
export type StepFilter = (step: TimelineStep) => boolean;

/**
 * One step's work, in whichever dimension it is measured. `open` is true when
 * the step has no fixed amount — a max effort, an open-ended remainder — which
 * makes any total containing it a floor rather than a figure.
 */
export function stepVolume(step: TimelineStep): { volume: MovementVolume; open: boolean } {
  const v = zero();
  let open = false;
  const q = step.quantity;
  switch (q.kind) {
    case 'reps': v.reps = q.value; break;
    case 'range': v.reps = q.min; open = true; break;   // a range has no single total
    case 'calories': v.calories = q.value; break;
    case 'duration': v.seconds = q.seconds; break;
    case 'distance': v.distanceM = q.value * (TO_METRES[q.unit] ?? 1); break;
    case 'floor': v.reps = q.value; open = true; break;
    case 'max': case 'maxEffort': case 'open': case 'threshold': open = true; break;
  }
  if (step.perRound) open = true;   // ascending inside an unbounded repeat
  return { volume: v, open };
}

/** True when a step carries a percentage load at or above `min`. */
export function atOrAbove(min: number): StepFilter {
  return (s) => s.targets.some((t) =>
    t.kind === 'load' && t.load.kind === 'percent' && t.load.value >= min);
}

export function volume(t: Timeline, keep?: StepFilter): Volume {
  const byMovement: Record<string, MovementVolume> = {};
  const totals = zero();
  let unbounded = false;

  const walk = (item: TimelineItem, times: number) => {
    if (item.kind === 'rest') return;

    if (item.kind === 'step') {
      if (keep && !keep(item)) return;
      const { volume: v, open } = stepVolume(item);
      if (open) unbounded = true;
      const key = item.movement || '(unnamed)';
      byMovement[key] ??= zero();
      addInto(byMovement[key], v, times);
      addInto(totals, v, times);
      return;
    }

    // group
    let repeats = false;
    switch (item.type) {
      case 'repeat':
      case 'attempts':
        if (item.rounds === undefined) { unbounded = true; return; }
        repeats = true;
        break;
      case 'amrap':
      case 'build':
        unbounded = true;
        return;                       // contents repeat an unknown number of times
      case 'clock':
        if (item.untilFailure || item.rounds === undefined) { unbounded = true; return; }
        repeats = true;
        break;
      case 'team':
        // Shared totals are the work the team does, not per athlete.
        break;
    }
    // Asked of each child: a `min 2:` is due in some of the block's intervals.
    for (const c of item.items) walk(c, repeats ? times * timesRun(item, c) : times);
    for (const c of item.interrupt?.items ?? []) unbounded = true, walk(c, repeats ? times * item.rounds! : times);
  };

  walk(t.root, 1);
  return { byMovement, totals, unbounded };
}

/**
 * Reps of one movement, found by what the name means rather than how it is
 * spelt. `byMovement` is keyed by the name as written, and canonical text writes
 * `21 Thrusters` where a caller is likely to ask for `Thruster` — the same
 * movement, and `fold()` is what says so.
 */
export function repsOf(v: Volume, movement: string): number {
  const direct = v.byMovement[movement];
  if (direct) return direct.reps;
  // Depluralized on both sides: `fold` keeps the s, and the whole point is that
  // the plural and the singular are the same movement.
  const want = depluralize(fold(movement));
  for (const [name, m] of Object.entries(v.byMovement)) {
    if (depluralize(fold(name)) === want) return m.reps;
  }
  return 0;
}

// --- tonnage (G1, DEC-036) --------------------------------------------------

export interface Tonnage {
  /** Σ reps × load over the scored steps, in kilograms (every load converted once). */
  kg: number;
  /** Scored rep steps that stated no kilogram-resolvable load, so added nothing. */
  unloaded: string[];
}

/**
 * What an AMRAP scored, as the athlete reports it: whole rounds, plus the
 * rep-units done into the next one. The partial round is walked step by step
 * in order, so it needs the timeline and not just the totals.
 */
export interface AmrapProgress { rounds: number; reps?: number }

/**
 * Total tonnage: reps × load, summed over every step not marked `unscored`.
 *
 * - **Loads are read as written**, converted to kilograms once. `2x24kg` is the
 *   pair, 48kg (spec §3); a single `@ 50lb` is 50lb whatever `(both)` says,
 *   because laterality is about limbs and doubling a bare load would be a guess.
 * - **`unscored` adds nothing but still counts as work**: the step is performed,
 *   paces the round, and in a partial AMRAP round it still takes its reps off
 *   the count, so skipping the pull-ups cannot buy tonnage.
 * - **Only fixed rep counts contribute.** Calories, distance and time have no
 *   reps; a step with no kilogram load (a percentage, `heavy`, nothing) adds 0
 *   and is listed in `unloaded` rather than invented.
 * - **An open-ended block needs `amrap`** — the result's rounds + reps. Without
 *   it an AMRAP / build / until-failure group contributes nothing.
 */
export function tonnage(t: Timeline, amrap?: AmrapProgress): Tonnage {
  const out: Tonnage = { kg: 0, unloaded: [] };
  const stepKg = (s: TimelineStep): number | undefined => {
    for (const tg of s.targets) {
      if (tg.kind === 'load') { const kg = loadKilograms(tg.load); if (kg !== undefined) return kg; }
    }
    return undefined;
  };
  // One pass over a step list, taking at most `budget` rep-units (Infinity = all).
  // Returns the budget left, so a partial round can run across nested groups.
  const walk = (item: TimelineItem, times: number, budget: number): number => {
    if (item.kind === 'rest') return budget;
    if (item.kind === 'step') {
      const q = item.quantity;
      const units = q.kind === 'reps' ? q.value : q.kind === 'calories' ? q.value : 0;
      const take = Math.min(units * times, budget);
      if (q.kind === 'reps' && !item.flags.includes('unscored')) {
        const kg = stepKg(item);
        if (kg === undefined) { if (!out.unloaded.includes(item.movement)) out.unloaded.push(item.movement); }
        else out.kg += take * kg;
      }
      return budget - take;
    }
    let repeats = false;
    switch (item.type) {
      case 'repeat': case 'attempts':
        if (item.rounds === undefined) return budget;
        repeats = true; break;
      case 'clock':
        if (item.untilFailure || item.rounds === undefined) return budget;
        repeats = true; break;
      case 'amrap': case 'build': {
        if (!amrap) return budget;
        let left = budget;
        for (let r = 0; r < amrap.rounds; r++) for (const c of item.items) left = walk(c, times, left);
        let part = amrap.reps ?? 0;
        for (const c of item.items) part = walk(c, times, Math.min(part, left));
        return left;
      }
    }
    let left = budget;
    for (const c of item.items) left = walk(c, repeats ? times * timesRun(item, c) : times, left);
    return left;
  };
  walk(t.root, 1, Infinity);
  return out;
}
