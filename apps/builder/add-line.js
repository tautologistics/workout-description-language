/**
 * What someone types to add a line, or to swap a movement, read into its parts.
 *
 * `20 wall ball 14lb` is an amount, a movement and a weight, though WDL wants an
 * `@` before the weight. People leave that out, and they write the amount last
 * (`row 400m`). What counts as an amount or a weight is the grammar's to say:
 * everything here is tried on it, so a unit the grammar learns works here too.
 *
 * Pure: no DOM, and the parser and its registry are handed in, so the tests run
 * it with the core's own.
 */
import { defaultCue } from '../shared/set-fragments.js';

/** A step's text as amount, movement and the rest of the line, or null when it isn't one. */
export function partsOf(step, grammar) {
  // The `Tabata` of `Tabata Row` says how the row is done, so it stays with the amount.
  const one = /^(?:alt\w*\s+)?tabata/i.test(step) && !grammar.tryBareHeader(step).ok && grammar.tryTabataLine(step);
  if (one?.ok) {
    const { step: work, after } = one.value;
    const parts = partsOf(work, grammar);
    return parts && { ...parts, amount: step.slice(0, step.length - work.length - after.length) + parts.amount, rest: parts.rest + after };
  }
  const read = grammar.tryStep(step);
  if (!read.ok || !read.value.movement) return null;
  const { movement } = read.value;
  const digits = step.match(/^[\d:./x%]*\s*/i)[0].length;
  let at = step.indexOf(movement, digits);
  if (at < 0) at = step.indexOf(movement);
  if (at < 0) return null;
  return { amount: step.slice(0, at), name: movement, rest: step.slice(at + movement.length), step: read.value };
}

/** What follows a movement, with the `@` in front of a weight that was written without one. */
const withAt = (rest) => rest.replace(/^ *(?=\d+(?:\.\d+)?[ -]?(?:lbs?|kgs?|pounds?|kilo(?:gram)?s?|pood|#)(?![a-z]))/i, ' @ ');

const isAmount = (word) => /^\d/.test(word);

/** Whether a word is a weight or a height by itself: it has a number and a unit. */
function isLoad(word, grammar) {
  if (!isAmount(word) || !/[a-z%]/i.test(word.replace(/^\d+x/i, ''))) return false;
  // `20/14lb` is one of two weights, and the last of them says the unit.
  const read = grammar.tryStep(`1 Lift @ ${word.split('/').at(-1)}`);
  return read.ok && read.value.targets.some((t) => t.kind === 'load' || t.kind === 'height');
}

/**
 * What was typed: `amount` with its space, the movement's `name` as written, and
 * the `rest` of the line. Any of them can be empty, because this is read on every
 * key and most of the time the line is not finished.
 */
export function asked(typed, grammar) {
  const text = typed.replace(/^\s*-?\s*/, '').replace(/\s+/g, ' ');
  const trimmed = text.trim();
  if (!trimmed) return { amount: '', name: '', rest: '' };
  if (/^[\d:./x%]+[a-z]{0,3}$/i.test(trimmed) && isAmount(trimmed)) return { amount: `${trimmed} `, name: '', rest: '' };

  const last = grammar.tryAmountLast(trimmed);
  // The `2min` of `5x5 squat, rest 2min` is of the rest.
  if (last.ok && !/,\s*rest$/i.test(last.value.name)) return { amount: `${last.value.amount} `, name: last.value.name, rest: '' };

  const parts = partsOf(trimmed, grammar);
  if (!parts) {
    // Halfway through a weight or a note: what there is of the movement still finds it.
    const amount = trimmed.match(/^\d[\d:./x%]*\s*/i)?.[0] ?? '';
    return { amount, name: trimmed.slice(amount.length).split(/\s*[@,(]/)[0], rest: '' };
  }
  let { amount, name } = parts;
  let rest = withAt(parts.rest);
  if (rest !== parts.rest && !amount) {
    const first = grammar.tryAmountLast(name);
    if (first.ok) { amount = `${first.value.amount} `; name = first.value.name; }
  }
  if (!rest.includes('@')) {
    const words = name.split(' ');
    const from = words.findIndex((w, i) => i > 0 && isLoad(w, grammar));
    if (from > 0) {
      name = words.slice(0, from).join(' ');
      rest = ` @ ${words.slice(from).join(' ')}${rest}`;
      const first = grammar.tryAmountLast(name);
      if (!amount && first.ok) { amount = `${first.value.amount} `; name = first.value.name; }
    }
  }
  return { amount, name, rest };
}

/** The amount a movement is given when none was typed. */
const usualAmount = (m) => { const cue = defaultCue(m); return cue.slice(0, cue.length - m.title.length); };

/** The step that adds `m`, a movement or just a title, with what was typed around it. */
export const written = (m, { amount, rest }) => `${amount || usualAmount(m)}${m.title}${rest}`;

/**
 * Whether an amount like `400m` or `10` can be of this movement. Some that are
 * measured in distance are counted as well, like a lunge or a rope climb. What
 * only gets you somewhere, and what is on a machine, is not.
 */
function measures(m, quantity) {
  if (!m.id) return true;   // not in the registry, so anything goes
  const by = m.measures ?? [];
  if (quantity?.kind === 'distance' || quantity?.kind === 'calories') return by.includes(quantity.kind);
  return quantity?.kind !== 'reps' || !(by.includes('calories') || (by.length && String(m.pattern) === 'locomotion'));
}

/**
 * A step with another movement in it. The amount, the weight and everything else
 * stay, but for what was typed over them, and for what the new movement can't
 * have: `400m` of Pull-Up, or a count split between the sides of an Air Squat.
 */
export function swapped(value, m, typed, grammar) {
  const bullet = value.match(/^-\s*/)?.[0] ?? '';
  const was = partsOf(value.slice(bullet.length), grammar);
  if (!was) return `${bullet}${written(m, typed)}`;
  const amount = typed.amount || (measures(m, was.step.quantity) ? was.amount : usualAmount(m));
  let rest = withAt(was.rest);
  const side = rest.match(/^\s*(?:\((both|split|per-side)\)|\((?:each|per) \w+\)|(?:each|per) (?:arm|leg|side|hand|direction)\b)/i);
  if (side && m.id && !(m.laterality ?? []).includes(side[1]?.toLowerCase() ?? 'per-side')) rest = rest.slice(side[0].length);
  if (typed.rest.includes('@')) rest = rest.replace(/\s*@[^,]*/, '');
  const [head] = rest.match(/^(?:\s*\([^)]*\))?/);
  return `${bullet}${amount}${m.title}${head}${typed.rest}${rest.slice(head.length)}`;
}

/**
 * A block, if that is what was typed: `5 rounds`, `AMRAP 12`, `21-15-9`. The colon
 * is optional, and with one anything is a block. Without it any words could name
 * a part of the workout, so `part` says how sure that is: `known` for the names
 * the grammar has a list of, like `warmup`, and `maybe` for the rest. It is the
 * same list that lets such a line in the text go without its colon.
 */
export function blockAsked(typed, grammar) {
  const text = typed.trim().replace(/^-\s*/, '');
  const head = text.replace(/\s*:$/, '');
  if (!head) return null;
  const read = grammar.tryHeader(head);
  if (!read.ok || read.value.unknown?.length) return null;
  const { type, name } = read.value;
  if (text.endsWith(':')) return { text: `${head}:` };
  if (type === 'section') return { text: `${head}:`, part: grammar.tryBareHeader(head).ok ? 'known' : 'maybe' };
  return name ? null : { text: `${head}:` };
}

/**
 * `KB 50lb, box 24in` with no movement: what each implement weighs, for the whole
 * workout. With `loads:` in front it is that whatever it says, and without it only
 * where every entry is an implement and has its size.
 */
export function loadsAsked(typed, grammar, isImplement) {
  const said = typed.trim().replace(/^-\s*/, '');
  const named = /^loads\s*:/i.test(said);
  const read = grammar.tryLoads(named ? said : `loads: ${said}`);
  if (!read.ok || !read.value.length || read.value.some((i) => i.unread !== undefined)) return null;
  return named ? said : read.value.every((i) => isImplement(i.of)) ? `loads: ${said}` : null;
}

/**
 * A rest, as the lines it could be: one where it is put, and the same said once for the
 * breaks between all the sets, which is what somebody who types one in a strength session
 * mostly wants. With no length the second is asked for before the start.
 */
export function restsAsked(typed, grammar) {
  const text = typed.trim().replace(/^-\s*/, '');
  if (grammar.tryRests(text).ok) return [{ text, note: 'once, between all sets' }];
  const one = grammar.tryRest(text);
  if (!one.ok) return [];
  const { duration, dynamic, active, afterLast } = one.value;
  const open = !duration && !dynamic && !active;
  return [
    { text, note: open ? 'for as long as it takes' : 'one rest, here' },
    ...(active || afterLast ? [] : [{ text: `${text} between sets`, note: open ? 'between all sets, asked for at the start' : 'once, between all sets' }]),
  ];
}

/** Movements that do about what this one does, the nearest first. */
export function similar(m, list, howMany = 12) {
  const mine = new Set(m.muscles?.primary ?? []);
  const patterns = new Set(m.pattern ?? []);
  const near = (x) => {
    const theirs = x.muscles?.primary ?? [];
    const shared = theirs.filter((id) => mine.has(id)).length;
    const all = new Set([...mine, ...theirs]).size || 1;
    return shared / all + (x.pattern ?? []).filter((p) => patterns.has(p)).length;
  };
  return list.filter((x) => x.id !== m.id).map((x) => [near(x), x]).filter(([n]) => n > .5)
    .sort((a, b) => b[0] - a[0] || a[1].title.length - b[1].title.length).slice(0, howMany).map(([, x]) => x);
}
