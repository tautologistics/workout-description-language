/**
 * A workout, on its way to the watches of whoever is signed in. The board sends it with its
 * weights, and the workout's page in browse as it is written.
 */
import { keepOnWatch, sendToWatch } from '../shared/pocketbase.js';
import { planFor, sameWorkout } from './watch.js';

/** What a watch can keep in one piece, and what the server takes. */
const WATCH_HOLDS = 32000;

/**
 * `record` and `core` as in `planFor`. Throws, in words, where it could not be sent. Gives
 * back what makes it stay there for good, or nothing where it does already.
 */
export async function toWatch({ record, title }, core) {
  const plan = planFor({ record, title }, core);
  if (JSON.stringify(plan).length > WATCH_HOLDS) throw new Error('it is too long for a watch to keep');
  const { id, keep } = await sendToWatch({ title, plan }, (other) => sameWorkout(plan, other, core));
  return keep ? undefined : () => keepOnWatch(id, true);
}
