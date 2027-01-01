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
import { LIBRARIES, byTitle as titles } from './libraries.js';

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
  title: byTitle,
  'title-desc': (a, b) => byTitle(b, a),
  newest: (a, b) => b.batch - a.batch || byTitle(a, b),
  oldest: (a, b) => a.batch - b.batch || byTitle(a, b),
};
export const [PLAIN_SORT] = Object.keys(SORTS);

/** `workouts` rows as the page's entries, by title. A row no library owns is left out. */
export function toEntries(rows) {
  return batches(rows.flatMap((row) => {
    const library = LIBRARIES.find((l) => l.id === row.owner);
    if (!library) return [];
    const text = board(row.source);
    const title = row.title || row.wdlId || 'Untitled workout';
    return [{
      key: row.wdlId || row.id, id: row.id, title, text, source: row.source, library, added: time(row.created),
      words: ` ${fold([title, library.label, row.wdlId, text].join(' '))}`,
    }];
  })).sort(byTitle);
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

/** The entries a view leaves, in the order it asks for. No library chosen means all of them. */
export function select(entries, { q, libraries, sort = PLAIN_SORT }) {
  const matches = matcher(q);
  return entries.filter((e) => (!libraries.length || libraries.includes(e.library.handle)) && matches(e))
    .sort(SORTS[sort]);
}

/** The view an address asks for. Anything it doesn't recognise is dropped. */
export function readView(search) {
  const params = new URLSearchParams(search);
  const asked = (params.get('lib') ?? '').split(',');
  return {
    q: params.get('q') ?? '',
    libraries: LIBRARIES.map((l) => l.handle).filter((h) => asked.includes(h)),
    sort: Object.hasOwn(SORTS, params.get('sort') ?? '') ? params.get('sort') : PLAIN_SORT,
    workout: params.get('w') ?? '',
  };
}

/** Where everyone's public sessions of a workout are, from any of the apps, and how many, in words. */
export const sessionsOf = (id) => `../people/?w=${encodeURIComponent(id).replaceAll('%3A', ':')}`;
export const sessionsBy = ({ sessions, people }) => `${sessions} public session${sessions === 1 ? '' : 's'}`
  + ` by ${people === 1 ? '1 person' : `${people} people`}`;

/** The address of a view: `''`, or a query string with only what differs from the plain list. */
export function writeView({ q = '', libraries = [], sort = PLAIN_SORT, workout = '' }) {
  const parts = [];
  if (q.trim()) parts.push(`q=${encodeURIComponent(q.trim())}`);
  if (libraries.length) parts.push(`lib=${libraries.join(',')}`);
  if (sort !== PLAIN_SORT) parts.push(`sort=${sort}`);
  if (workout) parts.push(`w=${encodeURIComponent(workout).replaceAll('%3A', ':')}`);
  return parts.length ? `?${parts.join('&')}` : '';
}
