/**
 * Who may add a workout, and to whom (DEC-059), who sees a session (DEC-065), and what a report
 * does (DEC-084), asked
 * of a real PocketBase with this directory's migrations and hooks on an empty data
 * directory. The mock `/api` lets most things through, so it can't say.
 *
 *   WDL_TEST_POCKETBASE=<binary> node --test deploy/pocketbase/pb_rules.test.mjs      (make test:deploy)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { serve } from './test-server.mjs';

const binary = process.env.WDL_TEST_POCKETBASE;
const HERE = import.meta.dirname;
const base = 'http://127.0.0.1:18097';
const ORG = 'org0crossfit001';

/** A PocketBase of its own for one test: `send`, the superuser's token, `person`, who makes an account, and `sql`. */
async function pocketbase(ask) {
  const dir = mkdtempSync(join(tmpdir(), 'wdl-rules-'));
  const dirs = ['--dir', join(dir, 'pb_data'), '--migrationsDir', join(HERE, 'pb_migrations'), '--hooksDir', join(HERE, 'pb_hooks')];
  const root = { identity: 'root@example.com', password: 'throwaway-1234' };
  execFileSync(binary, ['superuser', 'upsert', root.identity, root.password, ...dirs], { stdio: 'ignore', timeout: 30_000, killSignal: 'SIGKILL' });
  const server = await serve(binary, base, dir, dirs);
  const send = async (method, path, token, body) => {
    const res = await fetch(`${base}/api/collections/${path}`, {
      method, body: body && JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(token && { authorization: token }) },
    });
    return { status: res.status, ...(res.status === 204 ? {} : await res.json()) };
  };
  try {
    const { token: su } = await send('POST', '_superusers/auth-with-password', null, root);
    const person = async (handle, admin) => {
      const password = 'throwaway-1234';
      const rec = await send('POST', 'users/records', su, { email: `${handle}@example.com`, password, passwordConfirm: password, handle, admin });
      return { id: rec.id, token: (await send('POST', `users/impersonate/${rec.id}`, su, {})).token };
    };
    /** Change the data itself, for what no request can: a row's age. */
    const sql = (text) => { const db = new DatabaseSync(join(dir, 'pb_data/data.db')); try { db.exec(`PRAGMA busy_timeout = 5000; ${text}`); } finally { db.close(); } };
    await ask({ send, su, person, sql });
  } finally {
    await server.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}
/** One of the routes in wdl_reports.pb.js: the status and the answer. Without a body it is a GET. */
const report = async (token, body, act = '') => {
  const res = await fetch(`${base}/api/reports${act && `/${act}`}`, {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(token && { authorization: token }) },
  });
  return [res.status, await res.json()];
};
/** A mail server that keeps what it is sent, as one text a mail. */
async function mailbox() {
  const mails = [];
  const server = createServer((socket) => {
    let text = '', data = false;
    socket.on('error', () => {});
    socket.write('220 here\r\n');
    socket.on('data', (chunk) => {
      text += chunk;
      for (let at; (at = text.indexOf(data ? '\r\n.\r\n' : '\r\n')) >= 0;) {
        const line = text.slice(0, at);
        text = text.slice(at + (data ? 5 : 2));
        if (data) { mails[mails.length - 1] += line.replace(/=\r\n/g, ''); data = false; socket.write('250 kept\r\n'); }
        else if (/^MAIL/i.test(line)) { mails.push(`${line}\n`); socket.write('250 ok\r\n'); }
        else if (/^RCPT/i.test(line)) { mails[mails.length - 1] += `${line}\n`; socket.write('250 ok\r\n'); }
        else if (/^DATA/i.test(line)) { data = true; socket.write('354 go on\r\n'); }
        else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { mails, port: server.address().port, close: () => new Promise((done) => server.close(done)) };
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

  // The sessions of one workout, asked for the way the apps do (DEC-070): the count reads the
  // first line of an excerpt that PocketBase makes.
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

test('a person deletes their own account, and all that was theirs goes with it', real, () => pocketbase(async ({ send, su, person }) => {
  const ann = await person('ann-lee', false);
  const bob = await person('bob', false);
  const boss = await person('boss', true);
  const add = async (name, who, body) => { const row = await send('POST', `${name}/records`, who.token, body); assert.equal(row.status, 200, `${name}: ${JSON.stringify(row)}`); return row; };
  const owns = {};
  for (const [handle, who] of [['ann-lee', ann], ['bob', bob]]) {
    const at = '2026-12-27T23:05:00Z', deleted = '2026-12-28T00:00:00Z';
    for (const [i, over] of [{ visibility: 'public' }, { visibility: 'private' }, { visibility: 'public', deleted }].entries()) {
      await add('workouts', who, { owner: who.id, title: 'T', source: '# T\n', wdlId: `${handle}:t${i}`, ...over });
      await add('movement_sets', who, { owner: who.id, name: 'S', setId: `${handle}:s${i}`, movements: ['a'], ...over });
    }
    await add('goals', who, { user: who.id, scope: 'user', title: 'G', goalId: `${handle}:g`, source: 'x' });
    for (const over of [{}, { shared: 'result: x\n' }, { deleted }]) await add('sessions', who, { owner: who.id, sessionId: `s${Math.random()}`, at, source: 'result: x\n', ...over });
    const watch = await fetch(`${base}/api/watch/pair`, { method: 'POST' }).then((r) => r.json());
    assert.equal((await fetch(`${base}/api/watch/pair/${watch.code}`, { method: 'POST', headers: { authorization: who.token } })).status, 200);
    assert.equal((await fetch(`${base}/api/watch/runs`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Watch-Token': watch.token }, body: JSON.stringify({ run: '1.IyBGcmFu.1767000000.d95000.0.1.0.s0p50000' }) })).status, 200);
    await add('watch_workouts', who, { owner: who.id, title: 'Fran', plan: '{}' });
    owns[handle] = watch.token;
  }
  // Each reports what the other shares: a report goes with either of the two.
  for (const [who, other] of [[ann, bob], [bob, ann]]) {
    const { items } = await send('GET', `workouts/records?filter=${encodeURIComponent(`owner="${other.id}"`)}`, who.token);
    assert.deepEqual(await report(who.token, { kind: 'workout', item: items[0].id, reason: 'spam' }), [200, { reported: true }]);
  }
  // Every collection that points at an account, so that a new one can't be left out here unseen.
  const collections = (await fetch(`${base}/api/collections?perPage=200`, { headers: { authorization: su } }).then((r) => r.json())).items;
  const users = collections.find((c) => c.name === 'users');
  const fields = collections.flatMap((c) => c.fields.filter((f) => f.type === 'relation' && f.collectionId === users.id).map((f) => ({ name: c.name, field: f.name, goes: f.cascadeDelete })));
  assert.deepEqual(fields.map((f) => f.name).sort(), ['equipment', 'goals', 'movement_sets', 'movements', 'patterns', 'reports', 'reports', 'sessions', 'watch_runs', 'watch_workouts', 'watches', 'workouts']);
  assert.ok(fields.every((f) => f.goes), JSON.stringify(fields));
  const count = async (who) => Object.fromEntries(await Promise.all(fields.map(async ({ name, field }) => [name === 'reports' ? `reports ${field}` : name, (await send('GET', `${name}/records?filter=${encodeURIComponent(`${field}="${who.id}"`)}`, su)).totalItems])));
  // Movements and the words for equipment and patterns are everybody's: no app writes a name on one.
  const ALL = { workouts: 3, movement_sets: 3, goals: 1, movements: 0, equipment: 0, patterns: 0, 'reports by': 1, 'reports about': 1, sessions: 3, watches: 1, watch_workouts: 1, watch_runs: 1 };
  assert.deepEqual(await count(ann), ALL);

  for (const [who, token] of Object.entries({ 'another user': bob.token, 'an admin': boss.token, 'a guest': null, 'a watch': owns['ann-lee'] })) {
    assert.ok([401, 403, 404].includes((await send('DELETE', `users/records/${ann.id}`, token)).status), who);
  }
  assert.deepEqual(await count(ann), ALL);
  assert.equal((await send('DELETE', `users/records/${ann.id}`, ann.token)).status, 204);
  assert.deepEqual(await count(ann), Object.fromEntries(Object.keys(ALL).map((name) => [name, 0])));
  assert.deepEqual(await count(bob), { ...ALL, 'reports by': 0, 'reports about': 0 });
  assert.equal((await send('POST', 'users/auth-refresh', ann.token)).status, 401);
  assert.equal((await fetch(`${base}/api/watch/workouts`, { headers: { 'X-Watch-Token': owns['ann-lee'] } })).status, 401);

  // A session deleted the way the apps do it: nothing of it is left but that it was there, and it is not brought back.
  const one = await add('sessions', bob, { owner: bob.id, sessionId: 'gone', at: '2026-12-27T23:05:00Z', source: 'notes: SECRET\n', shared: 'result: x\n' });
  const kept = globalThis.fetch;
  Object.assign(globalThis, { location: { origin: base }, localStorage: { getItem: () => JSON.stringify({ token: bob.token, record: { id: bob.id } }), setItem() {}, removeItem() {} } });
  globalThis.fetch = (u, o) => kept(String(u).startsWith('/') ? base + u : u, o);
  let crossed;
  try {
    const pb = await import('../../apps/shared/pocketbase.js?leave');
    await pb.removeSession(one.id);
    // And one that another device deletes between this one looking it up and saving a correction of it.
    const was = await pb.saveSession({ sessionId: 'crossed', at: '2026-12-27T23:05:00Z', source: 'x' });
    const plain = globalThis.fetch;
    globalThis.fetch = async (u, o) => { if (o.method === 'PATCH') { globalThis.fetch = plain; await pb.removeSession(was.id); } return plain(u, o); };
    const said = await pb.saveSession({ sessionId: 'crossed', at: '2026-12-27T23:05:00Z', source: 'notes: SECRET\n' }).catch((e) => e.deleted);
    crossed = [said, was.id];
  }
  finally { globalThis.fetch = kept; delete globalThis.location; delete globalThis.localStorage; }
  const row = await send('GET', `sessions/records/${one.id}`, su);
  assert.deepEqual([row.source, row.shared, row.at === row.deleted, row.sessionId], ['-', '', true, 'gone']);
  assert.deepEqual([crossed[0], (await send('GET', `sessions/records/${crossed[1]}`, su)).source], [true, '-']);
  assert.equal((await send('GET', `public_sessions/records/${one.id}`)).status, 404);
  assert.equal((await send('POST', 'sessions/records?again=yes', bob.token, { owner: bob.id, sessionId: 'gone', at: '2026-12-27T23:05:00Z', source: 'x' })).data.sessionId.code, 'session_deleted');
}));

test('a watch gets what was sent to it and adds what was done, for the person who connected it and nobody else', real, () => pocketbase(async ({ send, su, person, sql }) => {
  const ann = await person('ann-lee', false);
  const bob = await person('bob', false);
  const boss = await person('boss', true);
  const ask = async (method, path, { token, watch, body } = {}) => {
    const res = await fetch(`${base}/api/watch/${path}`, {
      method, body: body && JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(token && { authorization: token }), ...(watch && { 'X-Watch-Token': watch }) },
    });
    return { status: res.status, ...(await res.json()) };
  };
  const status = async (...args) => (await ask(...args)).status;
  const all = async (name, token = su) => (await send('GET', `${name}/records?perPage=200`, token)).items ?? [];
  const pair = async (who) => {
    const made = await ask('POST', 'pair');
    if (who) assert.equal(await status('POST', `pair/${made.code}`, { token: who.token }), 200);
    return made;
  };
  const RUN = (began, moves = 'p50000') => `1.IyBGcmFu.${began}.d95000.0.1.0.s0${moves}`;

  // Waiting: the watch is told so, and can do nothing.
  const one = await ask('POST', 'pair', { body: { name: 'Fenix <7>' } });
  assert.deepEqual([one.status, one.token.length, one.code.length, /^\d{4}$/.test(one.check)], [200, 40, 24, true]);
  assert.deepEqual(await ask('GET', 'workouts', { watch: one.token }), { status: 200, connected: false });
  assert.equal(await status('GET', 'workouts/abc', { watch: one.token }), 401);
  assert.equal(await status('POST', 'runs', { watch: one.token, body: { run: RUN(1) } }), 401);

  // Only somebody signed in sees the check number or connects it, and a code works once.
  for (const token of [undefined, 'nonsense', one.token]) for (const method of ['GET', 'POST']) assert.equal(await status(method, `pair/${one.code}`, { token }), 401);
  assert.deepEqual(await ask('GET', `pair/${one.code}`, { token: ann.token }), { status: 200, check: one.check, name: 'Fenix 7' });
  assert.equal(await status('POST', 'pair/nonsense', { token: ann.token }), 404);
  assert.equal(await status('POST', `pair/${one.code}`, { token: ann.token }), 200);
  for (const who of [ann, bob]) for (const method of ['GET', 'POST']) assert.equal(await status(method, `pair/${one.code}`, { token: who.token }), 404);
  assert.deepEqual(await ask('GET', 'workouts', { watch: one.token }), { status: 200, connected: true, workouts: [] });

  // What is sent comes newest first, ten are kept, and a plan opens for its owner's watch alone.
  const two = await pair(bob);
  const plan = { v: 1, title: 'Fran', cues: [{ label: '21 Thrusters' }] };
  const give = (who, title, over) => send('POST', 'watch_workouts/records', who.token, { owner: who.id, title, plan: JSON.stringify(plan), ...over });
  const fran = await give(ann, 'Fran');
  assert.deepEqual((await ask('GET', 'workouts', { watch: one.token })).workouts, [{ id: fran.id, title: 'Fran', keep: false }]);
  assert.deepEqual(await ask('GET', `workouts/${fran.id}`, { watch: one.token }), { status: 200, ...plan });
  assert.deepEqual((await ask('GET', 'workouts', { watch: two.token })).workouts, []);
  assert.equal(await status('GET', `workouts/${fran.id}`, { watch: two.token }), 404);
  assert.equal(await status('GET', `workouts/${(await give(ann, 'Broken', { plan: '{' })).id}`, { watch: one.token }), 404);
  const bobs = await give(bob, 'Old');
  for (let i = 0; i < 12; i++) await give(ann, `W${i}`);
  assert.deepEqual((await ask('GET', 'workouts', { watch: one.token })).workouts.map((w) => w.title), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((i) => `W${i}`));
  assert.deepEqual([(await all('watch_workouts')).length, (await ask('GET', 'workouts', { watch: two.token })).workouts], [11, [{ id: bobs.id, title: 'Old', keep: false }]]);
  assert.equal((await give(ann, 'Too big', { plan: `"${'x'.repeat(32000)}"` })).status, 400);

  // One to keep stays beside the ten newest, after them and by title, until its owner lets it go.
  const keep = (id, on, token = ann.token) => send('PATCH', `watch_workouts/records/${id}`, token, { keep: on });
  const listed = async () => (await ask('GET', 'workouts', { watch: one.token })).workouts;
  const [w2, w3] = (await listed()).slice(8).reverse();
  assert.equal((await keep(w3.id, true)).keep, true);
  assert.equal((await give(ann, 'Always', { keep: true })).keep, true);
  for (let i = 12; i < 24; i++) await give(ann, `W${i}`);
  assert.deepEqual((await listed()).map((w) => [w.title, w.keep]), [...[23, 22, 21, 20, 19, 18, 17, 16, 15, 14].map((i) => [`W${i}`, false]), ['Always', true], ['W3', true]]);
  assert.equal((await keep(w2.id, true)).status, 404);
  assert.deepEqual(await ask('GET', `workouts/${w3.id}`, { watch: one.token }), { status: 200, ...plan });
  for (const [body, who] of [[{ keep: false, title: 'x' }, ann], [{ plan: '{}' }, ann], [{ owner: bob.id }, ann], [{ 'owner+': bob.id }, ann], [{ keep: false }, bob], [{ keep: false }, boss]]) {
    assert.ok([400, 403, 404].includes((await send('PATCH', `watch_workouts/records/${w3.id}`, who.token, body)).status), JSON.stringify(body));
  }
  for (const field of ['title+', '+title', 'plan+', 'title-']) await send('PATCH', `watch_workouts/records/${w3.id}`, ann.token, { [field]: 'x' });
  assert.deepEqual([(await listed()).at(-1).title, (await listed()).length], ['W3', 12]);
  assert.deepEqual(await ask('GET', `workouts/${w3.id}`, { watch: one.token }), { status: 200, ...plan });
  // An old one that is let go is older than the ten newest, and goes.
  assert.equal((await keep(w3.id, false)).status, 200);
  assert.equal((await listed()).some((w) => w.id === w3.id), false);
  assert.equal((await send('GET', `watch_workouts/records/${w3.id}`, ann.token)).status, 404);
  // Twenty at most. A new one may come before the one it replaces is gone.
  for (let i = 0; i < 19; i++) assert.equal((await give(ann, `K${i}`, { keep: true })).status, 200, String(i));
  const [newest] = await listed();
  assert.deepEqual([(await keep(newest.id, true)).status, (await give(ann, 'Again', { keep: true })).status, (await give(ann, 'More', { keep: true })).status], [400, 200, 400]);
  assert.equal((await give(bob, 'Mine', { keep: true })).status, 200);
  assert.equal((await listed()).length, 31);
  for (const w of (await listed()).filter((w) => w.keep)) assert.ok([200, 204].includes((await send('DELETE', `watch_workouts/records/${w.id}`, ann.token)).status));

  // A run sent twice is one row, and what isn't a run is refused.
  for (let i = 0; i < 2; i++) assert.deepEqual(await ask('POST', 'runs', { watch: one.token, body: { run: RUN(1767000000) } }), { status: 200, kept: true });
  assert.equal(await status('POST', 'runs', { watch: two.token, body: { run: RUN(1767000000) } }), 200);
  assert.deepEqual((await all('watch_runs', ann.token)).map((r) => [r.owner, r.began, r.run]), [[ann.id, '1767000000', RUN(1767000000)]]);
  for (const run of [undefined, '', 5, ['x'], { a: 1 }, 'x', '1.a.b.d1', `${RUN(5)}<script>`, `1.${'a'.repeat(100000)}.5.d1.0.0.0.s0`]) {
    assert.equal(await status('POST', 'runs', { watch: one.token, body: { run } }), 400, String(run).slice(0, 40));
  }
  assert.ok(await status('POST', 'runs', { watch: one.token, body: { run: `1.${'a'.repeat(200000)}.5.d1.0.0.0.s0` } }) >= 400);

  // Nobody else reaches any of it by PocketBase's own routes, a watch's token opens none of them,
  // and what is hidden stays so for the owner too.
  const [watch] = await all('watches', ann.token);
  assert.deepEqual(Object.keys(watch).sort(), ['collectionId', 'collectionName', 'created', 'id', 'name', 'owner', 'seen']);
  assert.ok(watch.seen && watch.name === 'Fenix 7');
  const rows = { watches: watch.id, watch_workouts: (await all('watch_workouts', ann.token))[0].id, watch_runs: (await all('watch_runs', ann.token))[0].id };
  for (const [who, token] of Object.entries({ bob: bob.token, 'an admin': boss.token, 'a guest': null, 'a watch': one.token })) {
    for (const [name, id] of Object.entries(rows)) {
      assert.ok((await all(name, token)).every((r) => r.owner === bob.id && who === 'bob'), `${who} lists ${name}`);
      for (const [method, body] of [['GET'], ['PATCH', { title: 'x', owner: bob.id }], ['DELETE']]) {
        assert.ok([401, 403, 404].includes((await send(method, `${name}/records/${id}`, token, body)).status), `${who}: ${method} ${name}`);
      }
    }
    assert.ok((await send('POST', 'watch_workouts/records', token, { owner: ann.id, title: 'x', plan: '{}' })).status >= 400, who);
  }
  for (const [name, id] of Object.entries(rows)) {
    assert.ok([403, 404].includes((await send('PATCH', `${name}/records/${id}`, ann.token, { title: 'x', owner: bob.id })).status), name);
  }
  for (const [name, body] of [['watches', { owner: ann.id, tokenHash: 'x' }], ['watch_runs', { owner: ann.id, began: '5', run: RUN(5) }]]) {
    assert.equal((await send('POST', `${name}/records`, ann.token, body)).status, 403, name);
  }
  for (const probe of ['tokenHash != ""', 'code != ""', 'check != ""']) {
    assert.equal((await send('GET', `watches/records?filter=${encodeURIComponent(probe)}`, ann.token)).status, 400, probe);
  }

  // Disconnected: its token opens nothing, and the runs stay to be saved.
  assert.equal((await send('DELETE', `watches/records/${watch.id}`, ann.token)).status, 204);
  assert.equal(await status('GET', 'workouts', { watch: one.token }), 401);
  assert.equal(await status('POST', 'runs', { watch: one.token, body: { run: RUN(7) } }), 401);
  assert.equal((await all('watch_runs', ann.token)).length, 1);
  assert.equal(await status('GET', 'workouts', { watch: two.token }), 200);
  for (const bad of [undefined, 'x', '%'.repeat(40), one.code.padEnd(40, 'x')]) assert.equal(await status('GET', 'workouts', { watch: bad }), 401);

  // Ten watches a person, and the account takes all of it with it.
  for (let i = 0; i < 9; i++) await pair(bob);
  const extra = await pair();
  assert.equal(await status('POST', `pair/${extra.code}`, { token: bob.token }), 400);
  assert.equal(await status('POST', `pair/${extra.code}`, { token: ann.token }), 200);
  await send('DELETE', `users/records/${bob.id}`, su);
  assert.ok((await all('watches')).every((w) => w.owner === ann.id));
  assert.equal(await status('GET', 'workouts', { watch: two.token }), 401);

  // Ten minutes to connect one. After that its code and its token are nothing, and it no
  // longer counts among those that may wait. One that is connected doesn't grow old.
  const late = await pair();
  const kept = await pair(ann);
  sql("UPDATE watches SET created = '2026-01-01 00:00:00.000Z'");
  assert.equal(await status('GET', `pair/${late.code}`, { token: ann.token }), 404);
  assert.equal(await status('POST', `pair/${late.code}`, { token: ann.token }), 404);
  assert.equal(await status('GET', 'workouts', { watch: late.token }), 401);
  assert.equal((await ask('GET', 'workouts', { watch: kept.token })).connected, true);
  const made = [];
  for (let i = 0; i < 301; i++) made.push(await status('POST', 'pair'));
  assert.deepEqual([made.indexOf(429), made.filter((x) => x === 200).length], [300, 300]);
  assert.equal((await ask('GET', 'workouts', { watch: kept.token })).connected, true);
  sql("UPDATE watches SET created = '2026-01-01 00:00:00.000Z'");
  assert.equal(await status('POST', 'pair'), 200);
  assert.equal((await all('watches')).filter((w) => w.owner === '').length, 1);
}));

test('what is reported reaches an admin, by email too, and nobody else; hiding and blocking hold', real, () => pocketbase(async ({ send, su, person, sql }) => {
  const box = await mailbox();
  try {
    const settings = (smtp) => fetch(`${base}/api/settings`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: su }, body: JSON.stringify({ smtp }) }).then((r) => r.status);
    assert.equal(await settings({ enabled: true, host: '127.0.0.1', port: box.port, tls: false }), 200);

    const ann = await person('ann-lee', false), bob = await person('bob', false), eve = await person('eve', false), boss = await person('boss', true);
    const add = async (who, name, body) => { const row = await send('POST', `${name}/records`, who.token, { owner: who.id, ...body }); assert.equal(row.status, 200, JSON.stringify(row)); return row; };
    const workout = (who, slug, visibility = 'public', owner = who.handle) => add(who, 'workouts', { title: 'See evil.example.com', source: `# ${slug}\n\n- 10 Push-Ups\n`, wdlId: `${owner}:${slug}`, visibility });
    Object.assign(ann, { handle: 'ann-lee' }); Object.assign(eve, { handle: 'eve' });
    const bad = await workout(eve, 'bad'), link = await workout(eve, 'link', 'unlisted'), own = await workout(eve, 'own', 'private');
    const done = await add(eve, 'sessions', { sessionId: 's1', at: '2026-12-27T23:05:00Z', source: 'notes: SECRET\n', shared: 'result: eve:bad\n' });
    const alone = await add(eve, 'sessions', { sessionId: 's2', at: '2026-12-27T23:05:00Z', source: 'notes: SECRET\n' });
    const on = (row, reason = 'spam', note) => ({ kind: row.collectionName === 'workouts' ? 'workout' : 'session', item: row.id, reason, note });

    // Who may report, and what.
    for (const token of [null, 'nonsense']) assert.equal((await report(token, on(bad)))[0], 401);
    for (const row of [own, alone]) assert.deepEqual([(await report(ann.token, on(row)))[1].message, (await report(ann.token, { ...on(row), item: 'nothere00000000' }))[1].message], Array(2).fill("It isn't shared any more."));
    assert.equal((await report(eve.token, on(bad)))[0], 400);
    for (const wrong of [{ kind: 'users' }, { kind: 'constructor' }, { reason: 'because' }, { reason: '' }, { item: { a: 1 } }]) assert.equal((await report(ann.token, { ...on(bad), ...wrong }))[0], 400, JSON.stringify(wrong));
    assert.equal(box.mails.length, 0);

    const NOTE = 'go to http://evil.example.com <b>now</b>';
    for (let i = 0; i < 2; i++) assert.deepEqual(await report(ann.token, on(bad, 'offensive', NOTE)), [200, { reported: true }]);
    assert.deepEqual(await report(bob.token, on(bad, 'copied', 'x'.repeat(900))), [200, { reported: true }]);
    for (const row of [link, done]) assert.equal((await report(ann.token, on(row)))[0], 200);

    // One email for each thing, to the WEX mailbox alone, with nothing in it that either of them wrote.
    assert.equal(box.mails.length, 3);
    for (const mail of box.mails) {
      assert.deepEqual(mail.match(/RCPT TO:<[^>]*>/gi), ['RCPT TO:<wex@androidempathy.com>']);
      assert.match(mail, /MAIL FROM:<wex@androidempathy\.com>/i);
      assert.match(mail, /wex\.androidempathy\.com\/apps\/reports\//);
      assert.doesNotMatch(mail, /evil|ann-lee|eve|SECRET/);
    }

    // Nobody but an admin gets at the reports, by the routes or by the collection.
    for (const token of [null, 'nonsense', ann.token, eve.token]) {
      const no = token === ann.token || token === eve.token ? 403 : 401;
      assert.equal((await report(token))[0], no);
      for (const act of ['hide', 'show', 'leave']) assert.equal((await report(token, on(bad), act))[0], no);
      assert.equal((await report(token, { user: ann.id }, 'block'))[0], no);
    }
    for (const token of [null, ann.token, eve.token, boss.token]) {
      assert.equal((await send('GET', 'reports/records', token)).status, 403);
      assert.equal((await send('POST', 'reports/records', token, { by: bob.id, about: eve.id, kind: 'workout', item: bad.id, reason: 'spam' })).status, 403);
    }
    const seen = async () => (await report(boss.token))[1];
    const first = (await seen()).reported;
    assert.deepEqual(first.map((t) => [t.kind, t.item, t.by.handle, t.reports.length, t.mailed, t.unlisted]).sort(), [['session', done.id, 'eve', 1, true, false], ['workout', bad.id, 'eve', 2, true, false], ['workout', link.id, 'eve', 1, true, true]].sort());
    const it = first.find((t) => t.item === bad.id);
    assert.deepEqual(it.reports.map((r) => [r.handle, r.reason, r.note.length]).sort(), [['ann-lee', 'offensive', NOTE.length], ['bob', 'copied', 500]]);
    assert.equal(first.find((t) => t.item === done.id).text, 'result: eve:bad\n');

    // Hidden: gone for everyone but its owner, who can't undo it.
    const listed = async (token) => (await send('GET', 'workouts/records?perPage=200', token)).items.map((r) => r.id);
    const opens = async (row, token, name = row.collectionName) => (await send('GET', `${name}/records/${row.id}`, token)).status;
    assert.deepEqual(await report(boss.token, on(bad), 'hide'), [200, { done: true }]);
    assert.equal((await report(boss.token, on(link), 'hide'))[0], 200);
    assert.equal((await report(boss.token, on(done), 'hide'))[0], 200);
    for (const token of [null, ann.token, boss.token]) {
      assert.ok(!(await listed(token)).includes(bad.id));
      for (const row of [bad, link]) assert.equal(await opens(row, token), 404);
      assert.equal(await opens(done, token, 'public_sessions'), 404);
    }
    assert.ok((await listed(eve.token)).includes(bad.id));
    assert.equal((await send('GET', `workouts/records/${bad.id}`, eve.token)).hidden, true);
    for (const row of [bad, done]) {
      for (const hidden of [false, null, '', 0]) await send('PATCH', `${row.collectionName}/records/${row.id}`, eve.token, { hidden });
      assert.equal((await send('GET', `${row.collectionName}/records/${row.id}`, su)).hidden, true);
    }
    assert.equal((await send('PATCH', `workouts/records/${bad.id}`, eve.token, { title: 'New', visibility: 'unlisted' })).status, 200);
    assert.equal(await opens(bad, ann.token), 404);
    assert.equal((await report(bob.token, on(link)))[0], 400);
    let all = await seen();
    assert.deepEqual([all.reported, all.hidden.map((t) => t.item).sort(), all.blocked], [[], [bad.id, done.id, link.id].sort(), []]);

    // Shown again, and left alone: then somebody else's report starts anew, with an email.
    assert.equal((await report(boss.token, on(link), 'show'))[0], 200);
    assert.equal(await opens(link, null), 200);
    assert.equal((await report(bob.token, on(link)))[0], 200);
    assert.deepEqual((await seen()).reported.map((t) => [t.item, t.before, t.reports.length]), [[link.id, 1, 1]]);
    assert.equal(box.mails.length, 4);
    // The same person again, with something else to say, and one line for them on the page.
    assert.equal((await report(ann.token, on(link, 'unsafe', 'changed since')))[0], 200);
    assert.deepEqual((await seen()).reported[0].reports.map((r) => [r.handle, r.reason, r.note]).sort(), [['ann-lee', 'unsafe', 'changed since'], ['bob', 'spam', '']]);
    assert.equal(box.mails.length, 4);
    // Made private so that the admin finds nothing: the page says so, and a day later a report sends an email again.
    await send('PATCH', `workouts/records/${link.id}`, eve.token, { visibility: 'private' });
    all = await seen();
    assert.deepEqual([all.reported, all.gone], [[], 1]);
    await send('PATCH', `workouts/records/${link.id}`, eve.token, { visibility: 'unlisted' });
    const cat = await person('cat', false), dan = await person('dan', false);
    await report(cat.token, on(link));
    assert.equal(box.mails.length, 4);
    sql("UPDATE reports SET mailed = '2026-01-01 00:00:00.000Z' WHERE mailed != ''");
    await report(dan.token, on(link));
    assert.equal(box.mails.length, 5);
    sql("UPDATE reports SET mailed = '2026-01-01 00:00:00.000Z' WHERE mailed != ''");
    // What is wrong reaches a person in the words of these routes, through the apps' own client.
    const kept = globalThis.fetch;
    Object.assign(globalThis, { location: { origin: base }, localStorage: { getItem: () => JSON.stringify({ token: ann.token, record: { id: ann.id } }), setItem() {}, removeItem() {} } });
    globalThis.fetch = (u, o) => kept(String(u).startsWith('/') ? base + u : u, o);
    try {
      const pb = await import('../../apps/shared/pocketbase.js?report');
      assert.equal(await pb.takesReports(), true);
      const why = (go) => go.then(() => 'done', (e) => e.message);
      assert.deepEqual([await why(pb.sendReport(on(own))), await why(pb.listReports()), await why(pb.sendReport(on(link)))], ["It isn't shared any more.", 'Only an admin can do this.', 'done']);
    } finally { globalThis.fetch = kept; delete globalThis.location; delete globalThis.localStorage; }
    assert.equal((await report(boss.token, on(link), 'leave'))[0], 200);
    assert.deepEqual((await seen()).reported, []);
    assert.equal(await opens(link, null), 200);

    // Blocked: nothing of theirs is seen, what they share later included, and their account stays theirs.
    const again = await add(eve, 'sessions', { sessionId: 's3', at: '2026-12-27T23:05:00Z', source: 'x', shared: 'result: x\n' });
    assert.equal(await opens(again, null, 'public_sessions'), 200);
    assert.equal((await report(boss.token, { user: eve.id }, 'block'))[0], 200);
    const later = await workout(eve, 'later');
    for (const token of [null, ann.token]) {
      for (const row of [link, later]) { assert.equal(await opens(row, token), 404); assert.ok(!(await listed(token)).includes(row.id)); }
      assert.equal(await opens(again, token, 'public_sessions'), 404);
    }
    assert.ok((await listed(eve.token)).includes(later.id));
    assert.equal((await send('GET', `users/records/${eve.id}`, eve.token)).blocked, true);
    await send('PATCH', `users/records/${eve.id}`, eve.token, { blocked: false });
    assert.deepEqual((await seen()).blocked.map((p) => p.handle), ['eve']);
    assert.equal((await report(eve.token, on(await workout(ann, 'fine'))))[0], 403);
    for (const user of [boss.id, ORG, 'nobody000000000', '']) assert.ok([400, 404].includes((await report(boss.token, { user }, 'block'))[0]), user);
    assert.equal((await report(boss.token, { user: eve.id }, 'unblock'))[0], 200);
    assert.equal(await opens(later, null), 200);
    assert.equal(await opens(bad, null), 404);
    // An admin can't take off what nobody shares.
    for (const row of [own, alone]) assert.equal((await report(boss.token, on(row), 'hide'))[0], 404);

    // No more than ten a day for one person, and ten emails for everybody together.
    const many = [];
    for (let i = 0; i < 12; i++) many.push(await workout(eve, `many-${i}`));
    const said = [];
    for (const row of many) said.push((await report(bob.token, on(row)))[0]);
    assert.deepEqual(said, [...Array(8).fill(200), ...Array(4).fill(429)]);
    assert.equal(box.mails.length, 13);
    for (const row of many.slice(8)) assert.equal((await report(ann.token, on(row)))[0], 200);
    assert.equal(box.mails.length, 15);
    assert.match(box.mails[14], /10th email/);
    assert.doesNotMatch(box.mails[13], /10th email/);
    assert.deepEqual((await seen()).reported.map((t) => t.mailed).sort(), [...Array(2).fill(false), ...Array(10).fill(true)]);
    sql("UPDATE reports SET at = '2026-01-01 00:00:00.000Z', mailed = ''");
    assert.equal((await report(bob.token, on(many[8])))[0], 200);
    assert.equal(box.mails.length, 16);
    // Left alone, and then the same person reports it again that day, nobody else: a new email.
    assert.equal((await report(boss.token, on(many[8]), 'leave'))[0], 200);
    assert.equal((await report(bob.token, on(many[8])))[0], 200);
    assert.equal(box.mails.length, 17);

    // A report is kept where no email can be sent, and the next one about it tries again.
    assert.equal(await settings({ enabled: true, host: '127.0.0.1', port: 1, tls: false }), 200);
    assert.equal((await report(bob.token, on(many[9])))[0], 200);
    assert.equal((await seen()).reported.find((t) => t.item === many[9].id).mailed, false);
    assert.equal(await settings({ enabled: true, host: '127.0.0.1', port: box.port, tls: false }), 200);
    assert.equal((await report(cat.token, on(many[9])))[0], 200);
    assert.equal(box.mails.length, 18);
  } finally { await box.close(); }
}));

test('only an organization\'s movement sets are listed for everyone', real, () => pocketbase(async ({ send, su, person }) => {
  const ann = await person('ann-lee', false), eve = await person('eve', false);
  const set = (token, owner, setId) => send('POST', 'movement_sets/records', token, { owner, name: 'S', setId, movements: ['a'], visibility: 'public' });
  const theirs = await set(eve.token, eve.id, 'eve:s'), library = await set(su, ORG, 'crossfit:s');
  assert.deepEqual([theirs.status, library.status], [200, 200]);
  const listed = async (token) => (await send('GET', 'movement_sets/records', token)).items.map((r) => r.id).sort();
  for (const token of [null, ann.token]) assert.deepEqual(await listed(token), [library.id]);
  assert.deepEqual(await listed(eve.token), [library.id, theirs.id].sort());
}));

test('the facts beside a workout are stored by whoever may save it, and read and filtered by anyone who sees it', real, () => pocketbase(async ({ send, su, person }) => {
  const [ann, eve, boss] = [await person('ann'), await person('eve'), await person('boss', true)];
  const facts = { v: 1, of: 'x-1', format: 'amrap', moves: [['Pull-Up'], ['Run', 'Row']] };
  const add = (who, owner, wdlId, more) => send('POST', 'workouts/records', who.token, { owner, wdlId, title: 'T', source: '- 5 Pull-Ups', visibility: 'public', ...more });
  const mine = await add(ann, ann.id, 'ann:one', { facts }), library = await add(boss, ORG, 'crossfit:one', { facts });
  assert.deepEqual([mine.status, library.status], [200, 200]);
  const path = `workouts/records/${mine.id}`;
  assert.deepEqual((await send('GET', path)).facts, facts);
  assert.equal((await send('PATCH', path, eve.token, { facts: null })).status, 404);
  assert.deepEqual((await send('GET', `workouts/records?fields=facts&filter=${encodeURIComponent(`facts.format="amrap" && owner="${ORG}"`)}`)).items, [{ facts }]);
  // A save by an app from before them: the column keeps what it had, and is none of the new text's (apps/shared/facts.js).
  assert.equal((await send('PATCH', path, ann.token, { source: '- 5 Burpees' })).status, 200);
  assert.deepEqual((await send('GET', path)).facts, facts);
  assert.equal((await add(ann, ann.id, 'ann:two')).facts, null);
  assert.equal((await send('PATCH', `workouts/records/${library.id}`, su, { facts: null })).facts, null);
}));

test('the WEX library account takes its workouts and shows them to anyone', real, () => pocketbase(async ({ send, su }) => {
  const WEX = 'org0wex00000001';
  const org = await send('GET', `users/records/${WEX}`, su);
  assert.deepEqual([org.handle, org.org, org.admin], ['wex', true, false]);
  const row = await send('POST', 'workouts/records', su, { owner: WEX, title: 'Fartlek', source: '# Fartlek\n\n- 30min Run\n', wdlId: 'wex:fartlek', visibility: 'public' });
  assert.equal(row.status, 200);
  assert.deepEqual((await send('GET', `workouts/records?fields=wdlId&filter=${encodeURIComponent(`owner="${WEX}"`)}`)).items, [{ wdlId: 'wex:fartlek' }]);
}));

test('rolling the newest migration back leaves every collection as it was before', real, () => {
  const dir = mkdtempSync(join(tmpdir(), 'wdl-down-'));
  try {
    cpSync(join(HERE, 'pb_migrations'), join(dir, 'before'), { recursive: true });
    rmSync(join(dir, 'before', readdirSync(join(dir, 'before')).filter((name) => name.endsWith('.js')).sort().at(-1)));
    const migrate = (data, migrations, ...args) => execFileSync(binary, ['migrate', ...args, '--dir', join(dir, data), '--migrationsDir', migrations], { input: 'y\n', stdio: ['pipe', 'ignore', 'inherit'] });
    /** Every collection with its rules, fields and indexes. The ids of fields are random. */
    const now = (data) => {
      const db = new DatabaseSync(join(dir, data, 'data.db'));
      try {
        return db.prepare('SELECT name, listRule, viewRule, createRule, updateRule, deleteRule, fields, indexes, options FROM _collections WHERE system = 0 ORDER BY name').all()
          .map((c) => ({ ...c, options: JSON.parse(c.options).viewQuery, fields: JSON.parse(c.fields).map((f) => ({ ...f, id: '' })) }));
      } finally { db.close(); }
    };
    migrate('a', join(dir, 'before'), 'up');
    migrate('b', join(HERE, 'pb_migrations'), 'up');
    const up = now('b');
    migrate('b', join(HERE, 'pb_migrations'), 'down', '1');
    assert.deepEqual(now('b'), now('a'));
    migrate('b', join(HERE, 'pb_migrations'), 'up');
    assert.deepEqual(now('b'), up);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
