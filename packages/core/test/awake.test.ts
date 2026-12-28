/** The board's clock through a sleep, and the screen kept on: `apps/display/clock.js` and `awake.js`. */
import { describe, it, eq } from './lib.ts';
// @ts-ignore plain .js with no types
import { clock } from '../../../apps/display/clock.js';
// @ts-ignore
import { awake } from '../../../apps/display/awake.js';

describe('clock — time that passed while the phone slept', () => {
  const t = { steady: 5000, wall: 1_800_000_000_000 };
  const pass = (steady: number, wall = steady) => { t.steady += steady; t.wall += wall; };
  const now = clock({ steady: () => t.steady, wall: () => t.wall });
  const since = (fn: () => void) => { const a = now(); fn(); return now() - a; };
  it('awake, it is the steady clock', () => eq(since(() => pass(90_000)), 90_000));
  it('asleep, the wall clock says how long', () => eq(since(() => pass(500, 240_500)), 240_500));
  it('and it is counted once', () => eq(since(() => pass(1000)), 1000));
  it('many short sleeps come to the same', () => {
    eq(since(() => { for (let i = 0; i < 10; i++) { pass(100, 1100); now(); } }) >= 10_000 - 2000, true);
  });
  it('the wall clock put right, or set back, moves nothing', () => {
    eq(since(() => pass(1000, 1900)), 1000);
    eq(since(() => pass(1000, -3_600_000)), 1000);
  });
});

const made = (answer: 'yes' | 'no' | 'none' = 'yes') => {
  const page = new EventTarget() as any;
  page.visibilityState = 'visible';
  const s = { running: false, said: false, asked: 0, on: 0, last: undefined as any, answer, page };
  const lock = answer === 'none' ? undefined : {
    request: async () => {
      s.asked++;
      if (s.answer === 'no') throw new Error('NotAllowedError');
      s.on++;
      const got = new EventTarget() as any;
      let off = false;
      got.release = async () => { if (!off) { off = true; s.on--; got.dispatchEvent(new Event('release')); } };
      return (s.last = got);
    },
  };
  // `null`, as an absent one would be filled in from `navigator`.
  const update = awake({ wanted: () => s.running, refused: (is: boolean) => { s.said = is; }, lock: lock ?? null, page });
  const see = async (state: string) => { page.visibilityState = state; page.dispatchEvent(new Event('visibilitychange')); await wait(); };
  return { s, update: async () => { update(); await wait(); }, see };
};
const wait = () => new Promise((r) => setTimeout(r, 0));
const got: Record<string, unknown> = {};
{
  const { s, update, see } = made();
  await update(); got.before = [s.asked, s.on];
  s.running = true; await update(); await update(); got.running = [s.asked, s.on, s.said];
  await s.last.release(); await see('hidden'); got.hidden = [s.asked, s.on];
  await see('visible'); got.back = [s.asked, s.on, s.said];
  await s.last.release(); got.taken = [s.on, s.said];
  await update(); got.again = [s.on, s.said];
  s.running = false; await update(); got.paused = [s.on, s.said];
  s.running = true; const asking = update(); s.running = false; await asking; await wait(); got.quick = s.on;
}
{
  const { s, update } = made('no');
  s.running = true; await update(); got.refused = [s.said, s.on];
  s.answer = 'yes'; await update(); got.granted = [s.said, s.on];
  const none = made('none');
  none.s.running = true; await none.update(); const during = none.s.said;
  none.s.running = false; await none.update(); got.none = [during, none.s.said];
}

describe('awake — the screen while the clock runs', () => {
  it('is left alone before Start', () => eq(got.before, [0, 0]));
  it('is asked for once', () => eq(got.running, [1, 1, false]));
  it('is asked for again when the page comes back', () => eq([got.hidden, got.back], [[1, 0], [2, 1, false]]));
  it('says so when the browser takes it back, and asks at the next move', () => eq([got.taken, got.again], [[0, true], [1, false]]));
  it('is let go on a pause, even one that came while asking', () => eq([got.paused, got.quick], [[0, false], 0]));
  it('says when it is refused, until it is not', () => eq([got.refused, got.granted], [[true, 0], [false, 1]]));
  it('a browser without it says so only while the clock runs', () => eq(got.none, [true, false]));
});
