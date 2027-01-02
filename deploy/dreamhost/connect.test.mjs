/**
 * When a run on GitHub may connect to the server again: only while nothing was sent to it.
 *
 *   node --test deploy/dreamhost/connect.test.mjs      (make test:deploy)
 *
 * It runs the script that is in deploy.yaml, with a pretend ssh that says what OpenSSH 9.6 says.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const yaml = readFileSync(join(import.meta.dirname, '../../.github/workflows/deploy.yaml'), 'utf8');
const script = yaml.split("        run: |\n          for name in DEPLOY_SSH_KEY")[1].split('\n  database:')[0].replace(/^ {10}/gm, '');

/** Each answer is what one ssh prints, writes to its own log and ends with. The last one goes on. */
function run(...answers) {
  const dir = mkdtempSync(join(tmpdir(), 'wdl-connect-'));
  try {
    writeFileSync(join(dir, 'answers.json'), JSON.stringify(answers));
    writeFileSync(join(dir, 'ssh'), `#!${process.execPath}
const fs = require('fs'), all = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, 'answers.json'))}));
fs.appendFileSync(${JSON.stringify(join(dir, 'calls'))}, process.argv.at(-1) + '\\n');
const n = fs.readFileSync(${JSON.stringify(join(dir, 'calls'))}, 'utf8').split('\\n').length - 2;
const { out = '', log = '', status } = all[Math.min(n, all.length - 1)];
fs.appendFileSync(process.argv[process.argv.indexOf('-E') + 1], log);
process.stdout.write(out);
process.exitCode = status;
`);
    chmodSync(join(dir, 'ssh'), 0o755);
    const done = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', `for name in DEPLOY_SSH_KEY${script}`], { encoding: 'utf8', env: {
      PATH: `${dir}:${process.env.PATH}`, TMPDIR: dir, PAUSE: '0', COMMAND: 'database', GITHUB_SHA: 'abc', FAILED: 'Not done.',
      DEPLOY_SSH_KEY: 'k', DEPLOY_KNOWN_HOSTS: 'h', DEPLOY_HOST: 'secret.example', DEPLOY_USER: 'somebody' } });
    return { status: done.status, said: done.stdout + done.stderr, calls: readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').length };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const SILENT = { status: 255, log: 'ssh: connect to host secret.example port 22: Connection timed out\r\n' };
const MUTE = { status: 255, log: 'Connection timed out during banner exchange\r\nConnection to 192.0.2.1 port 22 timed out\r\n' };
const HUNG_UP = { status: 255, log: 'kex_exchange_identification: Connection closed by remote host\r\nConnection closed by 192.0.2.1 port 22\r\n' };
const FINE = { status: 0, out: '[deploy] applied and healthy\n' };

test('a server that does not answer is asked again, and the first answer counts', () => {
  for (const first of [SILENT, MUTE, HUNG_UP]) {
    const r = run(first, FINE);
    assert.deepEqual([r.status, r.calls], [0, 2], r.said);
    assert.ok(!r.said.includes('::error::'), r.said);
  }
});

test('three times without an answer is the end, and says that nothing ran', () => {
  const r = run(SILENT, MUTE, HUNG_UP);
  assert.deepEqual([r.status, r.calls], [255, 3]);
  assert.match(r.said, /::error::The server didn't answer in three tries, so nothing ran/);
  assert.ok(!/secret\.example|192\.0\.2\.1/.test(r.said), 'the log is public');
});

test('nothing is sent twice once it may have begun', () => {
  for (const [what, answer, error] of [
    ['dropped with lines', { status: 255, out: '[deploy] stopping PocketBase\n', log: 'client_loop: send disconnect: Broken pipe\r\n' }, /the connection dropped/],
    ['dropped before the first line', { status: 255, log: 'Timeout, server secret.example not responding.\r\n' }, /the connection dropped/],
    ['lines, whatever ssh says', { ...SILENT, out: '[deploy] x\n' }, /SSH failed/],
    ['signed in, whatever else it says', { ...MUTE, log: `Authenticated to secret.example ([192.0.2.1]:22) using "publickey".\r\n${MUTE.log}` }, /SSH failed/],
    ['dropped with no word at all', { status: 255 }, /SSH failed/],
    ['the script failed', { status: 1, out: '[deploy] REFUSED\n' }, /Not done\./],
    ['the key was refused', { status: 255, log: 'somebody@secret.example: Permission denied (publickey).\r\n' }, /refused the key/],
    ['another host key', { status: 255, log: 'Host key verification failed.\r\n' }, /host key/],
  ]) {
    const r = run(answer, FINE);
    assert.equal(r.calls, 1, what);
    assert.notEqual(r.status, 0, what);
    assert.match(r.said, error, what);
    assert.ok(!r.said.includes('secret.example'), what);
  }
});
