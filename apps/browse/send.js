/**
 * Sends a workout to the watch from its page. That takes the core, which this page never
 * loads, so browse.js loads this file on the press, for whoever has a watch.
 */
import { provide, has } from '../../build/web/core/env.js';
import * as core from '../display/core.js';
import { toWatch } from '../display/to-watch.js';
import { recordOf } from '../display/watch.js';

async function grammar() {
  if (has('grammar')) return;
  const text = await fetch(new URL('../../spec/grammar.ohm', import.meta.url))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status} ${r.statusText}`))));
  provide({ grammar: () => text });
}

/** The divisions to choose from, where there are any. */
export async function divisionsOf(source) {
  await grammar();
  return core.divisions(core.parse(source).workout);
}

/** `division` is `''` for the workout as it is written. */
export async function send({ source, title }, division) {
  await grammar();
  await toWatch({ record: recordOf(source, division, core), title }, core);
}
