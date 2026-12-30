/**
 * `make watch:build` and `make watch:secrets`, against a pretend SDK and a pretend `gh`.
 * What Garmin's compiler makes of the app is for GitHub to say (.github/workflows/watch.yaml).
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore a plain .mjs with no types
import { garminFolder } from '../../../scripts/watch-build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
/** A stand-in for this repo, so that nobody's own WEX.prg is touched. The space is on purpose. */
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'wdl watch-')));
const home = join(tmp, 'home'), bin = join(tmp, 'path'), garmin = garminFolder(process.platform, home);
const made = join(tmp, 'watch/garmin/bin/WEX.prg'), keyPath = join(garmin, 'wex-key/developer_key.der');
for (const d of ['scripts', 'watch/garmin/bin', 'path']) mkdirSync(join(tmp, d), { recursive: true });
for (const f of ['watch-build.mjs', 'watch-secrets.mjs']) copyFileSync(join(root, 'scripts', f), join(tmp, 'scripts', f));
for (const d of ['Devices/fenix7', 'wex-key', 'Sdks/one/bin']) mkdirSync(join(garmin, d), { recursive: true });
writeFileSync(join(garmin, 'current-sdk.cfg'), `${join(garmin, 'Sdks/one')}/\n`);
const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'der', type: 'pkcs8' });
writeFileSync(keyPath, key);

const program = (path: string, body: string) => { writeFileSync(path, `#!${process.execPath}\n${body}`); chmodSync(path, 0o755); };
program(join(garmin, 'Sdks/one/bin/monkeyc'), `
const args = process.argv.slice(2);
require('fs').writeFileSync(${JSON.stringify(join(tmp, 'args.json'))}, JSON.stringify(args));
console.log("WARNING: fr965: Invalid device id found in the application manifest: 'fr965'.");
console.error("WARNING: fenix7: Something worth reading.");
if (process.env.FAIL) { console.error('ERROR: Undefined symbol'); process.exit(1); }
require('fs').writeFileSync(args[args.indexOf('-o') + 1], 'built');
`);
const run = (script: string, args: string[] = [], env: Record<string, string> = {}, input = '') => {
  const { WDL_WATCH_KEY: _, ...rest } = process.env;
  const done = spawnSync(process.execPath, [join(tmp, 'scripts', script), ...args], { cwd: tmp, encoding: 'utf8', input, env: { ...rest, HOME: home, ...env } });
  return { code: done.status, out: done.stdout + done.stderr };
};

describe('make watch:build', () => {
  it('builds for the fenix 7 with nothing to type', () => {
    const { code, out } = run('watch-build.mjs');
    eq(code, 0, out);
    eq(JSON.parse(readFileSync(join(tmp, 'args.json'), 'utf8')),
      ['-f', join(tmp, 'watch/garmin/monkey.jungle'), '-d', 'fenix7', '-o', made, '-w', '-y', keyPath]);
    ok(out.includes('Something worth reading') && !out.includes("'fr965'") && out.includes('(1 other models'), out);
  });
  it('compiles for no watch in particular without device files', () => {
    const { code, out } = run('watch-build.mjs', ['none']);
    eq(code, 0, out);
    ok(!JSON.parse(readFileSync(join(tmp, 'args.json'), 'utf8')).includes('-d'));
    ok(out.includes("don't copy it"), out);
  });
  it('packs it for the store, for the models that are here', () => {
    const app = join(tmp, 'watch/garmin');
    writeFileSync(join(app, 'manifest.xml'), '<iq:products>\n  <iq:product id="fenix7"/>\n  <iq:product id="fr965"/>\n</iq:products>\n');
    const { code, out } = run('watch-build.mjs', ['store']);
    eq(code, 0, out);
    const args = JSON.parse(readFileSync(join(tmp, 'args.json'), 'utf8'));
    eq(args, ['-f', join(app, 'store.jungle'), '-e', '-r', '-o', join(app, 'bin/WEX.iq'), '-w', '-y', keyPath]);
    ok(out.includes('for 1 model.') && !existsSync(join(app, 'store.jungle')) && !existsSync(join(app, 'store.xml')), out);
  });
  it('leaves no old file behind when it fails', () => {
    writeFileSync(made, 'yesterday');
    const { code, out } = run('watch-build.mjs', [], { FAIL: '1' });
    eq(code, 1);
    ok(out.includes('Undefined symbol') && !existsSync(made), out);
  });
  it('says what is missing', () => {
    ok(run('watch-build.mjs', ['fr965']).out.includes('The files for "fr965"'));
    ok(run('watch-build.mjs', [], { WDL_WATCH_KEY: join(tmp, 'nowhere.der') }).out.includes('No key to sign with'));
    ok(run('watch-build.mjs', [], { HOME: join(tmp, 'nobody') }).out.includes('No Garmin SDK here'));
  });
});

// Keeps the environment in a file, and writes down every call with what came through the pipe.
const state = join(tmp, 'github.json'), log = join(tmp, 'calls.json');
program(join(bin, 'gh'), `
const fs = require('fs'), args = process.argv.slice(2);
const piped = args[1] !== 'status' && (args.includes('--input') || args[0] === 'secret') ? fs.readFileSync(0, 'utf8') : '';
fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify([...JSON.parse(fs.readFileSync(${JSON.stringify(log)})), { args, piped }]));
const now = JSON.parse(fs.readFileSync(${JSON.stringify(state)}));
const put = (x) => fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify({ ...now, ...x }));
if (args[0] !== 'api') process.exit(0);
const [, path, , method] = args;
if (path.endsWith('policies')) {
  if (method === 'POST') put({ policies: [...now.policies, JSON.parse(piped)] });
  else console.log(JSON.stringify({ branch_policies: now.policies }));
} else if (method === 'PUT') put({ environment: JSON.parse(piped) });
else if (now.environment) console.log(JSON.stringify(now.environment));
else { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
`);
const secrets = (input: string, github: object = { environment: null, policies: [] }, env: Record<string, string> = {}) => {
  writeFileSync(state, JSON.stringify(github)); writeFileSync(log, '[]');
  const done = run('watch-secrets.mjs', [], { PATH: `${bin}:${process.env.PATH}`, ...env }, input);
  const calls: { args: string[]; piped: string }[] = JSON.parse(readFileSync(log, 'utf8'));
  return { ...done, calls, stored: calls.filter((c) => c.args[0] !== 'api' && c.args[1] === 'set') };
};
const only = { deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } };

describe('make watch:secrets', () => {
  it('limits the environment to main, then stores the key without showing it', () => {
    const { code, out, calls, stored } = secrets('\n');
    eq(code, 0, out);
    eq(JSON.parse(readFileSync(state, 'utf8')), { environment: only, policies: [{ name: 'main', type: 'branch' }] });
    eq(stored.map((c) => c.args[2]), ['GARMIN_DEVELOPER_KEY']);
    eq(stored[0].args.slice(3, 5), ['--env', 'watch']);
    ok(Buffer.from(stored[0].piped, 'base64').equals(key), 'the key arrives whole');
    ok(!`${out}${JSON.stringify(calls.map((c) => c.args))}`.includes(stored[0].piped.slice(0, 40)), 'and is shown nowhere');
  });
  it('closes an environment that a workflow made, open to all', () => {
    const { code, out } = secrets('\n', { environment: { deployment_branch_policy: null }, policies: [] });
    eq(code, 0, out);
    eq(JSON.parse(readFileSync(state, 'utf8')).environment, only);
  });
  it('stores nothing while another branch may use it', () => {
    const { code, out, stored } = secrets('\n', { environment: only, policies: [{ name: '*', type: 'branch' }] });
    eq([code, stored.length], [1, 0], out);
  });
  it('stores nothing that is not a key', () => {
    const wrong = join(tmp, 'wrong.der');
    writeFileSync(wrong, 'not a key');
    const { code, calls } = secrets('\n', undefined, { WDL_WATCH_KEY: wrong });
    eq([code, calls.length], [1, 0]);
  });
  it('stores the account only with the agreement that SDK Manager wrote down', () => {
    const without = secrets('watch@example.com\n');
    eq([without.code, without.stored.length], [1, 1], without.out);
    writeFileSync(join(garmin, 'sdkmanager-config.ini'), `agreement-hash=${'AB'.repeat(16)}\n`);
    const { code, out, stored } = secrets('watch@example.com\n');
    eq(code, 0, out);
    eq(stored.map((c) => c.args[2]), ['GARMIN_DEVELOPER_KEY', 'GARMIN_PASSWORD', 'GARMIN_USERNAME', 'GARMIN_AGREEMENT']);
    eq(stored[2].piped, 'watch@example.com');
    eq(stored[3].args.at(-1), 'AB'.repeat(16));
  });
});
rmSync(tmp, { recursive: true, force: true });
