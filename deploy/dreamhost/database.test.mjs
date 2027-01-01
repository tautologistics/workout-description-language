/**
 * The database step (`database <commit>`, database.sh) against a pretend VPS: a bare repo
 * for GitHub, a home directory with a checkout and a pb/, a stand-in for systemctl, and a
 * real PocketBase with this repo's migrations and hooks, because what is tested is what
 * PocketBase does with a migration or a hook that is wrong.
 *
 *   WDL_TEST_POCKETBASE=<binary> node --test deploy/dreamhost/database.test.mjs      (make test:deploy)
 *
 * It needs sqlite3 too. Each step builds on the one before, so they run in order.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const binary = process.env.WDL_TEST_POCKETBASE && resolve(process.env.WDL_TEST_POCKETBASE);
const real = { skip: !binary && 'no WDL_TEST_POCKETBASE' };
const REPO = join(import.meta.dirname, '../..');
const MIGRATIONS = 'deploy/pocketbase/pb_migrations';
const HOOKS = 'deploy/pocketbase/pb_hooks';
const tmp = mkdtempSync(join(tmpdir(), 'wdl-database-'));
const [origin, work, home, bin] = ['origin.git', 'work', 'home', 'bin'].map((name) => join(tmp, name));
const checkout = join(home, 'wdl');
const pb = join(home, 'pb');
const flag = (name) => join(tmp, name);
let env;
let base;
let su;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
const systemctl = (verb) => execFileSync(join(bin, 'systemctl'), ['--user', verb, 'pocketbase'], { env, stdio: 'ignore' });
const pid = () => readFileSync(flag('pid'), 'utf8').trim();
const path = (at) => join(work, at);
const write = (at, body) => { mkdirSync(dirname(path(at)), { recursive: true }); writeFileSync(path(at), body); };

const api = async (method, at, token, body) => {
  const res = await fetch(`${base}/api/collections/${at}`, {
    method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', ...(token && { authorization: token }) },
  });
  return { status: res.status, ...(res.status === 204 ? {} : await res.json()) };
};
const up = async () => {
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) return;
    assert.ok(i < 100, 'PocketBase did not start');
    await new Promise((next) => setTimeout(next, 100));
  }
};

/** Everything a failed run has to leave as it was, the process included when `running`. */
const state = () => {
  const files = (dir) => readdirSync(join(pb, dir), { recursive: true }).sort()
    .map((name) => [name, name.endsWith('.js') && readFileSync(join(pb, dir, name), 'utf8')]);
  const db = new DatabaseSync(join(pb, 'pb_data/data.db'), { readOnly: true });
  const rows = (sql) => db.prepare(sql).all().map((row) => ({ ...row }));
  try {
    return {
      migrations: files('pb_migrations'), hooks: files('pb_hooks'),
      had: rows('SELECT file FROM _migrations ORDER BY file'), schema: rows('SELECT name, sql FROM sqlite_master ORDER BY name'),
      workouts: rows('SELECT id, title FROM workouts ORDER BY id'), users: rows('SELECT id, handle FROM users ORDER BY id'),
    };
  } finally { db.close(); }
};
const snapshots = (kind) => readdirSync(join(pb, 'pb_backups')).filter((name) => name.includes(`-${kind}`));

/** Run the checkout's deploy.sh the way sshd runs a forced command. */
function run(command, { onOut, onStart, tries } = {}) {
  return new Promise((done) => {
    // In a group of its own, so that a test can end it with all it started.
    const child = spawn(join(checkout, 'deploy/dreamhost/deploy.sh'), [], { detached: true, env: { ...env, SSH_ORIGINAL_COMMAND: command, TRIES: tries ?? '60' } });
    onStart?.(child);
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { out += chunk; onOut?.(out, child); });
    child.on('exit', (status, signal) => done({ status, signal, out }));
  });
}
/** Once the new files are in and the live migration has begun, which it writes to `slow`. */
const whenChanging = (act) => async (child) => {
  rmSync(flag('slow'), { force: true });
  while (!existsSync(flag('slow')) && child.exitCode === null) await new Promise((next) => setTimeout(next, 10));
  act(child);
};
const slowMigration = (name) => write(`${MIGRATIONS}/${name}`, `migrate((app) => {
  if (${LIVE.replace('$app', 'app')}) { $os.writeFile("${flag('slow')}", "x", 0o644); sleep(1500); }
}, () => {});\n`);
function push(message, change) {
  change();
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', message);
  git(work, 'push', '-qf', 'origin', 'HEAD:main');
  return git(work, 'rev-parse', 'HEAD');
}
const undo = (good) => push('undo', () => { git(work, 'rm', '-rqf', MIGRATIONS, HOOKS); git(work, 'checkout', '-q', good, '--', MIGRATIONS, HOOKS); });
const addsField = (name) => `migrate((app) => {
  const c = app.findCollectionByNameOrId("workouts");
  c.fields.add(new TextField({ name: "${name}" }));
  app.save(c);
}, () => {});\n`;
// True for the live database, false for the copy a run rehearses on.
const LIVE = '!$app.dataDir().includes("pb_database")';
/** A file for the server to do something once, as each stand-in below looks for. */
const once = (name) => writeFileSync(flag(name), '');

let good;

before(async () => {
  if (!binary) return;
  mkdirSync(work);
  mkdirSync(bin);
  const port = await new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: free } = s.address(); s.close(() => done(free)); }); });
  base = `http://127.0.0.1:${port}`;
  env = {
    PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`, HOME: home, GIT_CONFIG_NOSYSTEM: '1', BASE_URL: base,
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
  };
  // The unit of pocketbase.user.service, as far as these tests need one.
  writeFileSync(join(bin, 'systemctl'), `#!/bin/bash
    [ "$1 $3" = "--user pocketbase" ] || exit 64
    alive() { [ -s '${flag('pid')}' ] && kill -0 "$(cat '${flag('pid')}')" 2>/dev/null; }
    case "$2" in
      is-active) alive ;;
      stop)
        # As systemd does it: one that does not end when it is told to is ended. What it said is for after().
        if alive; then
          kill "$(cat '${flag('pid')}')"
          for i in {1..200}; do alive || break; sleep 0.05; done
          if alive; then
            kill -QUIT "$(cat '${flag('pid')}')"; sleep 3; tail -c 60000 '${flag('serve.log')}' >>'${flag('hung')}'
            kill -KILL "$(cat '${flag('pid')}')" 2>/dev/null
          fi
        fi
        rm -f '${flag('pid')}'
        if [ -e '${flag('slow-stop')}' ]; then rm '${flag('slow-stop')}'; sleep 1; fi ;;
      start)
        if [ -e '${flag('no-start')}' ]; then rm '${flag('no-start')}'; echo "Job for pocketbase.service failed." >&2; exit 1; fi
        alive && exit 0
        setsid '${pb}/pocketbase' serve --http 127.0.0.1:${port} --dir '${pb}/pb_data' --migrationsDir '${pb}/pb_migrations' --publicDir '${pb}/pb_public' --dev=false </dev/null >>'${flag('serve.log')}' 2>&1 &
        echo $! >'${flag('pid')}' ;;
      *) exit 64 ;;
    esac\n`, { mode: 0o755 });

  for (const from of ['.gitignore', 'apps', 'deploy', 'examples/goals', 'packages/core/src', 'registry', 'scripts', 'spec']) cpSync(join(REPO, from), path(from), { recursive: true });
  git(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
  git(work, 'init', '-q', '-b', 'main');
  git(work, 'remote', 'add', 'origin', origin);
  good = push('first', () => {});
  git(tmp, 'clone', '-q', origin, checkout);

  mkdirSync(join(pb, 'pb_public'), { recursive: true });
  writeFileSync(join(pb, 'pb_public/index.html'), 'by hand');
  symlinkSync(binary, join(pb, 'pocketbase'));
  cpSync(path(MIGRATIONS), join(pb, 'pb_migrations'), { recursive: true });
  cpSync(path(HOOKS), join(pb, 'pb_hooks'), { recursive: true });
  // The live box has one that its admin page wrote and the repo has not.
  writeFileSync(join(pb, 'pb_migrations/1700000000_from_the_admin_page.js'), 'migrate(() => {}, () => {});\n');
  const root = { identity: 'root@example.com', password: 'throwaway-1234' };
  execFileSync(join(pb, 'pocketbase'), ['superuser', 'upsert', root.identity, root.password, '--dir', join(pb, 'pb_data'), '--dev=false'], { env, stdio: 'ignore' });
  systemctl('start');
  await up();
  su = (await api('POST', '_superusers/auth-with-password', null, root)).token;
  assert.equal((await api('POST', 'movements/records', su, { movementId: 'squat', title: 'Squat', scope: 'global' })).status, 200);
  assert.equal((await workout('before')).status, 200);
});
after(() => {
  if (binary) systemctl('stop');
  if (existsSync(flag('hung'))) console.error(`PocketBase had not ended 10 seconds after it was told to. It was here:\n${readFileSync(flag('hung'), 'utf8')}`);
  rmSync(tmp, { recursive: true, force: true });
});
const workout = (title) => api('POST', 'workouts/records', su, { owner: 'org0crossfit001', title, source: `# ${title}\n`, wdlId: `crossfit:${title}`, visibility: 'public' });

/** Run a change that has to come to nothing, and see that it did. `running`: the live PocketBase never stopped. */
async function comesToNothing(what, change, { says, running, command, ...options }) {
  const was = state();
  const process = pid();
  const kept = snapshots('before').length;
  const sha = push(what, change);
  const { status, out } = await run(command?.(sha) ?? `database ${sha}`, options);
  assert.notEqual(status, 0, out);
  for (const line of [says].flat()) assert.match(out, line);
  assert.ok(!out.includes(home), out);
  assert.doesNotMatch(out, /example\.com|needs a human/);
  await up();
  assert.deepEqual(state(), was, out);
  assert.equal(pid() === process, Boolean(running), out);
  assert.equal(snapshots('before').length, kept + (running ? 0 : 1));
  assert.ok(!existsSync(join(pb, 'pb_database')), 'no copy of the database is left behind');
  good = undo(good);
  return out;
}

test('nothing waits: nothing happens', real, async () => {
  const process = pid();
  const { status, out } = await run(`database ${good}`);
  assert.equal(status, 0, out);
  assert.match(out, /nothing to do: the database has every change/);
  assert.equal(pid(), process);
  assert.deepEqual(snapshots('before'), []);
});

test('a publish reports a waiting migration and hook, and leaves them', real, async () => {
  const was = state();
  const process = pid();
  good = push('waiting', () => {
    write(`${MIGRATIONS}/1799000001_first.js`, addsField('first'));
    write(`${HOOKS}/new.pb.js`, 'routerAdd("GET", "/hello", (e) => e.string(200, "new hook"));\n');
    rmSync(path(`${HOOKS}/wdl_cache.pb.js`));
  });
  const { status, out } = await run(`deploy ${good}`);
  assert.equal(status, 0, out);
  assert.match(out, /DATABASE CHANGES NOT APPLIED: 1799000001_first\.js pb_hooks\/ \(/);
  assert.deepEqual(state(), was);
  assert.equal(pid(), process);
});

test('they are applied, with a good snapshot from before, and everything else is still there', real, async () => {
  const { status, out } = await run(`database ${good}`);
  assert.equal(status, 0, out);
  assert.match(out, /to apply from \w+: 1799000001_first\.js, and new hooks/);
  assert.match(out, /applied and healthy/);
  assert.ok(!out.includes(home), out);
  const now = state();
  assert.ok(now.had.some(({ file }) => file === '1799000001_first.js'));
  assert.ok(now.migrations.some(([name]) => name === '1700000000_from_the_admin_page.js'), 'a migration only the server has stays');
  assert.deepEqual(now.workouts.map(({ title }) => title), ['before']);
  assert.equal(await (await fetch(`${base}/hello`)).text(), 'new hook');
  assert.ok(!existsSync(join(pb, 'pb_hooks/wdl_cache.pb.js')), 'a hook taken out of the repo is gone');
  assert.ok(!existsSync(join(pb, 'pb_database')));

  const [kept, ...more] = snapshots('before');
  assert.deepEqual(more, []);
  const old = new DatabaseSync(join(pb, 'pb_backups', kept), { readOnly: true });
  assert.equal(old.prepare("SELECT count(*) AS n FROM _migrations WHERE file = '1799000001_first.js'").get().n, 0);
  assert.equal(old.prepare('SELECT count(*) AS n FROM workouts').get().n, 1);
  old.close();
  assert.doesNotMatch((await run('deploy')).out, /DATABASE/);
});

test('two at once, and a publish beside them: one applies, one finds nothing to do, the site goes up', real, async () => {
  good = push('both', () => { write(`${MIGRATIONS}/1799000002_second.js`, addsField('second')); write('apps/new.txt', 'new'); });
  const all = await Promise.all([run(`database ${good}`), run(`database ${good}`), run(`deploy ${good}`)]);
  assert.deepEqual(all.map(({ status }) => status), [0, 0, 0], all.map(({ out }) => out).join('\n'));
  assert.deepEqual(all.slice(0, 2).map(({ out }) => /nothing to do/.test(out)).sort(), [false, true]);
  assert.equal(await (await fetch(`${base}/apps/new.txt`)).text(), 'new');
});

for (const [what, change, says] of [
  ['a migration that fails', () => write(`${MIGRATIONS}/1799000003_bad.js`, `migrate((app) => {
    app.db().newQuery("DELETE FROM workouts").execute();
    throw new Error("no room for someone@example.com");
  }, () => {});\n`), [/failed: the migrations, on a copy\. Nothing changed/, /failed to apply migration 1799000003_bad\.js.*\(address\)/]],
  ['a migration that does not parse', () => write(`${MIGRATIONS}/1799000003_bad.js`, 'const = ;\n'), [/failed: the migrations, on a copy/, /1799000003_bad\.js: SyntaxError/]],
  // Left to itself PocketBase starts without such a hook, and says so only in its own log.
  ['a hook that does not load', () => write(`${HOOKS}/bad.pb.js`, 'nope(1);\n'), /nope is not defined/],
  ['a migration that empties a table that matters', () => write(`${MIGRATIONS}/1799000003_bad.js`, 'migrate((app) => { app.db().newQuery("DELETE FROM movements").execute(); }, () => {});\n'), /failed: checking the copy after the migrations/],
  ['a migration that hides the workouts from visitors', () => write(`${MIGRATIONS}/1799000003_bad.js`, 'migrate((app) => { const c = app.findCollectionByNameOrId("workouts"); c.listRule = null; app.save(c); }, () => {});\n'), /failed: starting PocketBase on the copy and reading from it/],
]) {
  test(`${what} is found on the copy, and the live PocketBase never stops`, real, () => comesToNothing(what, change, { says, running: true, tries: '4' }));
}

const waits = () => write(`${MIGRATIONS}/1799000003_third.js`, addsField('third'));

test('a migration that fails only on the live database is undone', real, () => comesToNothing('live only', () => write(`${MIGRATIONS}/1799000003_bad.js`,
  `migrate((app) => { if (${LIVE.replace('$app', 'app')}) throw new Error("only here"); }, () => {});\n`), { says: [/failed: the migrations$/m, /only here/, /healthy, as before/] }));

test('a PocketBase that does not start is undone', real, () => comesToNothing('no start', () => { waits(); once('no-start'); },
  { says: [/failed: starting PocketBase/, /Job for pocketbase\.service failed/, /healthy, as before/] }));

test('what somebody saved before a failed check is kept in a copy', real, async () => {
  let saved;
  const out = await comesToNothing('sick', () => { waits(); write(`${HOOKS}/sick.pb.js`, `onRecordsListRequest((e) => { if (${LIVE}) throw new BadRequestError("sick"); e.next(); }, "workouts");\n`); }, {
    says: [/failed: PocketBase does not answer/, /healthy, as before/], tries: '12',
    onOut: (text) => { if (/snapshot taken/.test(text)) saved ??= up().then(() => workout('in-between')); },
  });
  assert.equal((await saved).status, 200, 'saved while the new version ran');
  const undone = snapshots('undone').sort().at(-1);
  assert.match(out, new RegExp(`is kept: ${undone}`));
  const copy = new DatabaseSync(join(pb, 'pb_backups', undone), { readOnly: true });
  assert.deepEqual(copy.prepare('SELECT title FROM workouts ORDER BY title').all().map(({ title }) => title), ['before', 'in-between']);
  copy.close();
});

test('told to stop while the live files are changed, it puts them back', real, () => comesToNothing('told to stop', () => slowMigration('1799000003_slow.js'), {
  says: [/putting the database and its files back/, /healthy, as before/], onStart: whenChanging((child) => child.kill('SIGTERM')),
}));

test('a connection lost halfway does not stop it', real, async () => {
  good = push('lost', () => { waits(); once('slow-stop'); });
  const { status } = await run(`database ${good}`, { onOut: (text, child) => {
    if (/stopping PocketBase/.test(text)) { child.stdout.destroy(); child.stderr.destroy(); child.kill('SIGHUP'); }
  } });
  assert.equal(status, 0);
  assert.ok(state().had.some(({ file }) => file === '1799000003_third.js'));
  assert.match((await run(`database ${good}`)).out, /nothing to do/);
});

test('an older commit is refused once main has newer database files, and is as good as the newest when it has not', real, async () => {
  const old = good;
  good = push('newer', () => write(`${MIGRATIONS}/1799000004_fourth.js`, addsField('fourth')));
  const was = state();
  assert.match((await run(`database ${old}`)).out, /REFUSED, nothing changed: main has newer database files/);
  assert.deepEqual(state(), was);
  const newest = push('apps only', () => write('apps/other.txt', 'x'));
  assert.match((await run(`database ${good}`)).out, /1799000004_fourth\.js[\s\S]*applied and healthy/);
  good = newest;

  git(work, 'checkout', '-q', '--detach');
  write(`${MIGRATIONS}/1799000005_branch.js`, addsField('branch'));
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', 'on a branch');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/branch');
  assert.match((await run(`database ${git(work, 'rev-parse', 'HEAD')}`)).out, /is not on origin\/main/);
  git(work, 'checkout', '-q', 'main');
});

test('the key takes nothing else, and a service that systemd does not run is refused', real, async () => {
  for (const command of ['database; ls', 'database $(ls)', `database ${good} x`, 'database --help', `database\n${good}`, 'databases']) {
    const { status, out } = await run(command);
    assert.equal(status, 1, command);
    assert.match(out, /this key only runs/);
  }
  const was = pid();
  writeFileSync(flag('pid'), '');
  const { status, out } = await run(`database ${good}`);
  writeFileSync(flag('pid'), was);
  assert.equal(status, 1);
  assert.match(out, /REFUSED, nothing changed: systemd does not say/);
});

test('cut off with no chance to put things back, it says so and leaves them to a person', real, async () => {
  push('cut off', () => slowMigration('1799000006_slow.js'));
  const { signal } = await run('database', { onStart: whenChanging((child) => process.kill(-child.pid, 'SIGKILL')) });
  assert.equal(signal, 'SIGKILL');
  for (const command of ['database', 'deploy']) assert.match((await run(command)).out, /not answering, and a database run was cut off/);
  systemctl('start');
  await up();
  const { status, out } = await run('database');
  assert.equal(status, 1);
  assert.match(out, /REFUSED, nothing changed: an earlier run was cut off/);
  assert.ok(existsSync(join(pb, 'pb_database/before')), 'the files from before are still there');
});
