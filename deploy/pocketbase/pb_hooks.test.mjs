/**
 * Which answers wdl_cache.pb.js tells a browser to check again (DEC-054).
 *
 *   node --test deploy/pocketbase/pb_hooks.test.mjs      (make test:deploy)
 *
 * The hook is run as PocketBase runs it: the handler alone, from its own source, so a
 * name it borrows from the file around it fails here and not on the server. With
 * WDL_TEST_POCKETBASE set to a PocketBase binary, the same table and a changed file
 * are also asked of a real one, on an empty data directory.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

const HOOKS = join(import.meta.dirname, 'pb_hooks');
const CHECKED = ['/', '/apps/display/', '/apps/display', '/apps/display/board.js', '/build/web/core/parse.js',
  '/spec/grammar-0.1.ohm', '/registry/movements.json', '/apps/missing.js', '/commit.txt', '/apiary.js'];
const LEFT_ALONE = ['/api/health', '/api/collections/workouts/records', '/api/files/x/y/z.png', '/_/', '/_'];

test('site files are checked again, the API and the admin pages are left alone', () => {
  const uses = [];
  vm.runInNewContext(readFileSync(join(HOOKS, 'wdl_cache.pb.js'), 'utf8'), { routerUse: (f) => uses.push(f) });
  assert.equal(uses.length, 1);
  const handler = vm.runInNewContext(`(${uses[0]})`, {});
  const header = (path) => {
    const set = new Map();
    let passedOn = 0;
    const out = handler({
      request: { url: { path } },
      response: { header: () => ({ set: (k, v) => set.set(k, v) }) },
      next: () => { passedOn++; return 'next'; },
    });
    assert.equal(passedOn, 1, path);
    assert.equal(out, 'next', path);
    return Object.fromEntries(set);
  };
  for (const path of CHECKED) assert.deepEqual(header(path), { 'Cache-Control': 'no-cache' }, path);
  for (const path of LEFT_ALONE) assert.deepEqual(header(path), {}, path);
});

const binary = process.env.WDL_TEST_POCKETBASE;
test('a real PocketBase sends it, answers 304 for what has not changed and 200 for what has', { skip: !binary && 'no WDL_TEST_POCKETBASE' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wdl-hooks-'));
  const site = join(dir, 'pb_public');
  const at = (path) => join(site, path);
  mkdirSync(at('apps/display'), { recursive: true });
  for (const [path, text] of [['index.html', 'front'], ['apps/display/index.html', 'board'], ['apps/display/board.js', 'old']]) writeFileSync(at(path), text);
  cpSync(HOOKS, join(dir, 'pb_hooks'), { recursive: true });
  const base = 'http://127.0.0.1:18098';
  const server = spawn(binary, ['serve', '--http', '127.0.0.1:18098', '--dir', join(dir, 'pb_data'),
    '--hooksDir', join(dir, 'pb_hooks'), '--publicDir', site, '--migrationsDir', join(import.meta.dirname, 'pb_migrations')], { stdio: 'ignore' });
  try {
    const get = (path, headers) => fetch(base + path, { headers, redirect: 'manual' });
    for (let i = 0; ; i++) {
      if (await get('/api/health').then((r) => r.ok, () => false)) break;
      assert.ok(i < 100, 'PocketBase did not start');
      await new Promise((done) => setTimeout(done, 100));
    }
    for (const path of CHECKED) assert.equal((await get(path)).headers.get('cache-control'), 'no-cache', path);
    for (const path of LEFT_ALONE) assert.notEqual((await get(path)).headers.get('cache-control'), 'no-cache', path);

    const first = await get('/apps/display/board.js');
    const ask = { 'if-modified-since': first.headers.get('last-modified') };
    const same = await get('/apps/display/board.js', ask);
    assert.deepEqual([same.status, await same.text(), same.headers.get('cache-control')], [304, '', 'no-cache']);
    writeFileSync(at('apps/display/board.js'), 'new');
    const later = Date.now() / 1000 + 5;
    utimesSync(at('apps/display/board.js'), later, later);
    const changed = await get('/apps/display/board.js', ask);
    assert.deepEqual([changed.status, await changed.text()], [200, 'new']);
  } finally {
    const gone = new Promise((done) => server.once('exit', done));
    server.kill();
    await gone;
    rmSync(dir, { recursive: true, force: true });
  }
});
