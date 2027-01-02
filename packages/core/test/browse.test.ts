/**
 * The browse page's model (`apps/shared/browse-model.js`) over the committed
 * library, and the one request it makes.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore plain browser modules with no types
import { board, preview, toEntries, toEntry, select, choices, described, movementsIn, readView, writeView, sessionsBy, sessionsOf, settle, shelves, toggled, ORGS, START, FORMATS } from '../../../apps/shared/browse-model.js';
// @ts-ignore
import { markOf } from '../../../apps/shared/facts.js';
// @ts-ignore
import { LIBRARIES } from '../../../apps/shared/libraries.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const rows = JSON.parse(readFileSync(join(root, 'fixtures/workouts.json'), 'utf8')).workouts;
const entries = toEntries(rows);
const all = { q: '', libraries: [] as string[] };
const found = (q: string, libraries: string[] = []) => select(entries, { q, libraries }).map((e: any) => e.key);
const row = (over: object) => ({ id: 'abc', owner: LIBRARIES[0].id, title: 'T', source: '10 Push-Ups', ...over });

describe('browse — the library', () => {
  it('holds the 85 library workouts and nobody else\'s', () => {
    eq(entries.length, 85);
    ok(rows.length > 85, 'the fixture has other rows to leave out');
    eq(select(entries, all).length, 85);
  });
  it('is in title order, and every key is a readable link', () => {
    const titles = entries.map((e: any) => e.title);
    eq(titles, [...titles].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
    ok(entries.every((e: any) => /^[a-z]+:[a-z0-9-]+$/.test(e.key)));
  });
  it('shows a workout with no title by its id', () => {
    eq(toEntries([row({ title: '', wdlId: 'crossfit:x' }), row({ title: '' })]).map((e: any) => e.title), ['crossfit:x', 'Untitled workout']);
  });
});

describe('browse — a workout that is in no list, opened by its link', () => {
  const own = (over: object) => row({ owner: 'me', title: 'Legs', wdlId: 'sam:legs', source: '# Legs\n@id sam:legs\n\n10 Squats', ...over });
  const of = (over: object, key: string) => { const e = toEntry(own(over), key); return [e.key, e.link, e.from, e.library]; };
  it('says whose it is, and who can open it where not everybody can', () => {
    eq(of({ visibility: 'public' }, 'sam:legs'), ['sam:legs', 'abc', '@sam', undefined]);
    eq(of({ visibility: 'unlisted' }, 'abc'), ['abc', 'abc', '@sam · Unlisted', undefined]);
    eq(of({ visibility: 'private', wdlId: '' }, 'abc'), ['abc', '', 'Private', undefined]);
  });
  it('gives the link that the list gives, where it is a library\'s', () => {
    const [listed] = toEntries([row({ wdlId: 'crossfit:x' })]);
    const apart = toEntry(row({ wdlId: 'crossfit:x', visibility: 'public' }), 'crossfit:x');
    eq([apart.key, apart.link, apart.from], [listed.key, listed.link, listed.from]);
  });
  it('has the same text as one from a list, and stays out of the lists', () => {
    eq(toEntry(own({}), 'abc').text, '10 Squats');
    eq(toEntries([own({ visibility: 'public' })]), []);
  });
});

describe('browse — what a card shows', () => {
  it('drops the preamble and keeps the workout as written', () => {
    eq(board('@id crossfit:fran\n@tags a, b\n\n# Fran\n\n21-15-9:\n  - Thrusters @ 95lb\n  # not a title\n\n'),
      '21-15-9:\n  - Thrusters @ 95lb\n  # not a title');
    eq(board('10 Push-Ups\r\n@ 20lb'), '10 Push-Ups\n@ 20lb');
    eq([board(''), board(undefined), board('# Only a title')], ['', '', '']);
  });
  it('leaves no library workout empty', () => {
    ok(entries.every((e: any) => e.text && !/^[@#]/.test(e.text)));
  });
  it('cuts a long one and counts what it left', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `${i}`).join('\n');
    eq(preview(lines(8)), { text: lines(8), more: 0 });
    eq(preview(lines(9)), { text: lines(7), more: 2 });
  });
});

describe('browse — search', () => {
  it('finds by name, by library and by id', () => {
    eq(found('fran'), ['crossfit:fran']);
    eq(found('Tabata').length, 3);
    eq(found('hyrox:race'), ['hyrox:race']);
  });
  it('finds a movement however it is written', () => {
    const want = entries.filter((e: any) => /pull-ups?\b/i.test(e.text)).map((e: any) => e.key).sort();
    ok(want.length > 10);
    for (const q of ['pull-up', 'Pull-Ups', 'pullup', 'pullups', 'PULL-UP ']) eq(found(q).sort(), want, q);
  });
  it('reads a hyphen as one phrase', () => {
    const only = toEntries([row({ source: '50m Sled Pull\n10 Push-Ups' })]);
    eq(select(only, { ...all, q: 'pull-up' }), []);
    eq(select(only, { ...all, q: 'pull push' }).length, 1);
  });
  it('wants every word, and a library narrows it', () => {
    ok(found('run pull').every((k) => /run/i.test(entries.find((e: any) => e.key === k).text)));
    eq(found('row', ['hyrox']), ['hyrox:race', 'hyrox:row']);
    eq(found('', ['hyrox', 'tabata']).length, 12);
  });
  it('is not upset by punctuation, accents or no match', () => {
    eq(found('  --- "\\ ').length, 85);
    eq(found('fràn'), ['crossfit:fran']);
    eq(found('underwater basket'), []);
  });
});

describe('browse — by format and movement', () => {
  /** A row with these facts. `Run|Row` is a line that offers both. */
  const made = (title: string, format: string, ...lines: string[]) => {
    const source = lines.join('\n') || 'x';
    return row({ title, wdlId: `x:${title}`, source, facts: { v: 1, of: markOf(source), format, moves: lines.map((l) => l.split('|')) } });
  };
  const list = toEntries([
    made('a', 'amrap', 'Pull-Up', 'Run'),
    made('b', 'for-time', 'Run|Row', 'Weighted Burpee'),
    made('c', 'for-time', 'Ring Row', 'Burpee Broad Jump', 'Reverse lunges'),
    made('d', 'untimed', 'Row', 'Chest-to-Bar Pull-Up', 'Lunge', 'Devil’s Press'),
    row({ title: 'e', wdlId: 'x:e', source: '5 Burpees' }),
  ]);
  const view = (over = {}) => ({ ...readView(''), ...over });
  const left = (over: object) => select(list, view(over)).map((e: any) => e.title).join('');
  it('a format leaves those, and several leave any of them', () => {
    eq([left({}), left({ formats: ['for-time'] }), left({ formats: ['amrap', 'untimed'] })], ['abcde', 'bc', 'ad']);
  });
  it('a movement is every one with its words in the name, and the row is the machine', () => {
    eq(left({ has: ['pull-up'] }), 'ad');
    eq(left({ has: ['burpee'] }), 'bc');
    eq(left({ has: ['lunge'] }), 'cd');
    eq(left({ has: ['row'] }), 'bd');
    eq(left({ has: ['ring-row'] }), 'c');
    eq(left({ has: ['run', 'pull-up'] }), 'a');
  });
  it('to leave one out keeps what can be done without it', () => {
    eq(left({ without: ['run'] }), 'bcd');
    eq(left({ without: ['run', 'row'] }), 'c');
    eq(left({ without: ['burpee'] }), 'ad');
    eq(left({ has: ['run'], without: ['row'] }), 'ab');
  });
  it('a workout that is not described is in no answer, and neither is one described before an edit', () => {
    const edited = { ...made('f', 'amrap', 'Run'), source: 'something else' };
    for (const over of [{ formats: ['amrap'] }, { has: ['run'] }, { without: ['row'] }]) eq(select(toEntries([edited]), view(over)), []);
    eq(select(toEntries([edited]), view()).length, 1);
  });
  it('there is nothing to filter by while only a few are described', () => {
    eq([described(entries), described(list), described(list.slice(3)), described([])], [true, true, false, false]);
  });
  it('each choice says how many it leaves, and one that changes nothing is not offered', () => {
    const all = choices(list, view());
    eq(all.libraries, { crossfit: 5 });
    eq(all.formats, { amrap: 1, 'for-time': 2, untimed: 1 });
    const of = (c: any[]) => Object.fromEntries(c.map((m) => [m.key, m.count]));
    eq(of(all.has).run, 2);
    eq(of(all.without).run, 3);
    const some = choices(list, view({ formats: ['for-time'], without: ['run'] }));
    eq(some.formats, { 'for-time': 2, untimed: 1 });
    ok(!('run' in of(some.has)) && !('run' in of(some.without)), 'what is in use already');
    ok(!('pull-up' in of(some.has)), 'what none of these has');
    for (const key of Object.keys(of(all.has))) eq(left({ has: [key] }).length, of(all.has)[key], key);
    for (const key of Object.keys(of(all.without))) eq(left({ without: [key] }).length, of(all.without)[key], key);
  });
  it('of the library: an AMRAP with pull-ups, and one without running', () => {
    const keys = (over: object) => select(entries, view(over)).map((e: any) => e.key);
    eq(keys({ formats: ['amrap'], has: ['pull-up'] }), ['crossfit:cindy', 'crossfit:mary', 'crossfit:nicole']);
    eq(keys({ formats: ['amrap'], libraries: ['crossfit'], without: ['run'] }), ['crossfit:cindy', 'crossfit:mary', 'crossfit:nate']);
    eq(movementsIn(entries).length, 56);
  });
  it('the page has a name for every format there is', () => {
    const types = readFileSync(join(root, 'packages/core/src/describe.ts'), 'utf8').match(/WorkoutFormat = (.*);/)![1];
    eq(FORMATS.map((f: any) => f.id), [...types.matchAll(/'([^']+)'/g)].map((m) => m[1]));
  });
});

describe('browse — what somebody new sees', () => {
  const view = (over = {}) => ({ ...readView(''), ...over });
  const at = (search: string) => settle(readView(search));
  const keys = (shelf: any) => shelf.first.map((e: any) => e.key);
  it('opens with the org and the type that START names', () => {
    const named = (list: string[], id: string) => (id === 'all' ? [] : [list.find((one) => one === id)]);
    eq([at('').libraries, at('').formats], [named(LIBRARIES.map((l) => l.handle), START.org), named(FORMATS.map((f: any) => f.id), START.type)]);
  });
  it('by another START, and by one that names nothing there is', () => {
    const v = (start: any) => { const s = settle(view(), start); return [s.libraries, s.formats]; };
    eq(v({ org: 'hyrox', type: 'for-time' }), [['hyrox'], ['for-time']]);
    eq(v({ org: 'all', type: 'all' }), [[], []]);
    eq(v({ org: 'nope', type: 'nope' }), [[], []]);
  });
  it('the address can ask for another, or for all of them', () => {
    const start = { org: 'crossfit', type: 'strength' };
    const of = (search: string) => { const s = settle(readView(search), start); return [s.libraries, s.formats]; };
    eq(of('?lib=hyrox&format=amrap'), [['hyrox'], ['amrap']]);
    eq(of('?lib=all&format=all'), [[], []]);
    eq(of('?lib=all'), [[], ['strength']]);
  });
  it('a search looks in every org until one is chosen', () => {
    eq(at('?q=sled').libraries, []);
    eq(at('?q=sled&lib=crossfit').libraries, ['crossfit']);
  });
  it('all of the orgs is a few from each, the known ones first, and how many there are', () => {
    const rows = shelves(entries, at('?lib=all'))!;
    eq(rows.map((r: any) => [r.library.handle, r.count]), [['crossfit', 31], ['hyrox', 9], ['wex', 42], ['tabata', 3]]);
    eq(keys(rows[0]), ['crossfit:fran', 'crossfit:murph', 'crossfit:cindy', 'crossfit:helen']);
    eq(rows.map((r: any) => r.first.length), [4, 4, 4, 3]);
  });
  it('of one type too, without the orgs that have none', () => {
    const rows = shelves(entries, at('?lib=all&format=amrap'))!;
    eq(rows.map((r: any) => r.library.handle).includes('hyrox'), false);
    eq(keys(rows[0]), ['crossfit:cindy', 'crossfit:mary', 'crossfit:nate', 'crossfit:nicole']);
  });
  it('and one list as soon as somebody asks for something else', () => {
    for (const search of ['?q=run', '?lib=hyrox', '?lib=all&has=run', '?lib=all&without=run', '?lib=all&sort=newest']) eq(shelves(entries, at(search)), null, search);
  });
  it('every org says what it is, and has the workouts it opens with', () => {
    eq(ORGS.length, LIBRARIES.length);
    for (const l of LIBRARIES) {
      ok(l.about, l.handle);
      for (const id of (l as any).first ?? []) ok(entries.some((e: any) => e.key === `${l.handle}:${id}`), `${l.handle}:${id}`);
    }
  });
  it('any number can be checked, and none of them is all of them', () => {
    const ids = ['a', 'b', 'c'];
    eq(toggled(ids, ['a'], 'b'), ['a', 'b']);
    eq(toggled(ids, ['c'], 'a'), ['a', 'c'], 'in the order of the list');
    eq(toggled(ids, ['a', 'b'], 'a'), ['b']);
    eq(toggled(ids, ['a'], 'a'), ['all'], 'the last one unchecked');
    eq(toggled(ids, ['a', 'b'], 'c'), ['all'], 'every one checked');
    eq(toggled(ids, ['a', 'b'], 'all'), ['all']);
    eq(toggled(ids, [], 'b'), ['b'], 'from all of them, only that one');
  });
  it('two orgs are one list, the best known of each first', () => {
    const now = at('?lib=crossfit,hyrox');
    eq(shelves(entries, now), null);
    const keys = select(entries, now).map((e: any) => e.key);
    eq(keys.length, 40);
    eq(keys.slice(0, 4), ['crossfit:fran', 'hyrox:race', 'hyrox:skierg', 'crossfit:murph']);
  });
});

describe('browse — the order', () => {
  // As a load writes them: by name, some 50 ms apart. Then one by hand, and a second load.
  const added = (title: string, created: string) => row({ wdlId: `x:${title}`, title, created: `2026-12-27 ${created}Z` });
  const list = toEntries([
    added('Alpha', '21:09:59.900'), added('Bravo', '21:09:59.950'), added('Charlie', '21:10:00.010'),
    added('Mike', '21:12:00.000'), added('Lima', '21:12:30.000'),
    added('Yankee', '23:00:00.000'), added('Zulu', '23:00:00.050'),
  ]);
  const order = (sort?: string, q = '') => select(list, { q, libraries: [], sort }).map((e: any) => e.title).join(' ');
  it('starts with the best known, in the order libraries.js has them, and goes on by title', () => {
    const titles = select(entries, { ...all, libraries: ['crossfit'] }).map((e: any) => e.title);
    const { first } = LIBRARIES.find((l) => l.handle === 'crossfit')! as any;
    eq(titles.slice(0, 4), ['Fran', 'Murph', 'Cindy', 'Helen']);
    eq(titles.slice(first.length, first.length + 3), ['Angie', 'Barbara', 'Chad']);
    eq(titles.length, 31);
    eq(select(entries, { ...all, libraries: ['hyrox'] }).map((e: any) => e.key.slice(6)),
      ['race', 'skierg', 'sled-push', 'sled-pull', 'burpee-broad-jump', 'row', 'farmers-carry', 'sandbag-lunges', 'wall-balls']);
  });
  it('is by title where none is better known, and where asked', () => {
    eq(order(), 'Alpha Bravo Charlie Lima Mike Yankee Zulu');
    eq(order('title'), order());
    eq(order('title-desc'), 'Zulu Yankee Mike Lima Charlie Bravo Alpha');
  });
  it('is by when they were added, and by title within one load', () => {
    eq(order('newest'), 'Yankee Zulu Lima Mike Alpha Bravo Charlie');
    eq(order('oldest'), 'Alpha Bravo Charlie Mike Lima Yankee Zulu');
    eq(order('newest', 'a'), 'Alpha');
  });
  it('puts a workout with no date first where the oldest are first', () => {
    const some = toEntries([row({ title: 'New', created: '2026-12-27 21:09:59.900Z' }), row({ title: 'Undated' })]);
    eq(select(some, { ...all, sort: 'oldest' }).map((e: any) => e.title), ['Undated', 'New']);
  });
  it('is offered on the page as the address calls it', () => {
    const html = readFileSync(join(root, 'apps/browse/index.html'), 'utf8');
    const offered = [...html.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
    eq(offered, ['known', 'title', 'title-desc', 'newest', 'oldest']);
    for (const sort of offered) eq(readView(`?sort=${sort}`).sort, sort);
  });
});

describe('browse — the address', () => {
  it('goes out and comes back', () => {
    for (const v of [
      { q: '', libraries: [], formats: [], has: [], without: [], sort: 'known', workout: '' },
      { q: 'pull-up & "row" 100%', libraries: ['crossfit', 'tabata'], formats: ['amrap', 'untimed'], has: ['pull-up', 'row'], without: ['run'], sort: 'newest', workout: 'crossfit:fran' },
    ]) eq(readView(writeView(v)), v);
    eq(writeView({}), '');
    eq(writeView({ libraries: ['breakfast-club'], sort: 'newest' }), '?lib=breakfast-club&sort=newest');
    eq(writeView({ workout: 'crossfit:fran' }), '?w=crossfit:fran');
    eq(writeView({ formats: ['amrap'], has: ['pull-up'], without: ['run', 'row'] }), '?format=amrap&has=pull-up&without=run,row');
  });
  it('drops what it does not know', () => {
    eq(readView('?lib=nope,hyrox,hyrox&x=1'), { q: '', libraries: ['hyrox'], formats: [], has: [], without: [], sort: 'known', workout: '' });
    const asked = readView('?format=slow,amrap&has=Run,run,run,"x",&without=run,-,row');
    eq([asked.formats, asked.has, asked.without], [['amrap'], ['run'], ['row']]);
    for (const sort of ['popular', '', 'constructor']) eq(readView(`?sort=${sort}`).sort, 'known');
  });
});

const g = globalThis as any;
const saved = { location: g.location, localStorage: g.localStorage, fetch: g.fetch };
const asked: any[] = [];
let got: any[] = [];
try {
  g.location = { origin: 'http://test' };
  g.localStorage = { getItem: () => JSON.stringify({ token: 'stale', record: { id: 'u1' } }), setItem() {}, removeItem() {} };
  g.fetch = async (url: string, init: any) => {
    const params = new URL(url, 'http://test').searchParams;
    asked.push({ params, headers: init.headers });
    const n = params.get('page') === '1' ? 200 : 5;
    return { ok: true, status: 200, json: async () => ({ items: Array.from({ length: n }, () => ({})) }) };
  };
  // @ts-ignore a fresh copy, because the module reads its sign-in once on load
  const pb = await import('../../../apps/shared/pocketbase.js?browse');
  got = await pb.listLibrary();
} finally {
  Object.assign(g, saved);
  if (saved.location === undefined) delete g.location;
  if (saved.localStorage === undefined) delete g.localStorage;
}

describe('browse — who has done a workout', () => {
  it('is said in words, one of each too', () => {
    eq([[1, 1], [3, 1], [8, 3]].map(([sessions, people]) => sessionsBy({ sessions, people })),
      ['1 public session by 1 person', '3 public sessions by 1 person', '8 public sessions by 3 people']);
  });
  it('and has an address that reads', () => eq(sessionsOf('crossfit:fran'), '../people/?w=crossfit:fran'));
});

describe('browse — the request', () => {
  it('asks for public library rows only, as a guest, until a page comes up short', () => {
    eq(got.length, 205);
    eq(asked.map((a) => a.params.get('page')), ['1', '2']);
    const filter = asked[0].params.get('filter');
    ok(filter.startsWith('visibility="public" && (owner="'), filter);
    ok(LIBRARIES.every((l: any) => filter.includes(`owner="${l.id}"`)));
    const fields = asked[0].params.get('fields').split(',');
    ok(fields.includes('created') && fields.includes('facts'), 'when each was added, and what it is');
    ok(asked.every((a) => !a.headers.Authorization), 'no token sent');
  });
});
