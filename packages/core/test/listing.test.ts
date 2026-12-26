/**
 * `public` is listed, `unlisted` opens by its link, `private` is its owner's
 * (DEC-045). Drives the apps' own client against the mock `/api`, which stands
 * in for the collection rules; the rules themselves are checked against a real
 * PocketBase when their migration changes (pb_migrations/README.md).
 */
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq } from './lib.ts';
// @ts-ignore a plain .mjs with no types
import { createMockApi } from '../../../scripts/mock-api.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = mkdtempSync(join(tmpdir(), 'wdl-listing-'));
mkdirSync(join(tmp, 'fixtures'));
copyFileSync(join(root, 'fixtures/users.json'), join(tmp, 'fixtures/users.json'));

const ME = 'u_mock_chris_0001', OTHER = 'org0crossfit001';
const rows = (key: string, extra: object) => [ME, OTHER].flatMap((owner) =>
  ['private', 'unlisted', 'public'].map((visibility) => {
    const who = owner === ME ? 'me' : 'other';
    return { id: `${who}${visibility}`.padEnd(15, '0'), owner, visibility, [key]: `${who}:${visibility}`, title: 'row', ...extra };
  }));
const write = (f: string, body: object) => writeFileSync(join(tmp, 'fixtures', f), JSON.stringify(body));
write('workouts.json', { workouts: rows('wdlId', { source: '10 Push-Ups' }) });
write('movement-sets.json', { movement_sets: rows('setId', { name: 'row', movements: [] }) });

const api = createMockApi(tmp);
const server = createServer(async (req, res) => {
  if (!await api(req, res, new URL(req.url!, 'http://x'))) { res.writeHead(404); res.end(); }
});
await new Promise<void>((r) => server.listen(0, r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const get = async (token: string, path: string) => {
  const res = await fetch(`${base}/api/collections/${path}`, token ? { headers: { Authorization: token } } : {});
  return { status: res.status, body: await res.json() as any };
};

const seen: Record<string, any> = {};
let pb: any;
const g = globalThis as any;
const saved = { location: g.location, localStorage: g.localStorage, fetch: g.fetch };
const realFetch = g.fetch;
try {
  for (const [who, token] of [['owner', 'tok'], ['guest', '']]) {
    for (const c of ['workouts', 'movement_sets']) {
      const list = await get(token, `${c}/records?perPage=50`);
      seen[`${who} lists ${c}`] = list.body.items.map((r: any) => r.id.replace(/0+$/, '')).sort();
      seen[`${who} opens ${c}`] = [];
      for (const r of ['meprivate', 'meunlisted', 'mepublic', 'otherprivate', 'otherunlisted', 'otherpublic']) {
        if ((await get(token, `${c}/records/${r.padEnd(15, '0')}`)).status === 200) seen[`${who} opens ${c}`].push(r);
      }
    }
  }
  // The client, signed out, following the links the apps make.
  g.location = { origin: base };
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  g.fetch = (url: string, init: any) => realFetch(url.startsWith('/') ? base + url : url, init);
  // @ts-ignore a fresh copy, because the module reads its sign-in once on load
  pb = await import('../../../apps/shared/pocketbase.js?listing');
  const tries = async (key: string) => { try { return (await pb.getByAnyId(key)).id; } catch (e: any) { return e.status; } };
  seen.byId = await tries('otherunlisted'.padEnd(15, '0'));
  seen.byName = await tries('other:unlisted');
  seen.publicByName = await tries('other:public');
  seen.search = (await pb.searchWorkouts('row')).map((r: any) => r.wdlId).sort();
  seen.sets = (await pb.listPublicSets()).map((r: any) => r.setId).sort();
} finally {
  server.close();
  Object.assign(g, saved);
  if (saved.location === undefined) delete g.location;
  if (saved.localStorage === undefined) delete g.localStorage;
}

describe('listing — public is listed, unlisted opens by its link', () => {
  for (const c of ['workouts', 'movement_sets']) {
    it(`${c}: signed out, a list holds public rows only`, () => {
      eq(seen[`guest lists ${c}`], ['mepublic', 'otherpublic']);
    });
    it(`${c}: signed in, a list adds all of your own`, () => {
      eq(seen[`owner lists ${c}`], ['meprivate', 'mepublic', 'meunlisted', 'otherpublic']);
    });
    it(`${c}: a record id opens anything that isn't private`, () => {
      eq(seen[`guest opens ${c}`], ['meunlisted', 'mepublic', 'otherunlisted', 'otherpublic']);
      eq(seen[`owner opens ${c}`], ['meprivate', 'meunlisted', 'mepublic', 'otherunlisted', 'otherpublic']);
    });
  }
  it('an unlisted workout resolves by record id and not by its readable name', () => {
    eq([seen.byId, seen.byName, seen.publicByName], ['otherunlisted00', 404, 'otherpublic0000']);
  });
  it('search and the public sets hold public rows only', () => {
    eq(seen.search, ['me:public', 'other:public']);
    eq(seen.sets.map((s: string) => s.split(':')[1]), ['public', 'public']);
  });
  it('linkKey is readable only where everyone can follow it', () => {
    eq(['public', 'unlisted', 'private'].map((visibility) => pb.linkKey({ id: 'rec', wdlId: 'a:b', visibility })), ['a:b', 'rec', 'rec']);
    eq(pb.linkKey({ id: 'rec', wdlId: null, visibility: 'public' }), 'rec');
  });
});
