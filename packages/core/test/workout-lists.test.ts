/**
 * The builder's Workouts lists: your own with the last saved on top, and a library
 * from A to Z, whole. Drives the apps' own client, signed in, against the mock `/api`.
 */
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq } from './lib.ts';
// @ts-ignore a plain .mjs with no types
import { createMockApi } from '../../../scripts/mock-api.mjs';
// @ts-ignore plain browser module with no types
import { LIBRARIES, libraryNamed } from '../../../apps/shared/libraries.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = mkdtempSync(join(tmpdir(), 'wdl-lists-'));
mkdirSync(join(tmp, 'fixtures'));
copyFileSync(join(root, 'fixtures/users.json'), join(tmp, 'fixtures/users.json'));

const ME = 'u_mock_chris_0001';
const id = (handle: string) => LIBRARIES.find((l: any) => l.handle === handle).id;
let n = 0;
/** Each row is saved a minute after the one before it. */
const row = (owner: string, wdlId: string | null, title: string, visibility = 'public') => ({
  id: `row${++n}`.padEnd(15, '0'), owner, wdlId, title, visibility, source: '10 Push-Ups',
  updated: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString().replace('T', ' '),
});
const many = Array.from({ length: 230 }, (_, i) => row(id('breakfast-club'), `breakfast-club:w${i}`, `Workout ${230 - i}`));
writeFileSync(join(tmp, 'fixtures/workouts.json'), JSON.stringify({ workouts: [
  row(ME, 'me:bravo', 'Bravo', 'private'), row(ME, 'me:alpha', 'Alpha', 'private'), row(ME, 'me:crossfit', 'Crossfit: my own'),
  row(id('crossfit'), 'crossfit:zulu', 'Zulu'), row(id('crossfit'), 'crossfit:twelve', '12 Rounds'),
  row(id('crossfit'), 'crossfit:delta', 'delta'), row(id('crossfit'), 'crossfit:five', '5 Rounds'),
  row(id('crossfit'), 'crossfit:echo', 'Écho'), row(id('crossfit'), 'crossfit:charlie', ''), row(id('crossfit'), 'crossfit:foxtrot', 'Foxtrot'),
  row(id('crossfit'), 'crossfit:secret', 'Not listed', 'unlisted'), row(id('hyrox'), 'hyrox:row', 'Row'), ...many,
] }));

const api = createMockApi(tmp);
const server = createServer(async (req, res) => {
  if (!await api(req, res, new URL(req.url!, 'http://x'))) { res.writeHead(404); res.end(); }
});
await new Promise<void>((r) => server.listen(0, r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;

const seen: Record<string, string[]> = {};
const g = globalThis as any;
const saved = { location: g.location, localStorage: g.localStorage, fetch: g.fetch };
const realFetch = g.fetch;
try {
  g.location = { origin: base };
  const auth = JSON.stringify({ token: 'tok', record: { id: ME, handle: 'me', admin: true } });
  g.localStorage = { getItem: (k: string) => (k === 'wdl.pb-auth' ? auth : null), setItem() {}, removeItem() {} };
  g.fetch = (url: string, init: any) => realFetch(url.startsWith('/') ? base + url : url, init);
  // @ts-ignore a fresh copy, because the module reads its sign-in once on load
  const pb = await import('../../../apps/shared/pocketbase.js?lists');
  const names = (rows: any[]) => rows.map((r) => r.title || r.wdlId);
  seen.mine = names(await pb.listMine());
  for (const q of ['crossfit:', ' CrossFit: ', 'crossfit:f', 'breakfast-club:', 'crossfit', 'Crossfit: my']) seen[q] = names(await pb.searchWorkouts(q));
} finally {
  server.close();
  Object.assign(g, saved);
  if (saved.location === undefined) delete g.location;
  if (saved.localStorage === undefined) delete g.localStorage;
}

describe('workout lists — the order', () => {
  it('your own have the last saved on top', () => {
    eq(seen.mine, ['Crossfit: my own', 'Alpha', 'Bravo']);
  });
  it('a library goes from A to Z, and holds what is public and its own', () => {
    eq(seen['crossfit:'], ['5 Rounds', '12 Rounds', 'crossfit:charlie', 'delta', 'Écho', 'Foxtrot', 'Zulu']);
    eq(seen[' CrossFit: '], seen['crossfit:']);
  });
  it('a search inside a library keeps that order', () => {
    eq(seen['crossfit:f'], ['5 Rounds', 'Foxtrot']);
  });
  it('a library of several pages is there whole', () => {
    eq(seen['breakfast-club:'], Array.from({ length: 230 }, (_, i) => `Workout ${i + 1}`));
  });
  it('any other search has the last saved on top', () => {
    eq(seen.crossfit, ['Foxtrot', 'crossfit:charlie', 'Écho', '5 Rounds', 'delta', '12 Rounds', 'Zulu', 'Crossfit: my own']);
  });
  it('a title that begins like a library is still found', () => {
    eq(seen['Crossfit: my'], ['Crossfit: my own']);
  });
  it('only a prefix names a library', () => {
    eq(['hyrox:', 'HYROX:row', 'hyrox', 'my hyrox:', 'chris:hyrox', ''].map((q) => libraryNamed(q)?.handle), ['hyrox', 'hyrox', undefined, undefined, undefined, undefined]);
  });
});
