/**
 * An admin's save to an organization's workout keeps the organization's ID
 * (DEC-048), and what makes a save a new workout (DEC-059). Two halves: what the apps' client sends, seen on the wire because
 * the mock `/api` would correct a wrong ID, and the hook's choice of handle. The
 * collection rule is checked against a real PocketBase (pb_migrations/README.md).
 */
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore a plain .mjs with no types
import { createMockApi } from '../../../scripts/mock-api.mjs';
import { describe as facts } from '../src/describe.ts';
// @ts-ignore
import { factsOf } from '../../../apps/shared/facts.js';
// @ts-ignore
import { LIBRARIES } from '../../../apps/shared/libraries.js';
// @ts-ignore
import { savePlan, withIdHandle } from '../../../apps/shared/workout-id.js';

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
  await pb.update(one, { source: text('crossfit:one'), title: 'New Title' }, { org });
  await pb.update(one, { source: text('chris:one') }, { org });
  await pb.update(one, { source: text('crossfit:two') }, { org });
  await pb.update(one, { source: text('') }, { org });
  await pb.create({ source: text('crossfit:one') });
  await pb.update('mine'.padEnd(15, '0'), { source: text('crossfit:mine') });
  for (const [i, [line, to]] of cleared.entries()) {
    await pb.update(to ? one : 'mine'.padEnd(15, '0'), { source: `${line}\n\n# Cleared ${i + 1}\n\n- 12 Push-Ups\n` }, { org: to });
  }
  await pb.create({ source: '@id crossfit\n\n# Cleared copy\n\n- 12 Push-Ups\n' });
  await pb.create({ source: text('chris:added'), org });
  await pb.create({ source: text('crossfit:two'), org });
  await pb.update(one, { source: text('crossfit:elsewhere') }, { org, wdlId: 'crossfit:kept' });
  await pb.update('mine'.padEnd(15, '0'), { source: text('') }, { org: null, wdlId: 'chris:kept' });
  await pb.update(one, { source: text('chris:facts') }, { org, describe: facts });
  await pb.create({ source: text('facts'), describe: facts });
  await pb.update(one, { title: 'Only a title' }, { org, describe: facts });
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

describe('a save — what the browse page filters by goes with it', () => {
  const [over, added, renamed] = sent.slice(-3);
  it('and is of the text as it is sent, with the ID it was given', () => {
    eq(over.facts.moves, [['Push-Up']]);
    ok(over.source.startsWith('@id crossfit:'), 'not the text that was handed in');
    for (const body of [over, added]) eq(factsOf(body), body.facts);
  });
  it('but not with a new title alone, or from a page that has no movements to name', () => {
    eq(Object.keys(renamed), ['title']);
    ok(!('facts' in sent[0]));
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

describe('org save — a new one, and an ID to keep', () => {
  const [added, taken, kept, mine] = sent.slice(6 + cleared.length + 1);
  it('a new one under an organization is the organization\'s, and public', () => {
    eq([added.owner, added.wdlId, added.visibility], [org.id, 'crossfit:added', 'public']);
    eq(taken.wdlId, 'crossfit:two-2');
    eq([sent[4].owner, sent[4].visibility], [me.id, 'private']);
  });
  it('a save told the ID it has keeps it, whatever the text says', () => {
    eq([kept.wdlId, kept.source.split('\n')[0], mine.wdlId], ['crossfit:kept', '@id crossfit:kept', 'chris:kept']);
  });
});

describe('org save — what a save will do (DEC-059)', () => {
  const doc = (id: string, title = 'Old Title') => `${id && `@id ${id}\n\n`}# ${title}\n\n- 10 Push-Ups\n`;
  const theirs = { wdlId: 'crossfit:old', org };
  const own = { wdlId: 'chris:old', org: undefined };
  const plan = (text: string, open: any = null, saved = open ? doc(open.wdlId) : '', admin = true) => {
    const p = savePlan(text, { open, saved, handle: 'chris', admin });
    return `${p.isNew ? 'new' : 'over'} ${p.wdlId}`;
  };
  it('saves over the open one while the ID is the same, whatever the title', () => {
    eq([theirs, own].map((o) => plan(doc(o.wdlId, 'New Title'), o)), ['over crossfit:old', 'over chris:old']);
  });
  it('makes a new one when the ID is another, or gone', () => {
    eq(['crossfit:b', 'b', 'crossfit', 'crossfit:', ''].map((id) => plan(doc(id, 'New Title'), theirs)),
      ['new crossfit:b', 'new crossfit:b', 'new crossfit:new-title', 'new crossfit:new-title', 'new crossfit:new-title']);
    eq(['chris:b', 'chris', ''].map((id) => plan(doc(id, 'New Title'), own)), ['new chris:b', 'new chris:new-title', 'new chris:new-title']);
  });
  it('clearing an ID that comes out the same is no change', () => eq(plan(doc('', 'Old'), theirs), 'over crossfit:old'));
  it('goes to the account whose prefix is written, and makes a new one there', () => {
    eq([plan(doc('chris:old'), theirs), plan(doc('hyrox:old'), theirs), plan(doc('crossfit:old'), own), plan(doc('crossfit:x')), plan(doc('tabata'))],
      ['new chris:old', 'new hyrox:old', 'new crossfit:old', 'new crossfit:x', 'new tabata:old-title']);
  });
  it('also when the text was saved as the user\'s own before that was possible', () => {
    // What the builder left on screen, and in a kept draft: the row is the user's, the line still names the organization.
    const kept = { wdlId: 'chris:test', org: null };
    const text = doc('crossfit:test');
    eq(plan(text, kept, text), 'new crossfit:test');
    eq(plan(doc('crossfit:other'), kept, text), 'new crossfit:other');
    eq(plan(withIdHandle(text, 'chris', ['chris']), kept, text), 'over chris:test');
  });
  it('picking an account always lands on it', () => {
    for (const open of [null, theirs, own, { wdlId: 'chris:old-2', org: null }, { wdlId: '', org: null }]) {
      for (const line of ['', 'old', 'crossfit', 'crossfit:old', 'chris:old', 'hyrox:x', 'ann:old']) {
        for (const saved of ['', 'crossfit:old', 'chris:old']) {
          for (const to of ['chris', ...LIBRARIES.map((l: any) => l.handle)]) {
            const { org: at, unmet } = savePlan(withIdHandle(doc(line), to, ['chris']), { open, saved: doc(saved), handle: 'chris', admin: true });
            eq([at?.handle ?? 'chris', unmet], [to, '']);
          }
        }
      }
    }
  });
  it('says which prefix it can\'t honor', () => {
    const unmet = (id: string, admin: boolean, open: any = null) => savePlan(doc(id), { open, handle: 'chris', admin }).unmet;
    eq([unmet('crossfit:x', true), unmet('chris:x', false), unmet('x', false), unmet('', true)], ['', '', '', '']);
    eq([unmet('crossfit:x', false), unmet('crossfit', false), unmet('ann:x', true), unmet('cross fit:x', true, theirs)], ['crossfit', 'crossfit', 'ann', 'cross-fit']);
  });
  it('a prefix nobody here has doesn\'t move it', () => eq([plan(doc('ann:old'), theirs), plan(doc('ann:x'))], ['over crossfit:old', 'new chris:x']));
  it('is the user\'s own for everyone who is no admin', () => {
    eq([plan(doc('crossfit:x'), null, '', false), plan(doc('crossfit:old'), own, undefined, false)], ['new chris:x', 'over chris:old']);
  });
  it('a text stored under another ID than it asks for stays where it is', () => {
    const took2 = { wdlId: 'crossfit:old-2', org };
    eq(plan(doc('crossfit:old', 'New'), took2, doc('crossfit:old')), 'over crossfit:old-2');
    eq(plan(doc('', 'New'), own, doc('')), 'over chris:old');
    eq(plan(doc('fran'), { wdlId: '', org: undefined }, doc('fran')), 'over chris:fran');
  });
  it('picking an account writes its prefix and leaves the rest', () => {
    eq([doc('x:old'), doc('crossfit'), doc('fran'), '- 5 Burpees\n'].map((t) => withIdHandle(t, 'hyrox', ['chris']).match(/^@id.*/m)[0]),
      ['@id hyrox:old', '@id hyrox:', '@id hyrox:fran', '@id hyrox:']);
  });
});

describe('org save — the handle the server binds an ID to', () => {
  const { boundHandle, keyError } = createRequire(import.meta.url)('../../../deploy/pocketbase/pb_hooks/lib/guards.js');
  const rec = (f: Record<string, string>) => ({ id: f.id, getString: (k: string) => f[k] ?? '' });
  const app = { findRecordById: (_: string, id: string) => rec({ id, handle: LIBRARIES.find((l: any) => l.id === id).handle }) };
  const bound = (stored: Record<string, string>) => boundHandle(app, rec(me as any), { original: () => rec(stored), ...rec({}) });
  it('is the row\'s owner\'s, or the writer\'s where rows have no owner', () => {
    eq([bound({ owner: org.id }), bound({ owner: me.id }), bound({ user: 'someone' })], ['crossfit', 'chris', 'chris']);
  });
  it('is the new owner\'s on a row that had none yet', () => {
    const added = (owner: string) => boundHandle(app, rec(me as any), { original: () => rec({}), ...rec({ owner }) });
    eq([added(org.id), added(me.id), added('')], ['crossfit', 'chris', 'chris']);
  });
  it('refuses any other prefix', () => {
    eq(['crossfit:a', 'chris:a', 'crossfitx:a'].map((k) => keyError('wdlId', k, 'crossfit') === null), [true, false, false]);
  });
});
