/**
 * What a phone says during the work (`apps/display/glance.js`): the movement you
 * are on, the one after it, how far through the round you are, and which presses
 * count as Next.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
// @ts-ignore a plain browser module with no types
import { bars, byItself, coming, largest, parts, row, said, together } from '../../../apps/display/glance.js';
// @ts-ignore a plain browser module with no types
import { levels, onPass } from '../../../apps/display/stats.js';

const lay = (src: string) => {
  const laid = run(compile(parse(src).workout));
  return { cues: laid.cues, cycles: laid.cycles, levels: levels(laid.cues, laid.cycles) };
};
const first = (src: string) => lay(src).cues[0];
const SIGN: Record<string, string> = { done: 'x', now: 'o', ahead: '.' };
/** The two rows, as `xo. / o..`; `left` is an AMRAP's clock, and `12 of 30` one bar that fills. */
const rows = (v: ReturnType<typeof lay>, at: number) => {
  const { round, step } = bars({ ...v, at });
  return [round, step].map((r) => (!r ? '' : r === 'left' ? 'left'
    : row(r)?.map((m: string) => SIGN[m]).join('') ?? `${r.at + 1} of ${r.of}`)).join(' / ');
};
const next = (v: ReturnType<typeof lay>, at: number, lap = 0) => {
  const c = coming({ ...v, at, lap });
  return c && [c.opens, said(c.cue, c.round)].filter(Boolean).join(': ');
};

describe('the movement, large on a phone', () => {
  const taken = (src: string, round?: number) => {
    const p = parts(first(src), round);
    return [p.amount, p.unit, p.name, p.load].join('|');
  };

  it('takes a step apart into how much, of what, and with what', () => {
    eq(taken('for time:\n  - 9 Power Cleans @ 50kg\n'), '9||Power Cleans|@ 50kg');
    eq(taken('for time:\n  - 400m Run\n'), '400|m|Run|');
    eq(taken('for time:\n  - 1min Wall Ball @ 20lb\n'), '1:00||Wall Ball|@ 20lb');
    eq(taken('for time:\n  - Handstand Walk\n').split('|')[2], 'Handstand Walk');
  });

  it('keeps a choice of movements whole', () => {
    eq(taken('for time:\n  - 1km Row or Ski Erg or Echo Bike\n'), '1|km|Row or Ski Erg or Echo Bike|');
  });

  it('loses none of the words of a step', () => {
    for (const c of lay('# w\nfor time:\n  21-15-9:\n    - Thrusters @ 95lb\n    - Pull-Ups\n  rest 2min\n  - 50m Sled Push @ 152kg\n').cues) {
      if (c.kind !== 'rest') eq(said(c), c.label);
    }
  });

  it('keeps the unit when it is said in one piece, so 20 seconds are not 20 squats', () => {
    eq(together(parts(first('8 rounds:\n  - 20s Air Squat\n  rest 10s\n'))), '20s Air Squat');
    eq(together(parts(first('for time:\n  - 1min Plank\n'))), '1:00 Plank');
    eq(together(parts(first('for time:\n  - Handstand Walk\n'))), 'Handstand Walk');
  });

  it('calls a rest a rest', () => eq(parts(lay('for time:\n  - 5 Burpees\n  rest 2min\n  - 5 Burpees\n').cues[1]).name, 'Rest'));
});

describe('what comes after it', () => {
  const chipper = lay('for time:\n  - 1km Row\n  2 rounds:\n    - 5 Pull-Ups\n    - 10 Push-Ups\n  - 1km Row\n');

  it('names the round when it opens one', () => {
    eq(next(chipper, 0), 'round 1: 5 Pull-Ups');
    eq(next(chipper, 1), '10 Push-Ups');
    eq(next(chipper, 2), 'round 2: 5 Pull-Ups');
    eq(next(chipper, 4), '1km Row');
    eq(next(chipper, 5), undefined);
  });

  it('comes round again in a section that repeats, however far it has got', () => {
    const cindy = lay('AMRAP 20min:\n  - 5 Pull-Ups\n  - 10 Push-Ups\n');
    eq(next(cindy, 1), 'round 2: 5 Pull-Ups');
    eq(next(cindy, 1, 11), 'round 13: 5 Pull-Ups');
    eq(next(cindy, 0, 11), '10 Push-Ups');
  });

  it('tells an inner round from an outer one', () => {
    const nested = lay('3 rounds:\n  - 400m Run\n  2 rounds:\n    - 5 Pull-Ups\n    - 10 Push-Ups\n');
    eq(next(nested, 2), 'inner round 2: 5 Pull-Ups');
    eq(next(nested, 4), 'round 2: 400m Run');
  });
});

describe('the two rows of bars', () => {
  it('are the rounds, and the movements of this one', () => {
    const fran = lay('for time:\n  21-15-9:\n    - Thruster\n    - Pull-Up\n');
    eq(rows(fran, 0), 'o.. / o.');
    eq(rows(fran, 3), 'xo. / xo');
    const rested = lay('3 rounds:\n  - 400m Run\n  - 10 Burpees\n  rest 1min\n');
    eq(rows(rested, 5), 'xo. / xxo');
  });

  it('are only the rounds where a round is one movement, with a rest or not', () => {
    const v = lay('5 sets:\n  - 5 Back Squats @ 225lb\n  rest 3min\n');
    eq(rows(v, 0), 'o.... / ');
    eq(rows(v, 3), 'xo... / ');
    eq(rows(lay('5x5 Back Squat'), 2), 'xxo.. / ');
    eq(rows(lay('EMOM 6min:\n  min 1: 3 Muscle-Up\n  min 2: rest\n'), 2), 'xxo... / ');
  });

  it('have the time left for the rounds of an AMRAP, which has no number of them', () => {
    eq(rows(lay('AMRAP 20min:\n  - 5 Pull-Up\n  - 10 Push-Up\n  - 15 Air Squat\n'), 1), 'left / xo.');
    eq(rows(lay('3 rounds:\n  AMRAP 3min:\n    - 5 Pull-Up\n    - 10 Push-Up\n  rest 1min\n'), 0), 'left / o.');
  });

  it('are one row for a workout with no rounds', () => {
    eq(rows(lay('for time:\n  - 1km Run\n  - 50 Burpees\n  - 1km Run\n'), 1), ' / xo.');
    eq(rows(lay('for time:\n  - 50 Burpees\n'), 0), ' / ');
  });

  it('follow the inner rounds, and from outside them a block is one bar', () => {
    const nested = lay('3 rounds:\n  - 400m Run\n  5 rounds:\n    - 5 Pull-Up\n    - 10 Push-Up\n');
    eq(rows(nested, 0), 'o.. / o.');
    eq(rows(nested, 4), 'xo... / xo');
    const buyIn = lay('for time:\n  - 800m Run\n  AMRAP 10min:\n    - 10 Kettlebell Swing\n    - 10 Box Jump\n  - 800m Run\n');
    eq(rows(buyIn, 0), ' / o..');
    eq(rows(buyIn, 2), 'left / xo');
    eq(rows(buyIn, 3), ' / xxo');
  });

  it('are never too many to count: past 20 they are one that fills', () => {
    eq(rows(lay('30 rounds:\n  - 5 Wall Ball\n  - 3 Push-Up\n'), 23), '12 of 30 / xo');
    eq(rows(lay('20 rounds:\n  - 5 Wall Ball\n'), 0), `o${'.'.repeat(19)} / `);
    eq(rows(lay(`for time:\n${'  - 5 Burpees\n  - 10m Walk\n'.repeat(15)}`), 3), ' / 4 of 30');
  });

  it('always have exactly one bar for where you are', () => {
    for (const src of ['5 rounds for time:\n  - 400m Run\n  3 rounds:\n    - 5 Push-Up\n    rest 10s\n  - 9 Burpees\n',
      'for time:\n  21-15-9:\n    - Thruster\n    - Pull-Up\n  rest 2min\n  3x10 Curl\n']) {
      const v = lay(src);
      v.cues.forEach((_, at) => {
        const { round, step } = bars({ ...v, at });
        for (const r of [round, step]) if (r) ok(r.at >= 0 && r.at < r.of, `${at}: ${JSON.stringify(r)}`);
      });
    }
  });
});

describe('the large number', () => {
  const big = (src: string, at = 0, phase = 'work', early = false) => {
    const v = lay(src);
    return largest({ phase, cue: v.cues[at], rounds: onPass(v.levels[at], 0) }, early);
  };

  it('is the workout\'s own clock, for time or for an AMRAP', () => {
    eq(big('3 rounds for time:\n  - 400m Run\n'), 'total');
    eq(big('AMRAP 20min:\n  - 5 Pull-Up\n'), 'total');
  });

  it('is the clock that moves you on, where there is one', () => {
    eq(big('3 rounds for time:\n  - 30s Plank\n  - 10 Burpees\n'), 'step');
    eq(big('5 sets:\n  - 5 Back Squat\n  rest 3min\n', 1), 'step');
    eq(big('EMOM 10min:\n  - 3 Power Clean\n'), 'lap');
    eq(big('EMOM 10min:\n  - 30s Plank\n'), 'step');
    eq(big('EMOM 10min:\n  - 30s Plank\n', 1, 'work', true), 'lap');
    eq(big('for time:\n  - 10 Burpees\n', 0, 'lead'), 'step');
  });

  it('is the total once it is over, wherever a cap stopped it', () => {
    eq(big('for time, cap 5min:\n  - 30s Plank\n', 0, 'done'), 'total');
  });
});

describe('a tap on the steps for Next', () => {
  it('counts where the board waits for a press, and not where a clock moves it on', () => {
    const v = lay('for time:\n  - 10 Burpees\n  - 1min Plank\n  rest 1min\n  - 10 Burpees\n  rest as needed\n  - 10 Burpees\n');
    eq(v.cues.map((c) => byItself(c)).join(), 'false,true,true,false,false,false');
    ok(byItself(v.cues[0], true));   // an EMOM's round that has not begun
  });
});
