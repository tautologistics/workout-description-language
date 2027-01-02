/**
 * Whether the request limit counts visitors one by one, and can't be got round (DEC-088), asked of a
 * real PocketBase with this directory's hooks, and what visitors.mjs says of it.
 *
 *   WDL_TEST_POCKETBASE=<binary> node --test deploy/pocketbase/proxy.test.mjs      (make test:deploy)
 *
 * The proxy is a request from 127.0.0.1 or from this machine's own address, and somebody outside is a
 * request from that same address while `hostname -I` says that the machine has another.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from './test-server.mjs';

const binary = process.env.WDL_TEST_POCKETBASE;
const HERE = import.meta.dirname;
const PORT = 18095;
const LOCAL = `http://127.0.0.1:${PORT}`;
const MINE = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;
const skip = { skip: !binary ? 'no WDL_TEST_POCKETBASE' : !MINE && 'this machine has no address but its own loopback' };

/** A PocketBase on every address, which is told that the machine's own one is `own`. */
async function pocketbase(own, ask) {
  const dir = mkdtempSync(join(tmpdir(), 'wdl-proxy-'));
  const dirs = ['--dir', join(dir, 'pb_data'), '--migrationsDir', join(HERE, 'pb_migrations'), '--hooksDir', join(HERE, 'pb_hooks')];
  const root = { identity: 'root@example.com', password: 'throwaway-1234' };
  writeFileSync(join(dir, 'hostname'), `#!/bin/sh\necho "192.0.2.50 ${own} "\n`);
  chmodSync(join(dir, 'hostname'), 0o755);
  const path = process.env.PATH;
  execFileSync(binary, ['superuser', 'upsert', root.identity, root.password, ...dirs], { stdio: 'ignore', timeout: 30_000, killSignal: 'SIGKILL' });
  process.env.PATH = `${dir}:${path}`;
  let server;
  try {
    server = await serve(binary, `http://0.0.0.0:${PORT}`, dir, dirs);
    const send = (at, method, url, body, headers) => fetch(at + url, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
    const { token } = await (await send(LOCAL, 'POST', '/api/collections/_superusers/auth-with-password', root)).json();
    /** Every rule counts anew after a save. */
    const settings = async (headers) => {
      const res = await send(LOCAL, 'PATCH', '/api/settings', { trustedProxy: { headers, useLeftmostIP: false },
        rateLimits: { enabled: true, rules: [{ label: '/api/', maxRequests: 2, duration: 60 }] } }, { authorization: token });
      assert.equal(res.status, 200, await res.text());
    };
    /** The status of one request for each address named in the header; `null` is no header. */
    const from = async (at, ...named) => {
      const out = [];
      for (const ip of named) out.push((await send(at, 'GET', '/api/health', undefined, ip ? { 'x-forwarded-for': ip } : {})).status);
      return out;
    };
    const says = () => execFileSync(process.execPath, [join(HERE, 'visitors.mjs'), join(dir, 'pb_data')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, WDL_SITE: LOCAL } });
    await ask({ settings, from, says });
  } finally {
    process.env.PATH = path;
    await server?.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

const A = '198.51.100.1', B = '198.51.100.2', C = '198.51.100.3';

test('behind the proxy each visitor is counted alone, once its header is trusted', skip, () => pocketbase(MINE, async ({ settings, from, says }) => {
  const direct = `http://${MINE}:${PORT}`;
  await settings([]);
  assert.deepEqual(await from(direct, A, A, B), [200, 200, 429], 'without it, all are one');
  let before = '';
  for (let i = 0; i < 20 && !/the proxy: 3,/.test(before); i++) { // PocketBase writes its log every few seconds
    await new Promise((done) => setTimeout(done, 500));
    before = says();
  }
  assert.match(before, /the proxy: 3, counted as 0 visitor\(s\), and 3 of them as this server itself\n/);
  for (const proxy of [direct, LOCAL]) {
    await settings(['X-Forwarded-For']);
    assert.deepEqual(await from(proxy, A, A, A, B), [200, 200, 429, 200], proxy);
  }
  await settings(['X-Forwarded-For']);
  // What a visitor wrote stands before what the proxy adds.
  assert.deepEqual(await from(direct, `${A}, ${C}`, `${B}, ${C}`, `${A}, ${B}, ${C}`), [200, 200, 429]);
  const said = says();
  assert.match(said, /Request limit: on\n  \/api\/: 2 in 60 s\nTrusted header: X-Forwarded-For\n/);
  assert.match(said, /through the proxy: \d+, counted as 3 visitor\(s\), and 3 of them as this server itself\n/);
  // Nothing stands in front of this one to add the real address, so here it is believed.
  assert.match(said, /made-up address, sent through the site: BELIEVED/);
  assert.ok(!said.includes(MINE) && !said.includes(A), 'it names no address');
}));

test('straight to the port, an address in the header is not believed', skip, () => pocketbase('192.0.2.51', async ({ settings, from }) => {
  const direct = `http://${MINE}:${PORT}`;
  await settings(['X-Forwarded-For']);
  assert.deepEqual(await from(direct, A, B, C, null), [200, 200, 429, 429]);
  assert.deepEqual(await from(LOCAL, A, B, C), [200, 200, 200], 'the proxy’s are, all the same');
  await settings(['X-Real-IP', 'X-Forwarded-For']);
  assert.deepEqual(await from(direct, A, B, C), [200, 200, 429], 'whichever header it is');
}));
