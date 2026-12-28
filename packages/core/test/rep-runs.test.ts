/**
 * A run on a step, `8..1 Burpee` (spec §8.1, DEC-049).
 *
 * Its whole claim is that it says what `8 Burpee, -1 each round` says. So most of
 * this file writes a workout both ways and compares everything derived from the
 * two, rather than pinning the run on its own: a consumer that read one spelling
 * and not the other is the failure worth guarding. Where the spellings are *meant*
 * to differ — the run also says where it stops — is the rest of it.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile, type Timeline, type TimelineItem, type TimelineStep } from '../src/timeline.ts';
import { format } from '../src/format.ts';
import { validate } from '../src/validate.ts';
import { volume, tonnage } from '../src/volume.ts';
import { exposures, muscleLoad } from '../src/muscles.ts';
import { run } from '../src/run.ts';
import { parseGoals, check } from '../src/goals.ts';
import { exportZwo } from '../src/adapters/zwo.ts';
import { exportErg } from '../src/adapters/erg.ts';
import { exportFit } from '../src/adapters/fit.ts';
import { exportGarminConnect } from '../src/adapters/garmin-connect.ts';
import type { Block, Step } from '../src/ast.ts';

const read = (src: string) => {
  const p = parse(src);
  eq(p.errors, [], src);
  return p.workout;
};
const tl = (src: string) => compile(read(src));
const steps = (i: TimelineItem, out: TimelineStep[] = []): TimelineStep[] => {
  if (i.kind === 'step') out.push(i);
  else if (i.kind === 'group') for (const c of i.items) steps(c, out);
  return out;
};
const all = (src: string) => steps(tl(src).root);
const labels = (src: string) => all(src).map((s) => s.label);
const diags = (src: string) => validate(read(src));
const codes = (src: string) => diags(src).map((d) => d.code);
const firstStep = (src: string) => (read(src).body[0] as Block).children[0] as Step;
const fmt = (src: string) => format(read(src));

const GOALS = parseGoals('no repeat:\n  gap: 1\ncover:\n  muscles: quads, chest\n  at least: 20 reps\n');

/** Everything WEX works out from a workout. */
const derived = (t: Timeline) => ({
  timeline: t,
  volume: volume(t),
  tonnage: tonnage(t),
  exposures: exposures(t),
  muscles: muscleLoad(t),
  cues: run(t),
  goals: check(t, GOALS),
  zwo: exportZwo(t),
  erg: exportErg(t, { ftp: 250 }),
  fit: exportFit(t, { ftp: 250 }),
  garmin: exportGarminConnect(t),
});

/** Header, and the rounds it makes. */
const HEADERS: [string, number][] = [
  ['5 rounds:', 5], ['5 rounds for time:', 5], ['3 sets:', 3], ['8 RFT:', 8], ['5 rounds @ 95lb:', 5],
  ['every 2min x 6:', 6], ['EMOM 8min:', 8], ['every 90s for 12min:', 8],
  ['21-15-9:', 3], ['8..1:', 8], ['1..4..1:', 7], ['250-500-750 m:', 3],
];
/** What may stand around the count and the name; `#` is the count. */
const SHAPES = [
  '# Burpee', '# Thruster @ 95lb', '# DB Curl (each arm) @ 2x35lb', '#/leg Lunge', '# Back Squat @ 75% 1RM',
  '# Thruster (women 65lb / men 95lb)', '# Deadlift @ 100kg, tempo 33X1', '# Wall Ball @ 20lb shared',
  '# reps Pull-Up, unbroken', '# Goblet Squat, note: "slow"', '# Row', '# Air Squat, unscored',
];
const written = (from: number, to: number, shape: string) => ({
  run: shape.replace('#', `${from}..${to}`),
  change: `${shape.replace('#', `${from}`)}, ${to < from ? '-1' : '+1'} each round`,
});

describe('a run on a step: the same workout as ±1 each round', () => {
  // Totals, cues, goals and exports are all worked out from the timeline alone, so
  // equal timelines are the whole proof, and it is cheap enough to ask everywhere.
  it('agrees on the timeline and what is said about it, in every block that has rounds', () => {
    let compared = 0;
    for (const [header, n] of HEADERS) {
      for (const shape of SHAPES) {
        for (const [from, to] of [[n, 1], [1, n], [n + 4, 5], [3, n + 2]]) {
          const w = written(from, to, shape);
          const src = (line: string) => `${header}\n  - ${line}\n  - 10 Push-Up\n  rest 1min`;
          const a = tl(src(w.run)), b = tl(src(w.change));
          eq(a, b, `${header} ${w.run}`);
          eq(diags(src(w.run)), diags(src(w.change)), `${header} ${w.run}: diagnostics`);
          eq(steps(a.root).filter((s) => s.movement === steps(a.root)[0].movement).map((s) => s.quantity),
            Array.from({ length: n }, (_, i) => ({ kind: 'reps', value: from + i * Math.sign(to - from) })),
            `${header} ${w.run}: counts`);
          compared++;
        }
      }
    }
    eq(compared, HEADERS.length * SHAPES.length * 4);
  });

  it('agrees on totals, muscles, tonnage, goals, cues and every export', () => {
    for (const header of ['5 rounds for time:', 'EMOM 5min:']) {
      for (const shape of ['# Thruster @ 95lb', '#/leg Lunge', '# DB Curl (each arm) @ 2x35lb']) {
        const w = written(5, 1, shape);
        const src = (line: string) => `${header}\n  - ${line}\n  - 10 Push-Up\n  rest 1min`;
        eq(derived(tl(src(w.run))), derived(tl(src(w.change))), `${header} ${w.run}`);
      }
    }
  });

  it('agrees when the block sits inside others, and beside a change in a sibling', () => {
    for (const wrap of [
      (l: string) => `conditioning:\n  - 4 rounds:\n      - ${l}\n      - 5 Pull-Up`,
      (l: string) => `2 rounds:\n  - 4 rounds:\n      - ${l}\n  rest 2min`,
      (l: string) => `4 rounds:\n  - 200m Run, +100m each round\n  - ${l}`,
      (l: string) => `4 rounds:\n  superset:\n    - ${l}\n  - 1 Pull-Up, +1 each round`,
      (l: string) => `team of 2:\n  - 4 rounds:\n      - ${l}`,
    ]) {
      const w = written(4, 1, '# Thruster @ 95lb');
      eq(tl(wrap(w.run)), tl(wrap(w.change)), wrap(w.run));
      eq(diags(wrap(w.run)), diags(wrap(w.change)), wrap(w.run));
    }
  });

  it('is unresolved exactly where the older spelling is', () => {
    // The label and the kept rule show the spelling, so they are what is left out.
    const bare = (i: TimelineItem): unknown => i.kind === 'step' ? { ...i, label: '', perRound: !!i.perRound }
      : i.kind === 'group' ? { ...i, items: i.items.map(bare), interrupt: undefined } : i;
    for (const wrap of [
      (l: string) => `AMRAP 10min:\n  - ${l}`,
      (l: string) => `every 1min until failure:\n  - ${l}`,
      (l: string) => `every 90s for 10min:\n  - ${l}`,
      (l: string) => `for time:\n  - ${l}`,
      (l: string) => `4 rounds:\n  superset:\n    - ${l}\n  - 5 Pull-Up`,
      (l: string) => `- ${l}`,
    ]) {
      for (const [from, to] of [[4, 1], [1, 4]]) {
        const w = written(from, to, '# Burpee');
        const a = tl(wrap(w.run)), b = tl(wrap(w.change));
        eq(bare(a.root), bare(b.root), wrap(w.run));
        eq(volume(a), volume(b), wrap(w.run));
        eq(steps(a.root)[0].label, `${from}..${to} Burpees`);
      }
    }
  });

  it('counts Chris\'s shape by hand', () => {
    const src = '8 RFT:\n  - 8..1 Burpee\n  - 10 Push-Up\n  - 10 Air Squat\n  - 1..8 Goblet Squat @ 50lb';
    const v = volume(tl(src));
    eq(v.byMovement.Burpee.reps, 36);
    eq(v.byMovement['Goblet Squat'].reps, 36);
    eq(v.totals.reps, 36 + 80 + 80 + 36);
    eq(v.unbounded, false);
    eq(labels(src).filter((_, i) => i % 4 === 0 || i % 4 === 3).slice(0, 4),
      ['8 Burpees', '1 Goblet Squat @ 50lb', '7 Burpees', '2 Goblet Squats @ 50lb']);
    eq(codes(src).filter((c) => /run|round|scheme/.test(c)), []);
  });
});

describe('a run on a step: read and written', () => {
  it('is a count and a change of one, and keeps its end', () => {
    eq(firstStep('8 rounds:\n  - 8..1 Burpee').quantity, { kind: 'reps', value: 8 });
    eq(firstStep('8 rounds:\n  - 8..1 Burpee').perRound, { delta: -1, unit: 'reps', to: 1 });
    eq(firstStep('8 rounds:\n  - 1..8 Burpee').perRound, { delta: 1, unit: 'reps', to: 8 });
  });

  it('is not rewritten into the other spelling, nor the other into it', () => {
    for (const line of ['8..1 Burpees', '1..8 Goblet Squats @ 50lb', '8 Burpees, -1 each round', '1 Burpee, +1 each round',
      '8..1 Lunges (each leg)', '8..1 Burpees or Air Squats', '8..1 Burpees or 10 Air Squats',
      '10 Burpees or 8..1 Air Squats', '8..1 Burpees or 1..8 Air Squats']) {
      const src = `8 rounds:\n  - ${line}\n`;
      eq(fmt(src), src);
    }
    const choice = '8 rounds:\n  choice:\n    - 8..1 Burpees\n    - 12 Air Squats\n';
    eq(fmt(choice), choice);
  });

  it('reads the loose spellings and the count after the name', () => {
    for (const line of ['8 .. 1 Burpee', '8..1 reps Burpee', '8..1 reps of Burpee', 'Burpee 8..1', 'Burpee, 8..1', 'Burpee x 8..1']) {
      eq(fmt(`8 rounds:\n  - ${line}`), '8 rounds:\n  - 8..1 Burpees\n', line);
    }
  });

  it('is not a rep range, and a range is not a run', () => {
    eq(firstStep('5 rounds:\n  - 8-12 Curl').quantity, { kind: 'range', min: 8, max: 12 });
    eq(firstStep('5 rounds:\n  - 8-12 Curl').perRound, undefined);
    eq(firstStep('5 rounds:\n  - 8..12 Curl').quantity, { kind: 'reps', value: 8 });
    eq(labels('5 rounds:\n  - 8-12 Curl'), ['8-12 Curls']);
    eq(labels('5 rounds:\n  - 8..12 Curl'), ['8 Curls', '9 Curls', '10 Curls', '11 Curls', '12 Curls']);
  });

  it('is an alternative\'s own count as well as a step\'s', () => {
    eq(labels('3 rounds:\n  - 3..1 Burpee or Air Squat'), ['3 Burpees or Air Squats', '2 Burpees or Air Squats', '1 Burpee or Air Squat']);
    eq(labels('3 rounds:\n  - 10 Burpee or 3..1 Air Squat'), ['10 Burpees or 3 Air Squats', '10 Burpees or 2 Air Squats', '10 Burpees or 1 Air Squat']);
    eq(derived(tl('3 rounds:\n  - 3..1 Burpee or Air Squat')), derived(tl('3 rounds:\n  - 3 Burpee, -1 each round or Air Squat')));
  });
});

describe('a run on a step: where it does not fit', () => {
  const only = (src: string) => { const d = diags(src); eq(d.length, 1, `${src}: ${JSON.stringify(d)}`); return d[0]; };

  it('is an error when it is longer than the rounds, which take their counts from its start', () => {
    const src = '8 rounds:\n  - 10..1 Burpee';
    const d = only(src);
    eq([d.severity, d.code, d.line], ['error', 'rep-run-length', 2]);
    ok(d.message.includes('10 counts for 8 rounds') && d.message.includes('`10..3 Burpee`'), d.message);
    eq(labels(src).at(-1), '3 Burpees');
  });

  it('is an error when it is shorter, and the rounds past its end have no count', () => {
    const src = '10 rounds:\n  - 8..1 Burpee';
    const d = only(src);
    eq([d.severity, d.code], ['error', 'rep-run-length']);
    ok(d.message.includes('rounds 9 to 10 have none'), d.message);
    eq(labels(src).slice(7), ['1 Burpee', 'Burpee', 'Burpee'], 'not nought, and not minus one');
    eq(volume(tl(src)).unbounded, true);
    eq(volume(tl(src)).totals.reps, 36);
    // A climb could go on, and the author wrote that it does not.
    eq(labels('4 rounds:\n  - 1..3 Burpee'), ['1 Burpee', '2 Burpees', '3 Burpees', 'Burpee']);
    ok(only('4 rounds:\n  - 1..3 Burpee').message.includes('round 4 has none'));
  });

  it('checks intervals, rep schemes and alternatives the same way', () => {
    for (const src of ['EMOM 10min:\n  - 8..1 Burpee', 'every 1min x 5:\n  - 1..8 Burpee',
      '5 rounds:\n  - 10 Burpee or 3..1 Air Squat', '5 rounds:\n  - 3..1 Burpee or Air Squat',
      '5 rounds:\n  choice:\n    - 12 Burpee\n    - 3..1 Air Squat',
      '5 rounds:\n  superset:\n    - 3..1 Burpee\n  - 5 Pull-Up, +1 each round']) {
      eq(only(src).code, 'rep-run-length', src);
    }
    ok(codes('21-15-9:\n  - Thruster\n  - 5..1 Burpee').includes('rep-run-length'));
  });

  it('is a warning where nothing says how many rounds there are', () => {
    for (const src of ['AMRAP 10min:\n  - 1..8 Burpee', 'AMRAP 10min:\n  - 8..1 Burpee', 'for time:\n  - 8..1 Burpee',
      '- 8..1 Burpee', 'every 90s for 10min:\n  - 8..1 Burpee', 'every 1min until failure:\n  - 1..8 Burpee',
      '8 rounds:\n  superset:\n    - 8..1 Burpee', '3 rounds:\n  - AMRAP 3min:\n      - 1..3 Burpee',
      'for time:\n  - 100 Wall Ball @ 20lb\n  every 1min x 5: 5..1 Burpee']) {
      const d = only(src);
      eq([d.severity, d.code], ['warning', 'rep-run-no-rounds'], src);
    }
    ok(only('AMRAP 10min:\n  - 1..8 Burpee').message.includes('`1 Burpee, +1 each round`'), 'the open-ended climb has a spelling');
  });

  it('reports a second change beside it, and keeps the run', () => {
    for (const second of ['-1 each round', '+2 each round', '+10lb each round']) {
      const src = `3 rounds:\n  - 3..1 Thruster @ 95lb, ${second}`;
      const d = only(src);
      eq([d.severity, d.code], ['warning', 'rep-run-and-change']);
      ok(d.message.includes(`\`${second}\``), d.message);
      eq(labels(src), ['3 Thrusters @ 95lb', '2 Thrusters @ 95lb', '1 Thruster @ 95lb']);
      eq(fmt(src), `3 rounds:\n  - 3..1 Thrusters @ 95lb, ${second}\n`, 'the text survives');
    }
  });

  it('is held beside a set count, which could mean two things', () => {
    for (const line of ['3x3..1 Burpee', '3..1 Burpee x3', '3 sets of 3..1 Burpee']) {
      const src = `3 rounds:\n  - ${line}`;
      eq(firstStep(src).quantity, { kind: 'open' }, line);
      eq(firstStep(src).perRound, undefined, line);
      const d = only(src);
      eq(d.code, 'step-rep-scheme', line);
      ok(d.message.includes('`3x3 Burpee, -1 each round`') && d.message.includes('`3..1:`'), d.message);
      eq(fmt(fmt(src)), fmt(src), line);
    }
  });

  it('is held when it goes nowhere, or answers a question already answered', () => {
    ok(only('3 rounds:\n  - 5..5 Burpee').message.includes('Write `5 Burpee`'));
    ok(only('3 rounds:\n  - 10 Burpee, 3..1').message.includes('second count'));
    ok(codes('3 rounds:\n  - Burpee, +1 each round, 3..1').includes('step-rep-scheme'));
    eq(labels('3 rounds:\n  - 10 Burpee, 3..1'), ['10 Burpees']);
  });

  it('may not reach zero', () => {
    eq(only('9 rounds:\n  - 8..0 Burpee').code, 'per-round-below-one');
    eq(only('9 rounds:\n  - 0..8 Burpee').code, 'non-positive-reps');
  });

  it('leaves the schemes a step still cannot carry held and reported', () => {
    for (const s of ['21-15-9', '21-12-9', '1..5..1', '8..1 cal', '100..500m', '5-4-3-2-1']) {
      const src = `3 rounds:\n  - ${s} Row`;
      eq(firstStep(src).unknown, [s], s);
      eq(firstStep(src).movement, 'Row', s);
      eq(only(src).code, 'step-rep-scheme', s);
    }
    const hint = (s: string) => only(`5 rounds:\n  - ${s} Burpee`).message;
    ok(hint('5-4-3-2-1').includes('`5..1 Burpee`'), 'one apart is a run');
    ok(hint('21-15-9').includes('`21 Burpee, -6 each round`'), 'evenly apart is a change');
    ok(!/each round|as a run/.test(hint('21-12-9')), 'uneven is a block');
  });
});
