/** Which movement was picked where the workout offers a choice, and what that changes. */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { volume } from '../src/volume.ts';
import { resolve, divisions } from '../src/variants.ts';
import { checkResult, forOthers, formatResult, parseResult, resultData } from '../src/result.ts';
import * as records from '../src/result.ts';
import * as picking from '../src/choices.ts';
import * as resting from '../src/rests.ts';
import { compose, fields, followPicks, movementKey, movementRecords, recorded, weightRows } from '../src/weights.ts';
import { formatTarget } from '../src/units.ts';
import { WDL_VERSION } from '../src/version.ts';
// @ts-ignore plain .js with no types
import { choiceRows, layOut, rechoose, stepsOf } from '../../../apps/display/choices.js';
// @ts-ignore
import { cueOn } from '../../../apps/display/stats.js';
// @ts-ignore
import { measuredOf } from '../../../apps/display/measure.js';
// @ts-ignore
import { planFor, recordOf } from '../../../apps/display/watch.js';
// @ts-ignore
import { begunWith, renamed, stepsDone } from '../../../apps/shared/session-model.js';

const { choiceLines, choicesOf, picksOf } = picking;
const look = movementRecords();
const core = { parse, compile, run, divisions, resolve, ...records, ...picking, ...resting, WDL_VERSION, compose, fields, formatTarget, movementKey, look };

const MACHINES = '5 rounds:\n  - 400m Run or Row or Ski Erg or Bike\n  - 10 Burpees';
const AROUND = '800m Run or Row\nAMRAP 10min:\n  - 200m Run or Row\n  - 5 Burpees\n800m Run or Row';
const of = (source: string) => parse(source).workout;
const said = (lines: string) => parseResult(`result: x\nchoices:\n${lines.split('\n').map((l) => `  - ${l}`).join('\n')}`).choices;
const picked = (source: string, lines: string) => picksOf(of(source), said(lines));
const laid = (source: string, picks: picking.Picks, begun?: picking.Picks) => layOut(of(source), picks, begun, core);
const labels = (source: string, lines: string) => laid(source, picked(source, lines)).cues.map((c: any) => c.label);

describe('choices — what was picked', () => {
  it('is written as it is read, and a list stops where it stops changing', () => {
    const w = of(MACHINES);
    const picks = picked(MACHINES, 'Run or Row or Ski Erg or Bike: Ski Erg, Run, Row, Bike, Bike');
    eq([...picks], [[2, [2, 0, 1, 3, 3]]]);
    eq(choicesOf(w, picks).map((c) => `${c.of}: ${c.picks.join(', ')}`), ['Run or Row or Ski Erg or Bike: Ski Erg, Run, Row, Bike']);
    const text = formatResult({ ...parseResult('result: x'), choices: choicesOf(w, picks) });
    eq(text, 'result: x\n\nchoices:\n  - Run or Row or Ski Erg or Bike: Ski Erg, Run, Row, Bike\n');
    eq(formatResult(parseResult(text)), text);
  });
  it('a line that says nothing of the kind is an error, with its number', () => {
    const errors = (l: string) => parseResult(`result: x\nchoices:\n  - ${l}`).errors.map((e) => e.line);
    eq([errors('Row'), errors('Run or Row'), errors('Run or Row:'), errors('Run or Row: Row')], [[3], [3], [3], []]);
  });
  it('the alternatives may be named in another order', () => {
    eq([...picked(MACHINES, 'Bike or Row or Run or Ski Erg: Row')], [[2, [1]]]);
  });
  it('two amounts of one movement are told apart by the amount, and two weights by the weight', () => {
    eq(choiceLines(of('- 1:00 Bike or 2:00 Bike'))[0].names, ['1:00 Bike', '2:00 Bike']);
    eq(choiceLines(of('- 5x5 Back Squat or 3x10 Back Squat'))[0].names, ['5x5 Back Squats', '3x10 Back Squats']);
    eq(choiceLines(of('- 2 Clean @ 135lb or 2 Clean @ 95lb'))[0].names, ['2 Cleans @ 135lb', '2 Cleans @ 95lb']);
    eq(labels('- 1:00 Bike or 2:00 Bike', '1:00 Bike or 2:00 Bike: 2:00 Bike'), ['2:00 Bike']);
  });
});

describe('choices — the same one on two lines', () => {
  it('one entry speaks for both, and two go line by line', () => {
    const W = '800m Run or Row\n- 10 Burpees\n800m Run or Row';
    eq(labels(W, 'Run or Row: Row'), ['800m Row', '10 Burpees', '800m Row']);
    eq(labels(W, 'Run or Row: Run\nRun or Row: Row'), ['800m Run', '10 Burpees', '800m Row']);
  });
  it('the second alone is written beside a first that nobody said', () => {
    const W = '800m Run or Row\n- 10 Burpees\n800m Run or Row';
    const lines = choicesOf(of(W), new Map([[3, [1]]]));
    eq(lines.map((c) => c.picks), [['?'], ['Row']]);
    eq([...picksOf(of(W), lines)], [[3, [1]]]);
  });
  it('a buy-out keeps its pick however often the AMRAP before it comes round', () => {
    const picks = picked(AROUND, 'Run or Row: Run\nRun or Row: Row, Run\nRun or Row: Row');
    const { cues } = laid(AROUND, picks);
    eq(cues[0].label, '800m Run');
    eq([0, 1, 2, 9].map((lap) => cueOn(cues[1], lap).label), ['200m Row', '200m Run', '200m Run', '200m Run']);
    eq(cues[3].label, '800m Row');
  });
});

describe('choices — the workout as it is done', () => {
  it('each round has its own movement, and one nobody said keeps the choice', () => {
    eq(labels(MACHINES, 'Run or Row or Ski Erg or Bike: Ski Erg, ?, Row').filter((l: string) => !/Burpee/.test(l)),
      ['400m Ski Erg', '400m Run or Row or Ski Erg or Bike', '400m Row', '400m Row', '400m Row']);
  });
  it('the sets, the rest and the clock are those of the one picked', () => {
    eq(labels('- 5x5 Back Squat or 3x10 Front Squat, rest 2min', 'Back Squat or Front Squat: Front Squat'),
      ['10 Front Squats', 'rest 2:00', '10 Front Squats', 'rest 2:00', '10 Front Squats']);
    const [cue] = laid('- 400m Run or 1min Bike', picked('- 400m Run or 1min Bike', 'Run or Bike: Bike')).cues;
    eq([cue.pacing, cue.seconds], ['timed', 60]);
    eq(labels('Tabata Row or Bike', 'Row or Bike: Row, Bike').slice(0, 3), ['20s Row', 'rest 10s', '20s Bike']);
  });
  it('a pick changed after the start leaves as many steps as there were', () => {
    const W = '- 5x5 Back Squat or 3x10 Front Squat\n- 10 Burpees';
    const [first, second] = ['Back Squat', 'Front Squat'].map((p) => picked(W, `Back Squat or Front Squat: ${p}`));
    eq(laid(W, second, first).cues.map((c: any) => c.label), [...Array(5).fill('10 Front Squats'), '10 Burpees']);
    eq(laid(W, first, second).cues.length, 4);
    eq(laid(W, new Map(), second).cues.length, 4);
  });
  it('goes by the division that was read', () => {
    const W = 'for time:\n  - 10 Pull-Up or Ring Row\n  - 10 Thruster or Burpee\n\nvariants:\n  women:\n    thruster: 65lb';
    const w = resolve(of(W), 'women').workout;
    eq(run(compile(picking.withPicks(w, picksOf(w, said('Thruster or Burpee: Thruster'))))).cues.map((c) => c.label),
      ['10 Pull-Ups or Ring Rows', '10 Thrusters @ 65lb']);
  });
});

describe('choices — the record', () => {
  const marks = (...list: [number, number, number][]) => list.map(([cue, lap, at], i) => ({ cue, lap, at, by: i ? 'press' : 'start' }));
  const session = (source: string, picks: picking.Picks, m: any[], at: number) => {
    const workout = of(source);
    return measuredOf({ source, choices: choicesOf(workout, picks), marks: m, end: { at, how: 'done' }, total: at, paused: 0 }, { ...laid(source, picks), workout }, core).fields;
  };
  const texts = (times: any[]) => times.flatMap((t) => t.work.map((w: any) => w.text));
  it('names the movement that was done in its times, in each pass of an AMRAP too', () => {
    const f = session('AMRAP 10min:\n  - 200m Run or Row\n  - 5 Burpees', new Map([[2, [1, 0]]]), marks([0, 0, 0], [1, 0, 60], [0, 1, 90], [1, 1, 150]), 180);
    eq(texts(f.times), ['200m Row', '5 Burpees', '200m Run', '5 Burpees']);
    eq(f.choices.map((c: any) => c.picks), [['Row', 'Run']]);
  });
  it('an older one says nothing of a pick, and reads as it did', () => {
    const old = `result: x\n\ntimes:  // 1:30 in all\n  - 400m Run or Row in 1:30\n\nsnapshot:\n  - 400m Run or Row\n`;
    const r = parseResult(old);
    eq([r.errors, r.choices, formatResult(r)], [[], [], old]);
    eq(resultData(r).movements[0].movement, 'Run or Row');
  });
  it('another pick for a saved session is another name in its times, in the right round', () => {
    const was = laid(AROUND, new Map());
    const times = parseResult('result: x\ntimes:\n  - 800m Run or Row in 3:00\n  round 1:\n    - 200m Run or Row in 1:00\n    - 5 Burpees in 0:20\n'
      + '  round 2:\n    - 200m Run or Row in 1:00, unfinished\n  - 800m Run or Row in 3:00').times;
    const now = new Map([[3, [1, 0]], [5, [1]]]);
    const after = renamed(times, was, laid(AROUND, now, new Map()));
    eq(texts(after), ['800m Run or Row', '200m Row', '5 Burpees', '200m Run', '800m Row']);
    eq(after.map((t: any) => [t.seconds, t.unfinished]), times.map((t) => [t.seconds, t.unfinished]));
    ok(after[1].work[0].rounds[0] === after[2].work[0].rounds[0], 'still one round');
    eq(texts(renamed(after, laid(AROUND, now, new Map()), was)), texts(times));
  });
  it('as data, by the names the registry has', () => {
    eq(resultData({ ...parseResult('result: x'), choices: said('Run or SkiErg: SkiErg, ?') }).choices, [{ of: ['Run', 'SkiErg'], picked: ['SkiErg', null] }]);
  });
  it('others see it', () => {
    eq(forOthers({ ...parseResult('result: x'), choices: said('Run or Row: Row') }).choices.length, 1);
  });
});

describe('choices — what an analysis counts', () => {
  const check = (source: string, more: string) => checkResult(parseResult(
    `result: x\ndate: 2026-12-31\nscore: 9:00\n${more}\nsnapshot:\n  for time:\n${source.split('\n').map((l) => `    ${l}`).join('\n')}`));
  const count = (r: any) => volume(compile(r.instance)).byMovement as any;
  it('each round for the movement done in it', () => {
    const v = count(check(MACHINES, 'choices:\n  - Run or Row or Ski Erg or Bike: Ski Erg, Run, Row, Bike, Ski Erg'));
    eq(Object.entries(v).map(([name, x]: any) => [name, x.distanceM || x.reps]), [['Ski Erg', 800], ['Burpees', 50], ['Run', 400], ['Row', 400], ['Bike', 400]]);
  });
  it('a weight for the movement that was picked, in its rounds', () => {
    const r = check('3 rounds:\n  - 10 Deadlift or Kettlebell Swing @ 50lb', 'choices:\n  - Deadlift or Kettlebell Swing: Deadlift, Kettlebell Swing, Deadlift\nloads:\n  - Deadlift @ 135lb, 155lb\n  - Kettlebell Swing @ 70lb');
    eq(run(compile(r.instance!)).cues.map((c) => c.label), ['10 Deadlifts @ 135lb', '10 Kettlebell Swings @ 70lb', '10 Deadlifts @ 155lb']);
    eq(r.diagnostics, []);
  });
  it('where a round inside a round leaves no room for each, the one done most', () => {
    eq(Object.keys(count(check('3 rounds:\n  2 rounds:\n    - 200m Run or Row', 'choices:\n  - Run or Row: Run, Row, Row'))), ['Row']);
  });
  it('a pick the workout does not offer is said, and not applied', () => {
    const codes = (l: string) => check('- 400m Run or Row', `choices:\n  - ${l}`).diagnostics.map((d) => d.code);
    eq([codes('Run or Row: Bike'), codes('Run or Bike: Bike'), codes('Run or Row: ?'), codes('Run or Row: Rower')].map((c) => c.length), [1, 1, 0, 0]);
  });
});

describe('choices — the form', () => {
  const rows = (source: string, picks: picking.Picks = new Map(), at = {}) => choiceRows(of(source), picks, at, core);
  it('has a row for each line, the amount once, and a name for each time', () => {
    const [r] = rows(MACHINES);
    eq([r.amount, r.options, r.times, r.goesOn], ['400m', ['Run', 'Row', 'Ski Erg', 'Bike'], [1, 2, 3, 4, 5].map((n) => `Round ${n}`), undefined]);
    eq(rows('- 800m Run or 25cal Bike')[0].options, ['800m Run', '25cal Bike']);
    eq(rows(AROUND).map((x: any) => x.place), [{ nth: 1, of: 2 }, undefined, { nth: 2, of: 2 }]);
  });
  it('says what a pick can change between, and never offers it set by set where the sets differ', () => {
    const between = (w: string) => rows(w)[0].switches;
    eq([between(MACHINES), between('AMRAP 10:\n  - 200m Run or Row\n  - 5 Burpees'), between('- 5x5 Back Squat or Front Squat')], ['rounds', 'rounds', 'sets']);
    eq([between('- 800m Run or Row'), between('- 5x5 Back Squat or 3x10 Front Squat')], [undefined, undefined]);
  });
  it('an AMRAP has as many rounds as were picked for, or done', () => {
    eq(rows(AROUND, new Map([[3, [0, 1, 0]]]))[1].times.length, 3);
    eq(rows(AROUND, new Map([[3, [0, 1]]]), { laps: 5 })[1].times.length, 5);
  });
  it('the rounds after the last one given go by it, and the others stay', () => {
    eq(rechoose([], 0, 2, core), [2]);
    eq(rechoose([2], 2, 1, core), [2, 2, 1]);
    eq(rechoose([2, 0, 1], 1, 3, core), [2, 3, 1]);
    eq(rechoose([], 2, 1, core), [-1, -1, 1]);
  });
  const W = '3 rounds:\n  - 10 Deadlift @ 135lb or Kettlebell Swing @ 53lb\n  - 10 Burpees';
  const weigh = (picks: picking.Picks) => weightRows(stepsOf(laid(W, picks), [], picks), look);
  it('asks for the weight of a movement once it is picked, in the rounds it is done', () => {
    eq(weigh(new Map()).map((r) => [r.movement, r.sized, r.open]), [['Deadlift', true, true], ['Kettlebell Swing', true, true], ['Burpee', false, false]]);
    const r = weigh(new Map([[2, [1, 0, 1]]]));
    eq(r.filter((x) => x.sized).map((x) => [x.movement, x.open, x.times.map((t) => `${t.where} ${t.written}`)]),
      [['Kettlebell Swing', false, ['Round 1 53lb', 'Round 3 53lb']], ['Deadlift', false, ['Round 2 135lb']]]);
  });
  it('a weight follows its round when a pick is changed, and comes back with the pick', () => {
    const [a, b] = [new Map([[2, [0]]]), new Map([[2, [0, 1, 0]]])];
    const loads = parseResult('result: x\nloads:\n  - Deadlift @ 135lb, 145lb, 155lb').loads;
    const put = new Map<string, string>();
    const two = followPicks(loads, weigh(a), weigh(b), look, put);
    eq(two.map((l) => l.value), ['135lb, 155lb']);
    const none = followPicks(two, weigh(b), weigh(new Map([[2, [1]]])), look, put);
    eq(none, []);
    eq(recorded(followPicks(none, weigh(new Map([[2, [1]]])), weigh(b), look, put), weigh(b)[0], look)?.value, '135lb, 155lb');
  });
});

describe('choices — a watch', () => {
  const record = (source: string, choices: string) => recordOf(source, '', core).replace('\nwdl:', `\nchoices:\n  - ${choices}\n\nwdl:`);
  it('shows the one picked for each round', () => {
    const plan = planFor({ record: record(MACHINES, 'Run or Row or Ski Erg or Bike: Ski Erg, Run, Row'), title: 'x' }, core);
    eq(plan.cues.filter((_: any, i: number) => i % 2 === 0).map((c: any) => c.label), ['400m Ski Erg', '400m Run', '400m Row', '400m Row', '400m Row']);
    eq(plan.cues[0].lap, ['400m', 'Ski Erg', '']);
  });
  it('shows the choice where the pick changes in an AMRAP, which is one line there', () => {
    const label = (c: string) => planFor({ record: record('AMRAP 10min:\n  - 200m Run or Row\n  - 5 Burpees', c), title: 'x' }, core).cues[0].label;
    eq([label('Run or Row: Row, Run'), label('Run or Row: Row')], ['200m Run or Row', '200m Row']);
  });
});

describe('choices — what a review found', () => {
  const INTERVALS = '3 rounds:\n  AMRAP 3min:\n    - 12cal Run or Row or Bike\n    - 5 Burpees\n  - rest 1min';
  it('an AMRAP that comes again has a pick of its own, for all its passes', () => {
    const picks = picked(INTERVALS, 'Run or Row or Bike: Run, Row, Bike');
    const { cues } = laid(INTERVALS, picks);
    const mine = cues.filter((c: any) => c.turn);
    eq([0, 1, 2].map((lap) => mine.map((c: any) => cueOn(c, lap).label)), [0, 1, 2].map(() => ['12cal Run', '12cal Row', '12cal Bike']));
    const [r] = choiceRows(of(INTERVALS), picks, { laps: 4 }, core);
    eq([r.times, r.goesOn, r.switches], [['Round 1', 'Round 2', 'Round 3'], undefined, 'rounds']);
  });
  it('a long run of spaces is read in no time', () => {
    const from = Date.now();
    checkResult(parseResult(`result: x\nchoices:\n  - Run${' '.repeat(80000)}x or Row: Row\nsnapshot:\n  - 400m Run or Row`));
    ok(Date.now() - from < 1000);
    eq(said('Run  or   Row:  Row')[0], { of: 'Run or Row', picks: ['Row'], line: 3 });
  });
  const heaviest = (w: string, lines: string, loads: string) => {
    const read = parseResult(`result: x\nchoices:\n  - ${lines}\nloads:\n  - ${loads}\nsnapshot:\n  ${w.replace(/\n/g, '\n  ')}`);
    const { workout } = records.instantiate(of(w), read) as any;
    return workout.body[0].children[0].byRound.map((s: any) => s.targets?.[0]?.load?.value ?? null);
  };
  it('a pick that holds for the rounds after it has a weight in each', () => {
    eq(heaviest('5 rounds:\n  - 5 Deadlift or Kettlebell Swing', 'Deadlift or Kettlebell Swing: Kettlebell Swing, Deadlift', 'Deadlift @ 135lb, 155lb, 185lb, 205lb'), [null, 135, 155, 185, 205]);
  });
  it('and a weight for a later line is not the one of the round before it', () => {
    const W = '3 rounds:\n  - 5 Deadlift or Kettlebell Swing\n- 5 Deadlift';
    const pair = (lines: string, loads: string) => heaviest(W, `Deadlift or Kettlebell Swing: ${lines}`, `Deadlift @ ${loads}`);
    eq(pair('Deadlift, Kettlebell Swing, Deadlift', '135lb, 155lb, 185lb'), [135, null, 155]);
    eq(pair('Kettlebell Swing, Deadlift', '135lb, 155lb, 225lb'), [null, 135, 155]);
  });
  it('a pick nobody knows holds like any other, and a line spelled another way has an entry too', () => {
    const write = (w: string, p: picking.Picks, was: any[] = []) => choicesOf(of(w), p, was, (n) => movementKey(n, look)).map((c) => `${c.of}: ${c.picks.join(', ')}`);
    eq(write('5 rounds:\n  - 400m Run or Row', new Map([[2, [-1, -1, -1, -1, 1]]]), said('Run or Row: Swim')), ['Run or Row: Swim, Swim, Swim, Swim, Row']);
    eq(write('- 400m Run or Row\n- 10 Burpees\n- 400m Run or Rower', new Map([[1, [1]]])), ['Run or Row: Row', 'Run or Rower: ?']);
  });
  it('what the workout does not know stays in the record, and goes with a pick in its place', () => {
    const w = of(MACHINES);
    const was = said('Run or Row or Ski Erg or Bike: Swim, Run\nSwim or Walk: Walk');
    const text = (p: picking.Picks) => choicesOf(w, p, was).map((c) => `${c.of}: ${c.picks.join(', ')}`);
    const MORE = 'Swim or Walk: Walk';
    eq(text(picksOf(w, was)), ['Run or Row or Ski Erg or Bike: Swim, Run', MORE]);
    eq(text(new Map([[2, [3, 0]]])), ['Run or Row or Ski Erg or Bike: Bike, Run', MORE]);
    eq(text(new Map([[2, []]])), [MORE]);
  });
  it('a correction to another number of sets can be corrected again', () => {
    const W = '- 5x5 Back Squat or 3x10 Front Squat';
    const [back, front] = [new Map([[1, [0]]]), new Map([[1, [1]]])];
    const marks = [0, 1, 2, 3, 4].map((cue) => ({ cue, lap: 0, at: cue * 60, by: cue ? 'next' : 'start' }));
    const at = laid(W, back, back);
    const { times } = measuredOf({ source: W, division: '', marks, paused: 0, total: 300, end: 'done' }, { ...at, workout: of(W) }, core).fields;
    const fixed = renamed(times, at, laid(W, front, back));
    const begun = begunWith(of(W), front, fixed, core);
    eq(laid(W, front, begun).cues.length, 5);
    eq(stepsDone(laid(W, front, begun).cues, laid(W, front, begun).levels, fixed).length, 5);
    eq(renamed(fixed, laid(W, front, begun), laid(W, back, begun)), times);
  });
});
