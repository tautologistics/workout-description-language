/**
 * The workout on the board: a row for every line, and one more under an exercise for the
 * rest that is said on its line, since resting is another thing to do (Chris, 2027-01-02).
 *
 * The text stays as it was written. `5x10 Back Squat, rest 1min` is one line there, and
 * here two rows, so that the marker can be on the rest. Pure, like `stats.js`.
 */

/** The row a cue is on, by what `rowsOf` calls it. */
export const rowOf = ({ line, under }) => (under === undefined ? String(line) : `${under}+`);

/** `, rest 1min` or `, 1 min rest` on a step, which ends with the next comma or a comment. */
const REST = /,\s*(?:rest\b[^,/"()]*?|[^,/"()]*?\srest)(?=\s*(?:,|\/\/|$))/i;
const indentOf = (text) => text.length - text.trimStart().length;

/**
 * `{ id, line, text, rest }` for each row, in order. `line` is the one in the text, from 1,
 * and a rest has none of its own.
 */
export function rowsOf(lines, cues) {
  /** The rest under each line that has one there, and whether it is that line's own. */
  const rests = new Map();
  for (const c of cues) if (c.under !== undefined && !rests.has(c.under)) rests.set(c.under, { id: rowOf(c), label: c.label, own: c.line === c.under });
  const rows = [];
  let waiting = [];
  const put = (upTo) => {
    while (waiting.length && upTo <= waiting[waiting.length - 1].in) rows.push(waiting.pop().row);
  };
  lines.forEach((text, i) => {
    // What is written under an exercise is about it, and comes before the rest.
    if (text.trim()) put(indentOf(text));
    const rest = rests.get(i + 1);
    rows.push({ id: String(i + 1), line: i + 1, text: rest?.own ? text.replace(REST, '') : text });
    if (!rest) return;
    const at = indentOf(text);
    waiting.push({ in: at, row: { id: rest.id, rest: true, text: `${' '.repeat(at + (rest.own ? 2 : 0))}${rest.label}` } });
  });
  put(-1);
  return rows;
}
