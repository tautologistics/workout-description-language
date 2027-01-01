/**
 * That a PocketBase which hangs can't hold the tests up (test-server.mjs), with a stand-in that does.
 *
 *   node --test deploy/pocketbase/test-server.test.mjs      (make test:deploy)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from './test-server.mjs';

const base = 'http://127.0.0.1:18096';
/** Start a stand-in and hand it over, with what the helper said. `says` is what it does with a request, `more` what it does besides. */
async function standIn(t, { says = "r.end('ok')", more = '', options }, use) {
  const dir = mkdtempSync(join(tmpdir(), 'wdl-server-'));
  const file = join(dir, 'pocketbase');
  writeFileSync(file, `#!${process.execPath}
    require('http').createServer((q, r) => { ${says}; }).listen(18096, '127.0.0.1');
    process.on('SIGQUIT', () => { console.log('every stack it has'); process.exit(2); });
    ${more}\n`, { mode: 0o755 });
  const said = t.mock.method(console, 'error', () => {});
  const began = Date.now();
  try { await use(() => serve(file, base, dir, [], options)); } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.ok(Date.now() - began < 8000, 'it was held up');
  await assert.rejects(fetch(base), 'it is still running');
  return said.mock.calls.map((call) => call.arguments[0]);
}

test('one that stops when it is told to says nothing', async (t) => {
  assert.deepEqual(await standIn(t, {}, async (start) => (await start()).stop()), []);
});

test('one that does not stop is asked where it is, and ended', async (t) => {
  const [said, ...more] = await standIn(t, { more: "process.on('SIGTERM', () => {});", options: { grace: 300 } }, async (start) => (await start()).stop());
  assert.match(said, /had not ended 0\.3 seconds after it was told to\. It was here:\nevery stack it has/);
  assert.equal(more.length, 0);
});

test('one that does not even say where it is, is ended too', async (t) => {
  const more = "for (const s of ['SIGTERM', 'SIGQUIT']) { process.removeAllListeners(s); process.on(s, () => {}); }";
  assert.equal((await standIn(t, { more, options: { grace: 300 } }, async (start) => (await start()).stop())).length, 1);
});

test('a request that is never answered fails, and so does a start', async (t) => {
  const says = "if (q.url === '/api/health') r.end('ok')";
  const [said] = await standIn(t, { says, options: { longest: 1000 } }, async (start) => {
    const server = await start();
    await assert.rejects(fetch(`${base}/x`));
    await server.stop();
  });
  assert.match(said, /was still up after 1 seconds/);
  await standIn(t, { says: '', options: { longest: 1000 } }, (start) => assert.rejects(start(), /did not start:\nevery stack it has/));
  await standIn(t, { more: "console.log('no such flag'); process.exit(1);" }, (start) => assert.rejects(start(), /did not start:\nno such flag/));
  await assert.rejects(serve('/nowhere/pocketbase', base, tmpdir(), []), /did not start:\nspawn .* ENOENT/);
});
