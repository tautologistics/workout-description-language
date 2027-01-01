/**
 * `public` is listed, `unlisted` opens by its link, `private` is its owner's
 * (DEC-045). Of the public movement sets only an organization's are listed, and what an admin hides
 * or whose owner is blocked is its owner's alone (DEC-084). Drives the apps' own client against the mock `/api`, which stands
 * in for the collection rules; the rules themselves are checked against a real
 * PocketBase when their migration changes (pb_migrations/README.md).
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq } from './lib.ts';
// @ts-ignore a plain .mjs with no types
import { createMockApi } from '../../../scripts/mock-api.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = mkdtempSync(join(tmpdir(), 'wdl-listing-'));
mkdirSync(join(tmp, 'fixtures'));

const ME = 'u_mock_chris_0001', OTHER = 'org0crossfit001';
const rows = (key: string, extra: object) => [ME, OTHER].flatMap((owner) =>
  ['private', 'unlisted', 'public'].map((visibility) => {
    const who = owner === ME ? 'me' : 'other';
    return { id: `${who}${visibility}`.padEnd(15, '0'), owner, visibility, [key]: `${who}:${visibility}`, title: 'row', ...extra };
  }));
const person = (id: string, handle: string, over = {}) => ({ id, handle, org: false, admin: false, ...over });
const kept = (key: string, extra: object) => [
  { id: 'hidden000000000', owner: 'sam', hidden: true }, { id: 'minehidden00000', owner: ME, hidden: true },
  { id: 'blocked00000000', owner: 'eve' }, { id: 'strangers000000', owner: 'sam' },
].map((row) => ({ visibility: 'public', title: 'kept', name: 'kept', source: '- 1 Burpee', [key]: `x:${row.id}`, movements: [], ...extra, ...row }));
const write = (f: string, body: object) => writeFileSync(join(tmp, 'fixtures', f), JSON.stringify(body));
const { users } = JSON.parse(readFileSync(join(root, 'fixtures/users.json'), 'utf8'));
write('users.json', { users: [...users, person('sam', 'sam'), person('eve', 'eve', { blocked: true })] });
write('workouts.json', { workouts: [...rows('wdlId', { source: '10 Push-Ups' }), ...kept('wdlId', {})] });
write('movement-sets.json', { movement_sets: [...rows('setId', { name: 'row', movements: [] }), ...kept('setId', {}).filter((r) => r.id.startsWith('strangers'))] });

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
      seen[`${who} lists ${c}`] = list.body.items.filter((r: any) => (r.title ?? r.name) !== 'kept' && r.name !== 'kept').map((r: any) => r.id.replace(/0+$/, '')).sort();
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
  for (const [who, token] of [['owner', 'tok'], ['guest', '']]) {
    const list = await get(token, 'workouts/records?perPage=50');
    seen[`${who} finds`] = list.body.items.filter((r: any) => r.title === 'kept').map((r: any) => r.id.replace(/0+$/, '')).sort();
    seen[`${who} opens`] = [];
    for (const r of kept('wdlId', {})) if ((await get(token, `workouts/records/${r.id}`)).status === 200) seen[`${who} opens`].push(r.id.replace(/0+$/, ''));
    seen[`${who} lists strange sets`] = (await get(token, 'movement_sets/records?perPage=50')).body.items.filter((r: any) => r.name === 'kept').length;
  }
  // @ts-ignore a plain .js with no types
  seen.dialog = await import('../../../apps/shared/report.js');
} finally {
  server.close();
  Object.assign(g, saved);
  if (saved.location === undefined) delete g.location;
  if (saved.localStorage === undefined) delete g.localStorage;
}

describe('listing — public is listed, unlisted opens by its link', () => {
  for (const c of ['workouts', 'movement_sets']) {
    it(`${c}: signed out, a list holds public rows only`, () => {
      eq(seen[`guest lists ${c}`], c === 'workouts' ? ['mepublic', 'otherpublic'] : ['otherpublic']);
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
    eq(seen.sets.map((s: string) => s.split(':')[1]), ['public']);
  });
  it("a stranger's public set is in nobody else's list", () => {
    eq([seen['owner lists strange sets'], seen['guest lists strange sets']], [0, 0]);
  });
  it('what is hidden, or whose owner is blocked, is found and opened by its owner alone', () => {
    eq([seen['guest finds'], seen['guest opens']], [['strangers'], ['strangers']]);
    eq([seen['owner finds'], seen['owner opens']], [['minehidden', 'strangers'], ['minehidden', 'strangers']]);
  });
  it('the dialog and the server have the same reasons and the same address', () => {
    const server = createRequire(import.meta.url)(join(root, 'deploy/pocketbase/pb_hooks/lib/reports.js'));
    eq([seen.dialog.REASONS, seen.dialog.CONTACT], [server.REASONS, server.CONTACT]);
  });
  it('linkKey is readable only where everyone can follow it', () => {
    eq(['public', 'unlisted', 'private'].map((visibility) => pb.linkKey({ id: 'rec', wdlId: 'a:b', visibility })), ['a:b', 'rec', 'rec']);
    eq(pb.linkKey({ id: 'rec', wdlId: null, visibility: 'public' }), 'rec');
  });
});
