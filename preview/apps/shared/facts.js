/**
 * The facts stored beside a workout: its format and its movements, as `describe()` in the
 * core works them out (`packages/core/src/describe.ts`). A page that lists workouts reads
 * them here, without the core.
 *
 * They carry a mark of the text they are of. Whatever changes a text without them, like a
 * page that was open since before they existed or the database's own admin page, leaves a
 * mark that no longer fits, and facts about another text count as none.
 */

/** A short mark of a text (FNV-1a and its length). Line ends, and newlines at the very end, make no difference. */
export function markOf(source) {
  const text = String(source ?? '').replace(/\r\n?/g, '\n').trimEnd();
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${(h >>> 0).toString(36)}-${text.length}`;
}

/**
 * What to store with a text. `describe` is the core's. A text it can't describe is stored
 * without facts: nothing about a list may stop somebody from saving.
 */
export function factsFor(source, describe) {
  try { return { ...describe(source), of: markOf(source) }; }
  catch (e) { console.warn('could not describe a workout —', e.message); return null; }
}

/** A row's facts, or `null` where it has none of this text. */
export function factsOf({ facts, source }) {
  return facts?.of === markOf(source) && Array.isArray(facts.moves) ? facts : null;
}

/** Whether two rows' facts say the same, whatever order the database gives the keys in. */
export const sameFacts = (a, b) => {
  const text = (f) => JSON.stringify(f ? [f.v, f.of, f.format, f.moves] : null);
  return text(a) === text(b);
};
