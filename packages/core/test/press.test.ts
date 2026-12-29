/**
 * When a finger on the glass is a press (`apps/display/press.js`).
 *
 * The touches here come as Android sends them: the page hears where a finger went
 * down and came up, and `pointercancel` when the browser takes it to scroll with.
 */
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore plain .js with no types
import { fingers, MOVED, REACH, RESTING, tapped } from '../../../apps/display/press.js';

/** A page with a list in it, and fingers to put on it. */
const glass = (what: object | null = { most: RESTING }) => {
  const page = new EventTarget();
  const got = { presses: 0, scrolls: 0, clicks: 0 };
  let top = 0;
  fingers(page, { on: () => what ?? undefined, scroll: () => top, press: () => { got.presses++; }, scrolled: () => { got.scrolls++; } });
  const send = (to: EventTarget, type: string, at: number, changed: object) => {
    const e = new Event(type, { cancelable: true });
    Object.defineProperties(e, { timeStamp: { value: at }, changedTouches: { value: [changed] } });
    to.dispatchEvent(e);
    return e.defaultPrevented;
  };
  let id = 0;
  const finger = (x: number, y: number, at = 0) => {
    const target = new EventTarget();   // its events don't reach the page: it may be gone from it
    const identifier = id++;
    send(page, 'touchstart', at, { identifier, target, clientX: x, clientY: y });
    return {
      up: (ux = x, uy = y, then = at + 80) => { if (!send(target, 'touchend', then, { identifier, target, clientX: ux, clientY: uy })) got.clicks++; },
      cancel: () => send(target, 'touchcancel', at + 80, { identifier, target, clientX: x, clientY: y }),
    };
  };
  return { got, finger, taken: () => page.dispatchEvent(new Event('pointercancel')), scroll: (by: number) => { top += by; } };
};

describe('a rough press during a workout counts', () => {
  it('when the finger slid, up to a swipe', () => {
    for (const slid of [0, 13, 30, 60, REACH]) {
      const g = glass();
      g.finger(200, 300).up(200, 300 + slid);
      eq(g.got.presses, 1, `${slid}px`);
    }
  });

  it('when the browser took the touch for a scroll and nothing scrolled', () => {
    const g = glass();
    const f = g.finger(200, 300);
    g.taken();
    f.up(215, 340);
    eq(g.got.presses, 1);
  });

  it('when the list only gave a little under it', () => {
    const g = glass();
    const f = g.finger(200, 300);
    g.taken();
    g.scroll(MOVED - 2);
    f.up(204, 328);
    eq(g.got.presses, 1);
  });

  it('when the list moved by itself, to the step that the tap before it brought up', () => {
    const g = glass();
    const f = g.finger(200, 300);
    g.scroll(120);
    f.up(204, 310);
    eq(g.got.presses, 1);
  });

  it('when it was slow, and on a button however slow', () => {
    const g = glass();
    g.finger(200, 300).up(200, 300, RESTING - 100);
    eq(g.got.presses, 1);
    const b = glass({});
    b.finger(200, 300).up(200, 300, 9000);
    eq(b.got.presses, 1);
  });

  it('when a palm is already on the glass, and the palm is not another one', () => {
    const g = glass();
    const palm = g.finger(20, 700);
    g.finger(200, 300, 500).up(206, 310);
    palm.up(24, 702, 900);
    eq(g.got.presses, 1);
  });
});

describe('what is not a press, or not a second one', () => {
  it('a scroll of the list, which is told apart so that stopping it is no press either', () => {
    const g = glass();
    const f = g.finger(200, 300);
    g.taken();
    g.scroll(-45);
    f.up(200, 360);
    eq([g.got.presses, g.got.scrolls], [0, 1]);
  });

  it('a swipe across the screen', () => {
    const g = glass();
    g.finger(200, 300).up(200, 300 + REACH + 1);
    eq(g.got.presses, 0);
  });

  it('two fingers that land together are one', () => {
    const g = glass();
    const [a, b] = [g.finger(180, 300), g.finger(230, 310)];
    a.up(); b.up();
    eq(g.got.presses, 1);
  });

  it('a finger resting on the steps', () => {
    const g = glass();
    g.finger(200, 300).up(200, 300, RESTING + 1);
    eq(g.got.presses, 0);
  });

  it('a touch that the phone took back, for its own gesture or a call', () => {
    const g = glass();
    g.finger(200, 300).cancel();
    eq(g.got.presses, 0);
  });

  it('no click follows a touch that was judged, and one on anything else is left to the browser', () => {
    const g = glass();
    g.finger(200, 300).up();
    g.finger(200, 300).up(200, 600);
    eq(g.got.clicks, 0);
    const other = glass(null);
    other.finger(200, 300).up();
    eq([other.got.presses, other.got.clicks], [0, 1]);
  });

  it('a quick pair is two', () => {
    const g = glass();
    g.finger(200, 300).up();
    g.finger(210, 305, 160).up();
    eq(g.got.presses, 2);
  });

  it('is the same rule for a mouse, which has neither time nor list', () => {
    ok(tapped({ travel: 20 }));
    ok(!tapped({ travel: REACH + 1 }));
  });
});
