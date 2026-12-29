/**
 * Who may add a workout, and to whom (DEC-059), asked of a real PocketBase with this
 * directory's migrations and hooks on an empty data directory. The mock `/api` lets
 * anything through, so it can't say.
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

test('an admin may add a public workout to an organization, and nobody gets more than that', { skip: !binary && 'no WDL_TEST_POCKETBASE' }, async () => {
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
  } finally {
    const gone = new Promise((done) => server.once('exit', done));
    server.kill();
    await gone;
    rmSync(dir, { recursive: true, force: true });
  }
});
