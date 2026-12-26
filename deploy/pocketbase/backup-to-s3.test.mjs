/**
 * backup-to-s3.mjs against a pretend S3 and a pretend home directory.
 *
 *   node --test deploy/pocketbase/backup-to-s3.test.mjs      (make test:deploy)
 *
 * The nightly run is the line in crontab.fragment itself, so the line people paste
 * is the line that is tested.
 */
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sign } from './backup-to-s3.mjs';

const REPO = join(import.meta.dirname, '../..');
const SECRET = 'not-a-real-secret';
const home = mkdtempSync(join(tmpdir(), 'wex-s3-'));
const backups = join(home, 'pb/pb_backups');
const logFile = join(backups, 's3.log');
const line = readFileSync(join(REPO, 'deploy/pocketbase/crontab.fragment'), 'utf8').split('\n').find((text) => /^\d.*backup-to-s3/.test(text));

let requests; // every request that reached the pretend S3 or the pretend watcher
let answers; // statuses to give next; 200 once it is empty
let base;
const server = createServer(async (req, res) => {
  const body = Buffer.concat(await req.toArray());
  requests.push({ method: req.method, url: req.url, headers: req.headers, body });
  res.statusCode = answers.shift() ?? 200;
  res.end(res.statusCode === 200 ? '' : `<Error><Code>AccessDenied</Code><Message>No.</Message><AWSAccessKeyId>AKIDTEST</AWSAccessKeyId></Error>`);
});

function snapshot(name, { workouts = 2, hoursOld = 0.5 } = {}) {
  const path = join(backups, name);
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL'); // as PocketBase's is, and .backup copies the setting
  for (const [table, rows] of Object.entries({ users: 3, workouts, movements: 9 })) {
    db.exec(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, body TEXT)`);
    for (let row = 0; row < rows; row += 1) db.exec(`INSERT INTO ${table} (body) VALUES ('${'x'.repeat(3000)}')`);
  }
  db.close();
  const at = Date.now() / 1000 - hoursOld * 3600;
  utimesSync(path, at, at);
  return path;
}

const run = (command, args) => new Promise((done) => {
  const child = spawn(command, args, { env: { HOME: home, PATH: '/usr/bin:/bin' } }); // all that cron gives it
  let out = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { out += chunk; });
  child.on('close', (status) => done({ status, out }));
});
/** Run the crontab line the way cron does. */
async function nightly() {
  const { status, out } = await run('/bin/sh', ['-c', line.split(' ').slice(5).join(' ').replaceAll('\\%', '%')]);
  assert.equal(out, '', 'everything goes to the log');
  return { status, log: readFileSync(logFile, 'utf8') };
}
const configure = (extra = '') => writeFileSync(join(home, 'pb/backup-s3.env'),
  `S3_BUCKET=wex\nAWS_REGION=us-east-1\nAWS_ACCESS_KEY_ID=AKIDTEST\nAWS_SECRET_ACCESS_KEY=${SECRET}\nPING_URL=${base}/ping\nS3_ENDPOINT=${base}\nRETRY_MS=1\n${extra}`);

before(async () => {
  mkdirSync(join(home, '.local/node/bin'), { recursive: true });
  symlinkSync(process.execPath, join(home, '.local/node/bin/node'));
  symlinkSync(REPO, join(home, 'wdl'));
  await new Promise((up) => server.listen(0, '127.0.0.1', up));
  base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
  rmSync(join(home, 'pb'), { recursive: true, force: true });
  mkdirSync(backups, { recursive: true });
  configure();
  requests = [];
  answers = [];
});
after(() => { server.close(); server.closeAllConnections(); rmSync(home, { recursive: true, force: true }); });

test('the signature is the one in the AWS documentation for the same request', () => {
  const { authorization } = sign({
    method: 'PUT', url: 'https://examplebucket.s3.amazonaws.com/test%24file.text', body: 'Welcome to Amazon S3.',
    headers: { date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
    region: 'us-east-1', accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    now: new Date('2013-05-24T00:00:00Z'),
  });
  assert.match(authorization, /Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd$/);
});

test('the newest snapshot is uploaded, then the watcher is told, and the copy is fit to restore', async () => {
  snapshot('data-2026-12-25.db', { hoursOld: 24.5 });
  const path = snapshot('data-2026-12-26.db');
  const { status, log } = await nightly();
  assert.equal(status, 0, log);
  assert.match(log, /^\S+Z uploaded data-2026-12-26\.db: \d+ KB, 3 users, 2 workouts, 9 movements\n$/);
  assert.deepEqual(requests.map(({ method, url }) => `${method} ${url}`), ['PUT /wex/snapshots/data-2026-12-26.db', 'GET /ping']);
  const [{ body, headers }] = requests;
  assert.ok(body.equals(readFileSync(path)));
  assert.equal(headers['x-amz-checksum-sha256'], createHash('sha256').update(body).digest('base64'));
  assert.deepEqual(readdirSync(backups).sort(), ['data-2026-12-25.db', 'data-2026-12-26.db', 's3.log'], 'nothing is left beside the snapshots');

  writeFileSync(join(home, 'from-s3.db'), body);
  const checked = await run(process.execPath, [join(REPO, 'deploy/pocketbase/backup-to-s3.mjs'), 'check', join(home, 'from-s3.db')]);
  assert.equal(checked.status, 0, checked.out);
  assert.match(checked.out, /fit to restore, from-s3\.db: \d+ KB, 3 users, 2 workouts, 9 movements/);
});

for (const [what, prepare, reason] of [
  ['last night’s snapshot was not written', () => snapshot('data-2026-12-25.db', { hoursOld: 24.5 }), /25 hours old: last night's was not written/],
  ['there is no snapshot', () => {}, /there is no snapshot to upload/],
  ['the snapshot is cut short', () => truncateSync(snapshot('data-2026-12-26.db'), 9000), /not fit to restore/],
  ['the database has lost its workouts', () => snapshot('data-2026-12-26.db', { workouts: 0 }), /the table workouts is empty/],
  ['a setting is missing', () => { snapshot('data-2026-12-26.db'); configure('AWS_REGION=\n'); }, /not set: AWS_REGION/],
]) {
  test(`nothing is sent and the watcher is not told when ${what}`, async () => {
    prepare();
    const { status, log } = await nightly();
    assert.equal(status, 1);
    assert.match(log, reason);
    assert.deepEqual(requests, []);
  });
}

test('a refusal is reported once, without the key, and the watcher is not told', async () => {
  snapshot('data-2026-12-26.db');
  answers = [403];
  const { status, log } = await nightly();
  assert.equal(status, 1);
  assert.match(log, /FAILED: the upload failed: 403 AccessDenied: No\.\n$/);
  assert.ok(!log.includes('AKIDTEST') && !log.includes(SECRET));
  assert.equal(requests.length, 1);
});

test('a bad moment is tried again; three in a row are a failure', async () => {
  snapshot('data-2026-12-26.db');
  answers = [503, 500];
  assert.equal((await nightly()).status, 0);
  assert.deepEqual(requests.map(({ method }) => method), ['PUT', 'PUT', 'PUT', 'GET']);
  requests = [];
  answers = [503, 503, 503];
  assert.equal((await nightly()).status, 1);
  assert.deepEqual(requests.map(({ method }) => method), ['PUT', 'PUT', 'PUT']);
});
