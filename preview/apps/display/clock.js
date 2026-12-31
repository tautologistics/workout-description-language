/**
 * Milliseconds that go on counting while the phone sleeps.
 *
 * `performance.now()` is the right clock for a workout, because nobody can set it.
 * But on everything except Windows it stands still while the device is asleep, so a
 * phone that slept for four minutes of a round came back four minutes short. The
 * clock on the wall knows. What it has moved on by itself is taken as time slept.
 *
 * A second or two of difference is the wall clock being corrected, not sleep, and
 * so is any move backwards: those are left alone.
 */
const SLEPT = 2000;

export function clock({ steady = () => performance.now(), wall = () => Date.now() } = {}) {
  let ahead = wall() - steady();   // how far apart the two are, while nothing sleeps
  let slept = 0;
  return () => {
    const gap = wall() - steady() - ahead;
    if (gap > SLEPT) { slept += gap; ahead += gap; }
    return steady() + slept;
  };
}
