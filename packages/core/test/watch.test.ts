/**
 * The board on a watch: the plan that goes to it, the walk it does there, and the
 * session that comes back.
 *
 * The walk is `watch/garmin/source/Walk.mc` itself, run here by `monkeyc.ts`. So a
 * change to when the board moves on, or to what a timed movement waits for, that is
 * not made on the watch as well fails here.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, eq, ok } from './lib.ts';
import { monkeyc, script } from './monkeyc.ts';
import * as picking from '../src/choices.ts';
import * as resting from '../src/rests.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import * as records from '../src/result.ts';
import { divisions, resolve } from '../src/variants.ts';
import { formatTarget } from '../src/units.ts';
import { WDL_VERSION } from '../src/version.ts';
import { compose, fields, movementKey, movementRecords } from '../src/weights.ts';
// @ts-ignore plain .js and .mjs with no types
import { levels } from '../../../apps/display/stats.js';
// @ts-ignore
import { skipFrom } from '../../../apps/display/skip.js';
// @ts-ignore
import { timesOf } from '../../../apps/display/session.js';
// @ts-ignore
import { planFor, planOf, readRun, recordOf, sameWorkout, sessionFrom, sessionOf } from '../../../apps/display/watch.js';
// @ts-ignore
import { collectRuns } from '../../../apps/shared/watch-runs.js';
// @ts-ignore
import { USUAL, plansFrom } from '../../../scripts/watch-plans.mjs';

const { formatResult, parseResult } = records;
const core = { parse, compile, run, divisions, resolve, ...records, ...picking, ...resting, WDL_VERSION, compose, fields, formatTarget, movementKey, look: movementRecords() };

const root = new URL('../../../', import.meta.url);
const { Walk, ...DID } = monkeyc(new URL('watch/garmin/source/Walk.mc', root), ['Walk', 'DID_NONE', 'DID_SOME', 'DID_ALL']);

const layOut = (text: string) => run(compile(parse(text).workout));
const BY = ['start', 'press', 'clock', 'cut', 'go'];

/** The watch with a workout on it, and a clock that goes when told to. */
function watch(text: string, made?: any) {
  const laid = layOut(text);
  // As text and back, the way it gets there.
  const plan = JSON.parse(JSON.stringify(made ?? planOf({ text, title: 'x', laid })));
  const walk = new Walk(plan);
  let now = 5000;
  const settle = () => { let n = 0; while (walk.tick(now)) if (n++ > 5000) throw new Error('it never settles'); };
  const api = {
    walk, laid, plan,
    start(led = false) { walk.begin(now, led); return api; },
    /** Seconds go by. */
    wait(s: number) { now += Math.round(s * 1000); settle(); return api; },
    press() { walk.press(now); return api; },
    done(...seconds: number[]) { for (const s of seconds) api.wait(s).press(); return api; },
    back() { walk.back(now); return api; },
    pause() { walk.pause(now); return api; },
    resume() { walk.resume(now); return api; },
    leave() { walk.leave(now); return api; },
    stop() { walk.stop(now); return api; },
    /** From the list, where it says what would be skipped. */
    skip() { walk.skip(walk.skips()[0], now); return api; },
    skipOne() { walk.skip(walk.skipsOne()[0], now); return api; },
    now: () => now,
    marks: () => walk.marks.map((m: any) => `${m.cue}${m.lap ? `#${m.lap}` : ''} ${BY[m.by]} ${m.at / 1000}`).join(', '),
    session: () => sessionOf(readRun(walk.said(plan.text, 1767000000)), laid),
    times() {
      const s = api.session();
      const times = timesOf({ marks: s.marks, end: s.end ?? { at: s.total, how: 'cut' }, cues: laid.cues, levels: levels(laid.cues, laid.cycles) });
      return formatResult({ ...parseResult('result: x'), times }).split('\n').slice(3, -1).map((l) => l.slice(2)).join('\n');
    },
  };
  return api;
}

const FRAN = readFileSync(new URL('examples/workouts/crossfit/fran.wdl', root), 'utf8');
const CINDY = readFileSync(new URL('examples/workouts/crossfit/cindy.wdl', root), 'utf8');
/** Every workout in the repository. */
function workouts(): URL[] {
  const look = (dir: URL): URL[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? look(new URL(`${e.name}/`, dir)) : e.name.endsWith('.wdl') ? [new URL(e.name, dir)] : []));
  return [...look(new URL('examples/workouts/', root)), ...look(new URL('examples/corpus/', root))];
}

const HOLD = '2 rounds:\n  - 10 Push-Up\n  - 30s Plank';

describe('watch: the plan', () => {
  it('has the list as the board has it', () => {
    const { plan } = watch(FRAN);
    eq(plan.cues.map((c: any) => c.label), ['21 Thrusters @ 95lb', '21 Pull-Ups', '15 Thrusters @ 95lb', '15 Pull-Ups', '9 Thrusters @ 95lb', '9 Pull-Ups']);
    eq(plan.cues[2].rounds, [['Round', 2, 3]]);
  });
  it('says what a timed movement waits after', () => {
    eq(watch(HOLD).plan.cues.map((c: any) => c.waits), [undefined, [0], undefined, [2]]);
  });
  it('has an AMRAP as one pass, with its clock', () => {
    const { plan } = watch(CINDY);
    eq([plan.cycles, plan.cues.length, plan.cues[0].rounds], [[{ from: 0, to: 3, window: 1200000 }], 3, [['Round', 1, 0]]]);
  });
  it('is the one built into the app: run make watch:plans', () => {
    for (const [name, text] of plansFrom(USUAL)) {
      ok(readFileSync(new URL(`watch/garmin/${name}`, root), 'utf8') === text, `${name} is not what the workouts come to`);
    }
  });
});

describe('watch: the walk', () => {
  it('goes through Fran and comes back as times', () => {
    const w = watch(FRAN).start(true).done(50, 45, 40, 30, 25, 20);
    eq(w.walk.ended, true);
    eq(w.marks(), '0 start 0, 1 press 50, 2 press 95, 3 press 135, 4 press 165, 5 press 190');
    eq(w.session().end, { at: 210, how: 'done', pressed: false });
    eq(w.times(), ['round 1 of 3:  // 1:35', '  - 21 Thrusters in 0:50', '  - 21 Pull-Ups in 0:45',
      'round 2 of 3:  // 1:10', '  - 15 Thrusters in 0:40', '  - 15 Pull-Ups in 0:30',
      'round 3 of 3:  // 0:45', '  - 9 Thrusters in 0:25', '  - 9 Pull-Ups in 0:20'].join('\n'));
  });
  it('goes round an AMRAP until its clock stops it, partway', () => {
    const w = watch(CINDY).start().done(...Array(10).fill(100)).wait(1000);
    eq([w.walk.ended, w.walk.endAt, w.walk.passes()], [true, 1200000, 3]);
    const s = w.session();
    eq([s.passes, s.end, s.at], [3, { at: 1200, how: 'cut', pressed: false }, 3]);
  });
  it('waits at a hold until it is started, and then ends it by itself', () => {
    const w = watch(HOLD).start().done(20);
    eq(w.walk.holding(), true);
    w.wait(8);
    eq(w.walk.cueLeft(w.now()), 30000);
    w.press().wait(31);
    eq(w.marks(), '0 start 0, 1 press 20, 1 go 28, 2 clock 58');
    eq(w.walk.onCue(w.now()), 1000);
  });
  it('puts a clock\'s move where it fell, however late it is noticed', () => {
    const w = watch('8 rounds:\n  - 20s Air Squat\n  rest 10s').start().wait(500);
    eq([w.walk.ended, w.walk.endAt], [true, 230000]);
  });
  it('takes a press back, and gives it back', () => {
    const w = watch(FRAN).start().done(50, 45).back();
    eq(w.marks(), '0 start 0, 1 press 50');
    w.wait(1).press();
    eq(w.marks(), '0 start 0, 1 press 50, 2 press 95');
  });
  it('goes on from a finish that was a slip', () => {
    const w = watch(FRAN).start().done(50, 45, 40, 30, 25, 5).wait(10).back();
    eq([w.walk.ended, w.walk.running, w.walk.total(w.now())], [false, true, 205000]);
  });
  it('takes a second press right after the countdown for the first one', () => {
    eq(watch(FRAN).start(true).wait(0.5).press().marks(), '0 start 0');
  });
  it('stops at a cap, where it stands', () => {
    const w = watch('for time, cap 2min:\n  - 50 Burpee\n  - 50 Air Squat').start().done(80).wait(100);
    const s = w.session();
    eq([s.timeUp, s.at, s.end], [true, 1, { at: 120, how: 'cut', pressed: false }]);
  });
  it('leaves the time of a pause out', () => {
    const w = watch(FRAN).start().wait(10).pause().wait(60).resume().wait(5).stop();
    const s = w.session();
    eq([s.total, s.paused, s.end, s.at], [15, 60, undefined, 0]);
  });
  it('counts all of a pause that ended the workout, when it goes on after all', () => {
    const w = watch(FRAN).start().wait(10).pause().wait(60).stop().wait(5).back().wait(5).resume();
    eq([w.walk.paused, w.walk.total(w.now())], [70000, 10000]);
  });
  it('leaves a section at the end of its clock, when that ran out before', () => {
    const w = watch('for time:\n  AMRAP 1min:\n    - 5 Burpee\n  - 20 Pull-Up').start().wait(61).wait(30).pause().back().leave();
    eq(w.marks(), '0 start 0, 1 cut 60');
  });
  it('waits for the interval, and says how long', () => {
    const w = watch('EMOM 3min:\n  - 30s Plank').start().wait(31);
    eq([w.walk.untilRound(w.now()), w.walk.cueLeft(w.now())], [29000, 30000]);
    w.wait(29);
    eq(w.marks(), '0 start 0, 1 clock 30, 1 go 60');
    eq(w.walk.roundLeft(w.now()), 60000);
  });
  it('counts the time of the round, and of no round that is one movement', () => {
    const at = (w: any) => w.walk.onRound(w.now());
    const fran = watch(FRAN).start();
    eq(at(fran), 0);
    eq(at(fran.done(50).wait(5)), 55000);
    eq(at(fran.done(40).wait(3)), 3000);
    eq(at(fran.back()), 98000);
    const cindy = watch(CINDY).start().done(10, 10, 10);
    eq(at(cindy.wait(4)), 4000);
    eq(at(cindy.done(10).wait(1)), 15000);
    eq(at(watch('- 100 Burpee').start().wait(9)), -1);
    eq(at(watch('AMRAP 7min:\n  - 5 Burpee').start().done(9).wait(9)), -1);
  });
  it('counts the innermost of rounds in rounds', () => {
    const w = watch('3 rounds:\n  - 400m Run\n  - 2 rounds:\n    - 10 Kettlebell Swing\n    - 5 Burpee').start();
    const at = () => w.walk.onRound(w.now());
    w.wait(90);
    eq(at(), 90000);
    w.press().wait(30).press().wait(20);
    eq(at(), 50000);
    w.press().wait(7);
    eq(at(), 7000);
  });
  it('says which round and which movement of it this is, for the bars', () => {
    const at = (w: any) => [w.walk.roundsHere(), w.walk.stepsHere()];
    const fran = watch(FRAN);
    eq(at(fran), [[1, 3, 'Round'], [0, 2]]);
    eq(at(fran.start().done(50, 45, 40)), [[2, 3, 'Round'], [1, 2]]);
    eq(at(watch(CINDY).start().done(10, 10, 10, 10)), [[2, 0, 'Round'], [1, 3]]);
    eq(at(watch('- 100 Burpee').start()), [[], []]);
    // Another block has a round 1 too.
    eq(at(watch('2 rounds:\n  - 10 Dip\n  - 5 Curl\n2 rounds:\n  - 5 Burpee\n  - 9 Pull-Up').start().done(20, 20, 20, 20, 20)), [[1, 2, 'Round'], [1, 2]]);
    eq(at(watch('for time:\n  - 50 Burpee\n  - 50 Pull-Up').start().done(90)), [[], [1, 2]]);
    // In an AMRAP its own rounds count, and not the ones in it.
    const inside = watch('AMRAP 20min:\n  - 400m Run\n  - 3 rounds:\n    - 5 Pull-Up\n    - 10 Push-Up').start().done(90, 20).wait(5);
    eq([...at(inside), inside.walk.onRound(inside.now())], [[1, 0, 'Round'], [2, 7], 115000]);
    // The same where only the workout's cap ends it.
    const open = watch('for time, cap 25min:\n  - 400m Run\n  - AMRAP:\n    - 200m Row\n    - 3 rounds:\n      - 5 Pull-Up\n      - 10 Push-Up').start().done(90, 60, 20, 20).wait(5);
    eq([...at(open), open.walk.onRound(open.now())], [[1, 0, 'Round'], [3, 7], 105000]);
    // Sets of one movement, with a rest after each.
    eq(at(watch('5 sets:\n  - 5 Back Squat\n  rest 2min').start().done(20).wait(121)), [[2, 5, 'Set'], []]);
    // The inner of rounds in rounds, and a movement before them is part of none.
    const nest = watch('for time:\n  - 400m Run\n  - 3 rounds:\n    - 200m Row\n    - 2 rounds:\n      - 10 Kettlebell Swing\n      - 5 Burpee').start();
    eq(at(nest), [[], []]);
    eq(at(nest.done(90)), [[1, 3, 'Round'], [0, 5]]);
    eq(at(nest.done(60, 30)), [[1, 2, 'Round'], [1, 2]]);
  });
  it('says which interval its clock is about, where that has rounds in it', () => {
    const at = (w: any) => [w.walk.interval(), w.walk.roundsHere()[0]];
    const w = watch('every 5min x 3:\n  - 2 rounds:\n    - 10 Burpee\n    - 5 Pull-Up').start().done(20, 20).wait(2);
    eq([...at(w), w.walk.roundLeft(w.now())], [['Round', 1], 2, 258000]);
    w.press().done(20);
    eq([...at(w), w.walk.untilRound(w.now()) > 0], [['Round', 2], 1, true]);
    const inner = watch('every 5min x 3:\n  - AMRAP 3min:\n    - 10 Burpee\n    - 5 Pull-Up').start().done(20, 20).wait(2);
    eq(at(inner), [['Round', 1], 2]);
    eq(at(watch('EMOM 3min:\n  - 5 Burpee\n  - 5 Pull-Up').start().done(9)), [['Round', 1], 1]);
    eq(watch(FRAN).start().walk.interval(), []);
  });
  it('counts a round that has an AMRAP in it from its own start', () => {
    const w = watch('3 rounds:\n  - 400m Run\n  - AMRAP 1min:\n    - 5 Burpee\n    - 5 Air Squat\n  - 400m Row').start();
    const at = () => w.walk.onRound(w.now());
    eq((w.wait(90), at()), 90000);
    w.press().done(10, 10).wait(5);
    eq(at(), 5000);
    w.wait(40);
    eq([w.walk.last().cue, at()], [3, 155000]);
  });

  it('makes the marks that the board\'s own rules make, on every workout here', () => {
    // The same presses every time, and not the same on every workout.
    let seed = 7;
    const chance = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    let [walked, skipped, ones] = [0, 0, 0];
    for (const file of workouts()) {
      const w = watch(readFileSync(file, 'utf8'));
      if (!w.laid.cues.length) continue;
      w.start(chance() < 0.5);
      for (let i = 0; i < 60 && !w.walk.ended; i++) {
        w.wait(chance() < 0.2 ? chance() : chance() * 60);
        const what = chance();
        if (what < 0.72) w.press();
        else if (what < 0.77) { if (w.walk.running && w.walk.skips().length) w.skip(); }
        else if (what < 0.82) { if (w.walk.running && w.walk.skipsOne().length) { w.skipOne(); ones++; } }
        else if (what < 0.92) { w.back(); if (chance() < 0.5) w.wait(chance() * 4).press(); }
        else if (what < 0.96) w.pause().wait(9).resume();
        else w.leave();
      }
      if (!w.walk.ended) w.stop();
      const theirs = w.walk.marks.map((m: any) => [m.cue, m.lap, m.at / 1000, BY[m.by], m.starts === -1 ? undefined : m.starts === -2 ? 'press' : m.starts / 1000, m.over < 0 ? undefined : m.over]);
      // What was gone past has a mark there, and none on the watch.
      const { marks, end } = w.session();
      const past = new Set(marks.flatMap((m: any, i: number) => Array.from({ length: m.over ?? 0 }, (_, k) => i - 1 - k)).concat(Array.from({ length: end?.over ?? 0 }, (_, k) => marks.length - 1 - k)));
      eq(theirs, marks.filter((_: any, i: number) => !past.has(i)).map((m: any) => [m.cue, m.lap, m.at, m.by, m.starts, m.over]), file.pathname);
      skipped += past.size;
      walked++;
    }
    ok(walked > 200 && skipped > 200 && ones > 80, `only ${walked}, ${skipped}, ${ones}`);
  });
});

describe('watch: the bars', () => {
  const code = script(new URL('watch/garmin/source/BoardView.mc', root), { divides: true })
    .replace(/View\.initialize\(\);/, 'super();').replace(/\(([^()]*)\)\.toNumber\(\)/g, 'Math.trunc($1)');
  const Graphics = { COLOR_GREEN: 'green', COLOR_BLUE: 'blue', COLOR_DK_GRAY: 'dark', COLOR_TRANSPARENT: 'none' };
  const BoardView = new Function('Graphics', 'WatchUi', ...Object.keys(DID), `'use strict';\n${code}\nreturn BoardView;`)(Graphics, { View: class {} }, ...Object.values(DID));
  /** A row as it is filled, from left to right, on a glass of so many dots. */
  const row = (on: number, all: number, above = false, size = 260, did: number[] = []) => {
    const view = new BoardView({}), drawn: { color: string, x: number, y: number, to: number, high: number }[] = [];
    let color = '';
    Object.assign(view, { w: size, h: size });
    view.bars({ setColor: (c: string) => { color = c; }, fillRectangle: (x: number, y: number, w: number, high: number) => drawn.push({ color, x, y, to: x + w, high }) }, 100, on, all, above, did);
    return drawn;
  };
  it('keeps what is done green, and the one it is on is blue', () => {
    eq(row(0, 3).map((b) => b.color), ['blue', 'dark', 'dark']);
    eq(row(2, 4).map((b) => b.color), ['green', 'green', 'blue', 'dark']);
    eq(row(19, 20).map((b) => b.color), [...Array(19).fill('green'), 'blue']);
  });
  it('makes the blue one taller, away from the other row', () => {
    for (const size of [218, 240, 260, 280, 360, 390, 416, 454, 466]) for (const all of [4, 30]) {
      const [, , up] = row(2, all, true, size), [, , down] = row(2, all, false, size), [other] = row(2, all, true, size);
      ok(up!.color === 'blue' && up!.high > other!.high && up!.y < 100 && up!.y + up!.high === 100 + other!.high, `${size}, ${all}, above`);
      ok(down!.color === 'blue' && down!.high === up!.high && down!.y === 100, `${size}, ${all}, below`);
    }
  });
  it('keeps what was skipped dark, and a round that partly was half green', () => {
    const { DID_NONE: none, DID_SOME: some, DID_ALL: all } = DID;
    const [a, b, c, half, now] = row(3, 4, true, 260, [all, none, some]);
    eq([a, b, c, half, now].map((x) => x!.color), ['green', 'dark', 'dark', 'green', 'blue']);
    ok(half!.x === c!.x && Math.abs((half!.to - half!.x) * 2 - (c!.to - c!.x)) < 0.01);
    const [whole, done, gone, part, tip] = row(3, 30, true, 260, [all, none, some]) as any;
    eq([whole, done, gone, part, tip].map((x) => x.color), ['dark', 'green', 'dark', 'dark', 'blue']);
    ok(gone.x > done.x && gone.to < part.x && Math.abs(part.to - tip.x) < 0.01, 'the first is green, and half of the third');
  });
  it('fills one bar where there are too many, and the blue tip stays on it', () => {
    for (const all of [21, 30, 175]) for (const on of [0, 1, all - 1]) {
      const [whole, done, tip] = row(on, all) as any;
      eq([whole.color, done.color, tip.color], ['dark', 'green', 'blue']);
      ok(done.x === whole.x && Math.abs(done.to - tip.x) < 0.01 && tip.to < whole.to + 0.01 && tip.to - tip.x >= 5, `${on} of ${all}`);
      ok(on > 0 || done.to === done.x, 'nothing is done at the start');
    }
  });
});

describe('watch: skipping', () => {
  const TWO = '3 rounds for time:\n  - 10 Burpee\n  - 10 Dip';
  const REST = '3 rounds:\n  - 10 Burpee\n  - 10 Dip\n  rest 1min';
  it('goes past what the board\'s button would, from every place of every workout here', () => {
    let places = 0, some = 0;
    const own = ['2 rounds:\n  - 400m Run\n  2 rounds:\n    - 5 Dip\n    - 5 Curl', '2 rounds:\n  - 3x5 Back Squat\n  - 400m Run', '3 rounds:\n  AMRAP 3min:\n    - 5 Dip\n    - 5 Curl\n  rest 1min',
      'for time:\n  - 400m Run\n  AMRAP 9min:\n    - 5 Dip\n    - rest 1min\n  - 400m Row', '2 rounds:\n  - 10 Dip\n2 rounds:\n  - 10 Dip'];
    for (const text of [...own, ...workouts().map((f) => readFileSync(f, 'utf8'))]) {
      const { walk, laid } = watch(text).start();
      const rounds = levels(laid.cues, laid.cycles);
      for (let i = 0; i < laid.cues.length; i++) {
        walk.at = i;
        const [to, on, deep] = walk.skips();
        const board = skipFrom({ ...laid, levels: rounds }, i);
        const r = deep < 0 || to === undefined ? undefined : walk.cues[on].rounds[deep];
        eq(to === undefined ? undefined : { to, name: r ? `${r[0].toLowerCase()} ${r[1]}` : '' }, board && { ...board, name: board.name.replace('inner ', '') }, `${text.slice(0, 60)} at ${i}`);
        places++;
        if (board) some++;
      }
    }
    ok(places > 2500 && some > 2000, `${places}, ${some}`);
  });
  it('comes back as a round that was not done, like on the board', () => {
    const w = watch(TWO).start().done(40, 30).skip().done(45, 35);
    ok(w.walk.said('x', 1).endsWith('.s0p40000p30000k0n1p45000'), w.walk.said('x', 1));
    eq(w.times(), 'round 1 of 3:  // 1:10\n  - 10 Burpees in 0:40\n  - 10 Dips in 0:30\nround 2 of 3:  // 0:00\n  - 10 Burpees in 0:00, skipped\n  - 10 Dips in 0:00, skipped\n'
      + 'round 3 of 3:  // 1:20\n  - 10 Burpees in 0:45\n  - 10 Dips in 0:35');
  });
  it('keeps what was done of the round, and the time it stood at the rest of it', () => {
    eq(watch(TWO).start().done(40, 30, 42).wait(9).skip().done(45, 35).times().split('\n').filter((l) => /round 2|Burpees in 0:42|skipped/.test(l)).length, 3);
    ok(watch(TWO).start().done(40, 30, 42).wait(9).skip().done(45, 35).times().includes('- 10 Dips in 0:09, skipped'));
  });
  it('during a rest it is the round after it, whose clock waits for a press', () => {
    const w = watch('5 rounds:\n  - 1min Row\n  rest 1min').start().wait(63).skip();
    eq([w.walk.last().cue, w.walk.holding()], [4, true]);
    w.wait(20).press().wait(61).stop();
    eq(w.times().split('\n').slice(0, 8), ['round 1 of 5:  // 1:03', '  - 1:00 Row in 1:00', '  - rest in 0:03', 'round 2 of 5:  // 0:00', '  - 1:00 Row in 0:00, skipped', 'round 3 of 5:  // 1:21', '  - rest in 0:20', '  - 1:00 Row in 1:00']);
  });
  it('and so does one after a movement whose clock was going, there and back', () => {
    const three = watch('for time:\n  - 1min Row\n  - 1min Bike\n  - 1min Ski').start().wait(10).skip().wait(5).press().wait(10).skip();
    eq(three.walk.holding(), true);
    eq(three.wait(5).press().wait(9).stop().session().marks.map((m: any) => m.starts), [undefined, 'press', undefined, 'press', undefined]);
    const emom = watch('EMOM 3min:\n  - 30s Plank\n- 1min Row').start().wait(130).skip().wait(9).press().wait(9).stop();
    eq(emom.session().marks.at(-1).by, 'go');
  });
  it('on a cadence it waits for the interval', () => {
    const w = watch('EMOM 4min:\n  - 30s Plank').start().wait(40).skip();
    eq([w.walk.last().cue, w.walk.untilRound(w.now())], [2, 80000]);
  });
  it('the last round ends the workout, and Back goes on with it', () => {
    const w = watch(TWO).start().done(40, 30, 42, 33).wait(5).skip();
    eq([w.walk.ended, w.walk.endHow, w.walk.skippedAny(), w.walk.said('x', 1).endsWith('k5000n1')], [true, 0, true, true]);
    eq(w.session().end, { at: 150, how: 'done', pressed: false, over: 1 });
    ok(w.times().endsWith('round 3 of 3:  // 0:05\n  - 10 Burpees in 0:05, skipped\n  - 10 Dips in 0:00, skipped'), w.times());
    w.wait(2).back();
    eq([w.walk.ended, w.walk.running, w.walk.at, w.walk.skippedAny()], [false, true, 4, false]);
    ok(!w.done(40, 30).times().includes('skipped'));
  });
  it('one movement of a round can be skipped by itself, and the round goes on', () => {
    const w = watch(TWO).start().done(40, 30).wait(8).skipOne().done(35).done(45, 33);
    ok(w.walk.said('x', 1).endsWith('.s0p40000p30000k8000n0p35000p45000'), w.walk.said('x', 1));
    eq(w.times(), 'round 1 of 3:  // 1:10\n  - 10 Burpees in 0:40\n  - 10 Dips in 0:30\nround 2 of 3:  // 0:43\n  - 10 Burpees in 0:08, skipped\n  - 10 Dips in 0:35\n'
      + 'round 3 of 3:  // 1:18\n  - 10 Burpees in 0:45\n  - 10 Dips in 0:33');
    const back = watch(TWO).start().done(40).skipOne().back();
    eq([back.marks(), back.walk.skippedAny()], ['0 start 0, 1 press 40', false]);
    const last = watch(TWO).start().done(40, 30, 42, 33, 45).wait(5).skipOne();
    eq([last.walk.ended, last.walk.endHow, last.session().end.over], [true, 0, 0]);
  });
  it('is offered wherever its round has more than that movement, and nowhere else', () => {
    /** What it would skip, from each place. */
    const from = (text: string) => { const { walk } = watch(text).start(); return walk.cues.map((_: any, i: number) => { walk.at = i; return walk.skipsOne()[1]; }); };
    eq(from(TWO), [0, 1, 2, 3, 4, 5]);
    // During a rest it is the movement after it.
    eq(from('2 rounds:\n  - 10 Burpee\n  rest 1min\n  - 10 Dip'), [0, 2, 2, 3, 5, 5]);
    // A set is a round of one movement, but the first of them opens a round that has more.
    eq(from('2 rounds:\n  - 3x5 Back Squat\n  - 400m Run'), [0, undefined, undefined, 3, 4, undefined, undefined, 7]);
    for (const none of ['for time:\n  - 50 Burpee\n  - 40 Dip', 'EMOM 3min:\n  - 10 Burpee', '5 rounds:\n  - 1min Row\n  rest 1min', CINDY]) eq(from(none).filter((x: any) => x !== undefined), [], none);
    // Nobody owes what comes round, and the work after the rest before it is that.
    eq(from('2 rounds:\n  - 400m Run\n  rest 1min\n  AMRAP 3min:\n    - 5 Dip\n    - 5 Curl\n  - 400m Row').slice(0, 5), [0, undefined, undefined, undefined, 4]);
  });
  it('a movement that a clock ended while the list was open is not skipped, nor the one after it', () => {
    const w = watch('3 rounds:\n  - 30s Row\n  - 30s Bike\n  - 30s Ski').start().wait(25);
    const [to] = w.walk.skipsOne();
    w.wait(10);
    eq([w.walk.skip(to, w.now()), w.walk.at], [false, 1]);
  });
  it('the movement after a skipped one waits for a press, but not inside the same interval', () => {
    const w = watch('3 rounds:\n  - 1min Row\n  - 1min Bike').start().wait(20).skipOne();
    eq([w.walk.at, w.walk.holding()], [1, true]);
    w.wait(5).press().wait(61).stop();
    ok(w.times().startsWith('round 1 of 3:  // 1:25\n  - 1:00 Row in 0:20, skipped'), w.times());
    const emom = watch('EMOM 3min:\n  - 30s Row\n  - 20s Bike').start().wait(10).skipOne();
    eq([emom.walk.at, emom.walk.holding(), emom.walk.cueLeft(emom.now())], [1, false, 20000]);
  });
  it('Back takes the whole of it back, and the press after it is no skip', () => {
    const w = watch(TWO).start().done(40, 30).skip().back();
    eq(w.marks(), '0 start 0, 1 press 40, 2 press 70');
    w.done(42, 33, 45, 35);
    eq(w.times(), watch(TWO).start().done(40, 30, 42, 33, 45, 35).times());
    eq(watch(TWO).start().done(40).skip().skip().back().done(1, 30, 30).walk.skippedAny(), true);
  });
  it('is not taken where a clock has moved on to another round since it was asked for', () => {
    const w = watch(REST).start().done(40, 30).wait(55);
    const [to] = w.walk.skips();
    w.wait(6);
    ok(w.walk.skip(to, w.now()), 'round 2 began, and it is the same round');
    const other = watch('3 rounds:\n  - 30s Row\n  rest 1min').start().wait(25);
    const [end] = other.walk.skips();
    other.wait(10);
    eq([other.walk.skip(end, other.now()), other.walk.at], [false, 1]);
  });
  it('the bars know what was not done', () => {
    const { DID_NONE: none, DID_SOME: some, DID_ALL: all } = DID;
    const at = (w: any) => [w.walk.roundsDid(), w.walk.stepsDid()];
    eq(at(watch(TWO).start().done(40, 30)), [[], []]);
    eq(at(watch(TWO).start().done(40, 30).skip()), [[all, none], []]);
    eq(at(watch(TWO).start().done(40).skip().done(30)), [[some], [all]]);
    eq(at(watch(REST).start().done(40, 30).wait(5).skip()), [[all, none], []]);
    eq(at(watch(TWO).start().done(40, 30).skipOne()), [[all], [none]]);
    eq(at(watch(TWO).start().done(40, 30).skipOne().done(30)), [[all, some], []]);
    eq(at(watch('for time:\n  - 50 Burpee\n  - 40 Dip\n  - 30 Curl').start().done(40).skip()), [[], [all, none]]);
    // Sets of one movement in a round, and the round after it, and another block with as many rounds.
    const sets = watch('2 rounds:\n  - 3x5 Back Squat\n  - 400m Run\n2 rounds:\n  - 10 Dip\n  - 5 Curl').start().done(20).skip();
    eq(at(sets), [[], [all, none]]);
    sets.press();
    eq(at(sets), [[], [all, none, all]]);
    sets.done(90);
    eq(at(sets), [[some], []]);
    eq(at(sets.done(20, 20, 20, 90)), [[], []]);
  });
  it('a skipped round has no time for its lap', () => {
    const w = watch(TWO).start().done(40).wait(5).skip().done(30, 20);
    eq([0, 1, 3].map((i) => [w.walk.skippedAt(i), w.walk.roundTook(i)]), [[false, -1], [true, -1], [false, 50000]]);
    const nest = watch('2 rounds:\n  - 2 rounds:\n    - 5 Dip\n    - 5 Curl\n  - 400m Run').start().done(9, 9, 9).skip().done(90);
    eq([nest.walk.marks.length, nest.walk.roundTook(4)], [6, -1]);
    // Its first movement, skipped from the rest before it. A whole round skipped from there leaves the next one its time.
    const one = watch(REST).start().done(40, 30).wait(5).skipOne().done(30).wait(61);
    eq([one.walk.marks.map((m: any) => m.cue), one.walk.roundTook(4)], [[0, 1, 2, 4, 5, 6], -1]);
    eq(watch(REST).start().done(40, 30).wait(5).skip().done(30, 20).walk.roundTook(4), 50000);
  });
  it('a link that skips past the end, or goes on after it, is refused', () => {
    const w = watch(TWO).start().done(40, 30).skip();
    const said = w.stop().walk.said(w.plan.text, 1767000000);
    for (const bad of [said.replace('k0n1', 'k0n9'), said.replace('k0n1', 'k0n3p5'), said.replace('k0n1', 'k0n3'), said.replace('k0n1', 'k0')]) {
      let why = '';
      try { sessionOf(readRun(bad), w.laid); } catch (e) { why = (e as Error).message; }
      ok(why, `took ${bad.slice(-40)}`);
    }
  });
});

describe('watch: what comes back', () => {
  const said = (text = FRAN) => { const w = watch(text).start().done(50, 45); w.stop(); return w.walk.said(w.plan.text, 1767000000) as string; };
  it('carries the workout as it was written, whatever is in it', () => {
    const text = '# Café — «½ Murph» 💪\n- 10 Burpee // naïve?\n- 5 Pull-Up\n- 1 Push-Up\n';
    eq(readRun(said(text)).text, text);
  });
  it('fits an address as it is', () => ok(/^[\w.-]+$/.test(said()), said()));
  it('is the same session when it is sent twice', () => {
    const once = () => sessionOf(readRun(said()), layOut(FRAN)).id;
    eq([once(), once()], ['watch-1767000000', 'watch-1767000000']);
  });
  it('is refused when it is cut short, or not one', () => {
    for (const bad of ['', 'x', said().slice(0, -30), said().replace(/^1/, '2'), `${said()}q`]) {
      let why = '';
      try { sessionOf(readRun(bad), layOut(FRAN)); } catch (e) { why = (e as Error).message; }
      ok(why, `took ${bad}`);
    }
  });
  it('is refused with numbers no session has, or with nothing to do', () => {
    const [v, text, , end, ...rest] = said().split('.');
    for (const bad of [[v, text, '99999999999999999', end, ...rest].join('.'), [v, text, '1767000000', 'h99999999999999', ...rest].join('.')]) {
      let why = '';
      try { readRun(bad); } catch (e) { why = (e as Error).message; }
      ok(why, `took ${bad}`);
    }
    let why = '';
    try { sessionOf(readRun(said()), layOut('# Nothing')); } catch (e) { why = (e as Error).message; }
    eq(why, 'there is nothing to do in its workout');
  });
  it('is refused where it does not fit its workout', () => {
    let why = '';
    try { sessionOf(readRun(said()), layOut('- 10 Burpee')); } catch (e) { why = (e as Error).message; }
    eq(why, 'it does not fit its workout');
  });
});

/** A record before its session began, as the board has it once weights are set. */
const begun = (text: string, { loads = {}, division = '' }: { loads?: Record<string, string>; division?: string } = {}) => formatResult({
  ...parseResult('result: x'), workout: undefined, division: division || undefined, wdl: WDL_VERSION, snapshot: text.trimEnd(),
  loads: Object.entries(loads).map(([movement, value]) => ({ movement, value, line: 0 })),
});
const labels = (plan: any) => plan.cues.map((c: any) => c.label);

describe('watch: a workout that is sent', () => {
  const SENT = { loads: { Thruster: '85lb' } };
  it('shows the weights that were set, and hands them back', () => {
    const plan = planFor({ record: begun(FRAN, SENT), title: 'Fran' }, core);
    eq(labels(plan).slice(0, 3), ['21 Thrusters @ 85lb', '21 Pull-Ups', '15 Thrusters @ 85lb']);
    eq(plan.cues[0].lap, ['21', 'Thrusters', '85lb']);
    const w = watch(FRAN, plan).start(true).done(50, 45, 40, 30, 25, 20);
    const s = sessionFrom(w.walk.said(w.plan.text, 1767000000), core);
    const r = parseResult(s.record);
    eq([s.id, s.source, r.loads.map((l) => `${l.movement} @ ${l.value}`), r.score, r.times.length, r.snapshot], ['watch-1767000000', FRAN.trimEnd(), ['Thruster @ 85lb'], '3:30', 6, FRAN.trimEnd()]);
  });
  it('is sent as it is written from its page in browse, by the division, with the record the board would have', () => {
    const text = '@id crossfit:fran\n' + FRAN.replace('@ 95lb', '(women 65lb / men 95lb)');
    const record = recordOf(text, 'women', core);
    eq([record, parseResult(record).workout], [begun(text, { division: 'women' }).replace('result:', 'result: crossfit:fran'), 'crossfit:fran']);
    // No movement is looked up, for a page that has no list of them.
    const plan = planFor({ record, title: 'Fran' }, { ...core, look: undefined });
    eq(labels(plan).slice(0, 2), ['21 Thrusters @ 65lb', '21 Pull-Ups']);
    ok(sameWorkout(plan, planFor({ record: begun(text, { loads: { Thruster: '50lb' } }).replace('result:', 'result: crossfit:fran'), title: 'x' }, core), core));
  });
  it('has the movements of a division that does others', () => {
    const text = 'variants:\n  scaled:\n    pull-up: Ring Row\n\nfor time:\n  - 21 Pull-Up';
    eq(labels(planFor({ record: recordOf(text, 'scaled', core), title: 'x' }, core)), ['21 Ring Rows']);
  });
  it('has the weight of each round, where it changes', () => {
    const plan = planFor({ record: begun(FRAN, { loads: { Thruster: '95lb, 85lb' } }), title: 'Fran' }, core);
    eq(labels(plan).filter((l: string) => /Thr/.test(l)), ['21 Thrusters @ 95lb', '15 Thrusters @ 85lb', '9 Thrusters @ 85lb']);
  });
  it('takes a band, which the grammar has no weight for', () => {
    eq(labels(planFor({ record: begun('- 10 Pull-Up', { loads: { 'Pull-Up': 'green band' } }), title: 'x' }, core)), ['10 Pull-Ups @ green band']);
  });
  it('keeps the height as written, where only the weight was set', () => {
    eq(labels(planFor({ record: begun('- 20 Wall Balls @ 9kg to 10ft', { loads: { 'Wall Ball': '6kg' } }), title: 'x' }, core)), ['20 Wall Balls @ 6kg to 10ft']);
  });
  it('takes the place of both divisions, and keeps who does it and how the reps change', () => {
    const one = (text: string) => labels(planFor({ record: begun(text, { loads: { Thruster: '60lb' } }), title: 'x' }, core))[0];
    eq([one('- 30 Thruster (women 65lb / men 95lb)'), one('team of 2:\n  - 30 Thruster @ 95lb each'), one('AMRAP 7min:\n  - 3 Thruster @ 95lb, +3 each round'), one('5 rounds:\n  - 3 Thruster @ 95lb, +10lb each round')],
      ['30 Thrusters @ 60lb', '30 Thrusters @ 60lb each', '3 Thrusters @ 60lb, +3 each round', '3 Thrusters @ 60lb']);
  });
  it('keeps the division, there and back', () => {
    const text = 'for time:\n  - 50 Wall Balls (women 6kg / men 9kg)\n  - 1km Run';
    const plan = planFor({ record: begun(text, { division: 'women' }), title: 'x' }, core);
    eq(labels(plan)[0], '50 Wall Balls @ 6kg');
    const w = watch(text, plan).start(true).done(120, 300);
    const s = sessionFrom(w.walk.said(w.plan.text, 1767000000), core);
    eq([s.division, parseResult(s.record).division], ['women', 'women']);
  });
  it('goes the same way as the workout with its own weights', () => {
    const text = '3 rounds:\n  - 30s Farmer\u2019s Carry @ 50lb\n  - 30s Plank';
    const plan = planFor({ record: begun(text, { loads: { 'Farmer\u2019s Carry': '40lb, 50lb, 60lb' } }), title: 'x' }, core);
    eq(plan.cues.map((c: any) => c.waits), planOf({ text, title: 'x', laid: layOut(text) }).cues.map((c: any) => c.waits));
  });
  it('is written down as the board would have, for a workout built into the watch too', () => {
    const w = watch(CINDY).start().done(...Array(10).fill(100)).wait(1000);
    const r = parseResult(sessionFrom(w.walk.said(w.plan.text, 1767000000), core).record);
    eq([r.score, r.loads.length, r.times.length > 0, r.errors.length, r.wdl], ['3', 0, true, 0, WDL_VERSION]);
  });
  it('says so where there is no workout in it', () => {
    let why = '';
    const w = watch(FRAN).start().done(50);
    const text = Buffer.from('result: x\nscore: 5').toString('base64url');
    try { sessionFrom(w.walk.said(text, 1), core); } catch (e) { why = (e as Error).message; }
    eq(why, 'its workout is missing');
  });
  it('takes the place of the same workout with other weights, and of no other with that title', () => {
    const plan = (text: string, loads = {}) => planFor({ record: begun(text, { loads }), title: 'for time:' }, core);
    const [a, b] = ['for time:\n  - 50 Burpee', 'for time:\n  - 50 Thruster @ 95lb'];
    eq([sameWorkout(plan(b), plan(b, { Thruster: '65lb' }), core), sameWorkout(plan(a), plan(b), core)], [true, false]);
  });
  it('says in one line what the workout is, and whose version', () => {
    const about = (text: string) => planOf({ text, title: 'x', laid: layOut(text) }).about;
    eq(about(FRAN), 'for time: 21-15-9: Thrusters @ 95lb, Pull-Ups');
    eq(about(CINDY), 'AMRAP 20min: 5 Pull-Ups, 10 Push-Ups, 15 Air Squats');
    const long = about(`for time:\n${'  - 10 Übung\n'.repeat(30)}`);
    ok(Buffer.byteLength(long) <= 111 && long.endsWith('...'), long);
    const text = 'for time:\n  - 21 Thruster @ 95lb/65lb(women)';
    const plan = planFor({ record: begun(text, { division: 'women' }), title: 'x' }, core);
    eq([plan.division, plan.about, planFor({ record: begun(text), title: 'x' }, core).division], ['women', 'for time: 21 Thruster @ 95lb/65lb(women)', undefined]);
  });
  it('says which round a lap was in, and the time of one that ended with it', () => {
    const laps = (w: any) => w.walk.marks.map((_: any, i: number) => `${w.walk.roundWas(i)} ${w.walk.roundTook(i) / 1000}`).join(', ');
    eq(laps(watch(FRAN).start().done(50, 45, 40, 30, 25, 20)), '1 of 3 -0.001, 1 of 3 95, 2 of 3 -0.001, 2 of 3 70, 3 of 3 -0.001, 3 of 3 45');
    eq(laps(watch(CINDY).start().done(10, 10, 10, 10).stop()), '1 -0.001, 1 -0.001, 1 30, 2 -0.001, 2 -0.001');
    eq(laps(watch('- 100 Burpee').start().done(90)), ' -0.001');
  });
  it('fits a lap field in bytes, whole letters only', () => {
    const { cues } = planOf({ text: '', title: 'x', laid: layOut('- 10 Übung mit einem sehr langen Namen, der ä und ö und ü hat') });
    ok(Buffer.byteLength(cues[0].lap[1]) <= 47 && !cues[0].lap[1].includes('\ufffd'), cues[0].lap[1]);
  });
});

describe('watch: what it left with the server', () => {
  const said = (began: number) => watch(FRAN).start(true).done(50, 45, 40, 30, 25, 20).walk.said(watch(FRAN).plan.text, began);
  /** Runs `collectRuns`, where saving the session `watch-<began>` fails as `fails` has it, or gives back a row the account `had`. */
  async function collect(runs: any[], fails: Record<string, any> = {}, { shares = async () => false, share = async () => {}, mine = (_: any) => true }: { shares?: () => Promise<boolean>; share?: () => Promise<void>; mine?: (saved: any[]) => boolean } = {}) {
    const [saved, removed, shared]: any[][] = [[], [], []];
    const { unread, closed } = await collectRuns({
      list: async () => runs,
      remove: async (id: string) => { removed.push(id); },
      read: (run: string) => sessionFrom(run, core),
      save: async (session: any, how: any) => {
        if (fails[session.sessionId]?.had) return { id: session.sessionId, had: true };
        if (fails[session.sessionId]) throw Object.assign(new Error('no'), fails[session.sessionId]);
        saved.push([session.sessionId, session.at, session.over, how]);
        return { id: session.sessionId };
      },
      shares,
      mine: () => mine(saved),
      share: async (id: string) => { shared.push(id); await share(); },
    });
    return { saved, removed, unread, shared, closed: closed.map((c: any) => [c.began.getTime() / 1000, c.asked]) };
  }
  const row = (began: number, run = said(began)) => ({ id: `r${began}`, began: String(began), run });
  it('becomes a session, and is then gone from there', async () => {
    const { saved, removed, unread } = await collect([row(1767000000)]);
    eq([saved, removed, unread], [[['watch-1767000000', '2025-12-29T09:20:00.000Z', [], { again: true }]], ['r1767000000'], []]);
  });
  it('gives way to the one in the account, and to one that was deleted there', async () => {
    const { removed } = await collect([row(1), row(2)], { 'watch-1': { there: {} }, 'watch-2': { deleted: true } });
    eq(removed, ['r1', 'r2']);
  });
  it('is public where new sessions are, and stays as it is where the account had it', async () => {
    const fails = { 'watch-2': { had: true }, 'watch-3': { deleted: true }, 'watch-4': { there: {} }, 'watch-5': { status: 500 } };
    const { shared, closed, removed } = await collect([row(1), row(2), row(3), row(4), row(5)], fails, { shares: async () => true });
    eq([shared, closed, removed], [['watch-1'], [], ['r1', 'r2', 'r3', 'r4']]);
    eq((await collect([row(1)])).shared, []);
  });
  it('is saved and told of where it could not be made public', async () => {
    const no = async () => { throw new Error('no'); };
    const { saved, closed, removed } = await collect([row(1)], {}, { shares: async () => true, share: no });
    eq([saved.length, closed, removed], [1, [[1, true]], ['r1']]);
    // What new sessions start as isn't known then.
    const { shared, closed: untold } = await collect([row(1)], {}, { shares: no });
    eq([shared, untold], [[], [[1, false]]]);
  });
  it('stops where somebody else signed in meanwhile', async () => {
    const { saved, removed, shared } = await collect([row(1), row(2)], {}, { shares: async () => true, mine: (done) => !done.length });
    eq([saved.map((s) => s[0]), removed, shared], [['watch-1'], [], []]);
  });
  it('waits where it could not be saved, and the next one is still tried', async () => {
    const { saved, removed, unread } = await collect([row(1), row(2)], { 'watch-1': { status: 500 } });
    eq([saved.length, removed, unread], [1, ['r2'], []]);
  });
  it('is kept and told of where it cannot be read', async () => {
    const { saved, removed, unread } = await collect([row(1767000000, '9.abc.1767000000.d1.0.0.0.s0'), row(2)]);
    eq([saved.length, removed, unread.map((u: any) => [u.id, u.began.getTime(), u.why])],
      [1, ['r2'], [['r1767000000', 1767000000000, 'it comes from another version of the watch app']]]);
  });
});
