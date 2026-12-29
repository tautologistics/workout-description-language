/**
 * Who may add a workout, and to whom (DEC-059), and who sees a session (DEC-065), asked
 * of a real PocketBase with this directory's migrations and hooks on an empty data
 * directory. The mock `/api` lets most things through, so it can't say.
 *
 *   WDL_TEST_POCKETBASE=<binary> node --test deploy/pocketbase/pb_rules.test.mjs      (make test:deploy)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const binary = process.env.WDL_TEST_POCKETBASE;
const HERE = import.meta.dirname;
const base = 'http://127.0.0.1:18097';
const ORG = 'org0crossfit001';

/** A PocketBase of its own for one test: `send`, the superuser's token, and `person`, who makes an account. */
async function pocketbase(ask) {
  const dir = mkdtempSync(join(tmpdir(), 'wdl-rules-'));
  const dirs = ['--dir', join(dir, 'pb_data'), '--migrationsDir', join(HERE, 'pb_migrations'), '--hooksDir', join(HERE, 'pb_hooks')];
  const root = { identity: 'root@example.com', password: 'throwaway-1234' };
  execFileSync(binary, ['superuser', 'upsert', root.identity, root.password, ...dirs], { stdio: 'ignore' });
  const server = spawn(binary, ['serve', '--http', base.slice(7), ...dirs], { stdio: 'ignore' });
  const send = async (method, path, token, body) => {
    const res = await fetch(`${base}/api/collections/${path}`, {
      method, body: body && JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(token && { authorization: token }) },
    });
    return { status: res.status, ...(res.status === 204 ? {} : await res.json()) };
  };
  try {
    for (let i = 0; ; i++) {
      if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break;
      assert.ok(i < 100, 'PocketBase did not start');
      await new Promise((done) => setTimeout(done, 100));
    }
    const { token: su } = await send('POST', '_superusers/auth-with-password', null, root);
    const person = async (handle, admin) => {
      const password = 'throwaway-1234';
      const rec = await send('POST', 'users/records', su, { email: `${handle}@example.com`, password, passwordConfirm: password, handle, admin });
      return { id: rec.id, token: (await send('POST', `users/impersonate/${rec.id}`, su, {})).token };
    };
    await ask({ send, su, person });
  } finally {
    const gone = new Promise((done) => server.once('exit', done));
    server.kill();
    await gone;
    rmSync(dir, { recursive: true, force: true });
  }
}
const real = { skip: !binary && 'no WDL_TEST_POCKETBASE' };

test('an admin may add a public workout to an organization, and nobody gets more than that', real, () => pocketbase(async ({ send, su, person }) => {
  const boss = await person('boss', true);
  const user = await person('someone', false);
  assert.ok(boss.token && user.token);

  const rows = async () => (await send('GET', 'workouts/records?perPage=200', su)).items;
  /** What became of an add: the new row's owner and ID, or `null` for one refused with nothing written. */
  const add = async (who, over) => {
    const before = (await rows()).length;
    const res = await send('POST', 'workouts/records', who?.token, {
      owner: ORG, title: 'T', source: '# T\n\n- 10 Push-Ups\n', wdlId: 'crossfit:t', visibility: 'public', ...over,
    });
    const after = await rows();
    assert.equal(after.length - before, res.status === 200 ? 1 : 0);
    if (res.status !== 200) { assert.ok([400, 403].includes(res.status), String(res.status)); return null; }
    const row = after.find((r) => r.id === res.id);
    await send('DELETE', `workouts/records/${row.id}`, su);
    return [row.owner, row.wdlId, row.visibility];
  };

  assert.deepEqual(await add(boss, {}), [ORG, 'crossfit:t', 'public']);
  for (const [what, over] of Object.entries({
    private: { visibility: 'private' }, unlisted: { visibility: 'unlisted' }, 'visibility left out': { visibility: undefined },
    removed: { deleted: '2026-01-01 00:00:00.000Z' }, 'no ID': { wdlId: '' }, 'their own prefix': { wdlId: 'boss:t' },
    'another organization\'s prefix': { wdlId: 'hyrox:t' }, 'a longer prefix': { wdlId: 'crossfitx:t' },
    'another person\'s': { owner: user.id, wdlId: 'someone:t' }, 'no owner': { owner: '' }, 'an owner that isn\'t there': { owner: 'nobody000000000' },
    'two owners': { owner: [ORG, boss.id] },
  })) assert.equal(await add(boss, over), null, `admin: ${what}`);

  for (const [who, as] of [['a user', user], ['a guest', null], ['a bad token', { token: 'nonsense' }]]) {
    for (const over of [{}, { wdlId: 'someone:t' }, { 'owner+': ORG, owner: user.id }, { '@request.auth.admin': true, admin: true }]) {
      const got = await add(as, over);
      assert.ok(got === null || got[0] === user.id, `${who}: ${JSON.stringify(over)} -> ${got}`);
    }
  }
  // A user can't make themselves an admin, and their own workouts are as before.
  await send('PATCH', `users/records/${user.id}`, user.token, { admin: true });
  assert.equal(await add(user, {}), null);
  for (const [who, handle] of [[boss, 'boss'], [user, 'someone']]) {
    for (const visibility of ['private', 'unlisted', 'public']) {
      assert.deepEqual(await add(who, { owner: who.id, wdlId: `${handle}:t`, visibility }), [who.id, `${handle}:t`, visibility]);
    }
    assert.equal(await add(who, { owner: who.id, wdlId: 'crossfit:t' }), null);
  }
  // A set can't be added to an organization: only workouts got the new case.
  const set = await send('POST', 'movement_sets/records', boss.token, { owner: ORG, name: 'S', setId: 'crossfit:s', movements: ['a'], visibility: 'public' });
  assert.equal(set.status, 400);
  // What was added is the organization's: the admin may edit it and not remove it.
  const mine = await send('POST', 'workouts/records', boss.token, { owner: ORG, title: 'T', source: '# T\n', wdlId: 'crossfit:kept', visibility: 'public' });
  assert.equal((await send('PATCH', `workouts/records/${mine.id}`, boss.token, { title: 'U' })).title, 'U');
  assert.equal((await send('DELETE', `workouts/records/${mine.id}`, boss.token)).status, 404);
}));

test('a session is its owner\'s alone until it is shared, and then only what was written for others', real, () => pocketbase(async ({ send, su, person }) => {
  const ann = await person('ann-lee', false);
  const others = { 'another user': (await person('bob', false)).token, 'an admin': (await person('boss', true)).token, 'a guest': null, 'a bad token': 'nonsense' };
  const SOURCE = 'result: x\ndate: 2026-12-27 18:05\nnotes: SECRET\n';
  const SHARED = 'result: x\ndate: 2026-12-27\n';
  const make = async (over) => send('POST', 'sessions/records', ann.token, { owner: ann.id, sessionId: `s${Math.random()}`, at: '2026-12-27T23:05:00Z', source: SOURCE, ...over });
  const change = (id, body, token = ann.token) => send('PATCH', `sessions/records/${id}${body.shared ? '?share=yes' : ''}`, token, body);
  const seen = async (token) => (await send('GET', 'public_sessions/records?perPage=200', token)).items.map((r) => r.id).sort();
  const nobody = async (id, why) => {
    for (const [who, token] of Object.entries({ ...others, 'the owner': ann.token })) {
      assert.ok(!(await seen(token)).includes(id), `${why}: listed for ${who}`);
      assert.equal((await send('GET', `public_sessions/records/${id}`, token)).status, 404, `${why}: opens for ${who}`);
    }
  };

  const kept = await make({});
  const open = await make({ shared: SHARED });
  assert.deepEqual([kept.shared, open.shared], ['', SHARED]);
  await nobody(kept.id, 'private');

  for (const [who, token] of Object.entries(others)) {
    assert.deepEqual(await seen(token), [open.id], who);
    const row = await send('GET', `public_sessions/records/${open.id}?expand=owner,sessions_via_id`, token);
    const { status, collectionId, ...rest } = row;
    assert.deepEqual(rest, { id: open.id, handle: 'ann-lee', source: SHARED, collectionName: 'public_sessions' }, who);
    // The private collection still opens for nobody else, shared or not.
    assert.deepEqual((await send('GET', 'sessions/records', token)).items ?? [], [], who);
    for (const id of [kept.id, open.id]) {
      assert.equal((await send('GET', `sessions/records/${id}`, token)).status, 404, who);
      for (const body of [{ shared: SHARED }, { source: 'x', shared: 'x' }, { deleted: '2026-01-01' }]) assert.equal((await change(id, body, token)).status, 404, who);
      assert.equal((await send('DELETE', `sessions/records/${id}`, token)).status, 404, who);
    }
    // Nor by asking about it: a filter or a sort that reaches another collection, or a column that isn't there.
    for (const probe of ['owner.email ~ "ann"', 'owner = "' + ann.id + '"', '@collection.sessions.source ~ "SECRET"', '@collection.sessions.id ?= id && @collection.sessions.source ?~ "SECRET"',
      '@collection.users.email ?~ "ann"', 'sessions_via_owner.source ~ "SECRET"', 'sessionId != ""', 'at > "2020-01-01"', 'shared != ""', 'created > "2020-01-01"']) {
      const got = await send('GET', `public_sessions/records?filter=${encodeURIComponent(probe)}`, token);
      assert.ok(got.status >= 400, `${who}: ${probe} -> ${got.status}`);
    }
    for (const key of ['at', 'owner', 'created', 'sessionId']) assert.equal((await send('GET', `public_sessions/records?sort=${key}`, token)).status, 400, `${who}: sort ${key}`);
    for (const [m, at, body] of [['POST', '', { handle: 'ann-lee', source: 'x' }], ['PATCH', `/${open.id}`, { source: 'x' }], ['DELETE', `/${open.id}`]]) {
      assert.ok((await send(m, `public_sessions/records${at}`, token, body)).status >= 400, `${who}: ${m}`);
    }
    // The setting, and the rest of the account, are the person's own.
    assert.equal((await send('GET', `users/records/${ann.id}`, token)).status, 404, who);
  }
  assert.equal((await send('GET', `public_sessions/records?filter=${encodeURIComponent('handle="ann-lee"')}`)).items.length, 1);
  assert.equal((await send('GET', `public_sessions/records?filter=${encodeURIComponent('handle="bob"')}`)).items.length, 0);

  // The sessions of one workout, asked for the way the apps do (DEC-070): the filter leans on how
  // PocketBase reads a pattern with a line break in it.
  {
    const bob = await person('bob-two', false);
    const did = async (who, shared) => (await send('POST', 'sessions/records', who.token, { owner: who.id, sessionId: `w${Math.random()}`, at: '2026-12-27T23:05:00Z', source: 'result: crossfit:fran\n', shared })).id;
    const fran = 'result: crossfit:fran\ndate: 2026-12-27\n';
    const theirs = [await did(ann, fran), await did(ann, 'result: crossfit:fran\n'), await did(bob, fran)];
    const rest = [await did(bob, ''), await did(bob, 'result: crossfit:fran-2\ndate: 2026-12-27\n'), await did(bob, 'result: hyrox:fran\n\nsnapshot:\n  result: crossfit:fran\n')];
    globalThis.location = { origin: base };
    globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    const plain = globalThis.fetch;
    globalThis.fetch = (u, o) => plain(String(u).startsWith('/') ? base + u : u, o);
    try {
      const pb = await import('../../apps/shared/pocketbase.js');
      assert.deepEqual((await pb.listWorkoutSessions('crossfit:fran')).map((r) => r.id), [...theirs].sort());
      assert.deepEqual(await pb.countWorkoutSessions('crossfit:fran'), { sessions: 3, people: 2 });
      assert.deepEqual(await pb.countWorkoutSessions('crossfit:fran-2'), { sessions: 1, people: 1 });
      assert.deepEqual(await pb.countWorkoutSessions('crossfit:fra'), { sessions: 0, people: 0 });
    } finally {
      globalThis.fetch = plain;
      delete globalThis.location;
      delete globalThis.localStorage;
    }
    for (const id of [...theirs, ...rest]) for (const who of [ann, bob]) await change(id, { deleted: '2026-12-29T00:00:00Z' }, who.token);
  }

  // An app that doesn't know about sharing can't correct a shared session and leave the old one on show.
  assert.equal((await change(open.id, { source: 'result: y\n' })).status, 404);
  assert.equal((await change(open.id, { source: 'result: y\n', shared: 'result: y\n' })).status, 200);
  assert.equal((await send('GET', `public_sessions/records/${open.id}`)).source, 'result: y\n');
  assert.equal((await change(kept.id, { source: 'result: y\n' })).status, 200);

  // A private one goes public only when that is asked for, and not by a correction that thinks it still is.
  for (const query of ['', '?share=', '?share=no']) {
    assert.equal((await send('PATCH', `sessions/records/${kept.id}${query}`, ann.token, { source: 'result: z\n', shared: 'result: z\n' })).status, 404, query);
  }
  for (const shared of ['', null]) assert.equal((await send('PATCH', `sessions/records/${kept.id}`, ann.token, { source: 'result: z\n', shared })).status, 200);
  await nobody(kept.id, 'corrected');

  // The list is in the order of the ids, which says nothing about when.
  const many = [];
  for (let i = 0; i < 12; i++) many.push((await make({ shared: SHARED })).id);
  const order = (await send('GET', 'public_sessions/records?perPage=200')).items.map((r) => r.id);
  assert.deepEqual(order, [...order].sort());
  for (const id of many) await change(id, { deleted: '2026-12-29T00:00:00Z' });

  // One deleted is not brought back by a save that had been waiting, and is by one somebody presses.
  const late = { owner: ann.id, sessionId: 'late', at: '2026-12-27T23:05:00Z', source: SOURCE, shared: SHARED };
  const first = await send('POST', 'sessions/records?again=yes', ann.token, late);
  assert.equal(first.status, 200);
  await change(first.id, { deleted: '2026-12-29T00:00:00Z' });
  const refused = await send('POST', 'sessions/records?again=yes', ann.token, late);
  assert.deepEqual([refused.status, refused.data.sessionId.code], [400, 'session_deleted']);
  const pressed = await send('POST', 'sessions/records', ann.token, late);
  assert.equal(pressed.status, 200);
  await change(pressed.id, { deleted: '2026-12-29T00:00:00Z' });

  // Private again, and deleted: gone at once, from the list and by its address.
  await change(open.id, { shared: '' });
  await nobody(open.id, 'made private again');
  await change(open.id, { shared: SHARED });
  assert.deepEqual(await seen(), [open.id]);
  await change(open.id, { deleted: '2026-12-29T00:00:00Z' });
  await nobody(open.id, 'deleted');

  // A changed handle is the one shown, and the old one leads nowhere.
  const again = await make({ shared: SHARED });
  assert.equal((await send('PATCH', `users/records/${ann.id}`, ann.token, { handle: 'ann-new', shareSessions: true })).shareSessions, true);
  assert.equal((await send('GET', `public_sessions/records/${again.id}`)).handle, 'ann-new');
  assert.equal((await send('GET', `public_sessions/records?filter=${encodeURIComponent('handle="ann-lee"')}`)).items.length, 0);
  // And the account takes its sessions with it.
  await send('DELETE', `users/records/${ann.id}`, su);
  assert.deepEqual(await seen(), []);
}));
