/**
 * deploy.sh against a pretend VPS: a bare repo for GitHub, a home directory with
 * a checkout and a pb/, and a server with PocketBase's rules for pb_public
 * (path resolved per request, index.html for a missing file, 304 by date).
 *
 *   node --test deploy/dreamhost/deploy.test.mjs      (make test:deploy)
 *
 * Each step builds on the one before, so they run in order. A site holding
 * `apps/sick.txt` makes the server answer 500, which is a failed health check.
 * WDL_TEST_SERVER replaces the server: a command given <pb_public> <port>.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const REPO = join(import.meta.dirname, '../..');
const tmp = mkdtempSync(join(tmpdir(), 'wdl-deploy-'));
const [origin, work, home] = ['origin.git', 'work', 'home'].map((name) => join(tmp, name));
const checkout = join(home, 'wdl');
const pb = join(home, 'pb');
const site = join(pb, 'pb_public');
const env = {
  PATH: `${dirname(process.execPath)}:${process.env.PATH}`, HOME: home, GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
};
let base;
let stop;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
const get = (path, headers) => fetch(`${base}${path}`, { headers });
const text = async (path) => (await get(path)).text();
const live = () => realpathSync(site);

function serve(port = 0) {
  const custom = process.env.WDL_TEST_SERVER;
  if (custom) {
    const child = spawn(custom, [site, String(port || 18090)], { stdio: 'inherit' });
    base = `http://127.0.0.1:${port || 18090}`;
    return new Promise((done) => setTimeout(() => done(() => new Promise((gone) => { child.once('exit', gone); child.kill(); })), 500));
  }
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (existsSync(join(site, 'apps/sick.txt'))) return res.writeHead(500).end();
    if (pathname === '/api/health') return res.end('{"code":200}');
    let file = join(site, pathname);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) file = join(site, 'index.html');
    if (!existsSync(file)) return res.writeHead(404).end();
    const changed = Math.floor(statSync(file).mtimeMs / 1000);
    if (Date.parse(req.headers['if-modified-since'] ?? 0) / 1000 >= changed) return res.writeHead(304).end();
    return res.writeHead(200, { 'last-modified': new Date(changed * 1000).toUTCString() }).end(readFileSync(file));
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => {
    base = `http://127.0.0.1:${server.address().port}`;
    done(() => new Promise((gone) => { server.close(gone); server.closeAllConnections(); }));
  }));
}

const sickIsLive = async (child) => {
  while (!existsSync(join(site, 'apps/sick.txt')) && child.exitCode === null) await new Promise((next) => setTimeout(next, 5));
};

/** Run the checkout's deploy.sh the way sshd runs a forced command. */
function deploy(command, { onStart } = {}) {
  return new Promise((done) => {
    const child = spawn(join(checkout, 'deploy/dreamhost/deploy.sh'), [], {
      env: { ...env, BASE_URL: base, ...(command === undefined ? {} : { SSH_ORIGINAL_COMMAND: command }) },
    });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { out += chunk; });
    child.on('close', (status) => done({ status, out }));
    onStart?.(child);
  });
}

function push(message, change) {
  change();
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', message);
  git(work, 'push', '-qf', 'origin', 'HEAD:main');
  return git(work, 'rev-parse', 'HEAD');
}
const write = (path, body) => { mkdirSync(dirname(join(work, path)), { recursive: true }); writeFileSync(join(work, path), body); };
const edit = (path, add) => writeFileSync(join(work, path), readFileSync(join(work, path), 'utf8') + add);
const drop = (path) => rmSync(join(work, path), { recursive: true });

let first;
let good;

before(async () => {
  mkdirSync(work);
  for (const path of ['.gitignore', 'apps', 'deploy', 'examples/goals', 'packages/core/src', 'registry', 'scripts', 'spec']) {
    cpSync(join(REPO, path), join(work, path), { recursive: true });
  }
  git(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
  git(work, 'init', '-q', '-b', 'main');
  git(work, 'remote', 'add', 'origin', origin);
  first = push('first', () => {});
  git(tmp, 'clone', '-q', origin, checkout);
  // As `make deploy` and `make deploy:db` leave the box today.
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'index.html'), 'put here by hand');
  cpSync(join(work, 'deploy/pocketbase/pb_migrations'), join(pb, 'pb_migrations'), { recursive: true });
  cpSync(join(work, 'deploy/pocketbase/pb_hooks'), join(pb, 'pb_hooks'), { recursive: true });
  stop = await serve();
});
after(async () => { await stop(); rmSync(tmp, { recursive: true, force: true }); });

test('a first deploy that fails its health check restores the hand-made site', async () => {
  push('sick', () => write('apps/sick.txt', 'x'));
  const { status, out } = await deploy();
  assert.equal(status, 1, out);
  assert.match(out, /rolled back to \S+-by-hand and healthy/);
  assert.equal(await text('/'), 'put here by hand');
});

test('a Node compiled without TypeScript support is refused before anything moves', async () => {
  // As Node 22.22.1 is on the VPS: new enough, the function exists, and it throws.
  const local = join(home, '.local/node');
  mkdirSync(join(local, 'bin'), { recursive: true });
  writeFileSync(join(local, 'no-typescript.cjs'), `const builtin = require('node:module');
    builtin.stripTypeScriptTypes = () => { throw Object.assign(new Error('Node.js is not compiled with TypeScript support'), { code: 'ERR_NO_TYPESCRIPT' }); };
    builtin.syncBuiltinESMExports();`);
  writeFileSync(join(local, 'bin/node'), `#!/bin/sh\nexec '${process.execPath}' --require '${join(local, 'no-typescript.cjs')}' "$@"\n`);
  chmodSync(join(local, 'bin/node'), 0o755);
  const has = execFileSync(join(local, 'bin/node'), ['-p', 'typeof require("node:module").stripTypeScriptTypes'], { encoding: 'utf8' });
  assert.equal(has.trim(), 'function', 'the stand-in runs, and has the function');
  const was = live();
  const head = git(checkout, 'rev-parse', 'HEAD');
  push('for a Node that cannot build it', () => write('apps/unbuilt.txt', 'x'));
  const { status, out } = await deploy();
  rmSync(local, { recursive: true });
  assert.equal(status, 1, out);
  assert.match(out, new RegExp(`REFUSED, nothing changed: this Node \\(${process.version}\\) cannot strip TypeScript`));
  assert.ok(!out.includes(home), out);
  assert.equal(live(), was);
  assert.equal(git(checkout, 'rev-parse', 'HEAD'), head);
});

test('a good deploy goes live, and names its commit', async () => {
  first = push('well', () => drop('apps/sick.txt'));
  const { status, out } = await deploy(`deploy ${first}`);
  assert.equal(status, 0, out);
  assert.match(out, new RegExp(`healthy at ${first.slice(0, 7)}`));
  assert.doesNotMatch(out, /DATABASE/);
  assert.ok(!out.includes(home), 'the home directory stays out of a public log');
  assert.equal((await text('/commit.txt')).trim(), first);
  assert.match(await text('/apps/builder/'), /builder\.js/);
});

test('nothing new: nothing happens', async () => {
  const was = live();
  const { status, out } = await deploy('deploy');
  assert.equal(status, 0, out);
  assert.match(out, /nothing to do/);
  assert.equal(live(), was);
});

test('a visitor sees the old site or the new one throughout, never neither', async () => {
  good = push('change', () => write('apps/new.txt', 'new'));
  const seen = new Set();
  let running = true;
  const visitor = (async () => {
    while (running) {
      const response = await get('/commit.txt');
      seen.add(`${response.status} ${(await response.text()).trim()}`);
    }
  })();
  const { status, out } = await deploy();
  running = false;
  await visitor;
  assert.equal(status, 0, out);
  assert.deepEqual([...seen], [`200 ${first}`, `200 ${good}`]);
});

for (const [what, change, undo, says] of [
  ['an app that does not parse', () => edit('apps/builder/builder.js', '\nconst = ;\n'), 'apps/builder/builder.js', /builder\.js: Unexpected token/],
  ['an import nothing exports', () => edit('apps/display/board.js', "\nimport { nope } from '../shared/sets.js';\n"), 'apps/display/board.js', /does not provide an export named 'nope'/],
  ['a core that does not build', () => edit('packages/core/src/units.ts', '\nconst x: = 1;\n'), 'packages/core/src/units.ts', /failed: node scripts\/deploy-web\.mjs/],
]) {
  test(`${what} never goes live`, async () => {
    const was = live();
    push(what, change);
    const { status, out } = await deploy();
    assert.equal(status, 1, out);
    assert.match(out, says);
    assert.match(out, /the site is unchanged/);
    assert.ok(!out.includes(home), out);
    assert.equal(live(), was);
    push('undo', () => git(work, 'checkout', '-q', good, '--', undo));
  });
}

test('a failed health check puts the last release back, for browsers that cached the bad one too', async () => {
  assert.equal((await deploy()).status, 0);
  const was = live();
  const page = await text('/apps/builder/');
  push('sick again', () => { write('apps/sick.txt', 'x'); edit('apps/builder/index.html', '<!-- bad -->'); });
  let bad;
  const { status, out } = await deploy(undefined, { onStart: async (child) => {
    await sickIsLive(child);
    bad = statSync(join(site, 'apps/builder/index.html')).mtime.toUTCString();
  } });
  assert.equal(status, 1, out);
  assert.match(out, /rolled back to \S+ and healthy/);
  assert.equal(live(), was);
  const again = await get('/apps/builder/', { 'if-modified-since': bad });
  assert.equal(again.status, 200, 'not "unchanged"');
  assert.equal(await again.text(), page);
  good = push('well again', () => { drop('apps/sick.txt'); git(work, 'checkout', '-q', good, '--', 'apps/builder/index.html'); });
});

test('killed between the swap and the check, it puts the last release back', async () => {
  const was = live();
  push('sick, killed', () => write('apps/sick.txt', 'x'));
  const { status, out } = await deploy(undefined, { onStart: async (child) => {
    await sickIsLive(child);
    child.kill('SIGTERM');
  } });
  assert.notEqual(status, 0, out);
  assert.equal(live(), was, out);
  good = push('well, once more', () => drop('apps/sick.txt'));
});

test('a main without the apps, or without this script, is refused before anything moves', async () => {
  assert.equal((await deploy()).status, 0);
  const was = live();
  const head = git(checkout, 'rev-parse', 'HEAD');
  for (const path of ['apps/builder', 'deploy/dreamhost']) {
    push(`no ${path}`, () => drop(path));
    const { status, out } = await deploy();
    assert.equal(status, 1, out);
    assert.match(out, new RegExp(`REFUSED, nothing changed: \\w+ has no ${path}`));
    assert.equal(live(), was);
    assert.equal(git(checkout, 'rev-parse', 'HEAD'), head);
    good = push('back', () => git(work, 'checkout', '-q', good, '--', path));
  }
  push('broken script', () => edit('deploy/dreamhost/deploy.sh', '\nif then\n'));
  assert.match((await deploy()).out, /deploy\.sh in \w+ does not parse/);
  good = push('back', () => git(work, 'checkout', '-q', good, '--', 'deploy/dreamhost'));
});

test('only the commit that was tested goes live, and an old run cannot undo a newer one', async () => {
  const untested = push('untested', () => write('apps/untested.txt', 'x'));
  assert.equal((await deploy(`deploy ${good}`)).status, 0);
  assert.equal((await text('/commit.txt')).trim(), good);
  assert.equal((await deploy(`deploy ${untested}`)).status, 0);
  const { status, out } = await deploy(`deploy ${good}`);
  assert.equal(status, 0, out);
  assert.match(out, /nothing to do/);
  assert.equal((await text('/commit.txt')).trim(), untested);
  good = untested;
});

test('the key runs nothing else', async () => {
  for (const command of ['ls', 'deploy; ls', 'deploy $(ls)', `deploy ${good} x`, 'deploy --help', `deploy\n${good}`]) {
    const { status, out } = await deploy(command);
    assert.equal(status, 1, command);
    assert.match(out, /this key only runs/);
  }
  assert.match((await deploy(`deploy ${'0'.repeat(40)}`)).out, /is not on origin\/main/);
});

test('two at once: the second waits, then finds nothing to do', async () => {
  good = push('both', () => write('apps/both.txt', 'x'));
  const both = await Promise.all([deploy(), deploy()]);
  assert.deepEqual(both.map(({ status }) => status), [0, 0]);
  assert.deepEqual(both.map(({ out }) => /nothing to do/.test(out)).sort(), [false, true]);
});

test('database changes are named until make deploy:db has copied them, and never applied', async () => {
  const name = '1799999999_later.js';
  const sha = push('migration', () => { write(`deploy/pocketbase/pb_migrations/${name}`, '// x'); edit('deploy/pocketbase/pb_hooks/wdl_guards.pb.js', '\n'); });
  const says = new RegExp(`DATABASE CHANGES NOT APPLIED, run make deploy:db: ${name} pb_hooks/`);
  assert.match((await deploy(`deploy ${sha}`)).out, says);
  assert.match((await deploy()).out, says);
  assert.ok(!existsSync(join(pb, 'pb_migrations', name)));
  cpSync(join(work, 'deploy/pocketbase/pb_migrations'), join(pb, 'pb_migrations'), { recursive: true });
  cpSync(join(work, 'deploy/pocketbase/pb_hooks'), join(pb, 'pb_hooks'), { recursive: true });
  assert.doesNotMatch((await deploy()).out, /DATABASE/);
  good = sha;
});

test('a dirty checkout, a rewritten main and a stopped PocketBase are refused', async () => {
  const was = live();
  writeFileSync(join(checkout, 'apps/stray.txt'), 'x');
  assert.match((await deploy()).out, /local changes/);
  rmSync(join(checkout, 'apps/stray.txt'));

  git(work, 'reset', '-q', '--hard', 'HEAD~1');
  push('rewritten', () => write('apps/rewritten.txt', 'x'));
  assert.match((await deploy()).out, /main was rewritten/);
  git(work, 'reset', '-q', '--hard', good);
  good = push('put right', () => write('apps/right.txt', 'x'));

  const { port } = new URL(base);
  await stop();
  assert.match((await deploy()).out, /PocketBase is not answering/);
  stop = await serve(Number(port));
  assert.equal(live(), was);
});

test('a make deploy in between is replaced by the next push, and old releases are pruned', async () => {
  rmSync(join(live(), 'commit.txt')); // rsync --delete, through the link
  writeFileSync(join(live(), 'index.html'), 'by hand again');
  const { status, out } = await deploy();
  assert.equal(status, 0, out);
  assert.equal((await text('/commit.txt')).trim(), good);
  assert.ok(lstatSync(site).isSymbolicLink());
  const kept = readdirSync(join(pb, 'pb_releases'), { withFileTypes: true }).filter((entry) => entry.isDirectory());
  assert.equal(kept.length, 5);
});
