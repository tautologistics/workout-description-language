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

import { readLines,                       } from './lines.js';
import { wdl } from './grammar/parser.js';
                                                  

const undashed = (text        ) => text.replace(/^-\s+/, '');
const DASHED = /^-(?:\s|$)/;
/** `rest 2min between sets`, `rests: 2min`: said of every set around it. The grammar's `restsLine` reads it. */
export const saysRests = (text        )          => /^(?:-\s+)?rests\s*:/i.test(text)
  // Not `- 3x10 Dip, rest 60s between sets`, which is work, and says it of its own.
  || (/\brest\b/i.test(text) && /\bbetween\b/i.test(text) && wdl().tryRests(undashed(text)).ok);
/** Said of the work around it, so it may come first in a block: `AMRAP 12`, `loads: KB 50lb`, `10 KB Swing`. */
const isShared = (text        ) => /^(?:-\s+)?loads\s*:/i.test(text) || saysRests(text);
/** Lines about the workout. They are nobody's work. */
const isAbout = (text        ) => /^(?:[#@]|(?:score|on cap|tiebreak|variants|loads)\s*:)/i.test(text) || saysRests(text);
/** Kinds that need their lines indented, or a colon: see `opensBare`. */
const INDENTED = new Set(['build', 'work', 'cycleEntry']);
/** Kinds that are only a number of times, which is said of a movement as well. */
const COUNTS = new Set(['repeat', 'ladder', 'attempts']);

/**
 * `12-30-26` and `2026-12-30` are the day, and `8-12` is a rep range. A scheme that
 * goes up and then down comes back to where it began (`5-10-5`).
 */
function isScheme(tiers          , text        )          {
  if (text.includes('..')) return true;
  if (tiers.length < 3) return false;
  if (tiers.length > 3) return true;
  const [a, b, c] = tiers;
  if (Math.max(a, c) >= 1900) return false;
  if ((b - a) * (c - b) < 0) return a === c;
  return !(a <= 12 && b <= 31 && c >= 20 && c < 40 && b - a !== c - b);
}

/** The header a line is without its colon, if its words can be nothing else. */
export function bareHeader(text        )                    {
  const got = wdl().tryBareHeader(text);
  if (!got.ok || (got.value.type === 'ladder' && !isScheme(got.value.scheme ?? [], text))) return undefined;
  return got.value;
}

/** The word itself, and not the start of a name: `Rest-Pause Squat` is a movement. */
const REST = /^rest(?!\w|-[a-z])/i;

/**
 * A line as the rest it is, without its dash, or undefined where it is something else.
 *
 * A dash says step, and nobody does a movement called "rest": in a list where every line
 * has one, the rest has one too. So `- rest 3min` is `rest 3min`, and `- 3min rest` is
 * as well. *Until 0.10 both were a movement by that name, and the board held its clock for
 * a press, as it does for a plank.*
 */
export function restOf(text        )                     {
  const said = undashed(text);
  if (REST.test(said)) return said;
  return /\srest\b/i.test(said) && readRest(said) ? said : undefined;
}

/** What may be said behind a rest that a rest has no use for: `(walk)`, `@ easy`, `x 3`, `each`. */
const AFTER = String.raw`(?:[(@]|x\s*\d|(?:each|per)\b)`;
const TAIL = new RegExp(String.raw`,|\s(?=${AFTER})`, 'i');
const NO_MOVEMENT = new RegExp(`^${AFTER}`, 'i');

/**
 * A rest, and the words behind it that nothing reads. `rest 3min (walk)` is three minutes:
 * without this it was active recovery by a movement called `(walk)`, which no clock ends.
 * `rest 200m (easy jog)` is that recovery, and stays it.
 */
export function readRest(said        , line                                       )                                            {
  const whole = wdl().tryRest(said, line);
  const active = whole.ok ? whole.value.active : undefined;
  if (whole.ok && !(active?.quantity.kind === 'duration' && NO_MOVEMENT.test(active.movement))) return { rest: whole.value };
  const at = said.search(TAIL);
  const head = at > 0 ? wdl().tryRest(said.slice(0, at), line) : undefined;
  if (!head?.ok || !(head.value.duration || head.value.dynamic || head.value.active)) return whole.ok ? { rest: whole.value } : undefined;
  const tail = said.slice(at).replace(/^[,\s]+/, '');
  // Which rest it is can still be said behind the words: `rest 3min (walk) after last`.
  const which = tail.replace(/\safter\s+last$/i, '').trimEnd();
  return { rest: which === tail ? head.value : { ...head.value, afterLast: true }, tail: which };
}
const isHeader = (text        ) => text.endsWith(':') || (!DASHED.test(text) && !!bareHeader(text));

/** A line as the step it would be, or undefined where it is something else. */
function stepOf(text        )                   {
  if (isAbout(text) || isHeader(text) || restOf(text) !== undefined) return undefined;
  const got = wdl().tryStep(undashed(text));
  return got.ok ? got.value : undefined;
}
const hasAmount = (step       ) => !!step && (step.quantity.kind !== 'open' || !!step.sets);

/** Plain words and nothing else: a name of your own for a part of the workout. */
function isLabel(text        )          {
  // Words of the language's own, that say something else.
  if (REST.test(text) || /^(?:choice|variants)$/i.test(text)) return false;
  const got = wdl().tryHeader(text);
  return got.ok && got.value.type === 'section' && got.value.name === text;
}

/** `Tabata Leg Day` over lines of its own is a name, where alone it is a Tabata of one movement. */
function isTabata(text        )          {
  if (!/\btabata/i.test(text)) return false;
  const got = wdl().tryHeader(text);
  return got.ok && !!got.value.tabata;
}

/**
 * Whether a line with no colon opens a block.
 *
 * With lines **indented under it**, it does where it can: a step takes no lines of its
 * own. A name nobody knows needs to have no dash and work under it too, or the note
 * under a `Thruster` would make a part of the workout out of the thruster.
 *
 * With its lines **straight under it**, four things more, because nothing but the
 * words says it is a header:
 *
 * - It isn't a count between a movement and a rest: in `Back Squat`, `5-5-5-5-5`,
 *   `Rest 2 min` both are said of the squat.
 * - It has no `- `. A dash says step, and it is what `fmt` writes, so no workout that
 *   was ever formatted can come to read differently.
 * - It isn't `Build to a heavy single in 15min`, which says all there is to do, and
 *   would take the next part of the workout in. Nor `Work 20s` or `Min 1`, whose end
 *   flat text doesn't show: the `Rest 10s` after the work would be in it.
 * - It doesn't end a paragraph. In `Back Squat`, `5-5-5-5-5` and then a blank line,
 *   the scheme is said of the squat and not of what comes next.
 */
export function opensBare({ text, above, below }       )          {
  if (!below || (isAbout(below.text) && !isShared(below.text)) || isAbout(text)) return false;
  const said = undashed(text);
  const header = bareHeader(said);
  if (below.deeper) {
    const work = undashed(below.text);
    return !!header || isTabata(said) || (!DASHED.test(text) && isLabel(text) && (isHeader(work) || isShared(work) || hasAmount(stepOf(work)) || wdl().tryTabataLine(work).ok));
  }
  if (!header || DASHED.test(text) || INDENTED.has(header.type)) return false;
  const count = COUNTS.has(header.type) && !header.score;
  if (count && above && !above.gap && stepOf(above.text) && (restOf(below.text) !== undefined || /\srest$/i.test(below.text))) return false;
  if (header.type === 'section' || !below.gap || !above || above.gap) return true;
  const before = stepOf(above.text);
  if (hasAmount(before)) return false;
  return !before || !count || hasAmount(stepOf(below.text));
}

/**
 * The lines with it written on each header without its colon what it is now read as,
 * because an edit is about to change the lines around it: a colon where it is a header,
 * a dash where it is a step. The last line of the workout can only be waiting for its
 * work, unless it closes a paragraph (`10 Burpee`, `For time`). The name of a part
 * never does.
 */
export function marked(lines          )           {
  const out = [...lines];
  const isWork = (l                    ) => !!l?.trim() && !/^\s*\/\//.test(l) && !isAbout(l.trim());
  const last = lines.findLastIndex(isWork) + 1;
  const walk = (nodes        ) => {
    for (const { text, line, opens, children } of nodes) {
      walk(children);
      if (!line || text.endsWith(':') || (!opens && DASHED.test(text))) continue;
      const header = opens ? undefined : bareHeader(text);
      if (!opens && !header) continue;
      const above = lines[line - 2]?.trim();
      const waits = line === last && !INDENTED.has(header?.type ?? '') 
        && (header?.type === 'section' || !(above && stepOf(above)));
      out[line - 1] = out[line - 1].replace(text, () => (opens || waits ? `${text}:` : `- ${text}`));
    }
  };
  walk(readTree(`${lines.join('\n')}\n`));
  return out;
}

/** `loads:` holds what is indented under it, and never takes in the work that comes next. `rests:` holds nothing. */
const holdsNone = ({ text, below }       ) => isShared(text) && (!below?.deeper || saysRests(text));

/** The title and the `@` lines. `# Day 1:` is a name, and the workout under it is not inside it. */
export const isPreamble = (text        ) => /^[#@]/.test(text);

/** Phase 1 for a workout: the line tree, with the headers that have no colon in it. */
export const readTree = (source        )         => readLines(source, { opens: opensBare, shut: holdsNone, aside: isShared, words: isPreamble });
