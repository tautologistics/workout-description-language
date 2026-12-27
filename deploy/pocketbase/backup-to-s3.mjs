#!/usr/bin/env node
/**
 * Copy tonight's database snapshot to one S3-compatible service. Cron runs it on the
 * VPS half an hour after the snapshot is written, once for each service, each with its
 * own settings file (deploy/README.md §9, "Copy to Wasabi and Backblaze B2").
 *
 *   node --env-file=$HOME/pb/backup-b2.env backup-to-s3.mjs     upload tonight's snapshot
 *   node backup-to-s3.mjs check <file.db>                       is this copy fit to restore?
 *
 * One run knows one service, so one that is down cannot stop or hide the other.
 *
 * It uploads only a snapshot that is tonight's, opens, passes SQLite's integrity check
 * and still has rows in the tables that matter. What leaves the VPS is that snapshot
 * encrypted with age to the public key in ~/pb/backup-key.pub. Nothing here can decrypt
 * it, and if it cannot be encrypted nothing is sent. Only after the service has confirmed
 * the bytes does it call PING_URL, so whoever watches that URL hears about every way
 * this can stop: a failure here, a snapshot never written, cron gone, the VPS gone.
 *
 * It needs Node and the age program, no packages. The storage key needs to add files and
 * nothing else.
 */
import { spawnSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const MUST_HAVE_ROWS = ['users', 'workouts', 'movements'];
const MAX_AGE_MINUTES = 60; // see tonightsSnapshot()
const ATTEMPTS = 3;
const AGE_HEADER = 'age-encryption.org/v1\n'; // how every file age writes begins

const digest = (name, data) => createHash(name).update(data).digest();
const sha256 = (data) => digest('sha256', data).toString('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/** AWS Signature Version 4, one request with its whole body. Returns the headers to send. */
export function sign({ method, url, headers, body, region, accessKeyId, secretAccessKey, now = new Date() }) {
  const { host, pathname } = new URL(url);
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const all = { ...headers, 'x-amz-content-sha256': sha256(body), 'x-amz-date': stamp };
  const signed = Object.entries({ ...all, host }).map(([name, value]) => [name.toLowerCase(), value]).sort(([a], [b]) => (a < b ? -1 : 1));
  const names = signed.map(([name]) => name).join(';');
  const canonical = [method, pathname, '', ...signed.map(([name, value]) => `${name}:${value}`), '', names, all['x-amz-content-sha256']].join('\n');
  const scope = [stamp.slice(0, 8), region, 's3', 'aws4_request'];
  const key = scope.reduce(hmac, `AWS4${secretAccessKey}`);
  const signature = hmac(key, ['AWS4-HMAC-SHA256', stamp, scope.join('/'), sha256(canonical)].join('\n')).toString('hex');
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope.join('/')},SignedHeaders=${names},Signature=${signature}` };
}

const isEncrypted = (bytes) => bytes.subarray(0, AGE_HEADER.length).equals(Buffer.from(AGE_HEADER));

/** The bytes as only the holder of the private key can read them, or an error. */
function encrypt(bytes, home) {
  const age = spawnSync(join(home, '.local/bin/age'), ['-R', join(home, 'pb/backup-key.pub')], { input: bytes, maxBuffer: Infinity });
  const said = age.stderr?.toString().split('\n')[0] || age.error?.message;
  if (age.status !== 0) throw new Error(`not encrypted, so nothing was sent: ${said}`);
  // Looked at, not assumed: whatever ran in age's place, a database never leaves here.
  if (!isEncrypted(age.stdout)) throw new Error('not encrypted, so nothing was sent: what age wrote is not an encrypted file');
  return age.stdout;
}

/** Throws unless these bytes are a database worth restoring; returns its row counts. */
async function checkSnapshot(bytes) {
  if (isEncrypted(bytes)) throw new Error('this copy is still encrypted: decrypt it first (deploy/README.md §9, "Restore")');
  // node:sqlite announces that it is experimental on every run, which would be a line
  // in the log every night.
  process.removeAllListeners('warning');
  const { DatabaseSync } = await import('node:sqlite');
  // On a copy: opening a snapshot in place leaves -wal and -shm files beside it.
  const dir = mkdtempSync(join(tmpdir(), 'wex-backup-'));
  let db;
  try {
    writeFileSync(join(dir, 'copy.db'), bytes);
    db = new DatabaseSync(join(dir, 'copy.db'));
    const [verdict] = Object.values(db.prepare('PRAGMA integrity_check(1)').get());
    if (verdict !== 'ok') throw new Error(verdict);
    const rows = {};
    for (const table of MUST_HAVE_ROWS) {
      rows[table] = db.prepare(`SELECT count(*) AS n FROM "${table}"`).get().n;
      if (rows[table] === 0) throw new Error(`the table ${table} is empty`);
    }
    return rows;
  } catch (error) {
    throw new Error(`the snapshot is not fit to restore: ${error.message}`);
  } finally {
    db?.close();
    rmSync(dir, { recursive: true });
  }
}

/**
 * The file the 03:17 cron line writes, and only just written. The name alone is not
 * enough: a snapshot taken by hand the evening before can carry the same UTC date, and
 * would hide that the 03:17 line had failed.
 */
function tonightsSnapshot(dir) {
  const name = `data-${new Date().toISOString().slice(0, 10)}.db`;
  const path = join(dir, name);
  const written = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
  if (!written) throw new Error(`there is no ${name}: the snapshot was not written`);
  const minutes = Math.round((Date.now() - written) / 60_000);
  if (minutes > MAX_AGE_MINUTES) throw new Error(`${name} is ${minutes} minutes old: the snapshot was not written again. By hand, take one first`);
  return { name, path };
}

/** Fetch, trying again when the network or the other side has a bad moment. */
async function request(what, url, options) {
  for (let attempt = 1; ; attempt += 1) {
    let problem;
    let final = false;
    try {
      const response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(120_000) });
      if (response.ok) return response;
      const body = await response.text();
      // Only these two: the other error fields repeat the key id and the signed text.
      const said = ['Code', 'Message'].map((tag) => body.match(`<${tag}>([^<]*)`)?.[1]).filter(Boolean).join(': ');
      problem = `${response.status} ${said}`.trim();
      final = response.status < 500 && response.status !== 429;
    } catch (error) {
      problem = error.cause?.code ?? error.message;
    }
    if (final || attempt === ATTEMPTS) throw new Error(`${what} failed: ${problem}`);
    await new Promise((next) => setTimeout(next, attempt * Number(process.env.RETRY_MS ?? 20_000)));
  }
}

async function upload(env) {
  const missing = ['S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_KEY_ID', 'S3_SECRET'].filter((name) => !env[name]);
  if (missing.length) throw new Error(`not set: ${missing.join(', ')}`);

  const snapshot = tonightsSnapshot(join(env.HOME, 'pb/pb_backups'));
  const plain = readFileSync(snapshot.path);
  const rows = await checkSnapshot(plain);
  const body = encrypt(plain, env.HOME);

  const md5 = digest('md5', body);
  const url = `${env.S3_ENDPOINT}/${env.S3_BUCKET}/snapshots/${snapshot.name}.age`;
  const signed = sign({
    method: 'PUT', url, body, headers: { 'content-md5': md5.toString('base64') },
    region: env.S3_REGION, accessKeyId: env.S3_KEY_ID, secretAccessKey: env.S3_SECRET,
  });
  const response = await request('the upload', url, { method: 'PUT', body, headers: signed });
  // The proof that the right bytes arrived. For an upload in one piece the ETag is the
  // MD5 of what the service stored, so comparing it here needs no right to read the file
  // back, and does not rest on the service having checked anything.
  const stored = response.headers.get('etag')?.replaceAll('"', '');
  if (stored !== md5.toString('hex')) throw new Error(`the upload is not confirmed: sent MD5 ${md5.toString('hex')}, the service answered ${stored}`);
  log(`uploaded encrypted ${describe(`${snapshot.name}.age`, body, rows)}`);

  if (env.PING_URL) await request('uploaded, but the ping', env.PING_URL);
  else log('PING_URL is not set, so nobody is told if this stops');
}

const describe = (name, body, rows) =>
  `${name}: ${Math.ceil(body.length / 1024)} KB, ${MUST_HAVE_ROWS.map((table) => `${rows[table]} ${table}`).join(', ')}`;
// Both services write to one log, so every line of an upload names its own.
const service = process.env.S3_ENDPOINT?.replace(/^https?:\/\//, '');
const log = (text) => console.log([`${new Date().toISOString().slice(0, 19)}Z`, service, text].filter(Boolean).join(' '));

// The real path, because Node gives this file's own path with symlinks resolved. Without
// it a home directory behind a symlink makes the nightly run do nothing and exit 0.
if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const [command, file] = process.argv.slice(2);
  try {
    if (command === 'check' && file) {
      const body = readFileSync(file);
      log(`fit to restore, ${describe(basename(file), body, await checkSnapshot(body))}`);
    } else if (command === undefined) await upload(process.env);
    else throw new Error('usage: backup-to-s3.mjs [check <file.db>]');
  } catch (error) {
    log(`FAILED: ${error.message}`);
    process.exitCode = 1;
  }
}
