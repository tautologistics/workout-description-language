/**
 * Movement-set items as WDL cue-line fragments — DEC-030, task MS1.
 *
 * Covers, in order: the pure reader (`apps/shared/set-fragments.js`) over the
 * real parser and registry; the three committed fixture rows (one deliberately
 * legacy, so the read-time normaliser is exercised on real data); the
 * `pocketbase.js` create/update payloads; and the mock `/api` handler over real
 * HTTP against a scratch copy of the fixtures (never the repo's overlay).
 *
 * The builder's own wiring (card, compose toggle, `↧` splice, carrier) is DOM
 * and is verified by driving it — see docs/context/topics/builder-ux.md.
 */
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { defaultRegistry } from '../src/registry.ts';
// @ts-ignore — plain ESM shared with the browser, no types
import * as frag from '../../../apps/shared/set-fragments.js';
// @ts-ignore
import { createMockApi } from '../../../scripts/mock-api.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const registry = defaultRegistry();
const catalogue = (JSON.parse(readFileSync(join(root, 'registry/movements.json'), 'utf8')).movements as any[])
  .map((m) => ({ id: m.id, title: m.title, measures: m.measures }));
const rd = frag.reader({ parse, resolve: (n: string) => registry.resolve(n), catalogue });

describe('set fragments — reading (DEC-030)', () => {
  it('a bare movement name is a resolvable cue', () => {
    eq(rd.read('Back Squat'), { text: 'Back Squat', id: 'back-squat', name: 'Back Squat', status: 'ok' });
  });
  it('a full cue line resolves its movement through the core parser', () => {
    const r = rd.read('10 Back Squat @ 100kg');
    eq([r.id, r.name, r.status], ['back-squat', 'Back Squat', 'ok']);
    eq(rd.read('400m Run').id, 'run');
    eq(rd.read('5x5 Back Squat @ 100kg (tempo 3-1-1)').id, 'back-squat');
  });
  it('an alias resolves like it does in a workout', () => {
    ok(rd.read('10 DB Curl').id, 'alias resolves');
  });
  it('an unknown movement is `unresolved` and keeps its text', () => {
    eq(rd.read('10 Zzzq blorp'), { text: '10 Zzzq blorp', id: null, name: 'Zzzq blorp', status: 'unresolved' });
  });
  it('empty, multi-line and non-step text is `malformed`, text kept as given', () => {
    eq(rd.read('').status, 'malformed');
    eq(rd.read('   ').status, 'malformed');
    eq(rd.read('10 Back Squat\n10 Pull-up').status, 'malformed');
    eq(rd.read('AMRAP 10').status, 'unresolved'); // parses as a (nonsense-named) step, not a block header
    eq(rd.read('- ').status, 'malformed');
    eq(rd.read('10 Back Squat\n10 Pull-up').text, '10 Back Squat\n10 Pull-up');
    eq(rd.read(42 as any).status, 'malformed');
  });
  it('a throwing parser or resolver degrades to flagged, never throws', () => {
    const bad = frag.reader({ parse: () => { throw new Error('x'); }, resolve: () => { throw new Error('y'); }, catalogue });
    eq(bad.read('10 Back Squat').status, 'malformed');
    const noReg = frag.reader({ parse, resolve: () => { throw new Error('y'); }, catalogue });
    eq(noReg.read('10 Back Squat').status, 'unresolved');
  });
  it('idsOf / indexOfId skip entries that resolve to nothing, keep order', () => {
    const list = ['10 Pull-up', '10 Zzzq', '5 Back Squat @ 100kg', ''];
    eq(rd.idsOf(list), ['pull-up', 'back-squat']);
    eq(rd.indexOfId(list, 'back-squat'), 2);
    eq(rd.indexOfId(list, 'run'), -1);
  });
});

describe('set fragments — legacy id normaliser (DEC-030)', () => {
  it('an entry that is exactly a registry id reads as that title', () => {
    eq(rd.normalize('back-squat'), 'Back Squat');
    eq(rd.normalizeAll(['back-squat', 'pull-up']), ['Back Squat', 'Pull-Up']);
  });
  it('a fragment, an unknown id and a non-string are left alone', () => {
    eq(rd.normalize('10 Back Squat @ 100kg'), '10 Back Squat @ 100kg');
    eq(rd.normalize('not-a-registry-id'), 'not-a-registry-id');
    eq(rd.normalize(7 as any), 7);
    eq(rd.normalizeAll(undefined as any), []);
  });
  it('an id whose title does not round-trip through the parser stays an id (never rewritten lossy)', () => {
    // `Alternating Deltoid Raise` parses as `Deltoid Raise` and resolves nowhere.
    eq(rd.normalize('alternating-deltoid-raise'), 'alternating-deltoid-raise');
    // `Alternating Hang Clean` parses as `Hang Clean`, a *different* movement.
    eq(rd.normalize('alternating-hang-clean'), 'alternating-hang-clean');
  });
  it('every catalogue id normalises to a cue that is the same movement, or stays the id', () => {
    let rewritten = 0, kept = 0;
    for (const m of catalogue) {
      const n = rd.normalize(m.id);
      if (n === m.title) { rewritten++; eq(rd.read(n).id, m.id, m.id); }
      else { kept++; eq(n, m.id, m.id); }
    }
    ok(rewritten > 900, `most ids become titles (${rewritten})`);
    ok(kept > 0 && kept < 80, `a minority stay ids (${kept})`);
  });
  it('isMovement / membership also match by exact id, title or default cue', () => {
    const m = catalogue.find((x: any) => x.id === 'alternating-deltoid-raise');
    ok(rd.isMovement('alternating-deltoid-raise', m));
    ok(rd.isMovement('Alternating Deltoid Raise', m));
    ok(rd.isMovement(frag.defaultCue(m), m));
    ok(!rd.isMovement('10 Pull-up', m));
    const has = rd.membership(['5 Back Squat @ 100kg', frag.defaultCue(m)]);
    ok(has(m));
    ok(has(catalogue.find((x: any) => x.id === 'back-squat')));
    ok(!has(catalogue.find((x: any) => x.id === 'pull-up')));
  });
  it('normalising is idempotent', () => {
    const once = rd.normalizeAll(['back-squat', '10 Pull-up', 'zzz-unknown']);
    eq(rd.normalizeAll(once), once);
  });
});

describe('set fragments — writing helpers (DEC-030)', () => {
  it('cleanFragment strips a leading bullet and surrounding space only', () => {
    eq(frag.cleanFragment('- 10 Back Squat @ 100kg '), '10 Back Squat @ 100kg');
    eq(frag.cleanFragment('  -   Pull-up'), 'Pull-up');
    eq(frag.cleanFragment('Pull-up - strict'), 'Pull-up - strict');
    eq(frag.cleanFragment(undefined), '');
  });
  it('defaultCue is the old lineFor minus the bullet', () => {
    eq(frag.defaultCue({ title: 'Back Squat', measures: ['reps', 'load'] }), '10 Back Squat');
    eq(frag.defaultCue({ title: 'Run', measures: ['distance'] }), '400m Run');
    eq(frag.defaultCue({ title: 'Row', measures: ['calories'] }), '20cal Row');
    eq(frag.defaultCue({ title: 'Plank' }), '10 Plank');
  });
  it('outlineLine is "indent, `- `, fragment" — the whole ↧ splice per line', () => {
    eq(frag.outlineLine('10 Back Squat @ 100kg', '  '), '  - 10 Back Squat @ 100kg');
    eq(frag.outlineLine('- 10 Pull-up'), '- 10 Pull-up');
  });
  it('a spliced fragment parses back to the same movement', () => {
    const line = frag.outlineLine('8 Front Squat @ 70kg', '  ');
    const { workout, errors } = parse(`for time:\n${line}`);
    eq(errors.length, 0);
    ok(JSON.stringify(workout).includes('"movement":"Front Squat"'));
  });
  it('cleanList drops empties, strips bullets, flattens newlines, counts non-strings', () => {
    eq(frag.cleanList(['- 10 Pull-up', '', '  ', 'Back Squat', 'a\nb', 3, null]),
      { movements: ['10 Pull-up', 'Back Squat', 'a b'], rejected: 2 });
    eq(frag.cleanList(undefined), { movements: [], rejected: 0 });
  });
});

describe('set fragments — the committed fixture rows', () => {
  const seed = JSON.parse(readFileSync(join(root, 'fixtures/movement-sets.json'), 'utf8')).movement_sets as any[];
  it('there are three rows, none empty', () => {
    eq(seed.length, 3);
    for (const s of seed) ok(s.movements.length > 0, s.setId);
  });
  it('every entry of every row reads ok (legacy ids included)', () => {
    for (const s of seed) for (const e of s.movements) eq(rd.read(e).status, 'ok', `${s.setId}: ${e}`);
  });
  it('the fixtures cover both shapes: fragments with counts/loads and a legacy id row', () => {
    ok(seed.some((s) => s.movements.some((e: string) => /@/.test(e))), 'a fragment with a load');
    ok(seed.some((s) => s.movements.every((e: string) => /^[a-z0-9-]+$/.test(e))), 'a legacy id-only row');
  });
  it('a legacy row normalises to bare titles', () => {
    const legacy = seed.find((s) => s.movements.every((e: string) => /^[a-z0-9-]+$/.test(e)));
    for (const e of rd.normalizeAll(legacy.movements)) ok(!/^[a-z0-9-]+$/.test(e) || e.length < 3, e);
  });
});

// --- pocketbase.js payloads + mock /api (async, resolved before `it`) --------

type Call = { url: string; method: string; body: any };
const calls: Call[] = [];
const stash: Record<string, any> = {};
{
  const g = globalThis as any;
  const saved = { location: g.location, localStorage: g.localStorage, fetch: g.fetch };
  const store: Record<string, string> = {
    'wdl.pb-auth': JSON.stringify({ token: 'tok', record: { id: 'u1', handle: 'tester' } }),
  };
  g.location = { origin: 'http://test' };
  g.localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
  g.fetch = async (url: string, init: any = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined });
    return { ok: true, status: 200, statusText: 'OK', json: async () => ({ items: [], id: 'rec1' }) };
  };
  try {
    // @ts-ignore
    const pb = await import('../../../apps/shared/pocketbase.js');
    await pb.createSet({ name: 'Squat day', movements: ['- 5 Back Squat @ 100kg', '', 'Pull-up', 9 as any] });
    await pb.updateSet('rec1', { movements: ['10 Pull-up', '- ', '  - 8 Chin-up '] });
    await pb.updateSet('rec1', { description: 'untouched movements' });
    stash.create = calls.find((c) => c.method === 'POST')?.body;
    stash.patchMov = calls.filter((c) => c.method === 'PATCH')[0]?.body;
    stash.patchDesc = calls.filter((c) => c.method === 'PATCH')[1]?.body;
  } finally {
    g.location = saved.location; g.localStorage = saved.localStorage; g.fetch = saved.fetch;
    if (saved.location === undefined) delete g.location;
    if (saved.localStorage === undefined) delete g.localStorage;
  }
}

describe('set fragments — pocketbase.js payloads', () => {
  it('createSet sends cleaned fragments, ordered, with the namespaced setId', () => {
    eq(stash.create.movements, ['5 Back Squat @ 100kg', 'Pull-up']);
    eq(stash.create.setId, 'tester:squat-day');
    eq(stash.create.visibility, 'private');
  });
  it('updateSet cleans a movements patch', () => {
    eq(stash.patchMov.movements, ['10 Pull-up', '8 Chin-up']);
  });
  it('updateSet leaves a patch without movements alone', () => {
    eq(stash.patchDesc, { description: 'untouched movements' });
  });
});

const tmp = mkdtempSync(join(tmpdir(), 'wdl-ms1-'));
mkdirSync(join(tmp, 'fixtures'));
for (const f of ['movement-sets.json', 'users.json', 'workouts.json']) copyFileSync(join(root, 'fixtures', f), join(tmp, 'fixtures', f));
const api = createMockApi(tmp);
const server = createServer(async (req, res) => {
  const handled = await api(req, res, new URL(req.url!, 'http://x'));
  if (!handled) { res.writeHead(404); res.end(); }
});
await new Promise<void>((r) => server.listen(0, r));
const base = `http://127.0.0.1:${(server.address() as any).port}/api/collections/movement_sets/records`;
const http = async (path: string, init: any = {}) => {
  const res = await fetch(base + path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: 'tok', ...(init.headers ?? {}) }, body: init.body ? JSON.stringify(init.body) : undefined });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};
const mock: Record<string, any> = {};
try {
  mock.list = await http('?perPage=50');
  mock.created = await http('', { method: 'POST', body: { owner: 'u_mock_chris_0001', name: 'Mixed', setId: 'chris:mixed', visibility: 'private', movements: ['- 3 Deadlift @ 140kg', '', 'pull-up', 5] } });
  mock.patched = await http('/' + mock.created.body.id, { method: 'PATCH', body: { movements: ['10 Row', '', '- 2 Run'] } });
  mock.read = await http('/' + mock.created.body.id);
} finally { server.close(); }

describe('set fragments — mock /api movement_sets handler', () => {
  it('serves the seed rows as stored: fragments as fragments, legacy ids as ids', () => {
    const by = Object.fromEntries(mock.list.body.items.map((s: any) => [s.setId, s.movements]));
    eq(by['chris:squat-strength'][0], '5 Back Squat @ 100kg');
    ok(Object.values(by).some((m: any) => m.includes('air-squat')), 'legacy ids still served');
  });
  it('POST stores cleaned fragments in order (a legacy id string is kept as given)', () => {
    eq(mock.created.status, 200);
    eq(mock.created.body.movements, ['3 Deadlift @ 140kg', 'pull-up']);
  });
  it('PATCH cleans a movements patch, GET reads it back', () => {
    eq(mock.patched.body.movements, ['10 Row', '2 Run']);
    eq(mock.read.body.movements, ['10 Row', '2 Run']);
  });
});

describe('set fragments — un-ticking keeps typed lines', () => {
  const squat = catalogue.find((m) => m.id === 'back-squat');
  it('removes only lines nobody has added anything to', () => {
    const list = ['10 Back Squat', 'Back Squat', 'back-squat', '10 Back Squat @ 100kg', '400m Run', '5 Back Squat'];
    eq(rd.untick(list, squat), { next: ['10 Back Squat @ 100kg', '400m Run', '5 Back Squat'], kept: 2 });
  });
  it('removes nothing when every line for the movement is typed', () => {
    eq(rd.untick(['10 Back Squat @ 100kg'], squat), { next: ['10 Back Squat @ 100kg'], kept: 1 });
  });
});

describe('set fragments — import keeps repeated lines', () => {
  it('two identical entries stay two, in order', () => {
    eq(rd.importList(['10 Back Squat', '400m Run', '- 10 Back Squat', '']),
      ['10 Back Squat', '400m Run', '10 Back Squat']);
  });
});
