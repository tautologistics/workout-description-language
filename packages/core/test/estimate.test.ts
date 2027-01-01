/**
 * The likeliest split of a time that several movements share (DEC-085): what it goes by, when
 * there is none, that it stays apart from what was measured, and how far off it is on
 * sessions whose times were known and taken out.
 */
import { describe, it, eq, ok } from './lib.ts';
import { checkResult, formatResult, forOthers, parseResult, resultData } from '../src/result.ts';
import { adjust, keepEstimates, splitsOf, trendOf, withEstimates } from '../src/estimate.ts';
import { errors, missed, WORKOUTS } from './made-sessions.ts';
// @ts-ignore plain .js with no types
import { cannot, restsOn, whereOf } from '../../../apps/display/estimate-words.js';
// @ts-ignore
import { renamed, overTime } from '../../../apps/shared/session-model.js';
// @ts-ignore
import { lineText } from '../../../apps/shared/times-view.js';

const record = (times: string) => {
  const r = parseResult(`result: x:y\ntimes:\n${times}`);
  if (r.errors.length) throw new Error(JSON.stringify(r.errors));
  return r;
};
const dataOf = (times: string) => resultData(record(times));
const only = (times: string) => splitsOf(dataOf(times))[0];
const sum = (all: number[] = []) => all.reduce((a, b) => a + b, 0);

const DT = `  round 1 of 4:
    - 12 Deadlifts in 0:41
    - 9 Hang Power Cleans in 0:38
    - 6 Push Jerks in 0:27
  round 2 of 4:
    - 12 Deadlifts in 0:46
    - 9 Hang Power Cleans in 0:44
    - 6 Push Jerks in 0:30
  round 3 of 4:
    - 12 Deadlifts in 0:52
    together in 1:19:
      - 9 Hang Power Cleans
      - 6 Push Jerks
  round 4 of 4:
    - 12 Deadlifts in 0:44
    - 9 Hang Power Cleans in 0:42
    - 6 Push Jerks in 0:25
`;

describe('estimates: what they go by', () => {
  it('a split goes by the other rounds and adds up to what was measured', () => {
    const s = only(DT);
    eq([s.seconds, s.timed, sum(s.parts)], [79, [3, 3], 79]);
    ok(Math.abs(s.parts![0] - 47) <= 1, `got ${s.parts}`);
    eq(s.tried?.times, 3);
  });
  it('reps that change between rounds are counted by the rep', () => {
    const { parts } = only(`  round 1 of 3:
    - 21 Thrusters in 1:03
    - 21 Pull-Ups in 0:42
  round 2 of 3:
    together in 1:15:
      - 15 Thrusters
      - 15 Pull-Ups
  round 3 of 3:
    - 9 Thrusters in 0:27
    - 9 Pull-Ups in 0:18
`);
    eq(parts, [45, 30]);
  });
  it('one that runs across rounds goes by how many there were in each', () => {
    const { parts } = only(`  round 1 of 3:
    - 10 Burpees in 0:40
  together in 1:04:
    round 1 of 3:
      - 10 Box Jumps
    round 2 of 3:
      - 11 Burpees
  round 2 of 3:
    - 11 Box Jumps in 0:22
  round 3 of 3:
    - 12 Burpees in 0:48
    - 12 Box Jumps in 0:24
`);
    eq(parts, [20, 44]);
  });
  it('a pace that slows is taken where the shared time was', () => {
    const at = (round: number) => {
      const lines = [1, 2, 3, 4, 5].map((n) => (n === round
        ? `  round ${n} of 5:\n    together in 1:40:\n      - 10 Burpees\n      - 400m Run\n`
        : `  round ${n} of 5:\n    - 10 Burpees in 0:${20 + 5 * n}\n    - 400m Run in 1:3${n}\n`));
      const { usually } = splitsOf(dataOf(lines.join('').replace('1:40', '9:00')))[0];
      return usually!;
    };
    ok(at(5) > at(1) + 5, `${at(1)} and then ${at(5)}`);
  });
  it('each movement that was picked has its own pace', () => {
    const s = only(`  round 1 of 4:
    - 400m Run in 2:00
    - 10 Burpees in 0:30
  round 2 of 4:
    - 400m Row in 1:30
    - 10 Burpees in 0:30
  round 3 of 4:
    together in 2:30:
      - 400m Run
      - 10 Burpees
  round 4 of 4:
    together in 2:00:
      - 400m Row
      - 10 Burpees
`);
    eq([s.parts, s.timed], [[120, 30], [1, 2]]);
  });
  it('a rest and a timed hold keep their length, and the work takes up the rest', () => {
    const { parts } = only(`  round 1 of 2:
    - 20 Sit-Ups in 0:40
    - 30s Plank in 0:30
    - rest in 1:00
  round 2 of 2:
    together in 2:20:
      - 20 Sit-Ups
      - 30s Plank
      - rest
`);
    eq(parts, [50, 30, 60]);
  });
  it('one that was never timed alone gets what the others leave', () => {
    const s = only(`  round 1 of 3:
    - 800m Run in 4:00
    - 40 Burpees in 2:40
  together in 5:30:
    round 2 of 3:
      - 800m Run
      - 40 Wall Balls
  round 3 of 3:
    - 800m Run in 4:00
`);
    eq([s.parts, s.left, s.tried], [[240, 90], 'Wall Ball', undefined]);
  });
  it('a time taken for an estimate is no evidence for the next one', () => {
    const two = DT.replace('    - 9 Hang Power Cleans in 0:42\n    - 6 Push Jerks in 0:25', '    together in 1:07:\n      - 9 Hang Power Cleans\n      - 6 Push Jerks');
    const r = record(two);
    const before = splitsOf(resultData(r));
    eq(before[0].timed, [2, 2]);
    eq(splitsOf(resultData(withEstimates(r, new Map([[2, [66, 1]]])))), before);
  });
  it('a movement cut off by the clock is at most what was left', () => {
    const { parts } = only(`  round 1:
    - 10 Burpees in 0:40
    - 10 Pull-Ups in 0:20
  round 2:
    together in 0:47, unfinished:
      - 10 Burpees
      - 10 Pull-Ups
`);
    eq(parts, [40, 7]);
  });
  it('a shared time far from the usual is split and said to be', () => {
    const s = only(DT.replace('1:19', '3:00'));
    eq(sum(s.parts), 180);
    ok(s.usually! > 64 && s.usually! < 76, `usually ${s.usually}`);
  });
});

describe('estimates: too little to go on', () => {
  const none = (times: string) => { const s = only(times); return [s.parts, s.untimed]; };
  it('a workout that goes round once', () => {
    eq(none('  together in 5:00:\n    - 50 Wall Balls\n    - 40 Pull-Ups\n  - 30 Burpees in 2:00\n'), [undefined, ['Wall Ball', 'Pull-Up']]);
  });
  it('the same movements shared in every round', () => {
    const times = [1, 2, 3].map((n) => `  round ${n} of 3:\n    together in 1:1${n}:\n      - 5 Pull-Ups\n      - 10 Push-Ups\n`).join('');
    eq(splitsOf(dataOf(times)).map((s) => s.parts), [undefined, undefined, undefined]);
    eq(cannot(splitsOf(dataOf(times)), dataOf(times)), ['Too little to go on for round 1, round 2 and round 3: Pull-Up and Push-Up were never timed alone.']);
  });
  it('one movement and nothing to take away from the time', () => {
    eq(none('  set 1 of 2:\n    - 5 Squats in 0:20\n  together in 1:00:\n    - 10 Burpees\n    - 10 Burpees\n'), [undefined, ['Burpee']]);
  });
  it('the others fill the time, so nothing says what was left', () => {
    eq(none('  - 400m Run in 2:00\n  together in 2:10:\n    - 400m Run\n    - 10 Burpees\n'), [undefined, []]);
  });
  it('an unfinished time and a skipped one are no evidence', () => {
    eq(none('  - 10 Burpees in 0:40, unfinished\n  - 10 Pull-Ups in 0:01, skipped\n  together in 1:00:\n    - 10 Burpees\n    - 10 Pull-Ups\n'), [undefined, ['Burpee', 'Pull-Up']]);
  });
  it('what was skipped together has no split to ask for', () => {
    eq(splitsOf(dataOf('  together in 0:02, skipped:\n    - 10 Burpees\n    - 10 Pull-Ups\n')), []);
  });
});

describe('estimates: in the record', () => {
  const r = record(DT);
  const taken = withEstimates(r, new Map([[1, [47, 32]]]));
  const text = formatResult(taken);
  it('the measured time stays, with the estimates marked under it', () => {
    ok(text.includes('together in 1:19:\n      - 9 Hang Power Cleans, about 0:47\n      - 6 Push Jerks, about 0:32\n'), text);
  });
  it('read back it says the same, and taken out it is the record there was', () => {
    eq(formatResult(parseResult(text)), text);
    eq(formatResult(withEstimates(parseResult(text), new Map())), formatResult(r));
  });
  it('as data no sum of `seconds` has an estimate in it', () => {
    const [was, is] = [resultData(r), resultData(taken)];
    eq(sum(is.movements.map((m) => m.seconds ?? 0)), sum(was.movements.map((m) => m.seconds ?? 0)));
    eq(is.movements.filter((m) => m.together).map((m) => [m.seconds, m.estimatedSeconds, m.together!.seconds]), [[null, 47, 79], [null, 32, 79]]);
    eq([is.totalSeconds, is.rounds], [was.totalSeconds, was.rounds]);
  });
  it('others see it marked too', () => ok(formatResult(forOthers(taken)).includes('6 Push Jerks, about 0:32')));
  it('estimates that do not add up are reported', () => {
    const say = (t: string) => checkResult({ ...parseResult(t), date: '2027-01-01', snapshot: '4 rounds for time:\n  - 12 Deadlift' }).diagnostics.map((d) => d.code);
    ok(!say(text).includes('result-estimate-times'));
    ok(say(text.replace('about 0:47', 'about 0:57')).includes('result-estimate-times'));
  });
  it('an estimate is refused where a measured time goes', () => {
    eq(parseResult('result: x:y\ntimes:\n  - 9 Thrusters, about 1:10').errors.length, 1);
  });
  it('times read again keep the estimates of what has not changed', () => {
    eq(keepEstimates(taken.times, r.times), taken.times);
    const other = record(DT.replace('1:19', '1:20')).times;
    eq(keepEstimates(taken.times, other), other);
  });
  it('another pick takes its estimate away', () => {
    const cue = (work: string) => ({ kind: 'step', work });
    const laid = (work: string) => ({ cues: [cue('400m Run'), cue(work)], levels: [[], []] });
    const t = withEstimates(record('  together in 2:00:\n    - 400m Run\n    - 10 Burpees\n'), new Map([[1, [90, 30]]])).times;
    eq(renamed(t, laid('10 Burpees'), laid('10 Burpees')), t);
    eq(renamed(t, laid('10 Burpees'), laid('10 Pull-Ups'))[0].work.map((w: any) => [w.text, w.about]), [['400m Run', undefined], ['10 Pull-Ups', undefined]]);
  });
});

describe('estimates: on the page', () => {
  const data = resultData(withEstimates(record(DT), new Map([[1, [47, 32]]])));
  const [split] = splitsOf(data);
  it('a line says it is an estimate, and of what', () => {
    const [a, b] = data.movements.filter((m) => m.together);
    eq([lineText(a, data, true), lineText(b, data, false)], ['about 0:47, of 1:19 for 2 together', 'about 0:32, part of the 1:19']);
  });
  it('and what it rests on', () => {
    eq(whereOf(split, data), 'Round 3');
    ok(/^Goes by the 3 times each was timed alone\. Tried on the 3 other times you did these, it was off by about 0:0\d each\.$/.test(restsOn(split, data).join(' ')), restsOn(split, data).join(' '));
    eq(restsOn({ items: split.items, seconds: 79, timed: [1, 0], left: 'Push Jerk' }, data), [
      'Goes by the one time Hang Power Clean was timed alone, so it is rough.',
      'Push Jerk was never timed alone, so it gets what is left. That is a rougher guess.']);
  });
  it('the trend has every time it came round, and a hole where nobody timed it', () => {
    eq(trendOf(data, split.items[0]).map((t) => t.seconds), [38, 44, null, 42]);
  });
  it('over several sessions the estimate is beside what was measured', () => {
    const [row] = overTime([{ id: 'a', score: '', data }]).rows;
    eq(row.movements[1], { used: '', seconds: 124, about: 47, shared: false, skipped: false });
  });
});

describe('estimates: changed by hand', () => {
  it('the others take up the difference, and the sum stays', () => {
    eq(adjust([47, 32], 0, 50), [50, 29]);
    eq(adjust([40, 30, 10], 0, 44), [44, 27, 9]);
  });
  it('a part that was set stays, until there is no other to take it from', () => {
    eq(adjust([40, 30, 10], 0, 44, new Set([0, 1])), [44, 30, 6]);
    eq(sum(adjust([40, 30, 10], 0, 44, new Set([0, 1, 2]))), 80);
    eq(adjust([40, 30, 10], 0, 60, new Set([0, 1])), [60, 15, 5]);
  });
  it('nothing goes under a second', () => {
    eq([adjust([47, 32], 0, 500), adjust([47, 32], 0, -5)], [[78, 1], [1, 78]]);
    eq(adjust([79, 0], 0, 78), [78, 1]);
  });
});

describe('estimates: how far off they are on made-up sessions', () => {
  for (const name of Object.keys(WORKOUTS)) {
    it(name, () => {
      const e = errors(missed(name, 7, { sessions: 25 }));
      ok(e.off < 0.16 && e.off < 0.75 * e.even, `${(100 * e.off).toFixed(1)}% off, and halves are ${(100 * e.even).toFixed(1)}%`);
      if (!Number.isNaN(e.said)) ok(e.said > 0.5 && e.said < 2.2, `it says ${e.said.toFixed(2)} times what it is`);
    });
  }
});
