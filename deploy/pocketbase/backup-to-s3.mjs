#!/usr/bin/env node
/**
 * Copy the newest nightly database snapshot to S3. Cron runs it on the VPS half an
 * hour after the snapshot is written (deploy/README.md §9, "Copy to S3").
 *
 *   node --env-file=$HOME/pb/backup-s3.env backup-to-s3.mjs     upload the newest snapshot
 *   node backup-to-s3.mjs check <file.db>                       is this copy fit to restore?
 *
 * It uploads only a snapshot that is recent, opens, passes SQLite's integrity check
 * and still has rows in the tables that matter. Only after S3 has confirmed the bytes
 * does it call PING_URL, so whoever watches that URL hears about every way this can
 * stop: a failure here, a snapshot that was never written, cron gone, the VPS gone.
 *
 * Node only, nothing to install. The key it holds needs s3:PutObject and nothing else.
 */
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const MUST_HAVE_ROWS = ['users', 'workouts', 'movements'];
const MAX_AGE_HOURS = 20; // tonight's snapshot, never last night's
const ATTEMPTS = 3;

const sha256 = (data, encoding) => createHash('sha256').update(data).digest(encoding);
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/** AWS Signature Version 4, one request with its whole body. Returns the headers to send. */
export function sign({ method, url, headers, body, region, accessKeyId, secretAccessKey, now = new Date() }) {
  const { host, pathname } = new URL(url);
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const all = { ...headers, 'x-amz-content-sha256': sha256(body, 'hex'), 'x-amz-date': stamp };
  const signed = Object.entries({ ...all, host }).map(([name, value]) => [name.toLowerCase(), value]).sort(([a], [b]) => (a < b ? -1 : 1));
  const names = signed.map(([name]) => name).join(';');
  const canonical = [method, pathname, '', ...signed.map(([name, value]) => `${name}:${value}`), '', names, all['x-amz-content-sha256']].join('\n');
  const scope = [stamp.slice(0, 8), region, 's3', 'aws4_request'];
  const key = scope.reduce(hmac, `AWS4${secretAccessKey}`);
  const signature = hmac(key, ['AWS4-HMAC-SHA256', stamp, scope.join('/'), sha256(canonical, 'hex')].join('\n')).toString('hex');
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope.join('/')},SignedHeaders=${names},Signature=${signature}` };
}

/** Throws unless these bytes are a database worth restoring; returns its row counts. */
export async function checkSnapshot(bytes) {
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

function newestSnapshot(dir) {
  const [newest] = readdirSync(dir)
    .filter((name) => /^data-.*\.db$/.test(name))
    .map((name) => ({ name, path: join(dir, name), at: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  if (!newest) throw new Error('there is no snapshot to upload');
  const hours = (Date.now() - newest.at) / 3_600_000;
  if (hours > MAX_AGE_HOURS) throw new Error(`the newest snapshot, ${newest.name}, is ${Math.round(hours)} hours old: last night's was not written`);
  return newest;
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
      // Only these two: S3's other error fields repeat the key id and the signed text.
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
  const missing = ['S3_BUCKET', 'AWS_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'].filter((name) => !env[name]);
  if (missing.length) throw new Error(`not set: ${missing.join(', ')}`);

  const snapshot = newestSnapshot(env.BACKUP_DIR ?? join(env.HOME, 'pb/pb_backups'));
  const body = readFileSync(snapshot.path);
  const rows = await checkSnapshot(body);

  // S3_ENDPOINT is for another S3-compatible service, and for the tests.
  const bucket = env.S3_ENDPOINT ? `${env.S3_ENDPOINT}/${env.S3_BUCKET}` : `https://${env.S3_BUCKET}.s3.${env.AWS_REGION}.amazonaws.com`;
  const url = `${bucket}/snapshots/${encodeURIComponent(snapshot.name)}`;
  // S3 compares what arrived with this checksum and refuses the upload if they differ,
  // so a 200 is the confirmation and the key never needs to read anything back.
  const headers = { 'x-amz-sdk-checksum-algorithm': 'SHA256', 'x-amz-checksum-sha256': sha256(body, 'base64') };
  const credentials = { region: env.AWS_REGION, accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY };
  await request('the upload', url, { method: 'PUT', body, headers: sign({ method: 'PUT', url, headers, body, ...credentials }) });
  log(`uploaded ${describe(snapshot.name, body, rows)}`);

  if (env.PING_URL) await request('uploaded, but the ping', env.PING_URL);
  else log('PING_URL is not set, so nobody is told if this stops');
}

const describe = (name, body, rows) =>
  `${name}: ${Math.ceil(body.length / 1024)} KB, ${MUST_HAVE_ROWS.map((table) => `${rows[table]} ${table}`).join(', ')}`;
const log = (text) => console.log(`${new Date().toISOString().slice(0, 19)}Z ${text}`);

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
