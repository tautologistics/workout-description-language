/**
 * The record of a session: the marks the board leaves, and what they come to.
 *
 * `apps/display/session.js` is the model, driven here the way `board.js` drives
 * it and read back as the text a person sees.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { clockText, formatResult, parseResult, resultData, totalOf, type Result } from '../src/result.ts';
import { fmt, levels } from '../../../apps/display/stats.js';
import { doubled, roundsClosed, startsBy, stay, timesOf, trail } from '../../../apps/display/session.js';

/** The moves of `board.js`, with a clock that only goes when told to. */
function session(source: string) {
  const laid = run(compile(parse(source).workout));
  const lv = levels(laid.cues, laid.cycles);
  const t = trail((i: number) => laid.cues[i]);
  let total = 0;
  let end: { at: number; how: string } | undefined;
  const cycle = (i: number) => laid.cycles.find((c) => i >= c.from && i < (c.to ?? laid.cues.length));
  const reach = (cue: number, lap: number, by: string) =>
    t.add(cue, lap, total, by, startsBy({ marks: [...t.marks, { cue, lap, at: total, by }], cues: laid.cues, levels: lv }));
  reach(0, 0, 'start');
  const move = (by: string) => {
    const { cue, lap } = t.last;
    const c = cycle(cue);
    if (c && cue + 1 >= (c.to ?? laid.cues.length)) reach(c.from, lap + 1, by);
    else if (cue + 1 >= laid.cues.length) end = { at: total, how: 'done' };
    else reach(cue + 1, 0 + (cycle(cue + 1) === c ? lap : 0), by);
  };
  const api = {
    /** Seconds of work, then Next. */
    done(...seconds: number[]) { for (const s of seconds) { total += s; move('press'); } return api; },
    /** A timed cue that ran out and moved on by itself. */
    runsOut() { total += laid.cues[t.last.cue].seconds!; move('clock'); return api; },
    wait(seconds: number) { total += seconds; return api; },
    /** The section's clock runs out, and the board goes on to what follows it. */
    sectionEnds() { reach(cycle(t.last.cue)!.to!, 0, 'cut'); return api; },
    back() { t.undo(total); return api; },
    /** The clock of a timed movement that waited, started now. */
    go() { t.add(t.last.cue, t.last.lap, total, 'go'); return api; },
    /** What starts the clock of the cue it is on. */
    starts: () => t.last.starts,
    /** Seconds since the last mark, which is what a running clock shows. */
    since: () => total - t.last.at,
    stop(how = 'cut') { end = { at: total, how }; return api; },
    times: () => timesOf({ marks: t.marks, end: end ?? { at: total, how: 'cut' }, cues: laid.cues, levels: lv }),
    record: (): Result => ({ ...parseResult('result: x'), times: api.times() }),
    /** The `times:` section, without its heading. */
    text: () => formatResult(api.record()).split('\n').slice(3, -1).map((l) => l.slice(2)).join('\n'),
    stay: () => stay(laid.cycles[0], t.marks),
    closed: () => roundsClosed(t.marks, laid.cues, !!end),
    total: () => total,
  };
  return api;
}

const COUPLET = 'for time:\n  21-15-9:\n    - Thruster @ 95lb\n    - Pull-Up';

describe('session — a time for every movement, every round', () => {
  it('writes each movement under its round, without the weight the file asks for', () => {
    eq(session(COUPLET).done(95, 75, 70, 60, 40, 35).text(), [
      'round 1 of 3:  // 2:50',
      '  - 21 Thrusters in 1:35',
      '  - 21 Pull-Ups in 1:15',
      'round 2 of 3:  // 2:10',
      '  - 15 Thrusters in 1:10',
      '  - 15 Pull-Ups in 1:00',
      'round 3 of 3:  // 1:15',
      '  - 9 Thrusters in 0:40',
      '  - 9 Pull-Ups in 0:35'].join('\n'));
  });
  it('times a rest as what was taken, and names sets as sets', () => {
    eq(session('2 sets:\n  - 5 Back Squat @ 225lb\n  rest 3min').done(30).runsOut().done(28).text(), [
      'set 1 of 2:  // 3:30', '  - 5 Back Squats in 0:30', '  - rest in 3:00',
      'set 2 of 2:  // 0:28', '  - 5 Back Squats in 0:28'].join('\n'));
  });
  it('whole seconds add up to the total the board showed', () => {
    const s = session(COUPLET).done(20.6, 20.6, 20.6, 20.6, 20.6, 20.6);
    eq([totalOf(s.record()), clockText(s.total()), fmt(s.total())], [123, '2:03', '2:03']);
  });
  it('a sum a hair under its second is that second, on the board and in the record', () => {
    eq([clockText(19.9999999), fmt(19.9999999)], ['0:20', '0:20']);
  });
  it('keeps rounds inside rounds apart, and a movement outside any', () => {
    eq(session('for time:\n  - 400m Run\n  2 rounds:\n    - 10 Burpee\n    2 rounds:\n      - 5 Pull-Up')
      .done(90, 30, 10, 11, 31, 12, 13).text(), [
      '- 400m Run in 1:30',
      'round 1 of 2:  // 0:51', '  - 10 Burpees in 0:30',
      '  round 1 of 2:  // 0:10', '    - 5 Pull-Ups in 0:10',
      '  round 2 of 2:  // 0:11', '    - 5 Pull-Ups in 0:11',
      'round 2 of 2:  // 0:56', '  - 10 Burpees in 0:31',
      '  round 1 of 2:  // 0:12', '    - 5 Pull-Ups in 0:12',
      '  round 2 of 2:  // 0:13', '    - 5 Pull-Ups in 0:13'].join('\n'));
  });
  it('writes the count of the round, where it changes each round without end', () => {
    eq(session('AMRAP 9min:\n  - 3 Thruster, +3 each round\n  - 3 Pull-Up').done(9, 9, 18, 9).wait(5).text().match(/\d+ Thrusters/g),
      ['3 Thrusters', '6 Thrusters', '9 Thrusters']);
  });
  it('writes the whole of a choice, and which side', () => {
    eq(session('for time:\n  - 1min Bike or Row\n  - 10 Dumbbell Row each arm').runsOut().done(40).text(),
      '- 1:00 Bike or Row in 1:00\n- 10 Dumbbell Rows each arm in 0:40');
  });
  it('a line done five times is five sets', () => {
    eq(session('2x5 Back Squat').done(30, 31).text(),
      'set 1 of 2:  // 0:30\n  - 5 Back Squats in 0:30\nset 2 of 2:  // 0:31\n  - 5 Back Squats in 0:31');
  });
});

describe('session — an end that is not the end', () => {
  const amrap = 'AMRAP 3min:\n  - 5 Pull-Up\n  - 10 Push-Up';
  it('an AMRAP that runs out partway leaves the movement it caught unfinished', () => {
    eq(session(amrap).done(40, 50, 45).wait(45).stop().text(), [
      'round 1:  // 1:30', '  - 5 Pull-Ups in 0:40', '  - 10 Push-Ups in 0:50',
      'round 2:  // 1:30', '  - 5 Pull-Ups in 0:45', '  - 10 Push-Ups in 0:45, unfinished'].join('\n'));
  });
  it('so does stopping partway, and the last movement finished is not unfinished', () => {
    ok(/Pull-Ups in 0:12, unfinished$/.test(session(COUPLET).done(95).wait(12).text()));
    ok(!/unfinished/.test(session(COUPLET).done(95, 75, 70, 60, 40, 35).text()));
  });
  it('a timed step the cap ends on the second was done', () => {
    eq(session('AMRAP 1min:\n  - 1min Row').wait(60).stop().text(), 'round 1:  // 1:00\n  - 1:00 Row in 1:00');
  });
  it('a section that ends partway says so, and the work after it is its own', () => {
    eq(session('for time:\n  - 400m Run\n  AMRAP 1min:\n    - 5 Pull-Up\n    - 10 Push-Up\n  - 400m Run')
      .done(90, 40).wait(20).sectionEnds().done(95).text(), [
      '- 400m Run in 1:30', 'round 1:  // 1:00', '  - 5 Pull-Ups in 0:40', '  - 10 Push-Ups in 0:20, unfinished',
      '- 400m Run in 1:35'].join('\n'));
  });
  it('a rest cut short is not unfinished work', () => {
    eq(session('AMRAP 2min:\n  - 10 Burpee\n  rest 1min').done(80).wait(40).stop().text(),
      'round 1:  // 2:00\n  - 10 Burpees in 1:20\n  - rest in 0:40');
  });
});

describe('session — taking a tap back', () => {
  it('Back undoes the tap, and the time goes to the movement being done', () => {
    eq(session(COUPLET).done(40).wait(2).back().wait(50).done(3, 60).wait(9).text(), [
      'round 1 of 3:  // 2:35', '  - 21 Thrusters in 1:35', '  - 21 Pull-Ups in 1:00',
      'round 2 of 3:  // 0:09', '  - 15 Thrusters in 0:09, unfinished'].join('\n'));
  });
  it('Back pressed by mistake, and forward again, leaves the mark where it was', () => {
    eq(session(COUPLET).done(95).wait(45).back().wait(1).done(0).wait(20).text(),
      'round 1 of 3:  // 2:41\n  - 21 Thrusters in 1:35\n  - 21 Pull-Ups in 1:06, unfinished');
  });
  it('a tap too many is not put back, however soon the real one comes', () => {
    const s = session('2 rounds:\n  - 8 Push-Up\n  - 1 Toes-to-Bar\n  - 10 Air Squat').done(30, 0.3).wait(0.7).back().done(2, 27);
    eq(s.text(), [
      'round 1 of 2:  // 1:00', '  - 8 Push-Ups in 0:30', '  - 1 Toes-to-Bar in 0:03', '  - 10 Air Squats in 0:27',
      'round 2 of 2:  // 0:00', '  - 8 Push-Ups in 0:00, unfinished'].join('\n'));
    eq(totalOf(s.record()), 60);
  });
  it('nor is the one before it, with Back pressed twice', () => {
    eq(session(COUPLET).done(95, 0.3, 0.3).back().back().wait(1).done(59, 60).wait(5).text(), [
      'round 1 of 3:  // 2:35', '  - 21 Thrusters in 1:35', '  - 21 Pull-Ups in 1:00',
      'round 2 of 3:  // 1:05', '  - 15 Thrusters in 1:00', '  - 15 Pull-Ups in 0:05, unfinished'].join('\n'));
  });
  it('a section\'s clock and passes are read off the marks, so they follow it', () => {
    const s = session('for time:\n  - 400m Run\n  AMRAP 2min:\n    - 5 Pull-Up\n    - 10 Push-Up\n  - 400m Run').done(60);
    eq(s.stay(), { from: 60, lap: 0 });
    s.wait(10).back();
    eq(s.stay(), undefined, 'gone back over its start');
    s.done(25, 30, 40);
    eq(s.stay(), { from: 95, lap: 1 }, 'and entered when it was really reached');
    s.wait(9).sectionEnds();
    eq(s.stay(), { from: 95, to: 174, lap: 1 }, 'left');
    s.wait(5).back();
    eq(s.stay(), { from: 95, lap: 1 }, 'and back in, with its clock still going');
  });
  it('goes back over the end of a round of an AMRAP', () => {
    eq(session('AMRAP 5min:\n  - 5 Pull-Up\n  - 10 Push-Up').done(30, 10).wait(4).back().done(10, 20).wait(5).text(), [
      'round 1:  // 0:54', '  - 5 Pull-Ups in 0:30', '  - 10 Push-Ups in 0:24',
      'round 2:  // 0:25', '  - 5 Pull-Ups in 0:20', '  - 10 Push-Ups in 0:05, unfinished'].join('\n'));
  });
});

describe('session — the marker caught up, which is not a time', () => {
  it('several presses at once share the one time that is known', () => {
    eq(session(COUPLET).done(168, 1, 100, 1, 74, 1).text(), [
      'round 1 of 3:  // 2:49', '  together in 2:49:', '    - 21 Thrusters', '    - 21 Pull-Ups',
      'round 2 of 3:  // 1:41', '  together in 1:41:', '    - 15 Thrusters', '    - 15 Pull-Ups',
      'round 3 of 3:  // 1:15', '  together in 1:15:', '    - 9 Thrusters', '    - 9 Pull-Ups'].join('\n'));
  });
  it('across the end of a round, neither round has a time of its own', () => {
    const s = session(COUPLET).done(95, 200, 0.5, 0.5, 40, 35);
    eq(s.text(), [
      'round 1 of 3:', '  - 21 Thrusters in 1:35',
      'together in 3:21:', '  round 1 of 3:', '    - 21 Pull-Ups',
      '  round 2 of 3:', '    - 15 Thrusters', '    - 15 Pull-Ups',
      'round 3 of 3:  // 1:15', '  - 9 Thrusters in 0:40', '  - 9 Pull-Ups in 0:35'].join('\n'));
    const data = resultData(s.record());
    eq(data.rounds.map((r) => r.seconds), [null, null, 75]);
    eq(data.movements.map((m) => m.seconds), [95, null, null, null, 40, 35]);
    eq(data.movements[2].together, { group: 1, startsAt: 95, seconds: 201 });
  });
  it('a stay too short for the reps is a press, however slow the finger', () => {
    ok(/together in 1:35:/.test(session(COUPLET).done(90, 5).text()), 'five seconds for 21 pull-ups');
    ok(!/together/.test(session('2 rounds:\n  - 1 Snatch\n  - 1 Burpee').done(3, 3, 3, 3).text()));
  });
  it('one quick rep is a time of its own, and a tap is not', () => {
    const s = (gap: number) => session('for time:\n  - 8 Push-Up\n  - 1 Toes-to-Bar\n  - 10 Air Squat').done(30, gap, 27).text();
    eq(s(1.5), '- 8 Push-Ups in 0:30\n- 1 Toes-to-Bar in 0:01\n- 10 Air Squats in 0:27');
    eq(s(0.4), 'together in 0:30:\n  - 8 Push-Ups\n  - 1 Toes-to-Bar\n- 10 Air Squats in 0:27');
  });
  it('a rest or a timed step passed in a second was not taken', () => {
    ok(/together/.test(session('for time:\n  - 10 Burpee\n  - 1min Plank\n  - 10 Push-Up').done(40, 1.5, 30).text()));
  });
  it('presses made ahead of the work join what follows', () => {
    eq(session(COUPLET).done(0.5, 0.5, 170).text().split('\n')[0], 'together in 2:51:');
  });
  it('a rest that was taken keeps its time, and what was pressed past beside it is skipped', () => {
    eq(session('for time:\n  - 10 Burpee\n  rest 1min\n  - 10 Push-Up\n  rest 1min\n  - 5 Pull-Up')
      .done(40).runsOut().done(1).runsOut().done(20).text(), [
      '- 10 Burpees in 0:40', '- rest in 1:00', '- 10 Push-Ups in 0:01, skipped', '- rest in 1:00', '- 5 Pull-Ups in 0:20',
    ].join('\n'));
  });
  it('a rest pressed past was taken with the work before it, or not at all', () => {
    ok(/together in 1:41:\n    - 10 Burpees\n    - rest/.test(
      session('2 rounds:\n  - 10 Burpee\n  rest 1min').done(100, 1, 30).text()));
  });
  it('moving the marker while the clock is paused times nothing', () => {
    eq(session('for time:\n  - 10 Burpee\n  - 10 Push-Up').done(0, 0).text(), 'together in 0:00, skipped:\n  - 10 Burpees\n  - 10 Push-Ups');
  });
});

describe('session — work on a cadence', () => {
  it('an EMOM\'s rest is the time before the next minute, not part of the next round', () => {
    eq(session('EMOM 3min:\n  - 5 Power Clean').done(20, 65, 60).text(), [
      'round 1 of 3:  // 0:20', '  - 5 Power Cleans in 0:20',
      'round 2 of 3:  // 1:05', '  - rest in 0:40', '  - 5 Power Cleans in 0:25',
      'round 3 of 3:  // 1:00', '  - rest in 0:35', '  - 5 Power Cleans in 0:25'].join('\n'));
  });
  it('a round begun late has no rest', () => {
    eq(session('EMOM 2min:\n  - 5 Power Clean').done(70, 30).text(), [
      'round 1 of 2:  // 1:10', '  - 5 Power Cleans in 1:10', 'round 2 of 2:  // 0:30', '  - 5 Power Cleans in 0:30'].join('\n'));
  });
});

describe('session — a timed movement waits to be started', () => {
  const HANG = 'for time:\n  - 20 Burpee\n  - 1min Dead Hang\n  - 10 Push-Up';
  /** Each step in turn, as `!` where it waits for a press and `.` where it does not. */
  const waits = (src: string, steps: number) => {
    const s = session(src);
    let out = '';
    for (let i = 0; i < steps; i++) { out += s.starts() === 'press' ? '!' : '.'; s.done(60); }
    return out;
  };

  it('after work that ends with a press', () => {
    eq(waits(HANG, 3), '.!.');
    eq(waits('AMRAP 15min:\n  - 10 Push-Up\n  - 30s Plank', 4), '.!.!', 'every time round');
    eq(waits('for time:\n  AMRAP 1min:\n    - 5 Pull-Up\n  - 1min Plank', 1), '.');
    eq(session('for time:\n  AMRAP 1min:\n    - 5 Pull-Up\n  - 1min Plank').wait(60).sectionEnds().starts(), 'press', 'after a section');
  });
  it('not where there was time to get ready: the start, or any rest', () => {
    eq(waits('for time:\n  - 1min Plank\n  - 10 Push-Up', 2), '..');
    eq(waits('for time:\n  - 10 Push-Up\n  rest 1min\n  - 1min Plank', 3), '...');
    eq(waits('for time:\n  - 10 Push-Up\n  rest as needed\n  - 1min Plank', 3), '...');
  });
  it('a rest never waits, however it was written: the press that ends the set starts it', () => {
    for (const rest of ['rest 3min', '- rest 3min', '- 3min rest']) {
      const s = session(`5 Rounds:\n  - 10 Back Squats @ 50lbs\n  ${rest}`).done(40);
      eq(s.starts(), undefined, rest);
      eq(s.wait(12).since(), 12, rest);
    }
  });
  it('the second half of a double press is no press of its own, so it doesn\'t pause the rest', () => {
    for (const by of ['press', 'go', 'start']) eq([doubled({ at: 40, by }, 40.2), doubled({ at: 40, by }, 41)], [true, false], by);
    eq(doubled({ at: 40, by: 'clock' }, 40.2), false, 'a clock moved the board, and nobody pressed');
  });
  it('not between timed movements in a block that is all clocks', () => {
    eq(waits('3 rounds:\n  - 1min Wall Ball\n  - 1min Row\n  rest 1min', 8), '........', 'Fight Gone Bad');
    eq(waits('for time:\n  - 10min Bike\n  2 rounds:\n    - 8min Bike @ 95% FTP\n    - 4min Bike @ 55% FTP', 5), '.....');
    eq(waits('for time:\n  - 800m Run\n  3 rounds:\n    - 1min Row\n    - 1min Bike', 5), '.!...', 'the run does not count against the rounds');
  });
  it('but between two of them in a workout that is pressed through', () => {
    eq(waits('for time:\n  - 400m Run\n  - 1min Plank\n  - 1min Wall Sit\n  - 1min Dead Hang', 4), '.!!!');
  });
  it('and between sets with no rest written', () => {
    eq(waits('3x30s Plank', 3), '.!!');
    eq(waits('3 rounds:\n  - 30s Plank', 3), '.!!');
  });
  it('on a cadence the interval starts it', () => {
    const s = session('every 1min x3:\n  - 30s Handstand Hold');
    eq(s.starts(), undefined);
    eq(s.runsOut().starts(), 60);
    s.wait(30).go().runsOut();
    eq(s.starts(), 120);
    eq(s.text(), [
      'round 1 of 3:  // 0:30', '  - 30s Handstand Hold in 0:30',
      'round 2 of 3:  // 1:00', '  - rest in 0:30', '  - 30s Handstand Hold in 0:30',
      'round 3 of 3:  // 0:00', '  - rest in 0:00'].join('\n'));
    eq(session('every 1min x2:\n  - 10 Burpee\n  - 20s Plank').done(30).starts(), undefined, 'nor does one inside the round wait');
  });

  it('getting there is written as a rest, and the hold is the hold', () => {
    const s = session(HANG).done(50).wait(14).go().runsOut().done(20);
    eq(s.text(), '- 20 Burpees in 0:50\n- rest in 0:14\n- 1:00 Dead Hang in 1:00\n- 10 Push-Ups in 0:20');
    eq(totalOf(s.record()), s.total());
  });
  it('a hold ended early is as long as it was', () => {
    eq(session(HANG).done(50).wait(14).go().done(41, 20).text().split('\n')[2], '- 1:00 Dead Hang in 0:41');
  });
  it('one that was not started was not done', () => {
    eq(session(HANG).done(50).wait(14).stop().text(), '- 20 Burpees in 0:50\n- rest in 0:14');
    eq(session(HANG).done(50).wait(14).go().wait(20).stop().text().split('\n')[2], '- 1:00 Dead Hang in 0:20, unfinished');
  });
  it('one done while the board still waited has the whole of that time', () => {
    eq(session(HANG).done(50).wait(75).go().done(1, 20).text(),
      '- 20 Burpees in 0:50\n- 1:00 Dead Hang in 1:16\n- 10 Push-Ups in 0:20');
    ok(/together in 0:51:\n  - 20 Burpees\n  - 1:00 Dead Hang/.test(session(HANG).done(50).wait(0.8).go().done(0.8, 20).text()));
  });

  it('Back stops a clock started too soon, and starting it again starts it whole', () => {
    const s = session(HANG).done(50).wait(3).go().wait(2).back();
    eq(s.starts(), 'press');
    eq(s.wait(1).go().since(), 0);
    eq(s.runsOut().text().split('\n').slice(1, 3).join('\n'), '- rest in 0:06\n- 1:00 Dead Hang in 1:00');
  });
  it('however soon, and whether it was partway or had run out', () => {
    eq(session(HANG).done(50).wait(3).go().wait(35).back().wait(1).go().since(), 0);
    eq(session(HANG).done(50).wait(3).go().runsOut().wait(1).back().back().wait(1).go().since(), 0);
  });
  it('a hold is one round and not two', () => {
    eq(session('3 rounds:\n  - 10 Push-Up\n  - 30s Plank').done(20).wait(5).go().runsOut().done(20).closed(), 1);
  });
  it('a session kept from before there was a wait reads as it did', () => {
    const { cues, cycles } = run(compile(parse(HANG).workout));
    const marks = [[0, 0, 'start'], [1, 50, 'press'], [2, 110, 'clock']].map(([cue, at, by]) => ({ cue, lap: 0, at, by }));
    const times = timesOf({ marks, end: { at: 130, how: 'done' }, cues, levels: levels(cues, cycles) });
    eq(times.map((t: { seconds: number }) => t.seconds), [50, 60, 20]);
  });
});

describe('session — the record it makes', () => {
  it('reads back the same, whatever shape the times took', () => {
    for (const s of [
      session(COUPLET).done(95, 200, 0.5, 0.5, 40, 35), session(COUPLET).done(168, 1, 100).wait(5),
      session('AMRAP 9min:\n  - 400m Run\n  2 rounds:\n    - 5 Pull-Up').done(90, 10, 1, 80, 1, 1, 90),
      session('EMOM 3min:\n  - 5 Power Clean').done(20, 65, 60),
      session('AMRAP 9min:\n  - 10 Push-Up\n  - 30s Plank').done(20).wait(6).go().runsOut().done(20).wait(4),
      session('for time:\n  - 10 Burpee\n  - 10 Push-Up').done(0, 0),
    ]) {
      const written = formatResult(s.record());
      const back = parseResult(written);
      eq(back.errors, []);
      eq(formatResult(back), written);
      eq(resultData(back), resultData(s.record()));
    }
  });
  it('counts rounds closed where nothing else does', () => {
    eq(session('5 sets:\n  - 5 Back Squat').done(30, 30, 30).closed(), 3);
    eq(session(COUPLET).done(1, 1, 1, 1, 1, 1).closed(), 3);
    eq(session(COUPLET).done(60, 60).back().closed(), 0);
  });
});
