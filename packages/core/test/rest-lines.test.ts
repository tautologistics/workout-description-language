/**
 * A rest is the same rest with a dash and without one (spec §6, DEC-092).
 *
 * Chris wrote `- rest 3min` under `- 10 Back Squats`, and the board took it for a timed movement
 * called "rest": it waited for a press before it counted, and came once more after the last round.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { parseResult, resultData } from '../src/result.ts';
import type { Node } from '../src/ast.ts';

/** Each way to write one, and how `fmt` writes it. */
const RESTS: [string, string][] = [
  ['rest 3min', 'rest 3min'], ['rest 90s', 'rest 1min30s'], ['Rest 3 minutes', 'rest 3min'], ['rest 1:30', 'rest 1min30s'],
  ['rest 3', 'rest 3min'], ['rest', 'rest'], ['rest as needed', 'rest as needed'], ['rest = work', 'rest = work'],
  ['rest until HR < 130bpm', 'rest until HR < 130bpm'], ['rest 400m Jog', 'rest 400m Jog'],
  ['rest 3min after last', 'rest 3min after last'], ['rest as needed after last', 'rest as needed after last'],
  ['3min rest', 'rest 3min'], ['3 min Rest', 'rest 3min'], ['90 sec rest', 'rest 1min30s'], ['1 min 30 s rest', 'rest 1min30s'],
  ['3:00 rest', 'rest 3min'], ['3min rest after last', 'rest 3min after last'],
];
/** Where one can stand: the text around it. */
const PLACES: [string, (rest: string) => string][] = [
  ['in rounds', (r) => `5 rounds:\n  - 10 Back Squat @ 50lb\n  ${r}\n`],
  ['between blocks', (r) => `5 rounds:\n  - 10 Burpee\n${r}\n- 20 Sit-Up\n`],
  ['deeper', (r) => `3 rounds:\n  any order:\n    - 10 Burpee\n    - 10 Sit-Up\n  ${r}\n`],
  ['first', (r) => `${r}\n- 10 Burpee\n`],
  ['alone', (r) => `${r}\n`],
  ['with a comment', (r) => `5 rounds:\n  - 10 Burpee\n  ${r}   // walk\n`],
  ['in an EMOM', (r) => `EMOM 9min:\n  min 1: 10 Burpee\n  min 2: ${r}\n`],
  ['in braces', (r) => `4 rounds: { 10 Burpee, ${r} }\n`],
];
const all = (body: Node[]): Node[] => body.flatMap((n) => [n, ...(n.node === 'block' ? all(n.children) : [])]);

describe('a rest line', () => {
  it('is the same with a dash, wherever it stands', () => {
    for (const [where, put] of PLACES) for (const [line] of RESTS) {
      const [bare, dashed] = [parse(put(line)), parse(put(`- ${line}`))];
      eq(dashed.errors, [], `${where}: - ${line}`);
      eq(JSON.stringify(dashed.workout), JSON.stringify(bare.workout), `${where}: - ${line}`);
      eq(all(dashed.workout.body).filter((n) => n.node === 'rest').length, 1, `${where}: - ${line}`);
    }
  });
  it('is tidied to one spelling, with no dash, and tidying again changes nothing', () => {
    for (const [, put] of PLACES) for (const [line, tidy] of RESTS) for (const dash of ['', '- ']) {
      const once = format(parse(put(dash + line)).workout);
      ok(once.split('\n').some((l) => l.trim().replace(/^min 2: /, '') === tidy), `${dash}${line}: ${once}`);
      eq(format(parse(once).workout), once);
    }
  });
  it('comes between the rounds, and a clock ends it', () => {
    const cues = run(compile(parse('# Poop\n\n5 Rounds:\n  - 10 Back Squats @ 50lbs\n  - rest 3min\n').workout)).cues;
    eq(cues.map((c) => c.kind).join(' '), 'step rest step rest step rest step rest step');
    eq(cues.filter((c) => c.kind === 'rest').map((c) => `${c.pacing} ${c.seconds}`), Array(4).fill('timed 180'));
  });
  it('keeps its time where something it can\'t read follows a comma, and says so', () => {
    const { workout, errors } = parse('5 rounds:\n  - 10 Burpee\n  - 3min rest, note: "walk", slowly\n');
    const rest = all(workout.body).find((n) => n.node === 'rest')!;
    eq([rest.node === 'rest' && rest.duration, errors.length], [{ kind: 'duration', seconds: 180 }, 1]);
    ok(errors[0].message.includes('note: "walk", slowly'), errors[0].message);
    const once = format(workout);
    ok(once.includes('\n  rest 3min, note: "walk", slowly\n'), once);
    eq(format(parse(once).workout), once);
  });
  it('and with other words behind it, which are no movement to recover by', () => {
    for (const [line, tidy] of [['rest 3min (walk)', 'rest 3min, (walk)'], ['3min rest @ easy', 'rest 3min, @ easy'],
      ['rest 1min each', 'rest 1min, each'], ['30s rest x3', 'rest 30s, x3']]) for (const dash of ['', '- ']) {
      const { workout, errors } = parse(`5 rounds:\n  - 10 Burpee\n  ${dash}${line}\n`);
      const rest = all(workout.body).find((n) => n.node === 'rest')!;
      eq([rest.node === 'rest' && rest.duration?.kind, errors.length], ['duration', 1], line);
      const once = format(workout);
      ok(once.includes(`\n  ${tidy}\n`), once);
      eq(format(parse(once).workout), once);
    }
    eq(parse('rest 90s Walk').errors, [], 'a movement is');
    for (const line of ['rest 200m (easy jog)', 'rest 3 x 400m Jog', 'rest 10 each side Lunge']) {
      const { workout, errors } = parse(`- ${line}`);
      eq([errors, format(workout)], [[], `${line}\n`], 'a distance or a count is no time');
    }
    eq(format(parse('- rest 3min (walk) after last').workout), 'rest 3min after last, (walk)\n');
  });
  it('is read in a record from when it was a movement', () => {
    const r = parseResult('@snapshot\n  5 rounds:\n    - 10 Burpee\n    - rest 3min\n@date 2026-12-30\n\ntimes:\n  round 1 of 5:\n    - 10 Burpees in 0:40\n    - 3:00 rest in 1:40\n');
    const [, rest] = resultData(r).movements;
    eq([rest.kind, rest.movement, rest.seconds, rest.quantity], ['rest', null, 100, { kind: 'duration', seconds: 180 }]);
  });
  it('loses nothing that is indented under it', () => {
    for (const dash of ['', '- ']) {
      const { workout, errors } = parse(`5 rounds:\n  - 10 Burpee\n  ${dash}rest 3min\n    - 10 Sit-Up\n`);
      eq(errors.map((e) => e.line), [4]);
      eq(format(workout), '5 rounds:\n  - 10 Burpees\n  rest 3min\n    - 10 Sit-Up\n');
    }
  });
  it('is not a distance, nor a movement whose name begins with it', () => {
    for (const line of ['400m rest', '50m rest', '90 rest', 'Rest-Pause Squat', '5 Rest-Pause Squat', '400m Jog rest', 'Restorative Yoga']) {
      for (const dash of ['', '- ']) eq(parse(dash + line).workout.body.map((n) => n.node), ['step'], dash + line);
    }
  });
});
