/**
 * Skipping around: work marked as done in another order than it is written (DEC-086). What a
 * mark covers, what it does to the times, what the record says, and taking it back.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { checkResult, formatResult, forOthers, parseResult, resultData, type Result } from '../src/result.ts';
import { keepEstimates, splitsOf, trendOf, withEstimates } from '../src/estimate.ts';
// @ts-ignore plain .js with no types
import { levels } from '../../../apps/display/stats.js';
// @ts-ignore
import { timesOf } from '../../../apps/display/session.js';
// @ts-ignore
import { blockAt, blockName } from '../../../apps/display/order.js';
// @ts-ignore
import { marked, orderRows, overTime } from '../../../apps/shared/session-model.js';
// @ts-ignore
import { boxText, movedIn, timeText } from '../../../apps/shared/times-view.js';

const lay = (source: string) => {
  const laid = run(compile(parse(source).workout));
  return { ...laid, levels: levels(laid.cues, laid.cycles) };
};
/** What a tap would cover at each step, by name: `-` where there is nothing to mark. */
const covered = (source: string, lap = 0) => {
  const { cues, cycles, levels: lv } = lay(source);
  return cues.map((_, i) => { const b = blockAt(cues, cycles, i, lap); return b ? blockName(b, cues, lv) : '-'; });
};
/** A session with a press after so many seconds on each step, and marks at some of them: `[step, pass]`. */
function session(source: string, seconds: number[], at: [number, number][], how = 'done') {
  const laid = lay(source);
  const n = laid.cues.length;
  let clock = 0;
  const marks = seconds.map((s, i) => { const m = { cue: i % n, lap: Math.floor(i / n), at: clock, by: i ? 'press' : 'start' }; clock += s; return m; });
  const blocks = at.map(([cue, lap]) => blockAt(laid.cues, laid.cycles, cue, lap));
  const times = timesOf({ marks, end: { at: clock, how }, ...laid, blocks });
  const record: Result = { ...parseResult('result: x:y'), times };
  return { laid, record, text: formatResult(record).split('\n').slice(3, -1).map((l) => l.slice(2)).join('\n') };
}
const TWICE = '2 rounds:\n  - 10 Burpee\n  - 10 Dip\nrest 1min\n2 rounds:\n  - 10 Curl\n  - 10 Dip';
const DT = '3 rounds for time:\n  - 12 Deadlift\n  - 9 Hang Power Clean\n  - 6 Push Jerk';
const SECONDS = [41, 38, 27, 46, 44, 30, 45, 42, 31];

describe('out of order: what one tap covers', () => {
  it('the round, and with rounds in rounds the inner one', () => {
    eq(covered('2 rounds:\n  - 10 Burpee\n  - 10 Dip'), ['Round 1', 'Round 1', 'Round 2', 'Round 2']);
    eq(covered('1 round:\n  - 400m Run\n  2 rounds:\n    - 5 Dip\n    - 5 Curl').slice(1, 3), ['Round 1', 'Round 1']);
    eq(covered('2 rounds:\n  - 400m Run\n  2 rounds:\n    - 5 Dip\n    - 5 Curl').slice(0, 2), ['Round 1', 'Round 1, round 1']);
  });
  it('a round of an AMRAP, on this pass', () => eq(covered('AMRAP 9min:\n  - 5 Dip\n  - 5 Curl', 2), ['Round 3', 'Round 3']));
  it('the rest after a round is still that round', () => {
    eq(covered('2 rounds:\n  - 10 Burpee\n  - 10 Dip\n  rest 1min')[2], 'Round 1');
  });
  it('and so is one written between two blocks, which belongs to neither', () => {
    eq(covered(TWICE).slice(2, 6), ['Round 2', 'Round 2', 'Round 2', 'Round 1']);
  });
  it('a workout with no rounds is one thing, and so is a list of lifts', () => {
    eq(covered('for time:\n  - 50 Burpee\n  - 40 Dip'), ['The whole workout', 'The whole workout']);
    eq(new Set(covered('3x5 Back Squat, rest 2min\n2x10 Curl')), new Set(['The whole workout']));
  });
  it('a block inside one is only itself', () => {
    const murph = covered('for time:\n  - 1mi Run\n  any order:\n    - 100 Pull-Up\n    - 200 Push-Up\n    - 300 Air Squat\n  - 1mi Run');
    eq(murph.slice(0, 2), ['The whole workout', '100 Pull-Ups to 300 Air Squats']);
  });
  it('nothing where there is one movement', () => eq(new Set(covered('5 sets:\n  - 5 Back Squat\n  rest 2min')), new Set(['-'])));
});

describe('out of order: the times', () => {
  const { laid, record, text } = session(DT, SECONDS, [[4, 0]]);
  it('the round has one time, every movement in it says so, and the others keep theirs', () => {
    eq(text.split('\n').slice(4, 10), ['round 2 of 3:  // 2:00', '  together in 2:00:', '    - 12 Deadlifts, out of order',
      '    - 9 Hang Power Cleans, out of order', '    - 6 Push Jerks, out of order', 'round 3 of 3:  // 1:58']);
    eq(resultData(record).totalSeconds, 344);
  });
  it('a rest after the work keeps its own time, and one in between does not', () => {
    eq(session('2 rounds:\n  - 10 Burpee\n  - 10 Dip\n  rest as needed', [30, 20, 40, 31, 21], [[0, 0]]).text.split('\n').slice(0, 5),
      ['round 1 of 2:  // 1:30', '  together in 0:50:', '    - 10 Burpees, out of order', '    - 10 Dips, out of order', '  - rest in 0:40']);
    ok(session('for time:\n  - 10 Burpee\n  rest as needed\n  - 10 Dip', [30, 20, 40], [[0, 0]]).text.includes('together in 1:30:\n  - 10 Burpees, out of order\n  - rest\n  - 10 Dips, out of order'));
  });
  it('a round that was cut off after one movement still says it', () => {
    eq(session('AMRAP 2min:\n  - 5 Dip\n  - 10 Curl', [30, 40, 50], [[0, 1]], 'cut').text.split('\n').slice(-1), ['  - 5 Dips, out of order in 0:50, unfinished']);
  });
  it('presses made to catch up go with the round they were in, and only that is marked', () => {
    const t = session(DT, [41, 38, 27, 118, 0.2, 0.2, 0.2, 80, 31], [[3, 0]]).text;
    ok(t.includes('together in 1:58:'), t);
    eq(t.match(/out of order/g)!.length, 3);
  });
  it('a movement passed at once to get to another one takes nothing from the round before', () => {
    const t = session(DT, [41, 38, 27, 0.5, 60, 59, 45, 42, 31], [[4, 0]]).text;
    ok(t.includes('- 6 Push Jerks in 0:27\nround 2 of 3:  // 1:59\n  together in 1:59:\n    - 12 Deadlifts, out of order'), t);
  });
  it('a round passed at once altogether is still caught up with', () => {
    ok(session(DT, [41, 38, 90, 0.2, 0.2, 0.2, 45, 42, 31], [[4, 0]]).text.includes('together in 1:30:\n  round 1 of 3:\n    - 6 Push Jerks\n  round 2 of 3:\n    - 12 Deadlifts, out of order'));
  });
  it('marking a round and then all of it is one time', () => {
    const all = 'for time:\n  - 400m Run\n  2 rounds:\n    - 5 Dip\n    - 5 Curl';
    eq(session(all, [90, 20, 20, 21, 21], [[1, 0], [0, 0]]).text, session(all, [90, 20, 20, 21, 21], [[0, 0]]).text);
  });
  it('what is listed is what was marked, and the rest of it, each by a name of its own', () => {
    const rows = (source: string, seconds: number[], at: [number, number][]) => {
      const s = session(source, seconds, at);
      return orderRows(s.laid, s.record.times).map((r: any) => (r.on ? `${r.name}: marked` : r.name));
    };
    eq(rows('for time:\n  - 400m Run\n  2 rounds:\n    - 5 Dip\n    - 5 Curl', [90, 20, 20, 21, 21], [[0, 0]]), ['The whole workout: marked']);
    eq(rows(TWICE, [30, 30, 30, 30, 60, 30, 30, 30, 30], [[4, 0]]), ['Round 1, 10 Burpees to 10 Dips', 'Round 2, 10 Burpees to 10 Dips: marked',
      'Round 1, 10 Curls to 10 Dips', 'Round 2, 10 Curls to 10 Dips']);
    eq(rows('2 rounds:\n  - 10 Dip\n  - 10 Curl\n2 rounds:\n  - 10 Dip\n  - 10 Curl', [30, 30, 30, 30, 30, 30, 30, 30], [])[2], 'Round 1, 10 Dips to 10 Curls (2 of 2)');
  });
  it('two rounds caught up with in one time are two marks, each of its own pass', () => {
    const amrap = session('AMRAP 10min:\n  - 5 Dip\n  - 10 Curl', [124, 0.2, 0.2, 0.2, 30, 31, 30, 31], [[0, 0], [0, 1]], 'cut');
    ok(amrap.text.startsWith('together in 2:04:'), amrap.text);
    const rows = orderRows(amrap.laid, amrap.record.times);
    eq(rows.map((r: any) => [r.name, r.on, r.block.lap]), [['Round 1', true, 0], ['Round 2', true, 1], ['Round 3', false, 2], ['Round 4', false, 3]]);
  });
  it('a saved record can be marked too, and the mark taken off', () => {
    const plain = session(DT, SECONDS, []).record.times;
    const block = blockAt(laid.cues, laid.cycles, 3, 0);
    const on = marked(laid, plain, [block]);
    eq(formatResult({ ...record, times: on }), formatResult(record));
    eq(orderRows(laid, on).map((r: any) => [r.name, r.on]), [['Round 1', false], ['Round 2', true], ['Round 3', false]]);
    const all = blockAt(laid.cues, laid.cycles, 0, 0);
    eq(orderRows(laid, marked(laid, plain, [block, all])).map((r: any) => r.on), [true, true, false]);
    ok(formatResult({ ...record, times: marked(laid, on, [], block) }).includes('together in 2:00:\n      - 12 Deadlifts\n'));
  });
});

describe('out of order: the record', () => {
  const { record } = session(DT, SECONDS, [[4, 0]]);
  const text = formatResult(record);
  it('read back it says the same', () => {
    eq(formatResult(parseResult(text)), text);
    const one = 'result: x:y\n\ntimes:  // 0:50 in all\n  - 5 Dips, out of order in 0:50, unfinished\n';
    eq(formatResult(parseResult(one)), one);
  });
  it('with an estimate beside it as well', () => {
    const t = formatResult(withEstimates(record, new Map([[1, [47, 42, 31]]])));
    ok(t.includes('- 9 Hang Power Cleans, out of order, about 0:42\n'), t);
    eq(formatResult(parseResult(t)), t);
  });
  it('as data no movement in it has a time', () => {
    const moved = resultData(parseResult(text)).movements.filter((m) => m.outOfOrder);
    eq(moved.map((m) => [m.movement, m.seconds, m.together?.seconds, m.skipped]), [['Deadlift', null, 120, false], ['Hang Power Clean', null, 120, false], ['Push Jerk', null, 120, false]]);
    const [one] = resultData(parseResult('result: x:y\ntimes:\n  - 5 Dips, out of order in 0:50')).movements;
    eq([one.text, one.outOfOrder, one.seconds, one.together?.seconds], ['5 Dips', true, null, 50]);
  });
  it('others see it in a shared session', () => ok(formatResult(forOthers(record)).includes('12 Deadlifts, out of order')));
  it('nothing in it is reported as wrong', () => {
    eq(checkResult({ ...record, date: '2027-01-01', score: '5:44', snapshot: DT }).diagnostics, []);
  });
});

describe('out of order: no evidence for an estimate', () => {
  const { record } = session(DT, [41, 38, 27, 1, 200, 30, 45, 42, 31], [[4, 0]]);
  const data = resultData(record);
  it('it goes by the other rounds alone', () => {
    const [s] = splitsOf(data);
    eq(s.timed, [2, 2, 2]);
    eq(trendOf(data, 4).map((t) => t.seconds), [38, null, 42]);
  });
  it('and nothing is guessed where it was stopped partway', () => {
    eq(splitsOf(resultData(session(DT, [41, 38, 27, 46, 20], [[4, 0]], 'cut').record)), []);
    eq(splitsOf(resultData(session(DT, [41, 38, 27, 46], [[3, 0]], 'cut').record)), []);
  });
  it('an estimate stays where it was when an earlier round becomes one time, and stays out once taken out', () => {
    const shared = session(DT, [41, 38, 27, 46, 44, 30, 45, 73, 0.2], []).record.times;
    const taken = withEstimates({ ...record, times: shared }, new Map([[1, [42, 31]]])).times;
    const moved = session(DT, [41, 38, 27, 46, 44, 30, 45, 73, 0.2], [[0, 0]]).record.times;
    const about = (times: any) => times.flatMap((t: any) => t.work).map((w: any) => w.about).filter(Boolean);
    eq(about(keepEstimates(taken, moved)), [42, 31]);
    eq(about(keepEstimates(shared, taken)), []);
  });
});

describe('out of order: on the page', () => {
  const data = resultData(session(DT, SECONDS, [[4, 0]]).record);
  const moved = data.movements.filter((m) => m.outOfOrder);
  it('the time is the box’s, and the round says it', () => {
    eq([boxText(moved, data), moved.map(timeText)], ['2:00', ['', '', '']]);
    const cut = resultData(session('AMRAP 2min:\n  - 5 Dip\n  - 10 Curl', [30, 40, 50], [[0, 1]], 'cut').record);
    eq(boxText(cut.movements.slice(-1), cut), '0:50, unfinished');
    eq([0, 1, 2].map((i) => movedIn(i, data)), [false, true, false]);
  });
  it('over several sessions it is time that was shared', () => {
    eq(overTime([{ id: 'a', score: '', data }]).rows[0].movements[0], { used: '', seconds: 86, about: 0, shared: true, skipped: false });
  });
});
