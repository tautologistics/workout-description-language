/**
 * The screen kept on while the clock runs.
 *
 * A browser may not have this, may refuse it on a low battery, and takes it back
 * whenever the page is out of sight. So it is asked for again each time there is a
 * reason to think the answer has changed, and where the answer is no the board
 * works as it always did and says that the screen may sleep.
 *
 *   wanted()     whether the clock is running
 *   refused(is)  the screen may sleep, or may not after all
 */
export function awake({ wanted, refused, lock = navigator.wakeLock, page = document }) {
  let held;
  let asking = false;
  const want = () => wanted() && page.visibilityState === 'visible';

  async function update() {
    if (!wanted()) refused(false);
    if (!want()) {
      const was = held;
      held = undefined;
      await was?.release().catch(() => {});
      return;
    }
    if (held || asking) return;
    if (!lock) { refused(true); return; }
    asking = true;
    try {
      const got = await lock.request('screen');
      // Taken back by the browser, and not by us: say so, and ask again at the next move.
      got.addEventListener('release', () => { if (held === got) { held = undefined; if (want()) refused(true); } });
      held = got;
      refused(false);
    } catch { refused(wanted()); }
    asking = false;
    if (!want()) update();   // paused, or put out of sight, while it was being asked for
  }
  page.addEventListener('visibilitychange', update);
  return update;
}
