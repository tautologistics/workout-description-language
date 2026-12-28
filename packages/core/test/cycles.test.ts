/**
 * `min 1:` / `min 2:` under an EMOM: different work on different intervals (spec
 * §5.5). The block counts intervals, so each entry runs in its share of them, and
 * everything that walks a timeline has to agree about which.
 */
import { describe, it, eq } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile, cycleLength, itemsInRound, timesRun, type TimelineGroup } from '../src/timeline.ts';
import { volume, tonnage, repsOf } from '../src/volume.ts';
import { exposures, muscleLoad, adjacent } from '../src/muscles.ts';
import { run } from '../src/run.ts';
import { flatten } from '../src/adapters/flatten.ts';
import { exportGarminConnect } from '../src/adapters/garmin-connect.ts';

const line = (src: string) => compile(parse(src).workout);
const block = (src: string) => line(src).root.items[0] as TimelineGroup;
const reps = (src: string) => Object.fromEntries(
  Object.entries(volume(line(src)).byMovement).map(([k, v]) => [k, v.reps]));

const THREE = 'EMOM 12min:\n  min 1: 3 Pull-Up\n  min 2: 6 Push-Up\n  min 3: rest';
const UNEVEN = 'EMOM 10min:\n  min 1: 3 Pull-Up\n  min 2: 6 Push-Up\n  min 3: 9 Air Squat';

describe('an EMOM whose minutes differ', () => {
  it('counts each entry in its own intervals and not in all of them', () => {
    eq(reps(THREE), { 'Pull-Up': 12, 'Push-Up': 24 });
    eq(volume(line(THREE)).totals.reps, 36);
  });

  it('gives the intervals left over to the first entries', () => {
    // Ten minutes of three: 1 2 3, three times, and minute ten is `min 1` again.
    eq(reps(UNEVEN), { 'Pull-Up': 12, 'Push-Up': 18, 'Air Squat': 27 });
  });

  it('leaves an interval nobody wrote empty', () => {
    eq(reps('EMOM 12min:\n  min 1: 3 Pull-Up\n  min 4: 6 Push-Up'), { 'Pull-Up': 9, 'Push-Up': 18 });
    eq(reps('EMOM 2min:\n  min 1: 3 Pull-Up\n  min 3: 6 Push-Up'), { 'Pull-Up': 3, 'Push-Up': 0 });
  });

  it('counts what stands beside the entries every time', () => {
    eq(reps('EMOM 6min:\n  min 1: 3 Pull-Up\n  min 2: 6 Push-Up\n  - 1 Burpee'),
      { 'Pull-Up': 9, 'Push-Up': 18, Burpee: 6 });
  });

  it('does not touch an EMOM whose minutes are all alike, or `min N:` elsewhere', () => {
    eq(reps('EMOM 12min:\n  - 3 Pull-Up\n  - 6 Push-Up'), { 'Pull-Up': 36, 'Push-Up': 72 });
    eq(reps('4 rounds:\n  min 1: 3 Pull-Up\n  min 2: 6 Push-Up'), { 'Pull-Up': 12, 'Push-Up': 24 });
  });

  it('says the same however the cadence is bounded', () => {
    const body = '\n  min 1: 3 Pull-Up\n  min 2: 6 Push-Up';
    for (const head of ['every 90s x 8:', 'every 90s for 12min:', 'E2MOM 16min:']) {
      eq(reps(head + body), { 'Pull-Up': 12, 'Push-Up': 24 }, head);
    }
  });

  it('still gives the right entry to a round that was written out', () => {
    // The change on the burpee has the block written out interval by interval.
    eq(reps('EMOM 4min:\n  min 1: 3 Pull-Up\n  min 2: 6 Push-Up\n  - 1 Burpee, +1 each round'),
      { 'Pull-Up': 6, Burpee: 10, 'Push-Up': 12 });
  });

  it('multiplies through whatever it is inside', () => {
    eq(reps(`2 rounds:\n${THREE.replace(/^/gm, '  ')}`), { 'Pull-Up': 24, 'Push-Up': 48 });
  });

  it('has one answer, which every reading of the timeline gives', () => {
    for (const src of [THREE, UNEVEN, 'EMOM 7min:\n  min 1: 5 Pull-Up\n  min 3: 4 Push-Up']) {
      const t = line(src);
      const want = reps(src);
      const add = (list: { movement?: string; reps?: number }[]) => {
        const out: Record<string, number> = Object.fromEntries(Object.keys(want).map((k) => [k, 0]));
        for (const s of list) if (s.reps) out[s.movement!] += s.reps;
        return out;
      };
      eq(add(run(t).cues.map((c) => ({ movement: c.movement, reps: c.quantity?.kind === 'reps' ? c.quantity.value : 0 }))), want, 'run');
      eq(add(flatten(t).steps), want, 'flatten');
      eq(add(exposures(t).list.map((e) => ({ movement: e.movement, reps: e.volume.reps * e.rounds }))), want, 'exposures');
    }
  });

  it('reaches muscle totals and tonnage', () => {
    eq(muscleLoad(line(THREE)).byMuscle.lats.exposures, 4);
    eq(tonnage(line('EMOM 6min:\n  min 1: 2 Deadlift @ 100kg\n  min 2: 5 Push-Up')).kg, 600);
  });

  it('is next to itself only where the cycle comes round', () => {
    const pairs = (min: number) => adjacent(exposures(line(
      `EMOM ${min}min:\n  min 1: 3 Pull-Up\n  min 2: 6 Push-Up\n  min 3: 9 Air Squat`)).list)
      .map(([a, b]) => `${a.movement} > ${b.movement}`);
    eq(pairs(3), ['Pull-Up > Push-Up', 'Push-Up > Air Squat']);
    eq(pairs(6), ['Pull-Up > Push-Up', 'Push-Up > Air Squat', 'Air Squat > Pull-Up']);
  });

  it('exports to Connect as the cycle, repeated, and then what is left over', () => {
    const steps = (src: string) => {
      const payload = JSON.parse(exportGarminConnect(line(src)).output);
      return payload.workoutSegments[0].workoutSteps
        .map((s: any) => (s.workoutSteps ? [s.numberOfIterations, s.workoutSteps.length] : 'step'));
    };
    eq(steps(THREE), [[4, 3]]);
    eq(steps(UNEVEN), [[3, 3], 'step']);
    eq(steps('EMOM 3min:\n  min 1: 3 Pull-Up\n  min 2: 6 Push-Up\n  min 3: 9 Air Squat'), ['step', 'step', 'step']);
  });

  it('answers the three questions in one place', () => {
    const g = block(UNEVEN);
    eq(cycleLength(g), 3);
    eq(g.items.map((i) => timesRun(g, i)), [4, 3, 3]);
    eq([1, 2, 3, 4, 10].map((r) => itemsInRound(g, r).map((i) => i.label)),
      [['min 1'], ['min 2'], ['min 3'], ['min 1'], ['min 1']]);
    eq(cycleLength(block('EMOM 10min:\n  - 3 Pull-Up')), undefined);
    eq(repsOf(volume(line(UNEVEN)), 'pull-ups'), 12);
  });
});
