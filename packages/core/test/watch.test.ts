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
import { monkeyc } from './monkeyc.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { formatResult, parseResult } from '../src/result.ts';
// @ts-ignore plain .js and .mjs with no types
import { levels } from '../../../apps/display/stats.js';
// @ts-ignore
import { timesOf } from '../../../apps/display/session.js';
// @ts-ignore
import { planOf, readRun, sessionOf } from '../../../apps/display/watch.js';
// @ts-ignore
import { keep } from '../../../apps/display/keep.js';
// @ts-ignore
import { USUAL, plansFrom } from '../../../scripts/watch-plans.mjs';

const root = new URL('../../../', import.meta.url);
const { Walk } = monkeyc(new URL('watch/garmin/source/Walk.mc', root), ['Walk']);

const layOut = (text: string) => run(compile(parse(text).workout));
const BY = ['start', 'press', 'clock', 'cut', 'go'];

/** The watch with a workout on it, and a clock that goes when told to. */
function watch(text: string) {
  const laid = layOut(text);
  // As text and back, the way it gets there.
  const plan = JSON.parse(JSON.stringify(planOf({ text, title: 'x', laid })));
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

  it('makes the marks that the board\'s own rules make, on every workout here', () => {
    const files: URL[] = [];
    const look = (dir: URL) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) look(new URL(`${e.name}/`, dir));
        else if (e.name.endsWith('.wdl')) files.push(new URL(e.name, dir));
      }
    };
    look(new URL('examples/workouts/', root));
    look(new URL('examples/corpus/', root));
    // The same presses every time, and not the same on every workout.
    let seed = 7;
    const chance = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    let walked = 0;
    for (const file of files) {
      const w = watch(readFileSync(file, 'utf8'));
      if (!w.laid.cues.length) continue;
      w.start(chance() < 0.5);
      for (let i = 0; i < 60 && !w.walk.ended; i++) {
        w.wait(chance() < 0.2 ? chance() : chance() * 60);
        const what = chance();
        if (what < 0.8) w.press();
        else if (what < 0.92) { w.back(); if (chance() < 0.5) w.wait(chance() * 4).press(); }
        else if (what < 0.96) w.pause().wait(9).resume();
        else w.leave();
      }
      if (!w.walk.ended) w.stop();
      const theirs = w.walk.marks.map((m: any) => [m.cue, m.lap, m.at / 1000, BY[m.by], m.starts === -1 ? undefined : m.starts === -2 ? 'press' : m.starts / 1000]);
      eq(theirs, w.session().marks.map((m: any) => [m.cue, m.lap, m.at, m.by, m.starts]), file.pathname);
      walked++;
    }
    ok(walked > 200, `only ${walked}`);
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

describe('watch: a session from it on the board', () => {
  it('does not push out one that only the board has', () => {
    const held: Record<string, string> = {};
    const g = globalThis as any;
    const was = g.localStorage;
    g.localStorage = { getItem: (k: string) => held[k] ?? null, setItem: (k: string, v: string) => { held[k] = v; }, removeItem: (k: string) => { delete held[k]; } };
    try {
      for (const id of ['mine', 'watch-1', 'watch-2']) keep.save({ id, source: 'x', savedAt: Date.now() });
      eq([keep.latest({ id: 'mine' }).source, keep.current().id], ['x', 'watch-2']);
      keep.save({ id: 'mine too', source: 'y', savedAt: Date.now() });
      eq(keep.latest({ id: 'mine' }).source, undefined);
      eq(keep.latest({ id: 'watch-2' }).source, 'x');
    } finally { if (was === undefined) delete g.localStorage; else g.localStorage = was; }
  });
});
