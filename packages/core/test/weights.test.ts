/** Which movements have a weight or a size to write down, and what gets written. */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { checkResult, loadAt, parseResult, resultData } from '../src/result.ts';
import { asWritten, compose, fields, join, movementRecords, recorded, sizesOf, weightRows, withLoad } from '../src/weights.ts';
import { canonicalRegistry } from '../src/registry.ts';
import { readFileSync } from 'node:fs';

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
    eq(kinds('- 10 DB Box Step-up\n- 10 Dumbbell Thruster\n- 50m Farmers Carry'),
      ['DB Box Step-up weight height', 'Dumbbell Thruster weight pair', 'Farmers Carry weight pair']);
  });
  it('a step-up has a height, and a weight only where something says so', () => {
    eq(kinds('- 60 Step-Ups\n- 10 Weighted Step-Ups\n- 10 KB Step-Ups\n- 10 Lateral Step-Ups'),
      ['Step-up height', 'Weighted Step-up weight height', 'KB Step-Ups weight height', 'Lateral Step-Ups height']);
    eq(kinds('- 60 Box Step-Ups @ 20lb'), ['Step-up weight height']);
    eq(kinds('- 60 Box Step-Ups (35/50lb)'), ['Step-up weight height']);
    eq(kinds('- 60 Box Step-Ups @ 50% BW'), ['Step-up weight height']);
    eq(kinds('loads: Step-Up 20lb\n- 60 Step-Ups'), ['Step-up weight height']);
  });
  it('what is worn makes a step-up a weighted one, and says so', () => {
    const [step, pull] = rows('for time, wearing 45lb Pack:\n  3 rounds:\n    - 20 Box Step-Ups @ 20in\n    - 5 Pull-Ups');
    eq([step.sizes.weight, step.hint, pull.sizes.weight], [true, '45lb Pack', false]);
    eq(asWritten(step), '');
    const weighs = (what: string) => [rows(`for time, wearing ${what}:\n  - 20 Step-Ups`), rows(`- 20 Step-Ups, wearing ${what}`)].map(([r]) => r.sizes.weight);
    for (const what of ['vest', 'Pack', 'Rucksack', '20lb Plate']) eq(weighs(what), [true, true], what);
    for (const what of ['gloves', '7mm Knee Sleeves']) eq(weighs(what), [false, false], what);
  });
  it('a percentage of an effort is no weight', () => {
    eq(['80% HR', '80% effort', '90% FTP'].map((t) => rows(`- 5min Step-Ups @ ${t}`)[0].sizes.weight), [false, false, false]);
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

describe('weights — whether a movement takes one, from its name', () => {
  const asks = (names: string[], weight: boolean) =>
    eq(names.filter((n) => sizesOf(n, look(n)).weight !== weight), []);

  it('asks for every movement that takes one in a workout that gives no weights', () => {
    eq(rows(`for time:
  - 400m Run or Row or Ski Erg or Bike
  - 21 Hang Clean and Jerks
  8 rounds:
    - 8 Box Jumps or Box Step-Ups
    - 8 Goblet Squats
    - 8 Medball Leg Raises
    - 8 Sandbag Tosses
    - 8 Weighted Lunges
    - 2 Wall Walks`).filter((r) => r.sizes.weight).map((r) => r.movement),
      ['Hang Clean and Jerks', 'Goblet Squat', 'Medball Leg Raises', 'Sandbag Tosses', 'Weighted Lunge']);
  });
  it('every movement called weighted is, and may be one in each hand', () => {
    const called = canonicalRegistry().entries.filter((e) => /\bweighted\b/i.test(e.title));
    ok(called.length > 300);
    eq(called.filter((e) => !sizesOf(e.title, [e]).weight).map((e) => e.title), []);
    eq(['Weighted Lunge', 'Man Maker', 'Back Squat', 'Sandbag Toss'].map((n) => rows(`- 8 ${n}`)[0].sizes.pairs), [true, true, false, false]);
  });
  it('reads an implement however it is written', () => {
    asks(['DB Curtis P', 'DBs on Shoulders', 'Dumbell Halo', 'KB Halo', 'Kettle Bell Halo', 'Kettlebell Halos', 'BB Complex', 'MB Halo',
      'Medball Halo', 'Med Ball Halo', 'Med-Ball Halo', 'Medicine Balls Overhead', 'D-Ball over Shoulder', 'Trap-Bar Hold', 'EZ-Bar Hold'], true);
  });
  // A new piece of equipment fails this until somebody says which it is.
  it('knows each piece of equipment in the vocabulary', () => {
    const { equipment } = JSON.parse(readFileSync(new URL('../../../registry/equipment.json', import.meta.url), 'utf8'));
    eq(equipment.filter((e: any) => [e.name, ...e.synonyms].some((n) => sizesOf('Something New', [{ id: 'x', title: 'Something New', equipment: [n] }]).weight))
      .map((e: any) => e.id),
    ['atlas stone', 'barbell', 'cable', 'dumbbell', 'e-z curl bar', 'farmers handles', 'kettlebell', 'machine', 'medicine ball', 'sandbag', 'sled', 'yoke']);
  });
  it('a lift takes one, in the registry or not', () => {
    asks(['Hang Clean and Jerk', 'Squat Clean and Jerk', 'Single-arm Hang Snatch', 'Trap Bar Deadlift', 'Hang Cluster', 'Viking Press', 'Military Press',
      'Lat Pull-Down', 'Hammer Curl', 'Front Rack Reverse Lunge', 'OH Walking Lunges', 'Suitcase Deadlift', 'Lateral Raise', 'Upright Rows', 'Bench',
      'Partner Deadlift', 'Pause OHS', 'Single Leg RDL'], true);
  });
  it('and not when it is done against a band, a strap or the body', () => {
    asks(['Banded Deadlift', 'Bench Press - With Bands', 'Suspension Curl', 'TRX Chest Press', 'Nordic Curl', 'Swiss Ball Leg Curl', 'Handstand Press',
      'Press-Up', 'Curl-Up', 'Bodyweight Good Morning', 'Body Weight Squat', 'Body-weight Dip', 'Lunges without weight', 'Inverted Row'], false);
  });
  // `Step-up` lists a dumbbell, and so does `Goblet Squat` a kettlebell. Only the first lists bodyweight too.
  it('an implement listed beside bodyweight is one it can have, and not one it has', () => {
    const optional = canonicalRegistry().entries.map((e) => e.title).filter((n) => sizesOf(n, look(n)).optional);
    eq(optional.sort(), ['Russian Twist', 'Step-up']);
    asks(['Step-Up', 'Box Step-Ups', 'Russian Twist'], false);
    asks(['DB Box Step-Up', 'Weighted Box Step-Up', 'Sandbag Step-Up', 'KB Russian Twist', 'Weighted Russian Twist', 'Goblet Squat'], true);
    const either = (title: string) => sizesOf(title, [{ id: 'x', title, equipment: ['bodyweight', 'barbell'] }]);
    eq(['Back Squat', 'Something New'].map((n) => [either(n).weight, either(n).optional]), [[true, false], [false, true]]);
  });
  it('bodyweight work, stretches and a machine to go somewhere on have none', () => {
    asks(['Bar Muscle-Up', 'Parallel Bar Dip', 'Toes-to-Bar', 'Chest-to-Bar Pull-Up', 'Wall Walk', 'Burpee', 'Butterfly Sit-Up', 'Swiss Ball Crunch',
      'Battle Rope Double-arm Slam', 'Arm Swings', 'Overhead Stretch', 'Mountain Climber With Hands On Bench', 'Rowing Machine', 'Ski Machine',
      'Running, Treadmill', 'Recumbent Bike', 'Elliptical Trainer', 'Calorie Row', 'Lunge', 'Plank'], false);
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
