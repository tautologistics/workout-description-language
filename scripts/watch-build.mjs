#!/usr/bin/env node
/**
 * Build the Garmin app: `make watch:build`, or for another model
 * `make watch:build DEVICE=fr965`. The result is watch/garmin/bin/WEX.prg, ready to copy.
 *
 * Garmin's SDK Manager keeps the SDK and the device files in one folder, and the key is
 * looked for there too, so nothing has to be typed or remembered. A key kept elsewhere
 * goes in `.env` as WDL_WATCH_KEY.
 *
 * `make watch:build DEVICE=none` compiles for no watch in particular. It needs no device
 * files, and what it makes is not for a watch: it says whether the code compiles, which is
 * how GitHub checks a pull request (.github/workflows/watch.yaml).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Where Garmin's SDK Manager keeps its things. */
export const garminFolder = (platform = process.platform, home = homedir()) => platform === 'darwin'
  ? join(home, 'Library/Application Support/Garmin/ConnectIQ')
  : join(home, '.Garmin/ConnectIQ');

/** The key that signs the app: `WDL_WATCH_KEY`, or beside the SDK. */
export const keyFile = () => process.env.WDL_WATCH_KEY || join(garminFolder(), 'wex-key/developer_key.der');

function stop(why) {
  console.error(why);
  process.exit(1);
}

function build(device, folder, name) {
  const garmin = garminFolder();
  const current = join(garmin, 'current-sdk.cfg');
  if (!existsSync(current)) stop(`No Garmin SDK here (${current} is missing).\nOpen Garmin's SDK Manager and get the newest SDK: watch/garmin/README.md, "Put it on your watch".`);
  const monkeyc = join(readFileSync(current, 'utf8').trim(), 'bin/monkeyc');
  if (!existsSync(monkeyc)) stop(`The SDK that SDK Manager has as the current one isn't there any more: ${monkeyc}\nOpen SDK Manager and pick one.`);
  const key = keyFile();
  if (!existsSync(key)) stop(`No key to sign with: ${key}\nIf yours is somewhere else, add this line to .env: WDL_WATCH_KEY=/the/whole/path/developer_key.der`);
  const forOne = device !== 'none';
  if (forOne && !existsSync(join(garmin, 'Devices', device))) stop(`The files for "${device}" aren't on this computer.\nOpen SDK Manager, then Devices, and get that model. If you did, check the spelling: watch/garmin/manifest.xml has the names.`);

  const made = join(root, 'watch', folder, 'bin', name);
  mkdirSync(dirname(made), { recursive: true });
  // So that a build that fails doesn't leave the last one to be copied by mistake.
  rmSync(made, { force: true });

  const args = ['-f', join(root, 'watch', folder, 'monkey.jungle'), ...(forOne ? ['-d', device] : []), '-o', made, '-w', '-y', key];
  const { status, error, stdout, stderr } = spawnSync(monkeyc, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (error) stop(`Garmin's compiler didn't start: ${error.message}`);
  // One for each model in the manifest whose files aren't here. They would hide a real one.
  const isOther = (line) => /^WARNING\b.*invalid device id/i.test(line);
  const lines = `${stdout}${stderr}`.split('\n').filter((line) => line.trim());
  const say = status === 0 ? console.log : console.error;
  for (const line of lines) if (!isOther(line)) say(line);
  const others = lines.filter(isOther).length;
  if (others) say(`(${others} other models in the manifest have no files here. That does no harm.)`);
  if (status !== 0 || !existsSync(made)) stop('Not built. The lines above say why.');
  console.log(forOne
    ? `Built ${relative(process.cwd(), made)} for ${device}. Copy it to GARMIN/APPS on the watch.`
    : 'It compiles. This one is for no watch in particular: don\'t copy it to one.');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) build(process.argv[2] || 'fenix7', process.argv[3] || 'garmin', process.argv[4] || 'WEX.prg');
