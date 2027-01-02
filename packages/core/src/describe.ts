/**
 * What a list of workouts can be narrowed by: how a workout is done, and the
 * movements in it. The only place either is worked out, for the builder, the
 * loaders and a backfill alike. They can still name a movement differently, where
 * the database has one that the registry's files don't have yet.
 *
 * It says what the text says. A workout that states no clock and no score is
 * `untimed`, and nothing here guesses how long one takes.
 */
import { depluralize } from './fold.ts';
import { parse } from './parse.ts';
import { canonicalRegistry } from './registry.ts';
import { compile, type TimelineGroup, type TimelineItem, type TimelineStep } from './timeline.ts';

/** Raise it when the same text would be described differently, so that stored facts are written again. */
export const FACTS_VERSION = 2;

export type WorkoutFormat = 'for-time' | 'amrap' | 'intervals' | 'strength' | 'untimed' | 'other';

export interface Facts {
  v: number;
  format: WorkoutFormat;
  /**
   * The movements by name, as the registry titles them, one entry for each line
   * that differs. A line with a choice holds all it offers, so `Run or Row` is
   * one entry of two: the workout can be done without either, but not without both.
   */
  moves: string[][];
}

export function describe(source: string): Facts {
  const { workout } = parse(source);
  const t = compile(workout);
  return { v: FACTS_VERSION, format: formatOf(t.root, t.estimatedSeconds), moves: movesOf(t.root) };
}

const groupsIn = (g: TimelineGroup): TimelineGroup[] =>
  [g, ...g.items.flatMap((i) => (i.kind === 'group' ? groupsIn(i) : []))];

/** The parts of a workout: what is left once a block that only holds the rest is looked through. */
function parts(g: TimelineGroup): TimelineItem[] {
  return g.items.flatMap((i) => (i.kind === 'group' && i.type === 'sequence' && i.score?.primary !== 'time' ? parts(i) : [i]));
}

/** The steps a group repeats, through what only groups them, and not those of a block that repeats by itself. */
const stepsOf = (g: TimelineGroup): TimelineStep[] =>
  g.items.flatMap((i) => (i.kind === 'step' ? [i] : i.kind === 'group' && i.type === 'sequence' ? stepsOf(i) : []));

const repeats = (g: TimelineGroup) => (g.type === 'repeat' && (g.rounds ?? 1) > 1) || g.unrolled === 'repeat' || g.unrolled === 'ladder';
const COUNTED = new Set(['reps', 'floor', 'range', 'max', 'maxEffort']);

/**
 * Lifting, by what the text says of the load or the sets: attempts, a build, reps at a percentage of a
 * max or building up, or sets of reps. `500m Row @ 85% 2k pace` counts no reps and isn't lifting. `rounds`
 * of reps say nothing of the kind, and a set with a run in it isn't a lifter's.
 */
function isStrength(g: TimelineGroup): boolean {
  if (g.type === 'attempts' || g.type === 'build') return true;
  const steps = stepsOf(g);
  const ofAMax = (s: TimelineStep) => s.targets.some((t) => t.kind === 'load'
    && (t.load.kind === 'reference' || (t.load.kind === 'percent' && !!t.load.of)));
  if (steps.some((s) => COUNTED.has(s.quantity.kind) && (s.flags.includes('building') || ofAMax(s)))) return true;
  // `5x5 Back Squat` with no rest on it is five steps of the one line.
  if (g.items.some((s, n) => s.kind === 'step' && n > 0 && s.line !== undefined && s.line === g.items[n - 1].line && COUNTED.has(s.quantity.kind))) return true;
  return repeats(g) && /\bsets$/.test(g.label) && steps.length > 0 && steps.every((s) => COUNTED.has(s.quantity.kind));
}

/** The same distance again and again with a rest of a stated length between, which is intervals though no clock ends the work. */
function isRepeatedDistance(g: TimelineGroup): boolean {
  const inside = (i: TimelineItem): TimelineItem[] => (i.kind === 'group' && i.type === 'sequence' ? i.items.flatMap(inside) : [i]);
  return repeats(g) && g.items.flatMap(inside).some((i) => i.kind === 'rest' && i.dynamic !== 'as-needed')
    && stepsOf(g).length > 0 && stepsOf(g).every((s) => s.quantity.kind === 'distance');
}

/** The first of these that fits. An AMRAP beside other work is still what somebody looking for one wants. */
function formatOf(root: TimelineGroup, seconds: number | undefined): WorkoutFormat {
  const all = groupsIn(root);
  const has = (is: (g: TimelineGroup) => boolean) => all.some(is);
  if (parts(root).some((i) => i.kind === 'group' && i.type === 'amrap')) return 'amrap';
  if (has((g) => g.score?.primary === 'time')) return 'for-time';
  if (has((g) => g.type === 'amrap')) return 'amrap';
  if (has(isStrength)) return 'strength';
  // Work on a clock all the way through is intervals, unless it is one piece: a 30 minute run has nothing between.
  if (has((g) => g.type === 'clock') || (seconds && count(root) > 1)) return 'intervals';
  if (has(isRepeatedDistance)) return 'intervals';
  // A cap or a score of reps says something about the clock or the aim, and not which of these it is.
  return seconds || root.score || has((g) => g.cap !== undefined || g.score !== undefined) ? 'other' : 'untimed';
}

/** How many times work starts, up to two, which is all that is asked. */
function count(g: TimelineGroup): number {
  let n = 0;
  for (const i of g.items) n += i.kind === 'step' ? 1 : i.kind === 'group' ? count(i) : 0;
  return Math.min(2, n * (g.rounds ?? 1));
}

function movesOf(root: TimelineGroup): string[][] {
  const found = new Map<string, string[]>();
  const walk = (items: TimelineItem[]) => {
    for (const i of items) {
      if (i.kind === 'group') { walk(i.items); walk(i.interrupt?.items ?? []); continue; }
      const offered: { movement?: string }[] = i.kind === 'rest' ? activeIn(i.movement)
        : i.kind === 'step' && i.options?.length ? i.options : [i];
      // `? squat` is a hole in a template, not a movement.
      const names = [...new Set(offered.map((o) => o.movement).filter((m): m is string => !!m && !m.startsWith('?')).map(nameOf))];
      const line = [...names].sort().join('|');
      if (names.length && !found.has(line)) found.set(line, names);
    }
  };
  walk(root.items);
  return [...found.values()];
}

/**
 * An active rest, `rest 400m Run`, is running too. The text keeps all that follows the amount as it
 * is, which can also be `easy Row` or `between rounds`, so it counts from where the registry knows it.
 */
function activeIn(text = ''): { movement: string }[] {
  const known = text.split(/\s+or\s+/i).map((one) => {
    const words = one.trim().split(/\s+/);
    while (words.length && canonicalRegistry().resolve(words.join(' ')).status !== 'ok') words.shift();
    return words.join(' ');
  });
  return known.every(Boolean) ? known.map((movement) => ({ movement })) : [];
}

const SPELLED: Record<string, string> = { db: 'Dumbbell', kb: 'Kettlebell', bb: 'Barbell' };

/** As the registry has it, or as it is written, for one of it, where the registry has nothing. */
function nameOf(movement: string): string {
  const found = canonicalRegistry().resolve(movement);
  if (found.status === 'ok') return found.entry.title;
  const words = movement.trim().split(/\s+/).map((w) => SPELLED[w.toLowerCase()] ?? w);
  const last = words[words.length - 1];
  const one = depluralize(last.toLowerCase());
  if (last.toLowerCase().startsWith(one)) words[words.length - 1] = last.slice(0, one.length);
  return words.join(' ');
}
