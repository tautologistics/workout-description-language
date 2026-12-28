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
import { byItself, coming, marks, parts, said, tapped } from '../../../apps/display/glance.js';
// @ts-ignore a plain browser module with no types
import { levels } from '../../../apps/display/stats.js';

const lay = (src: string) => {
  const laid = run(compile(parse(src).workout));
  return { cues: laid.cues, cycles: laid.cycles, levels: levels(laid.cues, laid.cycles) };
};
const first = (src: string) => lay(src).cues[0];
const row = (v: ReturnType<typeof lay>, at: number) => marks({ ...v, at })
  .map((m: string) => ({ done: 'x', now: 'o', ahead: '.' })[m]).join('');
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

describe('the marks for how far through it is', () => {
  it('are the steps of the round', () => {
    const v = lay('for time:\n  - 1km Row\n  2 rounds:\n    - 5 Pull-Ups\n    - 10 Push-Ups\n    - 15 Air Squats\n');
    eq(row(v, 0), '');
    eq(row(v, 2), 'xo.');
    eq(row(v, 4), 'o..');
  });

  it('are the sets where a set is one movement, rests or not', () => {
    const v = lay('5 sets:\n  - 5 Back Squats @ 225lb\n  rest 3min\n');
    eq(row(v, 0), 'o....');
    eq(row(v, 3), 'xo...');
  });

  it('are the whole workout where it has no rounds', () => {
    eq(row(lay('for time:\n  - 1km Run\n  - 50 Burpees\n  - 1km Run\n'), 1), 'xo.');
  });

  it('are never too many to count', () => {
    const many = `for time:\n${'  - 5 Burpees\n  - 10m Walk\n'.repeat(15)}`;
    eq(row(lay(many), 3), '');
  });
});

describe('a tap on the steps for Next', () => {
  it('counts where the board waits for a press, and not where a clock moves it on', () => {
    const v = lay('for time:\n  - 10 Burpees\n  - 1min Plank\n  rest 1min\n  - 10 Burpees\n  rest as needed\n  - 10 Burpees\n');
    eq(v.cues.map((c) => byItself(c)).join(), 'false,true,true,false,false,false');
    ok(byItself(v.cues[0], true));   // an EMOM's round that has not begun
  });

  it('is a press that stayed where it was, and not a drag or a scroll', () => {
    const at = { x: 100, y: 300 };
    ok(tapped(at, { x: 104, y: 306 }));
    ok(!tapped(at, { x: 100, y: 330 }));
    ok(!tapped(undefined, at));
  });
});
