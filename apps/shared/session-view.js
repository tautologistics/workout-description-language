/**
 * A saved session on a page: read, named, and drawn. The sessions page shows your own
 * with it, and the public page shows what others may see, so the two never differ in
 * how they read one.
 */
import { provide } from '../../build/web/core/env.js';
import { clockText, loadsOf, parseResult, resultData, roundsOf, totalOf } from '../../build/web/core/result.js';
import { getByAnyId, linkKey } from './pocketbase.js';
import { savedId, titleOf, workoutKey, workoutLink } from './session-model.js';
import { board } from './browse-model.js';
import { workoutText } from './workout-text.js';
import { timesView } from './times-view.js';

const GRAMMAR = '../../spec/grammar.ohm';
// Both lists, as on the board: a weight is kept under the name either one gives its
// movement, and with one list missing it is matched to nothing, with no word said.
const REGISTRY = '../../registry/movements.json';
const CANONICAL = '../../registry/movements.canonical.json';

const read = (path, as) => fetch(new URL(path, location.href))
  .then((r) => (r.ok ? r[as]() : Promise.reject(new Error(`${r.status}`))));

/** Settles when the core can read a record. A page waits for it before drawing one. */
export const reading = Promise.all([
  read(GRAMMAR, 'text').then((text) => provide({ grammar: () => text })),
  read(REGISTRY, 'json').then((data) => provide({ movements: () => data.movements })),
  read(CANONICAL, 'json').then((data) => provide({ canonicalMovements: () => data.movements })),
]);
reading.catch(() => {});   // whoever waits says so

export const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
export const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** A row with a `source`, and everything the pages ask of it. */
export function toSession(row) {
  const result = parseResult(row.source);
  let worked;
  return {
    ...row, result, title: titleOf(result), workout: workoutKey(result), total: totalOf(result),
    /** The whole record worked out, which only the sessions of the open workout need. */
    get data() { return (worked ??= resultData(result)); },
  };
}

/** The day and time as written on the record: where the person was, not where this page is. */
export function when(s, style = { dateStyle: 'medium', timeStyle: 'short' }) {
  const { date } = s.result;
  if (!date) return s.at ? new Date(String(s.at).replace(' ', 'T')).toLocaleString([], style) : '';
  if (!/\d:\d/.test(date)) return new Date(`${date}T00:00`).toLocaleDateString([], { dateStyle: style.dateStyle });
  return new Date(date.replace(' ', 'T')).toLocaleString([], style);
}

export const numbers = (s) => {
  const total = s.total === undefined ? '' : clockText(s.total);
  const rounds = roundsOf(s.result).filter((r) => !r.within.length && !r.unfinished && !r.skipped && !r.partly);
  return [
    s.result.score && s.result.score !== total ? `Score ${s.result.score}` : '', total,
    rounds.length > 1 ? plural(rounds.length, rounds[0].is.word) : '',
  ].filter(Boolean).join(' · ');
};

const used = (load) => `${load.movement} ${loadsOf(load).join(', ')}`;

/** A session in a list, under its workout's title or `name`: `{ item, box, link }`, for a page to add to. */
export function sessionCard(s, href, name = s.title) {
  const item = make('li');
  const box = make('div', 'card');
  const heading = make('h2');
  const link = make('a', '', name);
  link.href = href;
  heading.append(link);
  box.append(heading, make('p', 'from', when(s)), make('p', 'numbers', numbers(s)));
  if (s.result.loads.length) box.append(make('p', 'used', s.result.loads.map(used).join(' · ')));
  item.append(box);
  return { item, box, link };
}

/** The line under a session's title. */
export const summary = (s) => [
  when(s), numbers(s), s.result.division, s.result.paused ? `paused ${clockText(s.result.paused)}` : '',
].filter(Boolean).join(' · ');

const part = (heading, ...content) => {
  const box = make('section');
  box.append(make('h2', '', heading), ...content);
  return box;
};

/** The weights, the times, the notes and the workout, each where there is any. */
export function sessionParts({ result, data }) {
  const parts = [];
  // The times name what was done. A record kept by hand may have none.
  if (result.choices.length && !data.movements.length) {
    const list = make('ul', 'plain');
    list.append(...result.choices.map((c) => make('li', '', `${c.of}: ${c.picks.join(', ')}`)));
    parts.push(part('Movements picked', list));
  }
  if (result.loads.length) {
    const list = make('ul', 'plain');
    list.append(...result.loads.map((l) => make('li', '', used(l))));
    parts.push(part('Weights used', list));
  }
  if (result.rests.length) {
    const list = make('ul', 'plain');
    list.append(...result.rests.map((r) => make('li', '', r.of ? `${r.of}: ${r.value}` : r.value)));
    parts.push(part('Rest between sets', list));
  }
  if (data.movements.length) parts.push(part('Times', timesView(data)));
  if (result.notes.length) parts.push(part('Notes', make('p', 'notes', result.notes.join('\n'))));
  if (result.snapshot) {
    const written = make('pre');
    written.append(...workoutText(board(result.snapshot)));
    parts.push(part('The workout', written));
  }
  return parts;
}

/** The board, with the workout of this session as it was done. */
export const boardLink = ({ snapshot, division }) => `../display/#${encodeURIComponent(`${snapshot ?? ''}\n`)}`
  + (division ? `&division=${encodeURIComponent(division)}` : '');

/** The rows looked up so far, by id. A page is short-lived, and a workout is looked up when it is asked for. */
const found = new Map();

/**
 * The workout a session was of, as it is now: what to say of it, or nothing where the
 * session holds no id. `gone` is what to say of one that can't be opened.
 */
export async function sourceLine(result, gone) {
  const id = savedId(result);
  if (!id) return undefined;
  if (!found.has(id)) found.set(id, getByAnyId(id));
  try {
    const row = await found.get(id);
    const { href, title, from } = workoutLink(row, linkKey(row));
    const link = make('a', '', title);
    link.href = href;
    return ['Workout: ', link, from && ` in ${from}`].filter(Boolean);
  } catch (e) {
    if (e.status !== 404) found.delete(id);
    return gone(id, e.status === 404);
  }
}
