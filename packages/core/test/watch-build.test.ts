/**
 * `make watch:build` and `make watch:secrets`, against a pretend SDK and a pretend `gh`.
 * What Garmin's compiler makes of the app is for GitHub to say (.github/workflows/watch.yaml).
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore a plain .mjs with no types
import { garminFolder, listing } from '../../../scripts/watch-build.mjs';
// @ts-ignore a plain .mjs with no types
import { MAYBE, facts, part, told, wrong } from '../../../scripts/watch-models.mjs';
// @ts-ignore a plain .mjs with no types
import { DASHBOARD, GATE, decide, notes, tag } from '../../../scripts/watch-release.mjs';
// @ts-ignore plain .js with no types
import { WATCH_APP, appFor } from '../../../apps/shared/watch-app.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
/** A stand-in for this repo, so that nobody's own WEX.prg is touched. The space is on purpose. */
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'wdl watch-')));
const home = join(tmp, 'home'), bin = join(tmp, 'path'), garmin = garminFolder(process.platform, home);
const made = join(tmp, 'watch/garmin/bin/WEX.prg'), keyPath = join(garmin, 'wex-key/developer_key.der');
for (const d of ['scripts', 'watch/garmin/bin', 'path']) mkdirSync(join(tmp, d), { recursive: true });
for (const f of ['watch-build.mjs', 'watch-secrets.mjs', 'watch-release.mjs']) copyFileSync(join(root, 'scripts', f), join(tmp, 'scripts', f));
for (const d of ['Devices/fenix7', 'wex-key', 'Sdks/one/bin']) mkdirSync(join(garmin, d), { recursive: true });
writeFileSync(join(garmin, 'current-sdk.cfg'), `${join(garmin, 'Sdks/one')}/\n`);
const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'der', type: 'pkcs8' });
writeFileSync(keyPath, key);

const program = (path: string, body: string) => { writeFileSync(path, `#!${process.execPath}\n${body}`); chmodSync(path, 0o755); };
program(join(garmin, 'Sdks/one/bin/monkeyc'), `
const args = process.argv.slice(2);
require('fs').writeFileSync(${JSON.stringify(join(tmp, 'args.json'))}, JSON.stringify(args));
if (process.env.KEEP) for (const end of ['xml', 'jungle']) require('fs').copyFileSync(args[1].replace('jungle', end), ${JSON.stringify(join(tmp, 'passed.'))} + end);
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
  it('makes what the public listing takes, with its own id and exactly its models', () => {
    const app = join(tmp, 'watch/garmin');
    for (const d of ['store', 'resources/strings']) mkdirSync(join(app, d), { recursive: true });
    for (const f of ['manifest.xml', 'store/listing.json', 'store/listing.md', 'store/icon.png', 'resources/strings/strings.xml']) copyFileSync(join(root, 'watch/garmin', f), join(app, f));
    const { id, models } = listing(app);
    const early = run('watch-build.mjs', ['public']);
    ok(early.code === 1 && early.out.includes('fenix7xpronowifi') && !early.out.includes(' fenix7,'), early.out);
    for (const m of models) mkdirSync(join(garmin, 'Devices', m), { recursive: true });
    const { code, out } = run('watch-build.mjs', ['public'], { KEEP: '1' });
    eq(code, 0, out);
    const passed = readFileSync(join(tmp, 'passed.xml'), 'utf8');
    eq([...passed.matchAll(/iq:product id="([^"]+)"/g)].map((m) => m[1]).sort(), [...models].sort());
    ok(passed.includes(`<iq:application id="${id}"`), passed);
    const jungle = readFileSync(join(tmp, 'passed.jungle'), 'utf8');
    ok(jungle.includes('\nfenix7x.resourcePath = $(fenix7x.resourcePath);resources-fenix7\n') && !jungle.includes('\nfenix7.'), jungle);
    eq(readdirSync(join(app, 'bin/store')).sort(), ['WEX.iq', 'description.txt', 'icon.png', 'title.txt', 'whats-new.txt']);
    ok(!readFileSync(join(app, 'bin/store/description.txt'), 'utf8').includes('{name}'));
    ok(!existsSync(join(app, 'store.xml')));
  });
  it('leaves no old file behind when it fails', () => {
    writeFileSync(made, 'yesterday');
    const { code, out } = run('watch-build.mjs', [], { FAIL: '1' });
    eq(code, 1);
    ok(out.includes('Undefined symbol') && !existsSync(made), out);
  });
  it('says what is missing', () => {
    ok(run('watch-build.mjs', ['fenix6']).out.includes('The files for "fenix6"'));
    ok(run('watch-build.mjs', [], { WDL_WATCH_KEY: join(tmp, 'nowhere.der') }).out.includes('No key to sign with'));
    ok(run('watch-build.mjs', [], { HOME: join(tmp, 'nobody') }).out.includes('No Garmin SDK here'));
  });
});

describe('the listing in Garmin\'s store', () => {
  const app = join(root, 'watch/garmin'), { id, version, models, parts } = listing(app);
  const manifest = readFileSync(join(app, 'manifest.xml'), 'utf8');
  it('is an app of its own, because a beta can never be made public', () => {
    ok(/^[0-9a-f]{32}$/.test(id) && !manifest.includes(id));
    ok(/^\d+\.\d+\.\d+$/.test(version));
  });
  it('is for watches that the app is made for', () => {
    ok(models.length > 0 && models.every((m: string) => manifest.includes(`"${m}"`)));
    eq(new Set(models).size, models.length);
  });
  it('is linked from WEX only at Garmin, and only for whoever has no watch connected', () => {
    ok(WATCH_APP === '' || WATCH_APP.startsWith('https://apps.garmin.com/'), WATCH_APP);
    // The front page is plain HTML and has the address in its own text.
    eq(readFileSync(join(root, 'apps/home/index.html'), 'utf8').match(/https:\/\/apps\.garmin\.com[^"]*/g) ?? [], WATCH_APP ? [WATCH_APP] : []);
    const none = Object.assign(new Error('none is connected'), { noWatch: true });
    eq([appFor(none, 'x'), appFor(new Error('no signal'), 'x'), appFor(none, '')], ['x', '', '']);
  });
  it('has its words, and pictures as large as Garmin asks and no heavier', () => {
    ok(parts.Title.includes('WEX') && !/[{}]/.test(Object.values(parts).join('')));
    const picture = (name: string) => { const b = readFileSync(join(app, 'store', `${name}.png`)); return [b.readUInt32BE(16), b.readUInt32BE(20), b.length, b[25]!]; };
    for (const [name, wide, high, most] of [['icon', 500, 500, 300], ['wide', 1440, 720, 2000], ...[1, 2, 3, 4, 5].map((n) => [`screen-${n}`, 600, 600, 150])] as [string, number, number, number][]) {
      const [w, h, bytes, colors] = picture(name);
      ok(w === wide && h === high && bytes <= most * 1000, `${name}: ${w} by ${h}, ${bytes} bytes`);
      // Garmin took ones with an alpha channel, and its page showed them broken.
      eq(colors, 2, `${name}: plain RGB is 2, and with an alpha channel it is 6`);
    }
  });
});

describe('make watch:models', () => {
  const namesOf = (PART: string) => {
    const done = spawnSync(process.execPath, [join(root, 'scripts/watch-models.mjs'), 'names'], { encoding: 'utf8', env: { ...process.env, PART } });
    return { code: done.status, out: done.stdout + done.stderr };
  };
  it('reads what the test on the watch prints', () => {
    const { wide, touch, burns, version, memory, of, fonts, passes } = told('Running test: letters...\nWEX glass 454 454 true 31 5.2.0 true\r\nWEX font XTINY 40 31 210 [9, 10, 11]\nWEX memory start 90112 786432\nWEX memory largest 151552 786432\nPASSED');
    eq([wide, touch, burns, version, of, passes], [454, true, true, '5.2.0', 786432, undefined]);
    eq(memory, { start: 90112, largest: 151552 });
    eq(fonts, { XTINY: { high: 40, up: 31, sample: 210, wide: [9, 10, 11] } });
  });
  it('reads what Garmin says about a model', () => {
    const folder = join(garmin, 'Devices/made-up');
    mkdirSync(folder, { recursive: true });
    eq(facts(folder).glass, undefined);
    writeFileSync(join(folder, 'compiler.json'), JSON.stringify({ displayName: 'Made up', resolution: { width: 260, height: 260 }, launcherIcon: { width: 40 }, appTypes: [{ type: 'watchApp', memoryLimit: 131072 }], partNumbers: [{ connectIQVersion: '3.4.0' }, { connectIQVersion: '3.4.0' }] }));
    writeFileSync(join(folder, 'simulator.json'), JSON.stringify({ keys: [{ id: 'enter' }, { id: 'esc' }], display: { isTouch: false } }));
    const { glass, icon, memory, api, buttons, touch } = facts(folder);
    eq([glass, icon, memory, api, buttons, touch], ['260x260', 40, 131072, '3.4.0', 'enter esc', false]);
  });
  it('says why a model should not be in the store', () => {
    const good = { here: true, compiles: true, passes: true, ran: { buttons: 143, memory: { start: 40000, walked: 118808 } }, memory: 1310720 };
    eq(wrong(good), '');
    eq(wrong({ here: true, compiles: true }), '', 'compiled and not run');
    eq([{ here: false }, { compiles: false }, { passes: false }, { ran: { ...good.ran, buttons: 141 } }, { memory: 131072 }].map((x) => wrong({ ...good, ...x })),
      ['no files here', "doesn't compile", "doesn't draw its screens", 'has other buttons', 'has too little memory']);
  });
  it('is split on GitHub so that every model is in one part, and in no other', () => {
    const names = (PART: string) => { const { code, out } = namesOf(PART); eq(code, 0, out); return out.trim().split(' '); };
    const parts = /\n        part: \[(.+)\]\n/.exec(readFileSync(join(root, '.github/workflows/watch.yaml'), 'utf8'))![1].split(', ');
    const [all, split] = [names(''), parts.map(names)];
    ok(all.length > 50 && split.every((one) => one.length > 5), split.join('\n'));
    eq(split.flat().sort(), [...all].sort());
    eq(part(['a', 'b', 'c'], '2/2'), ['b']);
    for (const wrong of ['7/6', '0/6', '2', 'x']) ok(namesOf(wrong).code !== 0, wrong);
  });
  it('tries more than the manifest has, and none twice', () => {
    const named = readFileSync(join(root, 'watch/garmin/manifest.xml'), 'utf8');
    eq(MAYBE.filter((id: string) => named.includes(`"${id}"`)), [], 'in the manifest already');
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

describe('the release on GitHub', () => {
  const asked = { protection_rules: [{ type: 'branch_policy' }, { type: 'required_reviewers', reviewers: [{ type: 'User' }] }] };
  it('waits for Chris, and never comes out where nobody is asked', () => {
    eq(decide(asked, null, '1.1.0').ask, true);
    eq([null, {}, { protection_rules: [] }, { protection_rules: [{ type: 'branch_policy' }] }, { protection_rules: [{ type: 'required_reviewers', reviewers: [] }] }].map((env) => decide(env, null, '1.1.0').ask), [false, false, false, false, false]);
    eq(decide(asked, { id: 1 }, '1.1.0').ask, false, 'once for each version');
  });
  it('has the texts of the listing as they are, and where to take them', () => {
    const what = listing(join(root, 'watch/garmin')), text = notes(what);
    for (const part of [...Object.values(what.parts) as string[], what.version, DASHBOARD, ...what.models]) ok(text.includes(part), part);
    ok(notes(what, 'abc123').includes('Built from abc123.') && !text.includes('Built from'));
    ok(notes({ ...what, parts: { ...what.parts, Title: 'a ```` b' } }).includes('`````text\na ```` b\n`````'), 'a text can\'t end its box');
  });
  // A pretend GitHub that answers from a file.
  const answers = join(tmp, 'answers.json'), output = join(tmp, 'output'), page = join(tmp, 'page');
  mkdirSync(join(tmp, 'github'));
  program(join(tmp, 'github/gh'), `
const answer = JSON.parse(require('fs').readFileSync(${JSON.stringify(answers)}))[process.argv[3]];
if (answer?.fault || !answer) { console.error(answer?.fault || 'gh: Not Found (HTTP 404)'); process.exit(1); }
console.log(JSON.stringify(answer));
`);
  const offer = (github: object) => {
    writeFileSync(answers, JSON.stringify(github)); writeFileSync(output, ''); writeFileSync(page, '');
    const done = run('watch-release.mjs', ['offer'], { PATH: `${join(tmp, 'github')}:${process.env.PATH}`, GITHUB_REPOSITORY: 'a/b', GITHUB_SHA: 'abc123', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: page });
    return { ...done, output: readFileSync(output, 'utf8'), page: readFileSync(page, 'utf8') };
  };
  const { version } = listing(join(root, 'watch/garmin'));
  const gate = `repos/a/b/environments/${GATE}`, release = `repos/a/b/git/ref/tags/${tag(version)}`;
  it('shows on the run what is approved', () => {
    const { code, out, output: said, page: shown } = offer({ [gate]: asked });
    eq([code, said], [0, `ask=true\ntag=watch-${version}\n`], out);
    ok(shown.includes(notes(listing(join(root, 'watch/garmin')), 'abc123')) && shown.includes('Nothing goes to Garmin'), shown);
  });
  it('asks nothing without a reviewer, or a second time', () => {
    const [open, again] = [offer({}), offer({ [gate]: asked, [release]: { ref: 'x' } })];
    ok([open, again].every((one) => one.code === 0 && one.output.startsWith('ask=false\n')), open.out + again.out);
    ok(open.page.includes('The approval, once') && open.page.includes('Run workflow') && again.page.includes('already'), open.page + again.page);
  });
  it('stops when GitHub doesn\'t answer, and takes that for neither', () => {
    for (const path of [gate, release]) {
      const { code, output: said } = offer({ [gate]: asked, [path]: { fault: 'gh: Server Error (HTTP 502)' } });
      eq([code, said], [1, '']);
    }
  });
  it('is made only after the approval, by the one job that may write', () => {
    const flow = readFileSync(join(root, '.github/workflows/watch.yaml'), 'utf8');
    const job = flow.slice(flow.indexOf('\n  release:\n'));
    ok(job.includes(`\n    environment: ${GATE}\n`) && job.includes("if: needs.offer.outputs.ask == 'true'") && job.includes('gh release create'));
    eq(flow.match(/contents: write/g)?.length, 1);
    eq(flow.match(/gh release create/g)?.length, 1);
  });
});
rmSync(tmp, { recursive: true, force: true });
