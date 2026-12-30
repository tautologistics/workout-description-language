/**
 * Which lines open a block without the colon that says so (spec §2, DEC-080).
 *
 * `AMRAP 12` on a whiteboard is a header, and phase 1 only knows a header by its `:`.
 * It stays that way: it hands a line and its neighbours over here, and the grammar
 * says which words can only be a header (`bareHeader`). A line this lets through reads
 * exactly as it would with its colon, in what it means and in where its block ends.
 *
 * It has to be sure, because a step read as a header takes the lines after it along.
 * So a line that could be work stays a step, as it was, and `validate` says how to
 * make it a header.
 */

import { readLines, type Line, type Place } from './lines.ts';
import { wdl } from './grammar/parser.ts';
import type { Block, Step } from './ast.ts';

const undashed = (text: string) => text.replace(/^-\s+/, '');
const DASHED = /^-(?:\s|$)/;
/** Lines about the workout. They are nobody's work. */
const ABOUT = /^(?:[#@]|(?:score|on cap|tiebreak|variants)\s*:)/i;
/** Kinds that need their lines indented, or a colon: see `opensBare`. */
const INDENTED = new Set(['build', 'work', 'cycleEntry']);
/** Kinds that are only a number of times, which is said of a movement as well. */
const COUNTS = new Set(['repeat', 'ladder', 'attempts']);

/**
 * `12-30-26` and `2026-12-30` are the day, and `8-12` is a rep range. A scheme that
 * goes up and then down comes back to where it began (`5-10-5`).
 */
function isScheme(tiers: number[], text: string): boolean {
  if (text.includes('..')) return true;
  if (tiers.length < 3) return false;
  if (tiers.length > 3) return true;
  const [a, b, c] = tiers;
  if (Math.max(a, c) >= 1900) return false;
  if ((b - a) * (c - b) < 0) return a === c;
  return !(a <= 12 && b <= 31 && c >= 20 && c < 40 && b - a !== c - b);
}

/** The header a line is without its colon, if its words can be nothing else. */
export function bareHeader(text: string): Block | undefined {
  const got = wdl().tryBareHeader(text);
  if (!got.ok || (got.value.type === 'ladder' && !isScheme(got.value.scheme ?? [], text))) return undefined;
  return got.value;
}

const isHeader = (text: string) => text.endsWith(':') || (!DASHED.test(text) && !!bareHeader(text));

/** A line as the step it would be, or undefined where it is something else. */
function stepOf(text: string): Step | undefined {
  if (ABOUT.test(text) || isHeader(text) || /^rest\b/i.test(text)) return undefined;
  const got = wdl().tryStep(undashed(text));
  return got.ok ? got.value : undefined;
}
const hasAmount = (step?: Step) => !!step && (step.quantity.kind !== 'open' || !!step.sets);

/** Plain words and nothing else: a name of your own for a part of the workout. */
function isLabel(text: string): boolean {
  const got = wdl().tryHeader(text);
  return got.ok && got.value.type === 'section' && got.value.name === text;
}

/**
 * Whether a line with no colon opens a block.
 *
 * With lines **indented under it**, it does where it can: a step takes no lines of its
 * own. A name nobody knows needs to have no dash and work under it too, or the note
 * under a `Thruster` would make a part of the workout out of the thruster.
 *
 * With its lines **straight under it**, three things more, because nothing but the
 * words says it is a header:
 *
 * - It has no `- `. A dash says step, and it is what `fmt` writes, so no workout that
 *   was ever formatted can come to read differently.
 * - It isn't `Build to a heavy single in 15min`, which says all there is to do, and
 *   would take the next part of the workout in. Nor `Work 20s` or `Min 1`, whose end
 *   flat text doesn't show: the `Rest 10s` after the work would be in it.
 * - It doesn't end a paragraph. In `Back Squat`, `5-5-5-5-5` and then a blank line,
 *   the scheme is said of the squat and not of what comes next.
 */
export function opensBare({ text, above, below }: Place): boolean {
  if (!below || ABOUT.test(below.text) || ABOUT.test(text)) return false;
  const said = undashed(text);
  const header = bareHeader(said);
  if (below.deeper) {
    const work = undashed(below.text);
    return !!header || (!DASHED.test(text) && isLabel(text) && (isHeader(work) || hasAmount(stepOf(work))));
  }
  if (!header || DASHED.test(text) || INDENTED.has(header.type)) return false;
  if (header.type === 'section' || !below.gap || !above || above.gap) return true;
  const before = stepOf(above.text);
  if (hasAmount(before)) return false;
  return !before || !COUNTS.has(header.type) || !!header.score || hasAmount(stepOf(below.text));
}

/** Phase 1 for a workout: the line tree, with the headers that have no colon in it. */
export const readTree = (source: string): Line[] => readLines(source, { opens: opensBare });
