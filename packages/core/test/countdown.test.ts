/** The countdown before a workout: the choice of its length, `apps/display/countdown.js`. */
import { describe, it, eq } from './lib.ts';
// @ts-ignore plain .js with no types
import { countdown, LENGTHS, nameOf } from '../../../apps/display/countdown.js';

const device = (kept?: string) => {
  const m = new Map(kept === undefined ? [] : [['wdl.countdown', kept]]);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m };
};
const opened = (kept?: string) => countdown(() => device(kept)).seconds;

describe('countdown — how long, as chosen on this device', () => {
  it('is ten seconds until somebody chooses', () => eq(opened(), 10));
  it('off is a choice, and not the same as none', () => eq(opened('0'), 0));
  it('what was chosen is there the next time', () => {
    const d = device();
    countdown(() => d).set(20);
    eq(countdown(() => d).seconds, 20);
  });
  it('a kept value that is no choice is the usual one', () => eq(['7', 'ten', '-5', 'null'].map(opened), [10, 10, 10, 10]));
  it('nothing but the choices can be set', () => {
    const c = countdown(() => device());
    c.set(7); c.set(NaN);
    eq(c.seconds, 10);
  });
  it('a browser that refuses storage still counts down, and keeps the choice while the page is open', () => {
    const c = countdown(() => { throw new Error('SecurityError'); });
    eq(c.seconds, 10);
    c.set(5);
    eq(c.seconds, 5);
  });
  it('names each length', () => eq(LENGTHS.map(nameOf), ['Off', '5 s', '10 s', '20 s', '30 s']));
});
