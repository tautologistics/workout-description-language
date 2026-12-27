/**
 * backup-to-s3.mjs against two pretend S3 services and a pretend home directory.
 *
 *   node --test deploy/pocketbase/backup-to-s3.test.mjs      (make test:deploy)
 *
 * The nightly runs are the lines in crontab.fragment themselves, so the lines people
 * paste are the lines that are tested. It needs age and age-keygen on the PATH, and makes
 * a throwaway key pair.
 */
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sign } from './backup-to-s3.mjs';

const REPO = join(import.meta.dirname, '../..');
const SECRET = 'not-a-real-secret';
const NIGHT = 24 * 60;
const home = mkdtempSync(join(tmpdir(), 'wex-s3-'));
const backups = join(home, 'pb/pb_backups');
const logFile = join(backups, 's3.log');
const age = join(home, '.local/bin/age');
const publicKeyFile = join(home, 'pb/backup-key.pub');
/** A command line as the setup steps give it, with `input` for the clipboard. */
const shell = (command, input = '') => execFileSync('/bin/sh', ['-c', command], { input, stdio: ['pipe', 'pipe', 'ignore'] });
let privateKey;
let publicKey;
const lines = readFileSync(join(REPO, 'deploy/pocketbase/crontab.fragment'), 'utf8').split('\n').filter((text) => /^\d.*backup-to-s3/.test(text));

/** Each service is a server of its own: what reached it, and what it will answer next. */
const services = {};
async function start(name) {
  const service = services[name] = { requests: [], answers: [], damage: false };
  service.server = createServer(async (req, res) => {
    const body = Buffer.concat(await req.toArray());
    service.requests.push({ method: req.method, url: req.url, headers: req.headers, body });
    res.statusCode = service.answers.shift() ?? 200;
    if (res.statusCode !== 200) return res.end('<Error><Code>AccessDenied</Code><Message>No.</Message><AWSAccessKeyId>AKIDTEST</AWSAccessKeyId></Error>');
    return res.setHeader('etag', `"${createHash('md5').update(service.damage ? body.subarray(1) : body).digest('hex')}"`).end();
  });
  await new Promise((up) => service.server.listen(0, '127.0.0.1', up));
  service.host = `127.0.0.1:${service.server.address().port}`;
}
const heard = (name) => services[name].requests.map(({ method, url }) => `${method} ${url}`);

const today = () => `data-${new Date().toISOString().slice(0, 10)}.db`;
function snapshot(name = today(), { workouts = 2, minutesOld = 30 } = {}) {
  const path = join(backups, name);
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL'); // as PocketBase's is, and .backup copies the setting
  for (const [table, rows] of Object.entries({ users: 3, workouts, movements: 9 })) {
    db.exec(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, body TEXT)`);
    for (let row = 0; row < rows; row += 1) db.exec(`INSERT INTO ${table} (body) VALUES ('${'x'.repeat(3000)}')`);
  }
  db.close();
  const at = Date.now() / 1000 - minutesOld * 60;
  utimesSync(path, at, at);
  return path;
}

const run = (command, args) => new Promise((done) => {
  const child = spawn(command, args, { env: { HOME: home, PATH: '/usr/bin:/bin' } }); // all that cron gives it
  let out = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { out += chunk; });
  child.on('close', (status) => done({ status, out }));
});
/** Run the crontab lines the way cron does, one after the other. */
async function nightly() {
  const statuses = [];
  for (const line of lines) {
    const { status, out } = await run('/bin/sh', ['-c', line.split(' ').slice(5).join(' ')]);
    assert.equal(out, '', 'everything goes to the log');
    statuses.push(status);
  }
  return { statuses, log: readFileSync(logFile, 'utf8') };
}
const configure = (name, extra = '') => writeFileSync(join(home, `pb/backup-${name}.env`),
  `S3_ENDPOINT=http://${services[name].host}\nS3_REGION=test-1\nS3_BUCKET=${name}-bucket\nS3_KEY_ID=AKIDTEST\nS3_SECRET=${SECRET}\nPING_URL=http://${services[name].host}/ping\nRETRY_MS=1\n${extra}`);

before(async () => {
  mkdirSync(join(home, '.local/node/bin'), { recursive: true });
  symlinkSync(process.execPath, join(home, '.local/node/bin/node'));
  symlinkSync(REPO, join(home, 'wdl'));
  mkdirSync(join(home, '.local/bin'));
  privateKey = shell('age-keygen | grep "^AGE"');
  publicKey = shell('age-keygen -y', privateKey);
  await Promise.all([start('wasabi'), start('b2')]);
});
beforeEach(() => {
  rmSync(join(home, 'pb'), { recursive: true, force: true });
  mkdirSync(backups, { recursive: true });
  writeFileSync(publicKeyFile, publicKey);
  rmSync(age, { force: true });
  symlinkSync(shell('command -v age').toString().trim(), age);
  for (const [name, service] of Object.entries(services)) {
    configure(name);
    Object.assign(service, { requests: [], answers: [], damage: false });
  }
});
after(() => {
  for (const { server } of Object.values(services)) { server.close(); server.closeAllConnections(); }
  rmSync(home, { recursive: true, force: true });
});

test('the signature is the one in the AWS documentation for the same request', () => {
  const { authorization } = sign({
    method: 'PUT', url: 'https://examplebucket.s3.amazonaws.com/test%24file.text', body: 'Welcome to Amazon S3.',
    headers: { date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
    region: 'us-east-1', accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    now: new Date('2013-05-24T00:00:00Z'),
  });
  assert.match(authorization, /Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd$/);
});

test('both services get tonight’s snapshot encrypted, each monitor is told, and the decrypted copy is the snapshot', async () => {
  snapshot('data-2026-12-25.db', { minutesOld: NIGHT });
  const path = snapshot();
  const { statuses, log } = await nightly();
  assert.deepEqual(statuses, [0, 0], log);
  const [first, second] = log.trim().split('\n');
  for (const [name, line] of [['wasabi', first], ['b2', second]]) {
    assert.match(line, new RegExp(`^\\S+Z ${services[name].host} uploaded encrypted ${today()}.age: \\d+ KB, 3 users, 2 workouts, 9 movements$`));
    assert.deepEqual(heard(name), [`PUT /${name}-bucket/snapshots/${today()}.age`, 'GET /ping']);
    const [{ body, headers }] = services[name].requests;
    assert.match(body.toString('latin1'), /^age-encryption\.org\/v1\n/);
    assert.ok(!body.includes('SQLite format 3') && !body.includes('xxxxxxxx'));
    const downloaded = join(home, 'downloaded.db');
    writeFileSync(`${downloaded}.age`, body);
    shell(`age -d -i - -o ${downloaded} ${downloaded}.age`, privateKey);
    assert.ok(readFileSync(downloaded).equals(readFileSync(path)));
    assert.equal(headers['content-md5'], createHash('md5').update(body).digest('base64'));
  }
  assert.deepEqual(readdirSync(backups).sort(), ['data-2026-12-25.db', today(), 's3.log'].sort(), 'nothing is left beside the snapshots');

  const check = (name) => run(process.execPath, [join(REPO, 'deploy/pocketbase/backup-to-s3.mjs'), 'check', join(home, name)]);
  const encrypted = await check('downloaded.db.age');
  assert.equal(encrypted.status, 1);
  assert.match(encrypted.out, /still encrypted: decrypt it first/);
  const checked = await check('downloaded.db');
  assert.equal(checked.status, 0, checked.out);
  assert.match(checked.out, /Z fit to restore, downloaded\.db: \d+ KB, 3 users, 2 workouts, 9 movements/);
});

for (const down of ['wasabi', 'b2']) {
  const up = down === 'b2' ? 'wasabi' : 'b2';
  test(`when ${down} refuses, ${up} still gets its copy, only ${up}’s monitor is told, and the log says which`, async () => {
    snapshot();
    services[down].answers = [403];
    const { statuses, log } = await nightly();
    assert.deepEqual([...statuses].sort(), [0, 1]);
    assert.match(log, new RegExp(`Z ${services[down].host} FAILED: the upload failed: 403 AccessDenied: No\\.\n`));
    assert.match(log, new RegExp(`Z ${services[up].host} uploaded `));
    assert.ok(!log.includes('AKIDTEST') && !log.includes(SECRET));
    assert.deepEqual(heard(down).length, 1, 'a refusal is not tried again');
    assert.ok(heard(up).includes('GET /ping'));
  });
}

test('a 200 for other bytes than were sent is a failure', async () => {
  snapshot();
  services.b2.damage = true;
  const { statuses, log } = await nightly();
  assert.deepEqual(statuses, [0, 1]);
  assert.match(log, /FAILED: the upload is not confirmed: sent MD5 [0-9a-f]{32}, the service answered [0-9a-f]{32}\n$/);
  assert.ok(!heard('b2').includes('GET /ping'));
});

const fake = (script) => () => { snapshot(); rmSync(age); writeFileSync(age, `#!/bin/sh\n${script}\n`); chmodSync(age, 0o755); };
for (const [what, prepare, reason] of [
  ['age is not installed', () => { snapshot(); rmSync(age); }, /not encrypted, so nothing was sent: .*ENOENT/],
  ['the public key is missing', () => { snapshot(); rmSync(publicKeyFile); }, /not encrypted, so nothing was sent: age: error: .*no such file/],
  ['the public key file is empty', () => { snapshot(); writeFileSync(publicKeyFile, ''); }, /not encrypted, so nothing was sent: age: error: /],
  ['the private key was put there by mistake', () => { snapshot(); writeFileSync(publicKeyFile, privateKey); }, /not encrypted, so nothing was sent: age: error: /],
  ['age stops halfway', fake('head -c 5000; exit 1'), /not encrypted, so nothing was sent/],
  ['something in age’s place hands the snapshot back as it was', fake('cat'), /what age wrote is not an encrypted file/],
  ['last night’s snapshot is the newest', () => snapshot('data-2026-12-25.db', { minutesOld: NIGHT }), /there is no data-.*: the snapshot was not written/],
  ['only one taken by hand is recent', () => snapshot(today().replace('.db', 'T010203Z.db')), /there is no data-.*: the snapshot was not written/],
  ['tonight’s name was taken by hand hours before', () => snapshot(today(), { minutesOld: 200 }), /is 200 minutes old: the snapshot was not written again/],
  ['the snapshot is cut short', () => truncateSync(snapshot(), 9000), /not fit to restore/],
  ['the database has lost its workouts', () => snapshot(today(), { workouts: 0 }), /the table workouts is empty/],
  ['a setting is missing', () => { snapshot(); for (const name of Object.keys(services)) configure(name, 'S3_REGION=\n'); }, /not set: S3_REGION/],
]) {
  test(`nothing is sent and no monitor is told when ${what}`, async () => {
    prepare();
    const { statuses, log } = await nightly();
    assert.deepEqual(statuses, [1, 1]);
    assert.match(log, reason);
    assert.ok(!log.includes('AGE-SECRET-KEY'));
    assert.deepEqual([...heard('wasabi'), ...heard('b2')], []);
  });
}

test('a bad moment is tried again; three in a row are a failure', async () => {
  snapshot();
  services.wasabi.answers = [503, 500];
  services.b2.answers = [503, 503, 503];
  assert.deepEqual((await nightly()).statuses, [0, 1]);
  assert.deepEqual(services.wasabi.requests.map(({ method }) => method), ['PUT', 'PUT', 'PUT', 'GET']);
  assert.deepEqual(services.b2.requests.map(({ method }) => method), ['PUT', 'PUT', 'PUT']);
});
