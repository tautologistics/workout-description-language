/**
 * A timeline, laid out as the ordered things an athlete actually does.
 *
 * The timeline is a tree: five rounds of a couplet is one group with two steps
 * in it. Running the workout is a walk through that tree — round one's thruster,
 * round one's pull-up, round two's thruster — and every display, timer and
 * runtime needs the walk rather than the tree.
 *
 * Three things this adds that the timeline leaves implicit:
 *
 * **Round context.** A cue knows it is round 2 of 5, and of which block, so a
 * display can say so without re-deriving it.
 *
 * **A source line.** Every cue points at the line that was written. A rep scheme
 * expands into three cues that all point at the one `21-15-9` line, because that
 * is the line a reader is looking at.
 *
 * **What repeats.** An AMRAP has no round count, so its cues are emitted once
 * and `loops` says to start again at the end. A display that expanded it would
 * have to invent a number.
 *
 * Nothing here starts a clock or holds a position. This is the script; who is
 * where in it is the runtime's business, and keeping them apart is what lets the
 * same script drive a screen, a watch, and a test.
 */

import type { Unit, Target } from './ast.ts';
import {
  quantityLabel, readAs, type Timeline, type TimelineItem, type TimelineStep, type Pacing, type GroupType,
} from './timeline.ts';
import { applyPerRound } from './units.ts';

/** Where a cue sits in the nesting, outermost first. */
export interface RoundContext {
  label: string;
  /** `ladder` is a rep scheme: `21-15-9` is three rounds, one per tier. */
  type: GroupType | 'ladder';
  /** 1-based. */
  round: number;
  /** Total rounds, when there is a number. Absent for an AMRAP or until-failure. */
  of?: number;
  /** Seconds from one round's start to the next, in a clock-driven block. */
  every?: number;
}

export interface Cue {
  index: number;
  kind: 'step' | 'rest';
  label: string;
  /** The source line this was written on, for a cursor. */
  line?: number;
  pacing: Pacing;
  /** Known duration. A timed cue ends by itself; everything else waits. */
  seconds?: number;
  movement?: string;
  quantity?: Unit;
  /**
   * The amount and the movement, and nothing prescribed about them: `21 Thrusters`
   * where the label is `21 Thrusters @ 95lb`, or `rest`. What a record of a session
   * writes beside a time, since the weight a file asks for is not one anybody lifted.
   */
  work?: string;
  /** The same for the nth round, where the count changes each round and nobody knows how many there are. */
  workAt?: (round: number) => string;
  /** What the step prescribes, for a reader that wants the weight and not the text. */
  targets?: Target[];
  /** Every movement the athlete may pick between, where the step offers a choice. */
  choices?: string[];
  rounds: RoundContext[];
}

export interface Run {
  cues: Cue[];
  /**
   * True when the cue list is one pass through something with no round count —
   * an AMRAP, an until-failure block. Reaching the end means starting again.
   */
  loops: boolean;
  /** The overall clock, when one bounds the workout. */
  window?: number;
  /**
   * The most the workout may take, when a cap bounds it.
   *
   * Not a total. `for time, cap 12min:` was reported as `totalSeconds`, which a
   * display reads as "this takes twelve minutes" where it means "you have at
   * most twelve" — an athlete who finishes in eight took eight. The cap and the
   * total are the same number only where the cap is also the length: a bare
   * AMRAP under one runs until it expires (spec §5.6).
   */
  cap?: number;
  /**
   * The parts that come round again, in order. A workout that is entirely an
   * AMRAP has one covering every cue; a buy-in around one has a cycle covering
   * only the middle, which is the difference `loops` cannot express.
   */
  cycles: Cycle[];
  /** Total seconds, when every cue is clock-bounded. */
  totalSeconds?: number;
  /** What could not be laid out in order, carried from compilation. */
  warnings: string[];
}

/** A stretch of the cue list that repeats until its clock or the athlete stops. */
export interface Cycle {
  label: string;
  window?: number;
  /** Cue indices, `from` inclusive and `to` exclusive. */
  from: number;
  to?: number;
}

export interface RunOptions {
  /**
   * Rounds to emit for a group with no fixed count, so an AMRAP can be shown as
   * a list rather than a loop. Default 0: emit one pass and set `loops`.
   */
  unboundedRounds?: number;
  /** Stop expanding past this many cues. A guard, not a feature. */
  maxCues?: number;
}

/**
 * `min 1:` / `min 2:` under an EMOM: different work on different intervals
 * (spec §5.5), so interval three of a pair is `min 1` again and not both.
 * Nothing when the block is not written that way.
 *
 * A `min 3: rest` is the whole of its interval, so it fires on the last one too.
 */
function minuteEntries(items: TimelineItem[]) {
  const minute = (i: TimelineItem) =>
    i.kind === 'group' ? Number(/^min (\d+)$/.exec(i.label)?.[1] ?? 0) : 0;
  if (!items.length || !items.every(minute)) return undefined;
  const length = Math.max(...items.map(minute));
  return {
    length,
    due: (round: number): TimelineItem[] => items
      .filter((i) => minute(i) === ((round - 1) % length) + 1)
      .map((i) => (i.kind !== 'group' ? i : {
        ...i, items: i.items.map((c) => (c.kind === 'rest' ? { ...c, afterLast: true } : c)),
      })),
  };
}

/** A step as the thing that was done, in the round it was done in. */
function workOf(s: TimelineStep, round = 1): string {
  const now = s.perRound && round > 1 ? applyPerRound(s.perRound, round - 1, s.quantity, s.targets)?.quantity : undefined;
  const quantity = now && !('value' in now && (now.value ?? 1) < 1) ? now : s.quantity;
  const said = (movement: string, q: Unit) => {
    const [amount, name] = [quantityLabel(q), readAs(movement, q)];
    return (q.kind === 'threshold' ? [name, amount] : [amount, name]).filter(Boolean).join(' ');
  };
  const alike = JSON.stringify(s.options?.[0]?.quantity);
  return [said(s.movement, quantity),
    ...(s.options ?? []).slice(1).map((o) => (JSON.stringify(o.quantity) === alike
      ? `or ${readAs(o.movement, quantity)}` : `or ${said(o.movement, o.quantity)}`)),
    s.laterality === 'per-side' ? `each ${s.limb ?? 'side'}` : '',
    s.side ? `${s.side} ${s.limb ?? 'arm'}` : '',
  ].filter(Boolean).join(' ');
}

/** Groups that run their contents more than once. */
const REPEATS: GroupType[] = ['repeat', 'amrap', 'clock', 'attempts', 'build'];

export function run(t: Timeline, opts: RunOptions = {}): Run {
  const maxCues = opts.maxCues ?? 2000;
  const cues: Cue[] = [];
  const warnings = [...t.warnings];
  let loops = false;
  let window: number | undefined;
  const cycles: Cycle[] = [];
  let truncated = false;

  /**
   * `window` and `loops` describe the *workout*, so only a group that spans the
   * whole of it may set them. A group is on the spine when it and every group
   * above it is an only child: an `AMRAP 20min:` alone is the workout and its
   * clock is the workout's clock, while the same block sitting between a run
   * and a row is one part of three.
   *
   * Hoisting from anywhere reported a buy-in, a 20-minute AMRAP and a buy-out
   * as a seven-cue loop on a 20-minute clock — which is neither the number of
   * cues that repeat nor a clock the run and the row are on.
   */
  const walk = (item: TimelineItem, rounds: RoundContext[], spine: boolean) => {
    if (cues.length >= maxCues) { truncated = true; return; }

    if (item.kind === 'step') {
      cues.push({
        index: cues.length, kind: 'step', label: item.label, line: item.line,
        pacing: item.pacing, seconds: item.seconds,
        movement: item.movement, quantity: item.quantity, work: workOf(item), targets: item.targets,
        ...(item.perRound ? { workAt: (n: number) => workOf(item, n) } : {}),
        choices: item.options?.map((o) => o.movement), rounds,
      });
      return;
    }
    if (item.kind === 'rest') {
      // A rest that only fires between rounds is not a cue after the last one.
      // A rep scheme's tiers are looked past, so its last tier keeps its rest,
      // as `estimate` counts it (known-debts.md).
      const last = rounds.findLast((r) => r.type !== 'ladder');
      if (!item.afterLast && last?.of !== undefined && last.round === last.of) return;
      cues.push({
        index: cues.length, kind: 'rest', label: item.label, line: item.line,
        pacing: item.pacing, seconds: item.seconds, work: 'rest', rounds,
      });
      return;
    }

    if (spine && item.window !== undefined) window ??= item.window;

    // A block written out round by round: each item is a round of the original,
    // so it carries that block's round context and not one of its own.
    if (item.unrolled) {
      const of = item.items.length;
      item.items.forEach((one, i) => {
        if (one.kind !== 'group') return;
        const inner = [...rounds, { label: item.label, type: item.unrolled!, round: i + 1, of, every: one.every }];
        for (const child of one.items) walk(child, inner, false);
      });
      return;
    }

    const repeats = REPEATS.includes(item.type);
    const bounded = repeats && item.rounds !== undefined && !item.untilFailure;
    // An unordered block still has to be shown in some order; the file's order is
    // the only one there is, and the label says it is not prescribed.
    const passes = bounded ? item.rounds!
      : repeats ? (opts.unboundedRounds || 1)
      : 1;
    if (spine && repeats && !bounded && !opts.unboundedRounds) loops = true;
    // Whether it spans everything or not, an unbounded repeat is worth knowing
    // about: the caller needs to say which part comes round again.
    if (repeats && !bounded && !opts.unboundedRounds) {
      cycles.push({ label: item.label, window: item.window, from: cues.length });
    }
    const startedAt = cues.length;
    const turns = item.type === 'clock' ? minuteEntries(item.items) : undefined;
    // With no count there is one pass to show, and it is every entry once.
    const every = turns && !bounded ? item.every && item.every * turns.length : item.every;

    for (let r = 1; r <= passes; r++) {
      const inner = repeats
        ? [...rounds, { label: item.label, type: item.type, round: r, of: bounded ? item.rounds : undefined, every }]
        : rounds;
      const onSpine = spine && item.items.length === 1;
      const children = turns && bounded ? turns.due(r) : item.items;
      for (const child of children) walk(child, inner, onSpine);
      // An interrupt is a periodic overlay rather than a position in the order;
      // it is emitted after the round's contents so it appears at all, and the
      // warning from compilation already says an ordered list misrepresents it.
      for (const child of item.interrupt?.items ?? []) walk(child, inner, false);
      if (cues.length >= maxCues) { truncated = true; return; }
    }
    const open = cycles[cycles.length - 1];
    if (open && open.from === startedAt && open.to === undefined) open.to = cues.length;
  };

  walk(t.root, [], true);
  if (truncated) warnings.push(`run truncated at ${maxCues} cues`);

  // Summing the cues answers a question the tree cannot once a caller has asked
  // for an unbounded block to be laid out flat, so the sum stands — but a cap
  // stops the clock whatever the cues add up to. Without this a fully-timed
  // workout under a five-minute cap reported eight minutes of work beside the
  // five minutes it is given, which is two rows contradicting each other.
  const summed = cues.every((c) => c.seconds !== undefined) && !loops
    ? cues.reduce((n, c) => n + (c.seconds ?? 0), 0)
    : undefined;
  // The cap is taken from the timeline rather than hoisted in the walk above,
  // because the rule is the same one and it is stated there: only a group on
  // the spine may speak for the workout.
  const cap = t.cap;
  const totalSeconds = summed === undefined ? t.estimatedSeconds
    : cap !== undefined ? Math.min(summed, cap)
    : summed;

  // The cap comes from the timeline rather than from this walk, because the
  // rule is the same one and it is stated there: only a group on the spine may
  // speak for the workout.
  return { cues, loops, window, cap, cycles, totalSeconds, warnings };
}

/**
 * How a round context reads on a display: `round 2/5`, or `round 2` where there
 * is no count.
 *
 * Three cases say nothing and are dropped. A block that runs once is not a round.
 * And the single pass emitted for an unbounded block is not "round 1" — an
 * AMRAP has no rounds until you have done some, and the runtime counts those.
 * A rep scheme's tier is left out because the cue's own count already says it.
 */
export function roundLabel(rounds: RoundContext[]): string {
  return rounds
    .filter((r) => r.type !== 'ladder' && r.of !== 1 && !(r.of === undefined && r.round === 1))
    .map((r) => `round ${r.round}${r.of ? `/${r.of}` : ''}`)
    .join(' · ');
}
