/** G2 (DEC-037): `+10lb` / `+100m` / `+10s each round` — a per-round change beyond reps. */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile, type TimelineGroup, type TimelineItem, type TimelineStep } from '../src/timeline.ts';
import { format } from '../src/format.ts';
import { validate } from '../src/validate.ts';
import { tonnage, volume } from '../src/volume.ts';
import { loadKilograms } from '../src/units.ts';
import type { Step } from '../src/ast.ts';

const steps = (i: TimelineItem, out: TimelineStep[] = []): TimelineStep[] => {
  if (i.kind === 'step') out.push(i);
  else if (i.kind === 'group') for (const c of (i as TimelineGroup).items) steps(c, out);
  return out;
};
const tl = (src: string) => compile(parse(src).workout);
const all = (src: string) => steps(tl(src).root);
const codes = (src: string) => validate(parse(src).workout).map((d) => d.code);
const loadOf = (s: TimelineStep) => {
  const t = s.targets.find((x) => x.kind === 'load');
  return t && t.kind === 'load' && t.load.kind === 'absolute' ? t.load.value : undefined;
};

describe('per-round change with a unit: parse and format', () => {
  const unitOf = (src: string) => (parse(src).workout.body[0] as { children: Step[] }).children[0].perRound;
  it('reads the unit as the field to change', () => {
    eq(unitOf('3 rounds:\n  - 5 Back Squat @ 135lb, +10lb each round'), { delta: 10, unit: 'lb' });
    eq(unitOf('3 rounds:\n  - 5 Back Squat @ 60kg, +2.5kg each round'), { delta: 2.5, unit: 'kg' });
    eq(unitOf('3 rounds:\n  - 200m Run, +100m each round'), { delta: 100, unit: 'm' });
    eq(unitOf('3 rounds:\n  - 30s Plank, -5s each round'), { delta: -5, unit: 's' });
    eq(unitOf('3 rounds:\n  - 1min Plank, +30 seconds each round'), { delta: 30, unit: 's' });
    eq(unitOf('3 rounds:\n  - 1min Plank, +1 min each round'), { delta: 1, unit: 'min' });
    eq(unitOf('3 rounds:\n  - 3 Burpee, +3 each round'), { delta: 3, unit: 'reps' });
  });
  it('is lossless: fmt writes the canonical spelling and is idempotent', () => {
    const src = '3 rounds:\n  - 5 Back Squat @ 135lb, +10 lbs each round\n  - 200 meters Run, -50m each round\n  - 30s Plank, +10 sec each round';
    const once = format(parse(src).workout);
    ok(once.includes('+10lb each round') && once.includes('-50m each round') && once.includes('+10s each round'), once);
    eq(format(parse(once).workout), once);
    eq(parse(once).workout.body[0], parse(once).workout.body[0]);
  });
  it('leaves a percent change unread, held verbatim', () => {
    const w = parse('3 rounds:\n  - 5 Back Squat @ 75%, +5% each round').workout;
    const st = (w.body[0] as { children: Step[] }).children[0];
    eq(st.perRound, undefined);
    ok((st.unknown ?? []).some((u) => /5%/.test(u)), 'kept as unrecognized text');
  });
});

describe('per-round change with a unit: the timeline', () => {
  it('climbs a load each round', () => {
    const a = all('5 sets:\n  - 5 Back Squat @ 135lb, +10lb each round');
    eq(a.map(loadOf), [135, 145, 155, 165, 175]);
    ok(a.every((x) => x.perRound === undefined && !/each round/.test(x.label)), a[0].label);
    eq(a[4].label, '5 Back Squats @ 175lb');
  });
  it('climbs an inherited header load', () => {
    eq(all('3 sets @ 100kg:\n  - 5 Back Squat, +5kg each round').map(loadOf), [100, 105, 110]);
  });
  it('converts a change in the other unit into the base unit', () => {
    eq(all('2 rounds:\n  - 5 Back Squat @ 100lb, +10kg each round').map(loadOf), [100, 122.05]);
  });
  it('changes a distance and a duration', () => {
    eq(all('3 rounds:\n  - 200m Run, +100m each round').map((x) => x.quantity),
      [200, 300, 400].map((value) => ({ kind: 'distance', value, unit: 'm' })));
    eq(all('3 rounds:\n  - 1km Row, +500m each round').map((x) => (x.quantity as { value: number }).value), [1, 1.5, 2]);
    eq(all('3 rounds:\n  - 30s Plank, +10s each round').map((x) => x.seconds), [30, 40, 50]);
    eq(all('3 rounds:\n  - 1min Plank, -15s each round').map((x) => x.seconds), [60, 45, 30]);
  });
  it('resolves inside a counted interval block', () => {
    eq(all('EMOM 4min:\n  - 5 Back Squat @ 100lb, +10lb each round').map(loadOf), [100, 110, 120, 130]);
  });
  it('stays open where the round count is not known, or the step has no base', () => {
    const open = all('AMRAP 10min:\n  - 5 Back Squat @ 135lb, +10lb each round');
    eq(open[0].perRound, { delta: 10, unit: 'lb' });
    ok(/, \+10lb each round$/.test(open[0].label), open[0].label);
    ok(volume(tl('AMRAP 10min:\n  - 5 Back Squat @ 135lb, +10lb each round')).unbounded);
    const nobase = all('3 rounds:\n  - 5 Back Squat, +10lb each round');
    eq(nobase[0].perRound, { delta: 10, unit: 'lb' });
  });
  it('flows into tonnage by hand: 5 reps x (135+145+155+165+175) lb', () => {
    const kg = tonnage(tl('5 sets:\n  - 5 Back Squat @ 135lb, +10lb each round\nscore: tonnage')).kg;
    const by = [135, 145, 155, 165, 175].reduce((n, lb) => n + 5 * loadKilograms({ kind: 'absolute', value: lb, unit: 'lb' })!, 0);
    eq(kg, Math.round(by * 100) / 100);
    ok(kg > tonnage(tl('5 sets:\n  - 5 Back Squat @ 135lb\nscore: tonnage')).kg, 'more than the flat 135lb it used to count');
  });
  it('flows into volume for a distance ladder', () => {
    eq(volume(tl('3 rounds:\n  - 200m Run, +100m each round')).totals.distanceM, 900);
  });
});

describe('per-round change with a unit: checks', () => {
  it('errors when a descent reaches zero, for every kind', () => {
    ok(codes('3 rounds:\n  - 30s Plank, -15s each round').includes('per-round-below-one'));
    ok(!codes('3 rounds:\n  - 45s Plank, -15s each round').includes('per-round-below-one'));
    ok(codes('5 rounds:\n  - 5 Back Squat @ 100lb, -25lb each round').includes('per-round-below-one'));
    ok(!codes('4 rounds:\n  - 5 Back Squat @ 100lb, -25lb each round').includes('per-round-below-one'));
    ok(codes('3 rounds:\n  - 200m Run, -100m each round').includes('per-round-below-one'));
    ok(!codes('3 rounds:\n  - 1km Row, -400m each round').includes('per-round-below-one'));
  });
  it('warns on an unbounded descent, naming the round, in the base unit', () => {
    const d = validate(parse('AMRAP 10min:\n  - 1min Plank, -15s each round').workout)
      .find((x) => x.code === 'per-round-unbounded-descent');
    ok(d && d.message.includes('after round 4'), d?.message);
    ok(!codes('AMRAP 10min:\n  - 30s Plank, +15s each round').includes('per-round-unbounded-descent'));
  });
  it('warns when the step has nothing of that kind to change', () => {
    ok(codes('3 rounds:\n  - 5 Back Squat, +10lb each round').includes('per-round-no-base'));
    ok(codes('3 rounds:\n  - 5 Back Squat @ 75%, +10lb each round').includes('per-round-no-base'));
    ok(codes('3 rounds:\n  - 5 Back Squat @ 135lb, +100m each round').includes('per-round-no-base'));
    ok(!codes('3 sets @ 100kg:\n  - 5 Back Squat, +5kg each round').includes('per-round-no-base'));
    ok(!codes('3 rounds:\n  - 5 Back Squat @ 135lb, +10lb each round').includes('per-round-no-base'));
  });
});

import { exposures } from '../src/muscles.ts';
describe('per-round change with a unit: goals see the load', () => {
  it('a session\'s heaviest load is the last round, which is what `progress` on load reads', () => {
    const e = exposures(tl('5 sets:\n  - 5 Back Squat @ 135lb, +10lb each round'));
    const kgs = e.list.map((x) => x.load).filter((x): x is number => x !== undefined);
    eq(Math.max(...kgs), loadKilograms({ kind: 'absolute', value: 175, unit: 'lb' }));
    eq(new Set(kgs).size, 5);
  });
});
