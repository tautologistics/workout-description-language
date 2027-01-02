/**
 * The run: a timeline laid out as the things an athlete does, in order.
 *
 * What matters here is that a cue points back at the line that was written.
 * Everything a display does — a cursor on the whiteboard, a header saying where
 * you are — rests on that mapping, and a rep scheme is where it gets
 * interesting: three cues, one line.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run, roundLabel } from '../src/run.ts';
import { volume } from '../src/volume.ts';
import { exportGarminConnect } from '../src/adapters/garmin-connect.ts';

const r = (src: string, opts = {}) => run(compile(parse(src).workout), opts);
const corpus = join(dirname(fileURLToPath(import.meta.url)), '../../../examples/corpus');

describe('run: order', () => {
  it('walks a couplet in written order', () => {
    const { cues } = r('sequence:\n  - 10 Push-Up\n  - 10 Air Squat');
    eq(cues.map((c) => c.movement), ['Push-Up', 'Air Squat']);
  });

  it('expands rounds, which the timeline leaves as a tree', () => {
    const { cues } = r('3 rounds:\n  - 10 Push-Up\n  - 10 Air Squat');
    eq(cues.length, 6);
    eq(cues.map((c) => c.rounds[0].round), [1, 1, 2, 2, 3, 3]);
    eq(cues[0].rounds[0].of, 3);
  });

  it('keeps a rest between rounds out of the last one', () => {
    const { cues } = r('3 sets:\n  - 5 Back Squat @ 225lb\n  rest 3min');
    eq(cues.filter((c) => c.kind === 'rest').length, 2, 'no rest after the final set');
  });

  it('runs `3x5 Squat, rest 3min` as the block it stands for', () => {
    // Everything but the line a cue points at, since one form is written on one.
    const strip = (x: unknown) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'line' || k === 'under' ? undefined : v)));
    for (const [step, rest] of [
      ['3x5 Back Squat @ 225lb', 'rest 3min'], ['3x30s Plank', 'rest 1min'], ['4x500m Row', 'rest 200m Jog'],
      ['3x5 Back Squat', 'rest 2min after last'], ['3x5 Back Squat', 'rest as needed'],
    ]) {
      const [, n, one] = step.match(/^(\d)x(.*)$/)!;
      const block = `${n} sets:\n  - ${one}\n  ${rest}`;
      eq(strip(r(`- ${step}, ${rest}`)), strip(r(block)), `${step}, ${rest}`);
      eq(strip(volume(compile(parse(`- ${step}, ${rest}`).workout))), strip(volume(compile(parse(block).workout))), step);
      eq(strip(exportGarminConnect(compile(parse(`- ${step}, ${rest}`).workout))),
        strip(exportGarminConnect(compile(parse(block).workout))), `${step} exported`);
    }
    // The rest belongs to the step's own sets, so an outer block's last round keeps it.
    eq(r('2 rounds:\n  - 3x5 Back Squat, rest 1min\n  - 10 Push-Up').cues.map((c) => c.kind).join(' '),
      Array(2).fill('step rest step rest step step').join(' '));
  });

  it('does not invent a round count for an AMRAP', () => {
    const { cues, loops, window } = r('AMRAP 20min:\n  - 10 Push-Up\n  - 15 Air Squat');
    eq(cues.length, 2, 'one pass');
    eq(loops, true, 'and start again at the end');
    eq(window, 1200);
  });

  it('will lay an AMRAP out flat when asked', () => {
    const { cues, loops } = r('AMRAP 20min:\n  - 10 Push-Up', { unboundedRounds: 4 });
    eq(cues.length, 4);
    eq(loops, false);
  });

  it('stops rather than expanding without bound', () => {
    const { cues, warnings } = r('100 rounds:\n  - 10 Push-Up\n  - 10 Air Squat', { maxCues: 20 });
    ok(cues.length <= 20 + 2, `${cues.length} cues`);
    ok(warnings.some((w) => w.includes('truncated')), warnings.join('; '));
  });
});

describe('run: the source line a cursor points at', () => {
  it('points every cue at the line it was written on', () => {
    const src = '# Two things\nsequence:\n  - 10 Push-Up\n  - 10 Air Squat\n';
    const lines = src.split('\n');
    for (const c of r(src).cues) {
      ok(c.line !== undefined, `${c.label} has no line`);
      ok(lines[c.line! - 1].includes(c.movement!), `line ${c.line} is "${lines[c.line! - 1]}"`);
    }
  });

  it('points all three tiers of a rep scheme at the one line that was written', () => {
    // The reader is looking at `21-15-9`, not at tier two of it.
    const { cues } = r('21-15-9:\n  - Thruster @ 95lb\n  - Pull-Up');
    eq(cues.length, 6);
    const thrusters = cues.filter((c) => c.movement === 'Thruster');
    eq(new Set(thrusters.map((c) => c.line)).size, 1, 'one line for all three tiers');
    eq(thrusters.map((c) => (c.quantity as { value: number }).value), [21, 15, 9]);
  });

  it('points every round of a repeat at the same lines', () => {
    const { cues } = r('3 rounds:\n  - 10 Push-Up\n  - 10 Air Squat');
    eq(cues.filter((c) => c.movement === 'Push-Up').map((c) => c.line), [2, 2, 2]);
  });

  it('gives a rest its own line', () => {
    const { cues } = r('2 sets:\n  - 5 Back Squat\n  rest 3min');
    const rest = cues.find((c) => c.kind === 'rest')!;
    eq(rest.line, 3);
  });
});

describe('run: what a display shows', () => {
  it('says which cues end by themselves and which wait', () => {
    const { cues } = r('sequence:\n  - 2min Row\n  - 10 Push-Up');
    eq(cues[0].pacing, 'timed');
    eq(cues[0].seconds, 120);
    eq(cues[1].pacing, 'athlete', 'ten push-ups end when they end');
  });

  it('reads a round out loud', () => {
    const { cues } = r('3 rounds:\n  - 10 Push-Up');
    eq(roundLabel(cues[1].rounds), 'round 2/3');
  });

  it('says which tier of a rep scheme a cue is, and leaves it out of the label', () => {
    const { cues } = r('21-15-9:\n  - Thruster @ 95lb\n  - Pull-Up');
    eq(cues.map((c) => `${c.rounds[0].round}/${c.rounds[0].of}`), ['1/3', '1/3', '2/3', '2/3', '3/3', '3/3']);
    eq(roundLabel(cues[2].rounds), '', 'the count already says it');
  });

  it('rests between the tiers of a rep scheme, as between rounds', () => {
    eq(r('21-15-9:\n  - Thruster\n  rest 1min').cues.filter((c) => c.kind === 'rest').length, 2);
  });

  it('a rest in the middle of a round is in every round, the last one too', () => {
    const kinds = (text: string) => r(text).cues.map((c) => c.kind[0]).join('');
    eq(kinds('2 rounds:\n  - 10 Curl\n  rest 1min\n  - 10 Dip\n  rest 2min'), 'srsrsrs');
    eq(kinds('2 rounds:\n  superset:\n    - 10 Curl\n    - 10 Dip\n    rest 2min'), 'ssrss');
    eq(kinds('3 rounds:\n  21-15-9:\n    - Curl\n    rest 1min'), 'srsrssrsrssrsrs');
  });

  it('carries the cadence of a clock-driven block, written out by round or not', () => {
    eq(r('every 90s x 4:\n  - 5 Deadlift').cues[0].rounds[0].every, 90);
    eq(r('EMOM 5min:\n  - 3 Power Clean, +1 each round').cues[4].rounds[0].every, 60);
    eq(r('3 rounds:\n  - 5 Deadlift').cues[0].rounds[0].every, undefined);
  });

  it('gives each minute of an EMOM its own entry, in turn', () => {
    const { cues, totalSeconds } = r('EMOM 6min:\n  min 1: 3 Muscle-Up\n  min 2: 6 Ring Dip\n  min 3: rest');
    eq(cues.map((c) => `${c.rounds[0].round} ${c.label}`),
      ['1 3 Muscle-Ups', '2 6 Ring Dips', '3 rest', '4 3 Muscle-Ups', '5 6 Ring Dips', '6 rest']);
    eq(totalSeconds, 360);
    // A minute nobody wrote has nothing in it, and does not move the others.
    eq(r('EMOM 6min:\n  min 1: 3 Muscle-Up\n  min 3: 6 Ring Dip').cues.map((c) => c.rounds[0].round), [1, 3, 4, 6]);
  });

  it('says nothing about a block that runs once', () => {
    const { cues } = r('sequence:\n  - 10 Push-Up');
    eq(roundLabel(cues[0].rounds), '');
  });

  it('does not call the first pass of an AMRAP "round 1"', () => {
    // An AMRAP has no rounds until you have done some, and counting those is
    // the runtime's job. Saying "round 1" is noise on every cue.
    eq(roundLabel(r('AMRAP 20min:\n  - 10 Push-Up').cues[0].rounds), '');
    // Laid out flat, the rounds are real and worth naming.
    const flat = r('AMRAP 20min:\n  - 10 Push-Up', { unboundedRounds: 3 });
    eq(roundLabel(flat.cues[1].rounds), 'round 2');
  });

  it('totals a workout that is entirely on the clock', () => {
    eq(r('sequence:\n  - 2min Row\n  - 1min Bike').totalSeconds, 180);
  });

  it('says a cap is a cap and not a total', () => {
    // `for time, cap 12min:` is athlete-paced work you are *given* twelve
    // minutes for. Reported as `totalSeconds` it read as "this takes twelve
    // minutes", which is the AMRAP window conflation one step along.
    const capped = r('for time, cap 12min:\n  - 21 Pull-Ups\n  - 21 Thrusters @ 95lb');
    eq(capped.cap, 12 * 60);
    eq(capped.totalSeconds, undefined, 'no total, because there is none to know');
    eq(capped.window, undefined, 'and a cap is not a clock you are racing');
  });

  it('reports both where the cap is also the length', () => {
    // A bare AMRAP takes whatever is left of the cap (spec §5.6), so this one
    // ends at twenty-five minutes rather than merely by then.
    const tiff = r('for time, cap 25min:\n  - 1.5mi Run\n  AMRAP:\n    - 11 Chest-to-Bar Pull-Ups');
    eq(tiff.cap, 25 * 60);
    eq(tiff.totalSeconds, 25 * 60);
  });

  it('does not let a cap outlive the clock it stops', () => {
    // Every cue is timed, so the cues can be summed — but eight minutes of work
    // under a five-minute cap is five minutes of workout. Reported unclamped it
    // put `duration 8:00` next to `cap 5:00`, two rows contradicting each other.
    const cut = r('for time, cap 5min:\n  - 4min Row\n  - 4min Bike');
    eq(cut.totalSeconds, 5 * 60);
    eq(cut.cap, 5 * 60);
    // A cap the work never reaches leaves the total alone.
    eq(r('for time, cap 20min:\n  - 4min Row\n  - 4min Bike').totalSeconds, 8 * 60);
  });

  it('does not let a cap on one section speak for the workout', () => {
    // The same rule as the window: a capped section between two others caps
    // that section, and the workout is not on its clock.
    const part = r('sequence:\n  - 10min Row\nfor time, cap 5min:\n  - 50 Burpees');
    eq(part.cap, undefined);
    eq(part.totalSeconds, undefined);
  });

  it('lays out every corpus workout, and every cue in them knows its line', () => {
    // The point is the walk, not the numbers: nothing in 190 real workouts
    // should produce a structure that cannot be laid out, or a cue a cursor
    // cannot point at.
    let checked = 0, cues = 0, orphaned = 0;
    for (const f of readdirSync(corpus).filter((x) => x.endsWith('.wdl'))) {
      const src = readFileSync(join(corpus, f), 'utf8');
      const total = src.split('\n').length;
      for (const c of r(src).cues) {
        cues++;
        if (c.line === undefined || c.line < 1 || c.line > total) orphaned++;
      }
      checked++;
    }
    ok(checked > 150, `${checked} workouts`);
    ok(cues > 1000, `${cues} cues`);
    eq(orphaned, 0, 'cues pointing at no line in their own file');
  });
});
