/**
 * Sends a workout to the watch from its page. That takes the core, which this page never
 * loads, so browse.js loads this file on the press, for whoever has a watch.
 */
import { provide, has } from '../../build/web/core/env.js';
import * as core from '../display/core.js';
import { toWatch } from '../display/to-watch.js';
import { recordOf } from '../display/watch.js';

const read = (path, as) => fetch(new URL(`../../${path}`, import.meta.url))
  .then((r) => (r.ok ? r[as]() : Promise.reject(new Error(`${r.status} ${r.statusText}`))));

async function grammar() {
  if (has('grammar')) return;
  const text = await read('spec/grammar.ohm', 'text');
  provide({ grammar: () => text });
}

/** A division may do another movement, `pull-up: Ring Row`, and what is one is read with these. So is what a
 *  `loads:` line gives to a goblet squat, which doesn't say that it is done with a kettlebell. */
async function movements() {
  if (has('canonicalMovements')) return;
  const [curated, all] = await Promise.all(['movements', 'movements.canonical'].map((name) => read(`registry/${name}.json`, 'json')));
  provide({ movements: () => curated.movements, canonicalMovements: () => all.movements });
}

/** The divisions to choose from, where there are any. */
export async function divisionsOf(source) {
  await grammar();
  return core.divisions(core.parse(source).workout);
}

/** `division` is `''` for the workout as it is written. Gives back what `toWatch` does. */
export async function send({ source, title }, division) {
  await grammar();
  if (division || core.loadsLines(core.parse(source).workout).length) await movements();
  return toWatch({ record: recordOf(source, division, core), title }, core);
}
