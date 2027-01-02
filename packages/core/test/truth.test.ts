/**
 * External-truth checks.
 *
 * Everything else in this suite is internal: round-tripping shows the parser
 * and formatter agree, validation shows no rule of mine fires. Neither says the
 * interpretation is correct.
 *
 * These assertions come from outside the codebase. How many thrusters are in
 * Fran, how long Fight Gone Bad lasts, how many deadlifts Open 22.2 prescribes
 * — these are facts about the workouts, and any misread scheme, off-by-one in a
 * ladder, wrong `reversed` tier, or repeat applied at the wrong level changes
 * the number.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { volume, repsOf } from '../src/volume.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../../examples/corpus');
const vol = (f: string) => volume(compile(parse(readFileSync(join(dir, f), 'utf8')).workout));
const secs = (f: string) => compile(parse(readFileSync(join(dir, f), 'utf8')).workout).estimatedSeconds;

/** [file, movement, expected reps] — totals published with each workout. */
const REP_TOTALS: [string, string, number][] = [
  // 21+15+9 = 45 of each
  ['04-fran.wdl', 'Thruster', 45],
  ['04-fran.wdl', 'Pull-Up', 45],
  ['61-jt.wdl', 'Handstand Push-Up', 45],
  // 50+40+30+20+10 = 150
  ['08-annie.wdl', 'Double-Under', 150],
  ['08-annie.wdl', 'Sit-Up', 150],
  // 10+9+…+1 = 55 of each of three lifts
  ['15-linda.wdl', 'Deadlift', 55],
  ['15-linda.wdl', 'Bench Press', 55],
  ['15-linda.wdl', 'Clean', 55],
  // 100 of each of four movements
  ['41-angie.wdl', 'Pull-Up', 100],
  ['41-angie.wdl', 'Air Squat', 100],
  // 5 rounds x (20+30+40+50) = 700 total
  ['09-barbara.wdl', 'Air Squat', 250],
  ['09-barbara.wdl', 'Pull-Up', 100],
  // 5 rounds x 12/9/6
  ['12-dt.wdl', 'Deadlift', 60],
  ['12-dt.wdl', 'Hang Power Clean', 45],
  ['12-dt.wdl', 'Push Jerk', 30],
  // partitioned, but the totals are fixed
  ['14-murph.wdl', 'Pull-Up', 100],
  ['14-murph.wdl', 'Push-Up', 200],
  ['14-murph.wdl', 'Air Squat', 300],
  // 7 rounds x 7 reps x 7 movements
  ['117-the-seven.wdl', 'Burpee', 49],
  // 50 of each of ten movements
  ['13-filthy-fifty.wdl', 'Burpee', 50],
  ['13-filthy-fifty.wdl', 'Box Jump', 50],
  // 30+25+20+15+10+5 = 105 of each
  ['70-stephen.wdl', 'GHD Sit-Up', 105],
  // single-movement benchmarks
  ['06-grace.wdl', 'Clean & Jerk', 30],
  ['44-isabel.wdl', 'Snatch', 30],
  ['46-karen.wdl', 'Wall Ball', 150],
  ['60-haley.wdl', 'Snatch', 100],
  ['115-randy.wdl', 'Power Snatch', 75],
  // 3 rounds x 21 / x 12
  ['07-helen.wdl', 'KB Swing', 63],
  ['07-helen.wdl', 'Pull-Up', 36],
  // 5 rounds x 30
  ['50-eva.wdl', 'KB Swing', 150],
  // 1+2+…+10+9+…+1 = 100 of each
  ['111-open-22-2.wdl', 'Deadlift', 100],
  ['111-open-22-2.wdl', 'Bar-Facing Burpee', 100],
  // ascending 1..10 = 55; the reversed pair must also be 55
  ['80-jj.wdl', 'Squat Clean', 55],
  ['80-jj.wdl', 'Parallette Handstand Push-Up', 55],
  ['112-the-ladder.wdl', 'Burpee', 55],
  ['112-the-ladder.wdl', 'Sit-Up', 55],
  // 10..1 across four movements
  ['56-nutts.wdl', 'Deadlift', 55],
];

describe('external truth: rep totals', () => {
  for (const [file, movement, expected] of REP_TOTALS) {
    it(`${file.replace(/^\d+-|\.wdl$/g, '')} — ${movement} x${expected}`, () => {
      eq(repsOf(vol(file), movement), expected);
    });
  }
});

describe('external truth: distance totals', () => {
  it('Helen runs 1200m', () => eq(vol('07-helen.wdl').byMovement['Run'].distanceM, 1200));
  it('Michael runs 2400m', () => eq(vol('62-michael.wdl').byMovement['Run'].distanceM, 2400));
  it('Nancy runs 2000m', () => eq(vol('47-nancy.wdl').byMovement['Run'].distanceM, 2000));
  it('Eva runs 4000m', () => eq(vol('50-eva.wdl').byMovement['Run'].distanceM, 4000));
  it('Murph runs 2 miles', () => {
    eq(Math.round(vol('14-murph.wdl').byMovement['Run'].distanceM), Math.round(2 * 1609.344));
  });
  it('a Hyrox race is 8km of running', () => {
    eq(vol('39-hyrox-open.wdl').byMovement['Run'].distanceM, 8000);
  });
  it('the rowing pyramid totals 4000m', () => {
    // 250+500+750+1000+750+500+250
    eq(vol('36-rowing-pyramid.wdl').byMovement['Row'].distanceM, 4000);
  });
  it('the descending row ladder totals 1500m', () => {
    eq(vol('161-descending-row-ladder.wdl').byMovement['Row'].distanceM, 1500);
  });
});

describe('external truth: durations', () => {
  it('Fight Gone Bad is 17 minutes', () => eq(secs('18-fight-gone-bad.wdl'), 17 * 60));
  it('Tabata This is 24 minutes', () => eq(secs('19-tabata-this.wdl'), 24 * 60));
  it('Cindy is 20 minutes', () => eq(secs('05-cindy.wdl'), 20 * 60));
  it('Chelsea is 30 minutes', () => eq(secs('10-chelsea.wdl'), 30 * 60));
  it('the Cooper test is 12 minutes', () => eq(secs('95-cooper-test.wdl'), 12 * 60));
  it('a pyramid interval session totals 1..5..1 minutes of work plus rest', () => {
    // 10 warmup + (1+2+3+4+5+4+3+2+1 = 25 work) + 8 rests x 2min between them + 10 cooldown
    eq(secs('114-pyramid-intervals.wdl'), (10 + 25 + 16 + 10) * 60);
  });
});

describe('external truth: what has no fixed total', () => {
  it('an AMRAP is unbounded', () => ok(vol('05-cindy.wdl').unbounded));
  it('a death-by ladder is unbounded', () => ok(vol('20-death-by-burpees.wdl').unbounded));
  it('a max-effort set is unbounded', () => ok(vol('52-lynne.wdl').unbounded));
  it('a rep range is unbounded', () => ok(vol('91-bodybuilding-hypertrophy.wdl').unbounded));
  it('a fixed for-time workout is not', () => {
    ok(!vol('04-fran.wdl').unbounded);
    ok(!vol('14-murph.wdl').unbounded);
    ok(!vol('39-hyrox-open.wdl').unbounded);
  });
});

// --- tonnage (G1, DEC-036): sums worked by hand ----------------------------------
import { tonnage } from '../src/volume.ts';
import { format } from '../src/format.ts';
import { validate } from '../src/validate.ts';
const check = (src: string) => validate(parse(src).workout);

const tn = (src: string, amrap?: { rounds: number; reps?: number }) =>
  tonnage(compile(parse(src).workout), amrap);

describe('external truth: tonnage', () => {
  it('is reps × load, summed: 5 sets of 5 at 100kg is 2500kg', () => {
    eq(tn('5 rounds:\n  - 5 Back Squat @ 100kg\nscore: tonnage').kg, 2500);
  });

  it('converts once, through loadKilograms (2dp per rep): 10 × 100lb is 453.6kg', () => {
    eq(tn('for time:\n  - 10 Deadlift @ 100lb\nscore: tonnage').kg, 453.6);
  });

  it('a paired load is the pair: 8 × 2x24kg is 384kg; a bare load is not doubled by (both)', () => {
    eq(tn('for time:\n  - 8 DB Bench Press @ 2x24kg\nscore: tonnage').kg, 384);
    eq(tn('for time:\n  - 8 DB Bench Press (both) @ 24kg\nscore: tonnage').kg, 192);
  });

  it('`unscored` adds nothing: the pull-ups pace the round and score zero', () => {
    const src = '2 rounds:\n  - 10 Deadlift @ 100kg\n  - 10 Pull-Up unscored\nscore: tonnage';
    eq(tn(src).kg, 2000);
    eq(tn(src).unloaded, []);
  });

  it('a scored step with no kilogram load is listed, not invented', () => {
    const t = tn('for time:\n  - 10 Deadlift @ 100kg\n  - 10 Pull-Up\nscore: tonnage');
    eq(t.kg, 1000);
    eq(t.unloaded, ['Pull-Up']);
  });

  const GT = 'AMRAP 10min:\n  - 8 Deadlift @ 100kg\n  - 8 Row @ 50kg\n  - 8 Pull-Up unscored\nscore: tonnage';
  it('an AMRAP reads its rounds + reps: 2 + 12 is 2 rounds and 12 rep-units into the third', () => {
    // a round is 8*100 + 8*50 = 1200kg. 2 rounds = 2400; 12 into the third =
    // 8 deadlifts (800) + 4 rows (200) = 1000.
    eq(tn(GT, { rounds: 2, reps: 12 }).kg, 3400);
    eq(tn(GT, { rounds: 2 }).kg, 2400);
  });

  it('an unscored step still takes its reps off the count: 2 + 20 reaches pull-ups for free of tonnage', () => {
    // 8 + 8 + 4 pull-ups: the extra 4 reps add no tonnage, so it equals a full round.
    eq(tn(GT, { rounds: 2, reps: 20 }).kg, 3600);
  });

  it('an AMRAP with no reported progress contributes nothing', () => {
    eq(tn(GT).kg, 0);
  });
});

describe('`unscored` is a step flag that round-trips', () => {
  const src = 'for time:\n  - 8 Deadlifts @ 100kg\n  - 8 Pull-Ups unscored\nscore: tonnage';
  it('parses as a flag, formats to the comma form, and is stable', () => {
    const w = parse(src).workout;
    const out = format(w);
    eq(out, 'for time:\n  - 8 Deadlifts @ 100kg\n  - 8 Pull-Ups, unscored\n\nscore: tonnage\n');
    eq(format(parse(out).workout), out);
    const steps = (w.body[0] as any).children;
    eq(steps[1].flags, ['unscored']);
    eq(steps[0].flags, []);
  });
  it('is not a note and is not unknown text', () => {
    eq((parse(src).workout.body[0] as any).children[1].unknown ?? [], []);
    eq(check(src).filter((d) => d.severity !== 'note' || d.code === 'unrecognized-text'), []);
  });
  it('says so out loud when the score does not add steps up', () => {
    const d = check('for time:\n  - 8 Deadlifts\n  - 8 Pull-Ups unscored\nscore: time')
      .filter((x) => x.code === 'unscored-no-effect');
    eq(d.length, 1);
    eq(d[0].severity, 'note');
    eq(check(src).filter((x) => x.code === 'unscored-no-effect').length, 0);
    eq(check('AMRAP 10min:\n  - 8 Pull-Ups unscored').filter((x) => x.code === 'unscored-no-effect').length, 0);
  });
});
