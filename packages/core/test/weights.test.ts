/** Which movements have a weight or a size to write down, and what gets written. */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { checkResult, loadAt, parseResult, resultData } from '../src/result.ts';
import { asWritten, compose, fields, join, movementRecords, recorded, weightRows, withLoad } from '../src/weights.ts';

const look = movementRecords();
const rows = (source: string) =>
  weightRows(run(compile(parse(source).workout)).cues.map((cue) => ({ cue, where: '' })), look);
const kinds = (source: string) => rows(source).map((r) =>
  [r.movement, ...(['weight', 'height', 'band'] as const).filter((k) => r.sizes[k]), r.sizes.pair ? 'pair' : ''].filter(Boolean).join(' '));

describe('weights — what there is to choose', () => {
  it('finds the equipment in the record, the load, or the name', () => {
    eq(kinds('- 5 Back Squat\n- 21 Thruster\n- 10 Kettlebell Swing\n- 10 Box Jump\n- 10 Banded Good Morning'),
      ['Back Squat weight', 'Thruster weight', 'Kettlebell Swing weight', 'Box Jump height', 'Banded Good Morning band']);
  });
  it('a box and a pair of dumbbells are both asked about', () => {
    eq(kinds('- 10 Step-up\n- 10 Dumbbell Thruster\n- 50m Farmers Carry'),
      ['Step-up weight height', 'Dumbbell Thruster weight pair', 'Farmers Carry weight pair']);
  });
  it('bodyweight work and a rower have nothing to choose, and can still be given a weight', () => {
    const r = rows('- 500m Row\n- 1min Bike @ 90% FTP\n- 10 Burpee\n- 10 Pull-Up\n- 400m Run');
    eq(r.map((x) => x.sized), [false, false, false, false, false]);
    eq(r[3].movement, 'Pull-Up');
  });
  it('a weight the file asks for makes a row, whatever the movement', () => {
    ok(rows('- 5 Pull-Up @ 20lb')[0].sized);
    ok(rows('- 5 Pull-Up @ heavy')[0].sized);
    eq(rows('- 5 Deadlift @ heavy')[0].hint, 'heavy');
  });
  it('tells a changed percentage from the one before, and one weight of two', () => {
    eq(rows('- 5 Back Squat @ 70%\n- 5 Back Squat @ 85%')[0].asks, ['70%', '85%']);
    eq(rows('- 10 Deadlift\n- 5 Deadlift @ 225lb')[0].asks, ['', '225lb']);
  });
  it('one movement is one row, however it is written and however often', () => {
    const [r, ...rest] = rows('2 rounds:\n  - 10 Thrusters @ 95lb\n  - 5 Thruster @ 135lb');
    eq(rest, []);
    eq(r.times.length, 4);
  });
  it('a choice of machines is a row for each', () => {
    eq(rows('- 10 Kettlebell Swing or Dumbbell Snatch').map((r) => r.movement), ['Kettlebell Swing', 'Dumbbell Snatch']);
  });
});

describe('weights — the one the file asks for', () => {
  it('is offered once when it never changes, and each time when it does', () => {
    eq(asWritten(rows('5 sets:\n  - 5 Back Squat @ 225lb')[0]), '225lb');
    eq(asWritten(rows('3 sets:\n  - 5 Back Squat @ 135lb, +20lb each round')[0]), '135lb, 155lb, 175lb');
  });
  it('is not offered where the file leaves it open', () => {
    eq(asWritten(rows('- 5 Back Squat')[0]), '');
    eq(asWritten(rows('- 5 Back Squat @ 75% 1RM')[0]), '');
    eq(asWritten(rows('- 5 Back Squat @ 135lb\n- 5 Back Squat')[0]), '');
  });
  it('keeps the box with the bell', () => {
    eq(asWritten(rows('- 20 Wall Ball @ 20lb to 10ft')[0]), '20lb to 10ft');
  });
});

describe('weights — writing one down', () => {
  it('goes to the form and back', () => {
    for (const v of ['95lb', '2x50lb', '42.5kg', '24in', '2x35lb to 20in', '20lb to 10ft', 'green band', '1.5pood', 'level 5']) {
      eq(compose(fields(v)), v);
    }
  });
  it('nothing typed is nothing recorded', () => {
    eq([compose({}), compose({ weight: '' }), compose({ weight: '0' }), compose({ weight: 'x' }), compose({ band: ' ' })], ['', '', '', '', '']);
  });
  it('reads a decimal comma, and a comma in words cannot make two', () => {
    eq(compose({ weight: '42,5', unit: 'kg' }), '42.5kg');
    eq(compose({ band: 'green, doubled' }), 'green doubled band');
  });
  it('a round left empty is the same as the one before', () => {
    eq(join(['60kg', '', '80kg', '80kg', '']), '60kg, 60kg, 80kg');
    eq(join(['', '80kg']), '80kg');
    eq(join(['', '']), '');
  });
  it('finds a movement\'s own entry under another spelling', () => {
    const [r] = rows('- 21 Thrusters');
    const loads = parseResult('result: x\nloads:\n  - thrusters @ 65lb').loads;
    eq(recorded(loads, r, look)?.value, '65lb');
    eq(withLoad(loads, r, '75lb', look).map((l) => l.value), ['75lb']);
    eq(withLoad(loads, r, '', look), []);
    eq(withLoad([], r, '95lb', look).map((l) => `${l.movement} @ ${l.value}`), ['Thruster @ 95lb']);
  });
});

describe('result: a weight for each time round', () => {
  const of = (load: string, body: string) =>
    parseResult(`result: x\ndate: 2026-08-21\nscore: 9:00\nloads:\n  - ${load}\nsnapshot:\n  for time:\n${body}`);
  const targets = (r: any) => JSON.stringify(checkResult(r).instance).match(/"value":\d+,"unit":"kg"/g);
  it('the last one written holds for the rest', () => {
    const [l] = of('Back Squat @ 60kg, 80kg', '    - 5 Back Squat').loads;
    eq([0, 1, 2, 9].map((n) => loadAt(l, n)), ['60kg', '80kg', '80kg', '80kg']);
  });
  it('goes line by line where there is a line for each', () => {
    eq(targets(of('Back Squat @ 60kg, 80kg', '    - 5 Back Squat\n    - 3 Back Squat')),
      ['"value":60,"unit":"kg"', '"value":80,"unit":"kg"']);
  });
  it('one line done several times is read at its heaviest', () => {
    eq(targets(of('Back Squat @ 60kg, 100kg, 80kg', '    3 sets:\n      - 5 Back Squat')), ['"value":100,"unit":"kg"']);
  });
  it('a band is a size and not a fault, and other words are noted', () => {
    const codes = (load: string) => checkResult(of(load, '    - 10 Back Squat')).diagnostics.map((d) => d.code);
    eq(codes('Back Squat @ green band'), []);
    eq(codes('Back Squat @ quite heavy'), ['result-load-unread']);
  });
  it('each movement in the data has the weight of its own round', () => {
    const r = of('Back Squat @ 2x20kg, 2x24kg', '    3 sets:\n      - 5 Back Squat');
    r.times = parseResult('result: x\ntimes:\n  set 1 of 3:\n    - 5 Back Squats in 0:30\n    - rest in 1:00\n'
      + '  set 2 of 3:\n    - 5 Back Squats in 0:30\n  set 3 of 3:\n    - 5 Back Squats in 0:30').times;
    eq(resultData(r).movements.map((m) => m.used?.text ?? null), ['2x20kg', null, '2x24kg', '2x24kg']);
    eq(resultData(r).movements[0].used, { text: '2x20kg', weight: 20, unit: 'kg', count: 2, kilograms: 40 });
  });
});

describe('result: times read from a file', () => {
  const errors = (body: string) => parseResult(`result: x\ntimes:\n${body}`).errors.map((e) => `${e.line}: ${e.message}`);
  it('says which line it could not read', () => {
    eq(errors('  - 21 Thrusters'), ['3: times: expected "<movement> in <time>", got "21 Thrusters"']);
    eq(errors('  - 21 Thrusters in a while'), ['3: times: expected "<movement> in <time>", got "21 Thrusters in a while"']);
    eq(errors('  together in 1:00:\n    - 5 Pull-Ups in 0:30'),
      ['4: times: "5 Pull-Ups in 0:30" is under `together`, which already has the time',
        '3: times: `together` needs what was done indented under it']);
  });
  it('notes a score that does not match the times, and splits beside them', () => {
    const r = parseResult('result: x\ndate: 2026-08-21\nscore: 9:00\nsplits: 1:00\ntimes:\n  - 5 Pull-Ups in 0:30\nsnapshot:\n  for time:\n    - 5 Pull-Up');
    eq(checkResult(r).diagnostics.map((d) => d.code), ['result-score-times', 'result-splits-times']);
  });
});
