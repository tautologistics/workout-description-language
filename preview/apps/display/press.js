/**
 * When a finger on the glass is a press.
 *
 * A browser has its own answer, `click`, and it is an answer for reading a page: no
 * click comes from a finger that slid some 15px, stayed half a second, or landed
 * while a palm was on the screen. Someone out of breath does all three. So during a
 * workout the board goes by the touch itself, from where it went down to where it
 * came up, and is only strict where strictness has a reason: the list was scrolled,
 * or the finger crossed the screen.
 *
 * A wrong press costs one tap on Back and a lost one costs the time of the movement,
 * so what is in doubt counts.
 */

/** px. Further than this, some 15 mm, is a swipe. A hurried thumb slides less. */
export const REACH = 90;

/** px. A list that went further than this under the finger was being scrolled. */
export const MOVED = 16;

/** ms. A finger resting on the steps for longer is holding the phone. */
export const RESTING = 2000;

/**
 *   travel     px from where the finger went down to where it came up
 *   scrolled   px that the list went with it
 *   held, most how long it was down, and how long it may be, in ms
 */
export const tapped = ({ travel, scrolled = 0, held = 0, most = Infinity }) =>
  travel <= REACH && Math.abs(scrolled) <= MOVED && held <= most;

/**
 * Tell presses from everything else fingers do on `root`.
 *
 *   on(target)       what a finger that lands there is on, or nothing, and then the
 *                    touch is the browser's to deal with. `most` in it is `held`'s limit
 *   scroll()         how far the list is scrolled
 *   press(what)      it was a press
 *   scrolled(what)   it was not: the list went with the finger
 */
export function fingers(root, { on, scroll, press, scrolled = () => {} }) {
  const down = new Map();

  const up = (e) => {
    for (const t of e.changedTouches) {
      const from = down.get(t.identifier);
      if (!from) continue;
      down.delete(t.identifier);
      // What it was is settled here, so no click is to follow and count it again.
      if (e.cancelable) e.preventDefault();
      if (e.type === 'touchcancel' || from.spent) continue;
      const by = from.taken === undefined ? 0 : scroll() - from.taken;
      const travel = Math.hypot(t.clientX - from.x, t.clientY - from.y);
      if (tapped({ travel, scrolled: by, held: e.timeStamp - from.at, most: from.what.most })) {
        // The other fingers, or the palm, that were down with it are the same press.
        for (const other of down.values()) other.spent = true;
        press(from.what);
      } else if (Math.abs(by) > MOVED) scrolled(from.what);
    }
  };

  root.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      const what = on(t.target);
      if (!what) continue;
      down.set(t.identifier, { what, x: t.clientX, y: t.clientY, at: e.timeStamp });
      // On what was touched and not on `root`: if the board redraws and it is gone
      // from the page, its events no longer reach the page.
      for (const kind of ['touchend', 'touchcancel']) t.target.addEventListener(kind, up, { passive: false });
    }
  }, { passive: true });

  // The browser took the touch to scroll with. The touch goes on, so it is still seen
  // where it comes up, and whether there was anything to scroll.
  root.addEventListener('pointercancel', () => {
    for (const from of down.values()) from.taken ??= scroll();
  });
}
