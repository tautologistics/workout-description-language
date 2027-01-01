/**
 * Skipping a round or a movement (DEC-086): what one press skips, what the times and the
 * record say of it, taking it back, and marking it afterwards.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { checkResult, formatResult, parseResult, resultData, roundsOf, totalOf, type Result } from '../src/result.ts';
import { keepEstimates, splitsOf, withEstimates } from '../src/estimate.ts';
// @ts-ignore plain .js with no types
import { levels } from '../../../apps/display/stats.js';
// @ts-ignore
import { least, roundsClosed, startsBy, timesOf, trail } from '../../../apps/display/session.js';
// @ts-ignore
import { canSkip, placeOf, skipFrom, skipRows, withSkipped } from '../../../apps/display/skip.js';
// @ts-ignore
import { bars, row } from '../../../apps/display/glance.js';
// @ts-ignore
import { overTime, stepsDone, whatWas } from '../../../apps/shared/session-model.js';

const lay = (source: string) => {
  const laid = run(compile(parse(source).workout));
  return { ...laid, levels: levels(laid.cues, laid.cycles) };
};
/** What the button says at each step, `-` where there is none. */
const says = (source: string) => {
  const laid = lay(source);
  return laid.cues.map((_, i) => skipFrom(laid, i)?.name ?? '-');
};
const body = (r: Result) => formatResult(r).split('\n').slice(3, -1).map((l) => l.slice(2).replace(/ +\/\/.*/, '')).join('\n');
const read = (times: string) => parseResult(`result: x:y\n\ntimes:\n${times}\n`);

/** The board: a number is that many seconds and then Next, `skip` and `back` are those buttons. */
function session(source: string, moves: (number | 'skip' | 'back')[], stop?: number) {
  const laid = lay(source);
  const log = trail((i: number) => laid.cues[i]);
  let [at, clock, over, ends] = [0, 0, false, undefined as number | undefined];
  log.add(0, 0, 0, 'start');
  for (const m of moves) {
    if (m === 'back') {
      if (over) { over = false; if (ends !== undefined) log.unskip(ends); ends = undefined; at = log.last.cue; } else at = log.undo(clock).cue;
    } else if (m === 'skip') {
      const { to } = skipFrom(laid, at);
      const past = Array.from({ length: to - at - 1 }, (_, i) => at + 1 + i);
      log.skip(past, 0, clock);
      if (to >= laid.cues.length) { over = true; ends = past.length; } else { log.add(to, 0, clock, 'press'); log.note({ over: past.length }); }
      at = to;
    } else {
      clock += m;
      if (++at >= laid.cues.length) over = true; else log.add(at, 0, clock, 'press');
    }
  }
  const record = () => ({ ...parseResult('result: x:y'), times: timesOf({ marks: log.marks, end: over ? { at: clock, how: 'done' } : { at: clock + (stop ?? 0), how: 'cut' }, ...laid }) } as Result);
  const rows = () => { const { times } = record(); return skipRows(laid, stepsDone(laid.cues, laid.levels, times).map(whatWas(times))); };
  /** Afterwards, in the result of the board. */
  const mark = (name: string, on: boolean) => {
    const { places } = rows().find((r: any) => r.name === name);
    log.setSkipped((m: any) => places.includes(placeOf(m)), on);
    if (!on) log.setSkipped((m: any) => laid.cues[m.cue].kind === 'rest', undefined);
  };
  return { laid, log, record, rows, mark, text: () => body(record()) };
}
/** The same in a record that was saved. */
function saved(source: string, times: string) {
  const laid = lay(source);
  let record = read(times);
  const done = () => stepsDone(laid.cues, laid.levels, record.times);
  const rows = () => skipRows(laid, done().map(whatWas(record.times)));
  const mark = (name: string, on: boolean) => {
    const { places } = rows().find((r: any) => r.name === name);
    const at = new Map<any, any>(done().map((d: any) => [d.work, d]));
    const was = totalOf(record);
    record = { ...record, times: withSkipped(record.times, on, (w: any) => at.has(w) && places.includes(placeOf(at.get(w))), (w: any) => least(laid.cues[at.get(w).cue])) };
    eq(totalOf(record), was);
    return body(record);
  };
  return { rows, mark, text: () => body(record) };
}

const TWO = '3 rounds for time:\n  - 10 Burpee\n  - 10 Dip';
const FRAN = '21-15-9 for time:\n  - Thruster @ 95lb\n  - Pull-Up';
const CHIPPER = 'for time:\n  - 50 Burpee\n  - 40 Dip\n  - 30 Curl';

describe('skip: what one press skips', () => {
  it('the round, by its number', () => eq(says(TWO), ['round 1', 'round 1', 'round 2', 'round 2', 'round 3', 'round 3']));
  it('a rep scheme is rounds', () => eq(says(FRAN), ['round 1', 'round 1', 'round 2', 'round 2', 'round 3', 'round 3']));
  it('the whole of a round that is only starting, and after that the one in it', () => {
    eq(says('2 rounds:\n  - 400m Run\n  2 rounds:\n    - 5 Dip\n    - 5 Curl').slice(0, 6), ['round 1', 'inner round 1', 'inner round 1', 'inner round 2', 'inner round 2', 'round 2']);
    eq(says('2 rounds:\n  - 3x5 Back Squat\n  - 400m Run').slice(0, 5), ['round 1', 'set 2', 'set 3', 'round 1', 'round 2']);
    eq(says('5x5 Back Squat'), ['set 1', 'set 2', 'set 3', 'set 4', 'set 5']);
  });
  it('the movement, where there are no rounds', () => eq(says(CHIPPER), ['', '', '']));
  it('the round that comes next, during the rest before it', () => {
    eq(says('3 rounds:\n  - 400m Run\n  rest 1min'), ['round 1', 'round 2', 'round 2', 'round 3', 'round 3']);
  });
  it('a minute of an EMOM', () => eq(says('EMOM 3min:\n  - 5 Dip\n  - 5 Curl'), ['round 1', 'round 1', 'round 2', 'round 2', 'round 3', 'round 3']));
  it('nothing in an AMRAP, where nobody owes a round', () => {
    eq(says('AMRAP 9min:\n  - 5 Dip\n  - 5 Curl'), ['-', '-']);
    eq(says('for time:\n  - 400m Run\n  AMRAP 9min:\n    - 5 Dip\n    - rest 1min\n  - 400m Row'), ['', '-', '-', '']);
    ok(!canSkip(lay('AMRAP 9min:\n  - 5 Dip')));
  });
  it('but a whole one that is a round of something, before it has begun', () => {
    const laid = lay('3 rounds:\n  AMRAP 3min:\n    - 5 Dip\n    - 5 Curl\n  rest 1min');
    eq([2, 3, 4].map((i) => skipFrom(laid, i)?.name), ['round 2', undefined, undefined]);
  });
  it('and never all there is', () => ok(!canSkip(lay('for time:\n  - 100 Burpee'))));
});

describe('skip: the record', () => {
  it('a round that was not done takes no time, and the ones beside it keep theirs', () => {
    const s = session(TWO, [40, 30, 'skip', 45, 35]);
    eq(s.text(), 'round 1 of 3:\n  - 10 Burpees in 0:40\n  - 10 Dips in 0:30\nround 2 of 3:\n  - 10 Burpees in 0:00, skipped\n  - 10 Dips in 0:00, skipped\n'
      + 'round 3 of 3:\n  - 10 Burpees in 0:45\n  - 10 Dips in 0:35');
  });
  it('tapping through it is still nobody knows what', () => {
    ok(session(TWO, [40, 30, 0, 0, 45, 35]).text().includes('together in 0:30:'));
  });
  it('what was done of the round stays done', () => {
    eq(session(TWO, [40, 30, 42, 'skip', 45, 35]).text().split('\n').slice(3, 6), ['round 2 of 3:', '  - 10 Burpees in 0:42', '  - 10 Dips in 0:00, skipped']);
  });
  it('the last round ends the workout', () => {
    const r = session(TWO, [40, 30, 42, 33, 'skip']).record();
    eq([totalOf(r), body(r).endsWith('round 3 of 3:\n  - 10 Burpees in 0:00, skipped\n  - 10 Dips in 0:00, skipped')], [145, true]);
  });
  it('time spent on it before giving up is no time of the work, and still adds up', () => {
    const laid = lay(TWO);
    const marks = [[0, 0], [1, 40], [2, 70, true], [3, 95, true], [4, 95], [5, 140]].map(([cue, at, skipped], i) => ({ cue, lap: 0, at, by: i ? 'press' : 'start', ...(skipped ? { skipped } : {}) }));
    const r = { ...parseResult('result: x:y'), times: timesOf({ marks, end: { at: 170, how: 'done' }, ...laid }) } as Result;
    eq(totalOf(r), 170);
    ok(body(r).includes('- 10 Burpees in 0:25, skipped\n  - 10 Dips in 0:00, skipped'), body(r));
    eq(resultData(r).movements[2].seconds, null);
  });
  it('the rest of a skipped round is no rest, and the one before it was taken', () => {
    const s = session('3 rounds:\n  - 10 Burpee\n  rest 1min', [40, 60, 'skip', 45]);
    eq(s.text(), 'round 1 of 3:\n  - 10 Burpees in 0:40\n  - rest in 1:00\nround 2 of 3:\n  - 10 Burpees in 0:00, skipped\nround 3 of 3:\n  - 10 Burpees in 0:45');
  });
  it('skipped during the rest, the rest keeps its time', () => {
    const laid = lay('3 rounds:\n  - 10 Burpee\n  rest 1min');
    eq(skipFrom(laid, 1).to, 4);
  });
  it('what is caught up with after it joins over it, and the time is said to be without it', () => {
    const s = session(TWO, [40, 90, 'skip', 0, 35]);
    eq(s.text(), 'round 1 of 3:\n  - 10 Burpees in 0:40\ntogether in 1:30:\n  round 1 of 3:\n    - 10 Dips\n  round 2 of 3:\n    - 10 Burpees, skipped\n    - 10 Dips, skipped\n'
      + '  round 3 of 3:\n    - 10 Burpees\nround 3 of 3:\n  - 10 Dips in 0:35');
    eq(body(parseResult(formatResult(s.record()))), s.text());
  });
  it('a hold after a skipped rest waits for its press', () => {
    const { cues, levels: lv } = lay('3 rounds:\n  - 1min Plank\n  - 10 Dip\n  rest 1min');
    const marks = (skipped?: boolean) => [{ cue: 4, at: 9 }, { cue: 5, at: 9, skipped }, { cue: 6, at: 9 }].map((m) => ({ ...m, lap: 0, by: 'press' }));
    eq([startsBy({ marks: marks(), cues, levels: lv }), startsBy({ marks: marks(true), cues, levels: lv })], [undefined, 'press']);
  });
  it('and so does one in a workout that is all clocks, which went on by itself', () => {
    const { cues, levels: lv } = lay('5 rounds:\n  - 1min Row\n  rest 1min');
    const at = (skipped?: boolean) => [{ cue: 2, at: 60, skipped }, { cue: 3, at: 67, skipped }, { cue: 4, at: 67 }].map((m) => ({ ...m, lap: 0, by: 'press' }));
    eq([startsBy({ marks: at(), cues, levels: lv }), startsBy({ marks: at(true), cues, levels: lv })], [undefined, 'press']);
  });
  it('also where the clock of what was skipped had been started', () => {
    const { cues, levels: lv } = lay('for time:\n  - 1min Row\n  - 1min Bike\n  - 1min Ski');
    const marks = [{ cue: 0, at: 0, by: 'start', skipped: true }, { cue: 1, at: 9, by: 'press', skipped: true }, { cue: 1, at: 12, by: 'go' }, { cue: 2, at: 20, by: 'press' }].map((m) => ({ ...m, lap: 0 }));
    eq(startsBy({ marks, cues, levels: lv }), 'press');
  });
  it('a round with something skipped is not a round of the score', () => {
    const s = session(TWO, [40, 30, 42, 'skip', 45, 35]);
    eq(roundsClosed(s.log.marks, s.laid.cues, true), 2);
    eq(roundsClosed(session(TWO, [40, 30, 42, 33, 'skip']).log.marks, s.laid.cues, true), 2);
  });
});

describe('skip: on the screen', () => {
  const list = (source: string, at: number, not: number[]) => { const { round, step } = bars({ ...lay(source), at, skipped: new Set(not) }); return [round && row(round), step && row(step)]; };
  it('a skipped round is no done one, and neither is one movement of a list', () => {
    eq(list(TWO, 4, [2, 3]), [['done', 'skipped', 'now'], ['now', 'ahead']]);
    eq(list(TWO, 4, [3])[0], ['done', 'partly', 'now']);
    eq(list(CHIPPER, 2, [0]), [undefined, ['skipped', 'done', 'now']]);
  });
});

describe('skip: taking it back', () => {
  it('Back takes the whole of it back', () => {
    const s = session(TWO, [40, 30, 'skip', 'back', 42, 33, 45, 35]);
    eq(s.text(), session(TWO, [40, 30, 42, 33, 45, 35]).text());
  });
  it('and out of the finish', () => {
    eq(session(TWO, [40, 30, 42, 33, 'skip', 'back', 45, 35]).text(), session(TWO, [40, 30, 42, 33, 45, 35]).text());
  });
  it('the press that follows is not the skip again', () => {
    const s = session('3 rounds:\n  - 10 Burpee', [40, 'skip', 'back', 30, 20]);
    ok(!s.text().includes('skipped'), s.text());
  });
  it('two skips go back one at a time', () => {
    const s = session(TWO, [40, 30, 'skip', 'skip', 'back', 45, 35]);
    eq(s.text(), session(TWO, [40, 30, 'skip', 45, 35]).text());
  });
});

describe('skip: afterwards, on the board', () => {
  it('every round and movement can be picked, and what is skipped is named once', () => {
    eq(session(TWO, [40, 30, 'skip', 45, 35]).rows().map((r: any) => (r.on ? `(${r.name})` : r.name)),
      ['Round 1', 'Round 1: 10 Burpees', 'Round 1: 10 Dips', '(Round 2)', 'Round 3', 'Round 3: 10 Burpees', 'Round 3: 10 Dips']);
  });
  it('a round of one movement is one row, and so is a movement in no round', () => {
    eq(session('2 rounds:\n  - 10 Burpee', [40, 30]).rows().map((r: any) => r.name), ['Round 1: 10 Burpees', 'Round 2: 10 Burpees']);
    eq(session(CHIPPER, [40, 30, 20]).rows().map((r: any) => r.name), ['50 Burpees', '40 Dips', '30 Curls']);
  });
  it('two parts with a round 1 each are told apart', () => {
    eq(session('2 rounds:\n  - 10 Dip\n2 rounds:\n  - 10 Dip', [9, 9, 9, 9]).rows().map((r: any) => r.name).slice(0, 3),
      ['Round 1: 10 Dips (1 of 2)', 'Round 2: 10 Dips (1 of 2)', 'Round 1: 10 Dips (2 of 2)']);
  });
  it('a round that was tapped through is as if it had been skipped', () => {
    const s = session(TWO, [40, 30, 0, 0, 45, 35]);
    s.mark('Round 2', true);
    eq(s.text(), session(TWO, [40, 30, 'skip', 45, 35]).text());
  });
  it('and one that was skipped by mistake is as if it had been tapped through', () => {
    const s = session(TWO, [40, 30, 'skip', 45, 35]);
    s.mark('Round 2', false);
    eq(s.text(), session(TWO, [40, 30, 0, 0, 45, 35]).text());
  });
  it('with a rest in it too', () => {
    const src = '3 rounds:\n  - 10 Burpee\n  - 10 Dip\n  rest 1min';
    const s = session(src, [40, 30, 60, 0, 0, 0, 45, 35]);
    s.mark('Round 2', true);
    eq(s.text(), session(src, [40, 30, 60, 'skip', 45, 35]).text());
  });
});

describe('skip: afterwards, in a saved session', () => {
  const ONE = '  round 1 of 3:\n    - 10 Burpees in 0:40\n  together in 0:30:\n    round 1 of 3:\n      - 10 Dips\n    round 2 of 3:\n      - 10 Burpees\n      - 10 Dips\n  round 3 of 3:\n    - 10 Burpees in 0:45\n    - 10 Dips in 0:35';
  it('the same as on the board, both ways', () => {
    const s = saved(TWO, ONE);
    const was = s.text();
    eq(s.mark('Round 2', true), session(TWO, [40, 30, 'skip', 45, 35]).text());
    eq(s.mark('Round 2', false), was);
  });
  it('one that was timed gets its time back', () => {
    const s = saved(CHIPPER, '  - 50 Burpees in 3:00\n  - 40 Dips in 2:00\n  - 30 Curls in 1:00');
    const was = s.text();
    ok(s.mark('40 Dips', true).includes('- 40 Dips in 2:00, skipped'));
    eq(s.mark('40 Dips', false), was);
  });
  it('one that is typed with no time', () => {
    const s = saved(CHIPPER, '  - 50 Burpees in 3:00\n  - 40 Dips, skipped\n  - 30 Curls in 1:00');
    eq(s.text(), '- 50 Burpees in 3:00\n- 40 Dips in 0:00, skipped\n- 30 Curls in 1:00');
    eq(s.mark('40 Dips', false), 'together in 3:00:\n  - 50 Burpees\n  - 40 Dips\n- 30 Curls in 1:00');
  });
  it('the first one has only what follows to share', () => {
    const s = saved(CHIPPER, '  - 50 Burpees, skipped\n  - 40 Dips in 2:00\n  - 30 Curls in 1:00');
    eq(s.mark('50 Burpees', false), 'together in 2:00:\n  - 50 Burpees\n  - 40 Dips\n- 30 Curls in 1:00');
  });
  it('all of it', () => {
    const s = saved(TWO, ONE);
    for (const n of ['Round 1', 'Round 2', 'Round 3']) s.mark(n, true);
    ok(s.rows().every((r: any) => r.on));
  });
});

describe('skip: what reads the record', () => {
  const r = session(FRAN, [90, 60, 'skip', 40, 30]).record();
  it('a skipped round has no time, and the others are as many as were done', () => {
    eq(resultData(r).rounds.map((x) => [x.seconds, x.skipped]), [[150, false], [null, true], [70, false]]);
    eq(roundsOf(r).filter((x) => !x.skipped).length, 2);
    eq(roundsOf(session(TWO, [40, 30, 42, 'skip', 45, 35]).record()).map((x) => [x.seconds, x.partly]), [[70, undefined], [42, true], [80, undefined]]);
  });
  it('a weight is not one that was used in it', () => {
    const data = resultData({ ...r, loads: parseResult('result: x:y\nloads:\n  - Thruster @ 95lb, 85lb, 75lb').loads });
    eq(data.movements.filter((m) => m.movement === 'Thruster').map((m) => m.used?.text ?? null), ['95lb', null, '75lb']);
  });
  it('a comparison says how many times', () => {
    const [row] = overTime([{ id: 'a', score: '', data: resultData(r) }]).rows;
    eq(row.movements.map((m: any) => [m.seconds, m.missed, m.skipped]), [[130, 1, false], [90, 1, false]]);
  });
  it('the check says that the volume does not know', () => {
    const { diagnostics } = checkResult({ ...r, snapshot: FRAN });
    eq(diagnostics.filter((d) => d.code === 'result-skipped').length, 1);
  });
  it('an estimate passes over what was skipped', () => {
    const s = session('4 rounds for time:\n  - 10 Burpee\n  - 10 Dip', [40, 30, 42, 74, 'skip', 0, 33]).record();
    const data = resultData(s);
    const [split] = splitsOf(data);
    eq(split.items.map((i) => data.movements[i].text), ['10 Dips', '10 Burpees']);
    const taken = withEstimates(s, new Map([[1, split.parts!]]));
    eq(taken.times.flatMap((t) => t.work.map((w) => w.about ?? 0)).filter(Boolean), split.parts);
    eq(keepEstimates(taken.times, s.times), taken.times);
    eq(parseResult(formatResult(taken)).times, taken.times);
  });
  it('an estimate stays where another round is marked', () => {
    const s = session(TWO, [40, 30, 70, 0, 45, 35]);
    const taken = withEstimates(s.record(), new Map([[1, [40, 30]]]));
    s.mark('Round 1', true);
    eq(keepEstimates(taken.times, s.record().times).flatMap((t) => t.work.map((w) => w.about ?? 0)).filter(Boolean), [40, 30]);
  });
});
