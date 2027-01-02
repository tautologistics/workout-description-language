/**
 * What the browse page knows, without the page: which workouts a search leaves,
 * what a card shows, and how the view is written in the address bar. Pure, so
 * `packages/core/test/browse.test.ts` can run it.
 *
 * It doesn't import the core, and neither does the page, until somebody sends a workout to a
 * watch (../browse/send.js). Reading a workout needs the grammar and the
 * registry, some hundred times the size of the whole library's text, and the
 * text is what this page is for.
 */
import { factsOf } from './facts.js';
import { LIBRARIES, byTitle as titles } from './libraries.js';
import { slugify } from './workout-id.js';

/** Lower case, accents off, every run of anything else one space. */
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The workout as you would write it up: the source without the `@key` lines and
 * the `# title` above it, which the page shows as headings of its own.
 */
export function board(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
  let at = 0;
  while (at < lines.length && /^(\s*$|@[A-Za-z]|#\s)/.test(lines[at])) at++;
  return lines.slice(at).join('\n').trimEnd();
}

/** The part of a workout a card has room for, and how many lines that leaves out. */
export function preview(text, max = 8) {
  const lines = text.split('\n');
  // One line over isn't worth a "1 more line" in its place.
  return lines.length <= max ? { text, more: 0 }
    : { text: lines.slice(0, max - 1).join('\n').trimEnd(), more: lines.length - (max - 1) };
}

/** A time as the database writes one, in milliseconds. 0 where there is none. */
export const time = (at) => Date.parse(String(at).replace(' ', 'T')) || 0;

/**
 * Which entries were added together, as `batch`, counted up from the oldest. A
 * load writes its files one after another, by name, so ordered by the time alone
 * the newest first would read as the alphabet backwards. Nobody saves two by hand
 * this close together.
 */
const TOGETHER = 5000;
function batches(entries) {
  let batch = 0;
  let last = 0;
  for (const e of [...entries].sort((a, b) => a.added - b.added)) {
    if (e.added - last > TOGETHER) batch++;
    last = e.added;
    e.batch = batch;
  }
  return entries;
}

const byTitle = (a, b) => titles(a.title, b.title) || a.key.localeCompare(b.key);

/**
 * The orders to choose from, by what the address calls them. The first is the
 * plain list's, which no address names. index.html has their labels.
 */
const SORTS = {
  known: (a, b) => a.known - b.known || byTitle(a, b),
  title: byTitle,
  'title-desc': (a, b) => byTitle(b, a),
  newest: (a, b) => b.batch - a.batch || byTitle(a, b),
  oldest: (a, b) => a.batch - b.batch || byTitle(a, b),
};
export const [PLAIN_SORT] = Object.keys(SORTS);

/** The formats to choose from: what `describe()` calls each, and what the page does. */
export const FORMATS = [
  { id: 'for-time', label: 'For time', about: 'All the work, as fast as you can.' },
  { id: 'amrap', label: 'AMRAP', about: 'As many rounds as you can before the time is up.' },
  { id: 'intervals', label: 'Intervals', about: 'Work and rest by the clock.' },
  { id: 'strength', label: 'Strength', about: 'Heavy sets, with rest between them.' },
  { id: 'untimed', label: 'Not timed', about: 'The workout names no clock.' },
  { id: 'other', label: 'Other', about: '' },
];

/**
 * A movement stands for every movement with its words in the name, next to each other:
 * `burpee` is also the burpee broad jump and the weighted burpee. A page that left out
 * burpees and showed those would be no use to somebody with a bad wrist. `row` is the
 * machine, and a ring row isn't one.
 */
const ONLY_ITSELF = new Set(['row']);
const singular = (word) => (word.length < 3 ? word : word.replace(/(ch|sh|ss|x)es$/, '$1').replace(/([^s])s$/, '$1'));
const wordsOf = (key) => ` ${key.split('-').map(singular).join(' ')} `;
/** Every movement asks this of every line on each letter typed, so an answer is kept. */
const answers = new Map();
function covers(key, other) {
  if (!answers.has(key)) answers.set(key, new Map());
  const of = answers.get(key);
  if (!of.has(other)) of.set(other, key === other || (!ONLY_ITSELF.has(key) && wordsOf(other).includes(wordsOf(key))));
  return of.get(other);
}

/** What a workout's own page shows of a row, whoever's it is. */
const shown = (row) => ({
  id: row.id, owner: row.owner, wdlId: row.wdlId, source: row.source, text: board(row.source),
  title: row.title || row.wdlId || 'Untitled workout',
  library: LIBRARIES.find((l) => l.id === row.owner),
  format: FORMATS.find((f) => f.id === factsOf(row)?.format) ?? null,
});

/** `workouts` rows as the page's entries, by title. A row no library owns is left out. */
export function toEntries(rows) {
  return batches(rows.flatMap((row) => {
    const entry = shown(row);
    const { library, title, text } = entry;
    if (!library) return [];
    const facts = factsOf(row);
    const known = (library.first ?? []).indexOf(String(row.wdlId).slice(library.handle.length + 1));
    const key = row.wdlId || row.id;
    return [{
      ...entry, key, link: key, from: library.label, added: time(row.created),
      // Its place among the best known. The rest share the last.
      known: known < 0 ? 1000 : known,
      // Each line's movements, more than one where it offers a choice. `null` is not known.
      moves: facts && facts.moves.map((line) => line.map((name) => ({ key: slugify(name), name }))),
      words: ` ${fold([title, library.label, row.wdlId, text].join(' '))}`,
    }];
  })).sort(byTitle);
}

/**
 * A workout that is in no list, for whoever has its link: `key` is its `linkKey`. It says whose it
 * is, and who can open it where that isn't everybody. `link` is what to give others: nothing for a
 * private one, and for a library's what the list gives.
 */
export function toEntry(row, key) {
  const entry = shown(row);
  const open = { private: 'Private', unlisted: 'Unlisted' }[row.visibility];
  const by = /^([^\s:]+):/.exec(row.wdlId ?? '')?.[1];
  return {
    ...entry, key, link: row.visibility === 'private' ? '' : entry.library ? key : row.id,
    from: [entry.library?.label ?? (by && `@${by}`), open].filter(Boolean).join(' · '),
  };
}

/**
 * Each word typed has to start a word of the workout. A word joined by a hyphen
 * is a phrase, so `pull-up` isn't met by a sled *pull* and a push-*up*, and a
 * final `s` doesn't count, because a workout says `Pull-Up` or `Pull-Ups` as it
 * pleases. A longer word also matches with the spaces out: `pullup`.
 */
function matcher(q) {
  const terms = String(q ?? '').split(/\s+/).map(fold).filter(Boolean)
    .map((t) => (t.length > 2 ? t.replace(/([^s])s$/, '$1') : t));
  return ({ words }) => terms.every((t) => words.includes(` ${t}`)
    || (t.length >= 5 && words.replaceAll(' ', '').includes(t.replaceAll(' ', ''))));
}

/** Whether a workout has a movement, and whether it can be done without all of these. */
const hasMove = (e, key) => e.moves.some((line) => line.some((m) => covers(key, m.key)));
const canLeaveOut = (e, keys) => e.moves.every((line) => line.some((m) => !keys.some((key) => covers(key, m.key))));

/**
 * The entries a view leaves, in the order it asks for. No library or format chosen means
 * all of them. A workout whose movements aren't known is in no answer about movements:
 * it can't be said to have one or to do without.
 */
export function select(entries, { q, libraries = [], formats = [], has = [], without = [], sort = PLAIN_SORT }) {
  const matches = matcher(q);
  return entries.filter((e) => (!libraries.length || libraries.includes(e.library.handle))
    && (!formats.length || formats.includes(e.format?.id))
    && (!(has.length || without.length) || e.moves)
    && has.every((key) => hasMove(e, key))
    && (!without.length || canLeaveOut(e, without))
    && matches(e)).sort(SORTS[sort]);
}

/**
 * Whether enough of them are described to filter by. Until `make workouts:describe` has run, a
 * few are, from a save in the builder, and a filter would answer as if the others weren't there.
 */
export const described = (entries) => entries.filter((e) => e.format).length * 2 > entries.length;

/** Every movement in `entries`, by name: `{ key, name }`. */
export function movementsIn(entries) {
  const found = new Map();
  for (const e of entries) for (const line of e.moves ?? []) for (const m of line) if (!found.has(m.key)) found.set(m.key, m);
  return [...found.values()].sort((a, b) => titles(a.name, b.name));
}

/**
 * What each choice would leave, given the rest of the view: `libraries` and `formats` as
 * `{ id: count }`, `has` and `without` as the movements still worth choosing, `{ key, name, count }`.
 * One that would leave nothing, or change nothing, isn't.
 */
export function choices(entries, view) {
  const shown = select(entries, view);
  const count = (list, of) => list.reduce((n, e) => { const id = of(e); if (id) n[id] = (n[id] ?? 0) + 1; return n; }, {});
  const movements = movementsIn(shown).filter((m) => !view.has.includes(m.key) && !view.without.includes(m.key));
  return {
    libraries: count(select(entries, { ...view, libraries: [] }), (e) => e.library.handle),
    formats: count(select(entries, { ...view, formats: [] }), (e) => e.format?.id),
    has: movements.map((m) => ({ ...m, count: shown.filter((e) => e.moves && hasMove(e, m.key)).length }))
      .filter((m) => m.count && m.count < shown.length),
    without: movements.map((m) => ({ ...m, count: shown.filter((e) => e.moves && canLeaveOut(e, [...view.without, m.key])).length }))
      .filter((m) => m.count && m.count < shown.length),
  };
}

/**
 * What the page opens with, for somebody who has asked for nothing yet: an org from `libraries.js`
 * by its handle and a type from `FORMATS` by its id, or `all`. Change it here.
 */
export const START = { org: 'crossfit', type: 'all' };

/** The orgs as the page lists them: what most people come for first, and the smallest last. */
const ORDER = ['crossfit', 'hyrox', 'wex', 'breakfast-club', 'tabata'];
const place = ({ handle }) => (ORDER.includes(handle) ? ORDER.indexOf(handle) : ORDER.length);
export const ORGS = [...LIBRARIES].sort((a, b) => place(a) - place(b));

/**
 * The view with `START` where the address says nothing, and nothing where it says `all`, as the rest
 * of this file takes it. A search looks everywhere until an org is chosen: whoever types `sled` on a
 * page that opened with CrossFit didn't ask for CrossFit's.
 */
export function settle(view, start = START) {
  const known = (list, id) => list.includes(id);
  const of = (asked, first) => (asked.length ? asked.filter((id) => id !== 'all') : first);
  const searching = Boolean(view.q.trim());
  return {
    ...view,
    libraries: of(view.libraries, !searching && known(LIBRARIES.map((l) => l.handle), start.org) ? [start.org] : []),
    formats: of(view.formats, !searching && known(FORMATS.map((f) => f.id), start.type) ? [start.type] : []),
  };
}

/** A few workouts from each org, the best known first, for a settled view of all of them. `null` where the view wants one list. */
export function shelves(entries, view) {
  if (view.q.trim() || view.libraries.length || view.has.length || view.without.length || view.sort !== PLAIN_SORT) return null;
  const shown = select(entries, view);
  return ORGS.flatMap((library) => {
    const own = shown.filter((e) => e.library === library);
    return own.length ? [{ library, count: own.length, first: own.slice(0, 4) }] : [];
  });
}

/**
 * What is checked after a press on `id`, one of `ids`, with `checked` before it. Nothing checked and
 * everything checked are both `all`, and so is a press on `all` itself.
 */
export function toggled(ids, checked, id) {
  const next = id === 'all' ? [] : ids.filter((one) => checked.includes(one) !== (one === id));
  return next.length && next.length < ids.length ? next : ['all'];
}

/** The view an address asks for. Anything it doesn't recognise is dropped. */
export function readView(search) {
  const params = new URLSearchParams(search);
  const asked = (name) => (params.get(name) ?? '').split(',');
  // A movement isn't checked against a list: there is none until the library is here.
  const movements = (name) => [...new Set(asked(name))].filter((key) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(key));
  const has = movements('has');
  const among = (ids, values) => (values.includes('all') ? ['all'] : ids.filter((id) => values.includes(id)));
  return {
    q: params.get('q') ?? '',
    libraries: among(LIBRARIES.map((l) => l.handle), asked('lib')),
    formats: among(FORMATS.map((f) => f.id), asked('format')),
    has,
    without: movements('without').filter((key) => !has.includes(key)),
    sort: Object.hasOwn(SORTS, params.get('sort') ?? '') ? params.get('sort') : PLAIN_SORT,
    workout: params.get('w') ?? '',
  };
}

/** Where everyone's public sessions of a workout are, from any of the apps, and how many, in words. */
export const sessionsOf = (id) => `../people/?w=${encodeURIComponent(id).replaceAll('%3A', ':')}`;
export const sessionsBy = ({ sessions, people }) => `${sessions} public session${sessions === 1 ? '' : 's'}`
  + ` by ${people === 1 ? '1 person' : `${people} people`}`;

/** The address of a view: `''`, or a query string with only what differs from the plain list. */
export function writeView({ q = '', libraries = [], formats = [], has = [], without = [], sort = PLAIN_SORT, workout = '' }) {
  const parts = [];
  const list = (values) => values.map((v) => encodeURIComponent(v)).join(',');
  if (q.trim()) parts.push(`q=${encodeURIComponent(q.trim())}`);
  if (libraries.length) parts.push(`lib=${list(libraries)}`);
  if (formats.length) parts.push(`format=${list(formats)}`);
  if (has.length) parts.push(`has=${list(has)}`);
  if (without.length) parts.push(`without=${list(without)}`);
  if (sort !== PLAIN_SORT) parts.push(`sort=${encodeURIComponent(sort)}`);
  if (workout) parts.push(`w=${encodeURIComponent(workout).replaceAll('%3A', ':')}`);
  return parts.length ? `?${parts.join('&')}` : '';
}
