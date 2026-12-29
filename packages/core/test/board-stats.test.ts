/**
 * What the board's bar shows (`apps/display/stats.js`), over real workouts: a
 * session is a list of moves on a pretend clock, and the slots are read back.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
// @ts-ignore a plain browser module with no types
import { fmt, levels, onPass, roundClock, slots } from '../../../apps/display/stats.js';

/**
 * The part of `board.js` that moves the cursor, small enough to read: `next` and
 * `back` step, `wait` lets the clock run, and a section comes round at its end.
 */
function board(src: string) {
  const laid = run(compile(parse(src).workout));
  const lv = levels(laid.cues, laid.cycles);
  const clock = roundClock();
  const s = { at: 0, lap: 0, total: 0, arrived: 0, finished: false, sectionAt: 0 };
  const cycle = () => laid.cycles.find((c) => s.at >= c.from && s.at < c.to!);
  const rounds = () => onPass(lv[s.at], s.lap);
  const go = (to: number) => {
    const from = cycle();
    s.at = to;
    if (cycle() !== from) s.sectionAt = s.total;
    clock.enter(rounds(), s.total);
    s.arrived = s.total;
  };
  go(0);
  const api = {
    wait(seconds: number) { s.total += seconds; return api; },
    next(times = 1) {
      for (let i = 0; i < times; i++) {
        const c = cycle();
        if (c && s.at + 1 >= c.to!) { s.lap++; go(c.from); }
        else if (s.at + 1 >= laid.cues.length) s.finished = true;
        else go(s.at + 1);
      }
      return api;
    },
    back() { go(s.at - 1); return api; },
    read(over: object = {}): Record<string, any> {
      const c = cycle();
      const timed = !laid.cycles.length && laid.cues.every((q) => q.seconds !== undefined);
      const list = slots({
        cue: laid.cues[s.at], finished: s.finished, timeUp: false, rounds: rounds(),
        anyRounds: lv.some((l: any[]) => l.length), at: s.at, cues: laid.cues.length,
        step: s.total - s.arrived, total: s.total,
        inRound: (l: any) => clock.round(l, s.total), inBlock: (l: any) => clock.block(l, s.total),
        section: c?.window === undefined ? undefined : c.window - (s.total - s.sectionAt),
        cap: laid.cap === undefined ? undefined : laid.cap - s.total,
        rest: timed ? laid.cues.slice(s.at).reduce((n, q) => n + q.seconds!, 0) - (s.total - s.arrived) : undefined,
        ...over,
      });
      return Object.fromEntries(list.map((x: any) => [x.id, x]));
    },
    /** Every slot as `Label value/of (note)`, in order. */
    line(over: object = {}) {
      return Object.values(api.read(over)).map((x) =>
        `${x.label} ${x.value}${x.of ? `/${x.of}` : ''}${x.note ? ` (${x.note})` : ''}`).join(' · ');
    },
  };
  return api;
}

describe('board stats — what each kind of workout shows', () => {
  it('rounds for time: the round, the time in it, and the total so far', () => {
    const b = board('3 rounds for time:\n  - 400m Run\n  - 21 Kettlebell Swing');
    eq(b.line(), 'Round 1/3 · This round 0:00 · Total time 0:00');
    eq(b.wait(90).next().wait(30).line(), 'Round 1/3 · This round 2:00 · Total time 2:00');
    eq(b.next().wait(9).line(), 'Round 2/3 · This round 0:09 · Total time 2:09');
  });
  it('a cap goes beside the total and does not replace it', () => {
    eq(board('5 rounds for time, cap 20min:\n  - 400m Run').wait(59).line(),
      'Round 1/5 · This round 0:59 · Total time 0:59 (19:01 to the cap)');
  });
  it('a list with no rounds counts its steps and times the one you are on', () => {
    eq(board('for time:\n  - 50 Burpee\n  - 1mi Run\n  - 50 Burpee').wait(60).next().wait(5).line(),
      'This step 0:05 · Step 2/3 · Total time 1:05');
  });
  it('a rep scheme is a round for each tier', () => {
    eq(board('for time:\n  21-15-9:\n    - Thruster\n    - Pull-Up').next(2).line(),
      'Round 2/3 · This round 0:00 · Total time 0:00');
  });
  it('an AMRAP counts rounds from the first, with no total, and shows what is left', () => {
    const b = board('AMRAP 20min:\n  - 5 Pull-Up\n  - 10 Push-Up');
    eq(b.wait(30).line(), 'Round 1 · This round 0:30 · Time left 19:30 (0:30 total)');
    eq(b.next(2).wait(10).line(), 'Round 2 · This round 0:10 · Time left 19:20 (0:40 total)');
  });
  it('an AMRAP with no clock of its own runs to the cap', () => {
    const b = board('for time, cap 25min:\n  - 800m Run\n  AMRAP:\n    - 5 Pull-Up');
    eq(b.wait(300).line(), 'This step 5:00 · Total time 5:00 (20:00 to the cap)');
    eq(b.next().line(), 'Round 1 · This round 0:00 · Time left 20:00 (5:00 total)');
  });
  it('a buy-in has no round to be in, and rounds start their own clock after it', () => {
    const b = board('for time:\n  - 1000m Row\n  - 30 Burpee\n  7 rounds:\n    - 12 Wall Ball\n    - 9 Ring Row');
    eq(b.wait(100).next().wait(9).line(), 'This step 0:09 · Total time 1:49');
    eq(b.next(12).wait(9).line(), 'Round 6/7 · This round 0:09 · Total time 1:58');
  });
  it('an EMOM counts down the interval on the block\'s schedule', () => {
    const b = board('EMOM 10min:\n  - 3 Power Clean');
    eq(b.wait(20).line(), 'Round 1/10 · Round time left 0:40 (every 1:00) · Time left 9:40 (0:20 total)');
    // Done early: the next round is up, and it has not started yet.
    eq(b.next().line(), 'Round 2/10 · Round starts in 0:40 (every 1:00) · Time left 9:40 (0:20 total)');
    eq(b.wait(70).line(), 'Round 2/10 · Round time left 0:30 (every 1:00) · Time left 8:30 (1:30 total)');
    eq(b.wait(35).read().lap, { id: 'lap', label: 'Over', value: '+0:05', room: '00:00', note: 'every 1:00', tone: 'over' });
  });
  it('an EMOM of different minutes is one round for each minute', () => {
    const b = board('EMOM 12min:\n  min 1: 3 Muscle-Up\n  min 2: 6 Ring Dip\n  min 3: rest').next(3);
    eq(b.read().round.value, '4');
    eq(b.read().round.of, '12');
  });
  it('a cadence until failure counts its rounds as they come', () => {
    eq(board('every 1min until failure:\n  - 5 Deadlift').wait(50).next().wait(20).line(),
      'Round 2 · Round time left 0:50 (every 1:00) · Total time 1:10');
  });
  it('a timed step counts down beside the round, and fully timed work has an end', () => {
    const b = board('8 rounds:\n  work 20s: Air Squat\n  rest 10s');
    eq(b.wait(5).line(), 'Step left 0:15 · Round 1/8 · This round 0:05 · Time left 3:45 (0:05 total)');
    eq(b.wait(15).next().wait(4).line(), 'Rest left 0:06 · Round 1/8 · This round 0:24 · Time left 3:26 (0:24 total)');
  });
  it('a timed step inside an AMRAP keeps the AMRAP\'s clock in its place', () => {
    eq(board('AMRAP 10min:\n  - 3min Row\n  - 10 Burpee').wait(60).line(),
      'Step left 2:00 · Round 1 · This round 1:00 · Time left 9:00 (1:00 total)');
  });
  it('sets are called sets, and a rest belongs to the one before it', () => {
    eq(board('5 sets:\n  - 5 Back Squat\n  rest 3min').wait(30).next().wait(60).line(),
      'Rest left 2:00 · Set 1/5 · This set 1:30 · Total time 1:30');
    eq(board('5x5 Back Squat').next(2).line(), 'Set 3/5 · This set 0:00 · Total time 0:00');
  });
  it('rounds inside rounds show both, and time the inner one', () => {
    const b = board('3 rounds:\n  - 400m Run\n  5 rounds:\n    - 5 Pull-Up\n    - 10 Push-Up');
    eq(b.wait(100).line(), 'Round 1/3 · This round 1:40 · Total time 1:40');
    eq(b.next().wait(40).next(2).wait(5).line(),
      'Round 1/3 · Inner round 2/5 · This round 0:05 (2:25 in round 1) · Total time 2:25');
  });
  it('an AMRAP inside rounds starts counting again in each', () => {
    const b = board('3 rounds:\n  AMRAP 3min:\n    - 5 Pull-Up\n  rest 1min').next(2);
    eq(b.line(), 'Round 1/3 · Inner round 3 · This round 0:00 (0:00 in round 1) · Time left 3:00 (0:00 total)');
  });
  it('rounds inside an AMRAP start again on each pass', () => {
    const b = board('AMRAP 20min:\n  - 400m Run\n  2 rounds:\n    - 5 Pull-Up').next().wait(30).next(3);
    eq(b.line(), 'Round 2 · Inner round 1/2 · This round 0:00 (0:00 in round 2) · Time left 19:30 (0:30 total)');
  });
  it('says the total when it is over, and an AMRAP\'s rounds', () => {
    eq(board('3 rounds:\n  - 10 Push-Up').wait(75).next(3).line(), 'Total time 1:15');
    eq(board('AMRAP 5min:\n  - 10 Push-Up').wait(300).line({ finished: true, passes: 7 }), 'Rounds done 7 · Total time 5:00');
  });
  it('stops on the round the cap caught you in', () => {
    const read = board('5 rounds for time, cap 1min:\n  - 400m Run').wait(60).line({ timeUp: true });
    eq(read, 'Round 1/5 · This round 1:00 · Total time 1:00 (cap reached)');
  });
});

describe('board stats — a timed movement that waits to be started', () => {
  const src = 'for time:\n  - 20 Burpee\n  - 1min Dead Hang\n  - 10 Push-Up';
  it('shows the whole of its time, standing still, while the workout goes on', () => {
    const b = board(src).wait(50).next().wait(14);
    eq(b.line({ holding: true }), 'Timer ready 1:00 · Step 2/3 · Total time 1:04');
    eq(b.line(), 'Step left 0:46 · Step 2/3 · Total time 1:04', 'and once it runs, what is left');
  });
});

describe('board stats — the countdown before the start', () => {
  const at = (src: string, lead: number) => board(src).line({ lead });
  it('stands where the step\'s own clock does, with every other clock at zero', () => {
    eq(at('3 rounds for time:\n  - 400m Run', 10), 'Starts in 10 · Round 1/3 · This round 0:00 · Total time 0:00');
    eq(at('for time:\n  - 50 Burpee\n  - 1mi Run', 3), 'Starts in 3 · Step 1/2 · Total time 0:00');
    eq(at('6 rounds:\n  - 3min Row\n  rest 90s', 8), 'Starts in 8 · Round 1/6 · This round 0:00 · Time left 25:30 (0:00 total)');
    eq(at('EMOM 10min:\n  - 3 Power Clean', 8), 'Starts in 8 · Round 1/10 · Round time left 1:00 (every 1:00) · Time left 10:00 (0:00 total)');
  });
  it('says the second it is in, so ten opens on 10 and the last one is 1', () => {
    eq([10, 9.95, 9, 0.4, 0, -0.1].map((n) => board('3 rounds:\n  - 5 Burpee').read({ lead: n }).step.value), ['10', '10', '9', '1', '0', '0']);
  });
});

describe('board stats — the time in a round', () => {
  it('a tap too many, taken back, costs only the seconds it took', () => {
    const b = board('3 rounds:\n  - 10 Push-Up').wait(40).next().wait(2).back().wait(18);
    eq(b.read().lap.value, '0:58');
    eq(b.next().wait(5).read().lap.value, '0:07');
  });
  it('Back over the line and forward again does not restart the round', () => {
    const b = board('3 rounds:\n  - 10 Push-Up').wait(60).next().wait(45).back().wait(1).next();
    eq(b.read().lap.value, '0:45');
  });
  it('two blocks alike, one after the other, are not one', () => {
    const b = board('2 rounds:\n  - 10 Push-Up\n2 rounds:\n  - 10 Push-Up').wait(10).next(2).wait(3);
    eq(b.line(), 'Round 1/2 · This round 0:03 · Total time 0:13');
  });
  it('choosing a division keeps every round\'s name', () => {
    const cut = (src: string) => { const r = run(compile(parse(src).workout)); return levels(r.cues, r.cycles); };
    const src = '3 rounds:\n  - 10 Push-Up\n  21-15-9:\n    - Thruster';
    const keys = (l: any[][]) => l.map((x) => x.map((y) => y.key).join());
    eq(keys(cut(src)), keys(cut(src)));
    ok(new Set(keys(cut(src))).size === 12);
  });
});

describe('board stats — reading a clock', () => {
  it('goes to hours past sixty minutes', () => {
    eq([0, 59.9, 60, 3599, 3600, 4354].map(fmt), ['0:00', '0:59', '1:00', '59:59', '1:00:00', '1:12:34']);
  });
});
