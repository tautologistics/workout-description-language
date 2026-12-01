/**
 * What a score line can name to rank by — spec §9.1, as one list.
 *
 * Until B1 this vocabulary lived only in the spec's prose and, partially, as the
 * keys of `result.ts`'s `READS` (which models *result shapes* and so has no entry
 * for `best`). `validate` needs the whole list to say out loud a primary the
 * language does not read, so it is written down once, here, and `READS` is
 * tested against it rather than keeping a second copy.
 *
 * The aggregate spellings (`min per round`, `max per round`, `sum of blocks`)
 * are not here: the grammar reads them as their own productions and tags the
 * resulting `Score` with `aggregate`, so they are recognised by shape, not by
 * text. A plain `score: blocks` is *not* `sum of blocks` and is reported.
 *
 * When a new score lands, add it here and it is read. `tonnage` (G1, DEC-036)
 * was the first added after B1.
 */

/** Single terms a primary may be made of. `rounds + reps` is the one compound. */
export const SCORE_TERMS: ReadonlySet<string> = new Set([
  'time', 'reps', 'rounds', 'load', 'max load', 'distance', 'calories',
  'complete', 'best', 'tonnage',
]);

/** Compound primaries — spelled with `+`, and read only as the whole. */
export const SCORE_COMPOUNDS: ReadonlySet<string> = new Set(['rounds + reps']);

/** Every spelling a primary may take. */
export const SCORE_PRIMARIES: ReadonlySet<string> = new Set([...SCORE_TERMS, ...SCORE_COMPOUNDS]);

const squash = (s: string) => s.trim().replace(/\s*\+\s*/g, ' + ').replace(/\s+/g, ' ');

/**
 * The parts of a primary the language does not read — empty when it all reads.
 *
 * A multi-term primary reports each unread term (`rounds + rep` → `rep`). If
 * every term is individually fine but the combination is not one the language
 * has (`reps + calories`), the whole primary is the unread thing.
 */
export function unreadScoreTerms(primary: string): string[] {
  const p = squash(primary);
  if (!p || SCORE_PRIMARIES.has(p)) return [];
  const terms = p.split(' + ');
  const bad = terms.filter((t) => !SCORE_TERMS.has(t));
  return bad.length ? bad : [p];
}
