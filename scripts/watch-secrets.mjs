#!/usr/bin/env node
/**
 * Give GitHub what it needs to build the watch app for a watch and sign it:
 * `make watch:secrets`, on the computer that has the key. Safe to run again.
 *
 * It makes the GitHub environment "watch" and lets nothing but `main` use it, checks that,
 * and only then stores the key there. The key goes to `gh` through a pipe: it is never
 * printed, never in a command line, and never in a file. Then it asks for the Garmin
 * account that GitHub is to download the device files with. Enter skips that.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createPrivateKey } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { garminFolder, keyFile } from './watch-build.mjs';

const repo = 'tautologistics/workout-description-language';
const environment = `repos/${repo}/environments/watch`;

function stop(why) {
  console.error(why);
  process.exit(1);
}

const file = keyFile();
if (!existsSync(file)) stop(`No key here: ${file}\nIf yours is somewhere else, add this line to .env: WDL_WATCH_KEY=/the/whole/path/developer_key.der`);
const key = readFileSync(file);
try {
  createPrivateKey({ key, format: 'der', type: 'pkcs8' });
} catch {
  stop(`That is not a key of the kind Garmin makes: ${file}\nNothing was stored.`);
}

const quiet = { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] };
const signedIn = spawnSync('gh', ['auth', 'status', '--hostname', 'github.com'], quiet);
if (signedIn.error) stop('GitHub\'s command line tool, gh, isn\'t installed.\nInstall it from https://cli.github.com (with Homebrew: brew install gh), run gh auth login, then this again.\nWithout it: watch/garmin/README.md, "On GitHub", has the way through the website.');
if (signedIn.status !== 0) stop('gh isn\'t signed in to GitHub. Run gh auth login, then this again.');

/** What GitHub answers, or null where there is no such thing. */
function api(path, method = 'GET', body) {
  const done = spawnSync('gh', ['api', path, '-X', method, ...(body ? ['--input', '-'] : [])], { ...quiet, input: body ? JSON.stringify(body) : '' });
  if (done.status === 0) return JSON.parse(done.stdout || '{}');
  if (/HTTP 404/.test(done.stderr) && method === 'GET') return null;
  return stop(`GitHub refused (${method} ${path}):\n${done.stderr.trim()}\nNothing was stored.`);
}

// A workflow that names an environment makes it, open to every branch. So look, and don't assume.
if (!api(environment)?.deployment_branch_policy?.custom_branch_policies) {
  api(environment, 'PUT', { deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } });
}
const allowed = () => (api(`${environment}/deployment-branch-policies`)?.branch_policies ?? []).map(({ name, type }) => `${type ?? 'branch'} ${name}`);
if (!allowed().includes('branch main')) api(`${environment}/deployment-branch-policies`, 'POST', { name: 'main', type: 'branch' });
const may = allowed();
if (may.join() !== 'branch main') stop(`The environment "watch" is open to more than main (${may.join(', ')}), so the key was not stored.\nTake the others out in the repository's Settings > Environments > watch.`);

const store = (name, value) => execFileSync('gh', ['secret', 'set', name, '--env', 'watch', '--repo', repo], { input: value, stdio: ['pipe', 'ignore', 'inherit'] });
store('GARMIN_DEVELOPER_KEY', key.toString('base64'));
console.log('Stored the key. Only a build of main can use it.');

const ask = createInterface({ input: process.stdin, output: process.stdout });
console.log('\nGitHub also needs a Garmin account to download the files for your watch.\nUse one made for this only, with no watch, no data and no two-step verification.');
const email = (await ask.question('Its email address (Enter to skip): ')).trim();
ask.close();
if (!email) {
  console.log('Skipped. Until there is one, GitHub checks that the app compiles and builds nothing for a watch.');
  process.exit(0);
}
// SDK Manager writes down which text of Garmin's agreement was accepted in it. GitHub accepts
// that one and no other, so a new text stops the build until somebody has read it.
const settings = join(garminFolder(), 'sdkmanager-config.ini');
const agreement = existsSync(settings) && readFileSync(settings, 'utf8').match(/^\s*agreement-hash\s*=\s*"?([0-9a-f]{32})"?\s*$/im)?.[1];
if (!agreement) stop(`SDK Manager hasn't written down that you accepted Garmin's agreement (${settings}).\nOpen it, accept the agreement if it asks, then run this again. The account was not stored.`);
// gh asks for the password itself, and shows nothing of it.
console.log('Its password, which won\'t show:');
if (spawnSync('gh', ['secret', 'set', 'GARMIN_PASSWORD', '--env', 'watch', '--repo', repo], { stdio: 'inherit' }).status !== 0) stop('The password was not stored, so neither was the account.');
store('GARMIN_USERNAME', email);
execFileSync('gh', ['variable', 'set', 'GARMIN_AGREEMENT', '--env', 'watch', '--repo', repo, '--body', agreement], { stdio: ['ignore', 'ignore', 'inherit'] });
console.log(`Stored the account, and that you accepted Garmin's agreement in SDK Manager.\nTo try it: gh workflow run watch.yaml --repo ${repo}`);
