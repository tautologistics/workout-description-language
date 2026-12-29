/**
 * An admin's save to an organization's workout keeps the organization's ID
 * (DEC-048). Two halves: what the apps' client sends, seen on the wire because
 * the mock `/api` would correct a wrong ID, and the hook's choice of handle. The
 * collection rule is checked against a real PocketBase (pb_migrations/README.md).
 */
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq } from './lib.ts';
// @ts-ignore a plain .mjs with no types
import { createMockApi } from '../../../scripts/mock-api.mjs';
// @ts-ignore
import { LIBRARIES } from '../../../apps/shared/libraries.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = mkdtempSync(join(tmpdir(), 'wdl-org-save-'));
mkdirSync(join(tmp, 'fixtures'));
copyFileSync(join(root, 'fixtures/users.json'), join(tmp, 'fixtures/users.json'));

const org = LIBRARIES.find((l: any) => l.handle === 'crossfit');
const me = { id: 'u_mock_chris_0001', handle: 'chris', admin: true };
// What is left on the line when the rest of an ID is deleted, and the ID a save then gets.
const cleared = [
  ['@id crossfit', org, 'crossfit:cleared-1'],
  ['@id CrossFit ', org, 'crossfit:cleared-2'],
  ['@id crossfit:', org, 'crossfit:cleared-3'],
  ['@id', org, 'crossfit:cleared-4'],
  ['@id chris', org, 'crossfit:cleared-5'],
  ['@id chris', undefined, 'chris:cleared-6'],
  ['@id crossfit', undefined, 'chris:cleared-7'],
  ['@id breakfast-club', undefined, 'chris:cleared-8'],
  // A slug on its own is still a slug, and so is a handle where the slug goes.
  ['@id fran', undefined, 'chris:fran'],
  ['@id crossfit:crossfit', org, 'crossfit:crossfit'],
] as const;
const row = (id: string, owner: string, wdlId: string) =>
  ({ id: id.padEnd(15, '0'), owner, wdlId, title: 'T', visibility: 'public', source: `@id ${wdlId}\n\n# T\n\n- 10 Push-Ups\n` });
writeFileSync(join(tmp, 'fixtures/workouts.json'), JSON.stringify({ workouts: [
  row('one', org.id, 'crossfit:one'), row('two', org.id, 'crossfit:two'), row('mine', me.id, 'chris:mine'),
] }));

const api = createMockApi(tmp);
const server = createServer(async (req, res) => {
  if (!await api(req, res, new URL(req.url!, 'http://x'))) { res.writeHead(404); res.end(); }
});
await new Promise<void>((r) => server.listen(0, r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;

const sent: any[] = [];
const g = globalThis as any;
const saved = { location: g.location, localStorage: g.localStorage, fetch: g.fetch };
const realFetch = g.fetch;
try {
  g.location = { origin: base };
  g.localStorage = { getItem: () => JSON.stringify({ token: 'tok', record: me }), setItem() {}, removeItem() {} };
  g.fetch = (url: string, init: any) => {
    if (init?.body) sent.push(JSON.parse(init.body));
    return realFetch(url.startsWith('/') ? base + url : url, init);
  };
  // @ts-ignore a fresh copy, because the module reads its sign-in once on load
  const pb = await import('../../../apps/shared/pocketbase.js?org-save');
  const one = 'one'.padEnd(15, '0');
  const text = (id: string) => `${id && `@id ${id}\n\n`}# New Title\n\n- 12 Push-Ups\n`;
  await pb.update(one, { source: text('crossfit:one'), title: 'New Title' }, org);
  await pb.update(one, { source: text('chris:one') }, org);
  await pb.update(one, { source: text('crossfit:two') }, org);
  await pb.update(one, { source: text('') }, org);
  await pb.create({ source: text('crossfit:one') });
  await pb.update('mine'.padEnd(15, '0'), { source: text('crossfit:mine') });
  for (const [i, [line, to]] of cleared.entries()) {
    await pb.update(to ? one : 'mine'.padEnd(15, '0'), { source: `${line}\n\n# Cleared ${i + 1}\n\n- 12 Push-Ups\n` }, to);
  }
  await pb.create({ source: '@id crossfit\n\n# Cleared copy\n\n- 12 Push-Ups\n' });
} finally {
  server.close();
  rmSync(tmp, { recursive: true, force: true });
  Object.assign(g, saved);
  if (saved.location === undefined) delete g.location;
  if (saved.localStorage === undefined) delete g.localStorage;
}

describe('org save — the ID an admin\'s save is sent under', () => {
  const ids = sent.map((b) => b.wdlId);
  it('stays the organization\'s, and a new title doesn\'t move it', () => {
    eq(sent[0], { source: '@id crossfit:one\n\n# New Title\n\n- 12 Push-Ups\n', title: 'New Title', wdlId: 'crossfit:one' });
  });
  it('is under the organization\'s handle whatever prefix the text has', () => eq(ids[1], 'crossfit:one'));
  it('steps aside for another of the organization\'s workouts', () => eq(ids[2], 'crossfit:two-2'));
  it('comes from the title once the @id line is gone', () => eq(ids[3], 'crossfit:new-title'));
  it('is the signed-in user\'s for a copy and for their own workout', () => {
    eq([ids[4], sent[4].owner, ids[5]], ['chris:one', me.id, 'chris:mine']);
  });
});

describe('org save — an ID with only its prefix left', () => {
  const rest = sent.slice(6);
  for (const [i, [line, to, id]] of cleared.entries()) {
    it(`\`${line}\` ${to ? 'on the organization\'s' : 'on your own'} is saved as ${id}`, () => {
      eq([rest[i].wdlId, rest[i].source.split('\n')[0]], [id, `@id ${id}`]);
    });
  }
  it('a copy gets its ID from the title too', () => eq(rest[cleared.length].wdlId, 'chris:cleared-copy'));
});

describe('org save — the handle the server binds an ID to', () => {
  const { boundHandle, keyError } = createRequire(import.meta.url)('../../../deploy/pocketbase/pb_hooks/lib/guards.js');
  const rec = (f: Record<string, string>) => ({ id: f.id, getString: (k: string) => f[k] ?? '' });
  const app = { findRecordById: (_: string, id: string) => rec({ id, handle: LIBRARIES.find((l: any) => l.id === id).handle }) };
  const bound = (stored: Record<string, string>) => boundHandle(app, rec(me as any), { original: () => rec(stored) });
  it('is the row\'s owner\'s, or the writer\'s where rows have no owner', () => {
    eq([bound({ owner: org.id }), bound({ owner: me.id }), bound({ user: 'someone' })], ['crossfit', 'chris', 'chris']);
  });
  it('refuses any other prefix', () => {
    eq(['crossfit:a', 'chris:a', 'crossfitx:a'].map((k) => keyError('wdlId', k, 'crossfit') === null), [true, false, false]);
  });
});
