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
 *
 * `make watch:package` (`store` here) makes watch/garmin/bin/WEX.iq, the file that Garmin's
 * store takes, for the models whose files are on this computer.
 *
 * `make watch:store` (`public` here) makes watch/garmin/bin/store/, everything that the public
 * listing takes: the app with the listing's own id and exactly its models, the texts and the
 * pictures. They are in watch/garmin/store/.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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

/** What the app is called. The listing's texts and pictures take it from here too. */
export const appName = (app = join(root, 'watch/garmin')) =>
  /<string id="AppName">([^<]+)</.exec(readFileSync(join(app, 'resources/strings/strings.xml'), 'utf8'))[1];

/**
 * The parts of the listing, out of listing.md: what is under each `##`, with the name filled in.
 * Garmin's form cuts nothing off by itself, so its limits are checked here.
 */
export function listing(app = join(root, 'watch/garmin')) {
  const text = readFileSync(join(app, 'store/listing.md'), 'utf8').replaceAll('{name}', appName(app));
  const parts = Object.fromEntries(text.split(/^## /m).slice(1).map((part) => [part.slice(0, part.indexOf('\n')), part.slice(part.indexOf('\n')).trim()]));
  for (const [part, most] of [['Title', 50], ['Description', 4000], ["What's new", 4000]]) {
    if (!parts[part]) throw new Error(`store/listing.md has no "${part}"`);
    if (parts[part].length > most) throw new Error(`"${part}" in store/listing.md has ${parts[part].length} letters, and Garmin takes ${most}`);
  }
  return { ...JSON.parse(readFileSync(join(app, 'store/listing.json'), 'utf8')), parts };
}

function stop(why) {
  console.error(why);
  process.exit(1);
}

function build(device) {
  const garmin = garminFolder();
  const current = join(garmin, 'current-sdk.cfg');
  if (!existsSync(current)) stop(`No Garmin SDK here (${current} is missing).\nOpen Garmin's SDK Manager and get the newest SDK: watch/garmin/README.md, "Put it on your watch".`);
  const monkeyc = join(readFileSync(current, 'utf8').trim(), 'bin/monkeyc');
  if (!existsSync(monkeyc)) stop(`The SDK that SDK Manager has as the current one isn't there any more: ${monkeyc}\nOpen SDK Manager and pick one.`);
  const key = keyFile();
  if (!existsSync(key)) stop(`No key to sign with: ${key}\nIf yours is somewhere else, add this line to .env: WDL_WATCH_KEY=/the/whole/path/developer_key.der`);
  const forAll = device === 'public';
  const forStore = device === 'store' || forAll;
  const forOne = device !== 'none' && !forStore;
  if (forOne && !existsSync(join(garmin, 'Devices', device))) stop(`The files for "${device}" aren't on this computer.\nOpen SDK Manager, then Devices, and get that model. If you did, check the spelling: watch/garmin/manifest.xml has the names.`);

  const app = join(root, 'watch/garmin');
  const made = join(app, forAll ? `bin/store/${appName(app)}.iq` : forStore ? 'bin/WEX.iq' : 'bin/WEX.prg');
  if (forAll) rmSync(dirname(made), { recursive: true, force: true });
  mkdirSync(dirname(made), { recursive: true });
  // So that a build that fails doesn't leave the last one to be copied by mistake.
  rmSync(made, { force: true });

  // A package has every model in the manifest, so it gets one with only those that can be built here.
  const passing = forStore ? ['store.xml', 'store.jungle'].map((name) => join(app, name)) : [];
  // The public one is a listing of its own, and has the models it says and no others: one that is missing
  // here must not go missing there.
  const shown = forAll ? listing(app) : null;
  const here = (id) => existsSync(join(garmin, 'Devices', id));
  const absent = shown?.models.filter((id) => !here(id)) ?? [];
  if (absent.length) stop(`The listing is for these too, and their files aren't on this computer: ${absent.join(', ')}.\nOpen SDK Manager, then Devices, and get them.`);
  let models = 0;
  if (forStore) {
    const manifest = readFileSync(join(app, 'manifest.xml'), 'utf8')
      .replace(/^.*<iq:product id="([^"]+)"\/>.*\n/gm, (line, id) => ((shown ? shown.models.includes(id) : here(id)) ? (models++, line) : ''))
      .replace(/(<iq:application id=")[^"]*/, (all, before) => (shown ? before + shown.id : all));
    if (shown && models !== shown.models.length) stop('store/listing.json has a model that manifest.xml doesn\'t.');
    if (!models) stop('The files for none of its models are on this computer.\nOpen SDK Manager, then Devices, and get yours.');
    writeFileSync(passing[0], manifest);
    // The compiler gives resources-fenix7, with the watch's name and the smaller icon, to the model "fenix7" alone.
    const family = shown?.models.filter((id) => /^fenix7./.test(id)) ?? [];
    writeFileSync(passing[1], ['project.manifest = store.xml', ...family.map((id) => `${id}.resourcePath = $(${id}.resourcePath);resources-fenix7`), ''].join('\n'));
  }
  const args = ['-f', passing[1] ?? join(app, 'monkey.jungle'), ...(forOne ? ['-d', device] : []), ...(forStore ? ['-e', '-r'] : []), '-o', made, '-w', '-y', key];
  const { status, error, stdout, stderr } = spawnSync(monkeyc, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  for (const file of passing) rmSync(file, { force: true });
  if (error) stop(`Garmin's compiler didn't start: ${error.message}`);
  // One for each model in the manifest whose files aren't here. They would hide a real one.
  const isOther = (line) => /^WARNING\b.*invalid device id/i.test(line);
  const lines = `${stdout}${stderr}`.split('\n').filter((line) => line.trim());
  const say = status === 0 ? console.log : console.error;
  for (const line of lines) if (!isOther(line)) say(line);
  const others = lines.filter(isOther).length;
  if (others) say(`(${others} other models in the manifest have no files here. That does no harm.)`);
  if (status !== 0 || !existsSync(made)) stop('Not built. The lines above say why.');
  if (forAll) {
    const to = dirname(made);
    for (const [part, file] of [['Title', 'title.txt'], ['Description', 'description.txt'], ["What's new", 'whats-new.txt']]) writeFileSync(join(to, file), `${shown.parts[part]}\n`);
    for (const file of readdirSync(join(app, 'store'))) if (file.endsWith('.png')) copyFileSync(join(app, 'store', file), join(to, file));
    console.log(`Built ${relative(process.cwd(), to)} for ${models} models, version ${shown.version}. What to do with it: watch/garmin/store/README.md.`);
  } else if (forStore) console.log(`Built ${relative(process.cwd(), made)} for ${models} model${models === 1 ? '' : 's'}. Garmin's store takes this file: watch/garmin/README.md, "The private beta".`);
  else console.log(forOne
    ? `Built ${relative(process.cwd(), made)} for ${device}. Copy it to GARMIN/APPS on the watch.`
    : 'It compiles. This one is for no watch in particular: don\'t copy it to one.');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) build(process.argv[2] || 'fenix7');
