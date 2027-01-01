#!/usr/bin/env node
/**
 * Tries the Garmin app on every model in its manifest, and on those that may be next: `make watch:models`, or for
 * some `make watch:models DEVICE="fr965 fenix6pro"`. For each it compiles the app, and in Garmin's simulator
 * it draws the app's screens (watch/garmin/test/Screens.mc) and says how much memory a large workout takes.
 *
 * A model whose files aren't on this computer is named and left out. It ends with an error when a model that the
 * listing in Garmin's store has (watch/garmin/store/listing.json) doesn't pass, and on GitHub also when its files are missing.
 * To pass is to compile, to draw every screen, to have the five buttons, and to have room for a large workout.
 *
 * The simulator needs a screen and the models' fonts. Without a screen, or with SIMULATOR=no, this only compiles.
 * What it found is in watch/garmin/bin/models.json too.
 *
 * `PART=2/6` tries the second of six parts, so that six computers do it in a sixth of the time. GitHub does.
 *
 * `DEVICE=none` compiles the test for no watch in particular, with no files of a model. `DEVICE=names` only
 * says which models it would try.
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { garminFolder, keyFile } from './watch-build.mjs';
import { plansFrom } from './watch-plans.mjs';

/**
 * Of the workouts in this repository the one with the most in it, 175 movements in 16 KB. Chelsea is a little longer as
 * text and has half as many. WEX sends up to 32 KB, so a workout can take more than this one.
 */
export const LARGEST = 'examples/corpus/16-bear-complex.wdl';

/** Not in the manifest, and tried all the same: two with 128 KB for an app, and one with hands of metal over the screen. */
export const MAYBE = ['fr55', 'fr245', 'instinctcrossoveramoled'];

/** START, UP, DOWN, held UP and BACK, in Garmin's numbers: 1, 2, 4, 8 and 128. The app is nothing without them. */
const KEYS = 143;

/** Why a model shouldn't be in the store, or nothing. The large workout may take three quarters of the memory: its times come on top. */
export function wrong({ here, compiles, passes, ran, memory }) {
  if (!here) return 'no files here';
  if (!compiles) return "doesn't compile";
  if (passes === undefined) return '';
  if (!passes) return "doesn't draw its screens";
  if ((ran.buttons & KEYS) !== KEYS) return 'has other buttons';
  return Math.max(...Object.values(ran.memory)) > memory * 0.75 ? 'has too little memory' : '';
}

/** One part of the models, `2/6` for the second of six. Every sixth, since neighbors are of one family and take equally long. */
export function part(all, which) {
  if (!which) return all;
  const [, one, of] = /^(\d+)\/(\d+)$/.exec(which) ?? [];
  if (!(+one >= 1 && +one <= +of)) throw new Error(`PART is like 2/6, and not ${which}`);
  return all.filter((_, i) => i % of === one - 1);
}

const root = fileURLToPath(new URL('..', import.meta.url));

/** What Garmin's own files say about a model. */
export function facts(folder) {
  const read = (name) => (existsSync(join(folder, name)) ? JSON.parse(readFileSync(join(folder, name), 'utf8')) : {});
  const c = read('compiler.json'), s = read('simulator.json');
  return {
    name: c.displayName, glass: c.resolution && `${c.resolution.width}x${c.resolution.height}`, family: c.deviceFamily, display: c.displayType,
    icon: c.launcherIcon?.width, memory: c.appTypes?.find((t) => t.type === 'watchApp')?.memoryLimit,
    api: [...new Set((c.partNumbers ?? []).map((p) => p.connectIQVersion))].join(' '),
    buttons: (s.keys ?? []).map((k) => k.id).join(' '), touch: s.display?.isTouch,
  };
}

/** The lines that Screens.mc printed, as one thing. */
export function told(out) {
  const found = { memory: {}, fonts: {} };
  for (const line of out.split('\n')) {
    const [, what, rest] = /^WEX (\w+) (.*)$/.exec(line.trim()) ?? [];
    if (what === 'glass') {
      const [wide, high, touch, buttons, version, burns] = rest.split(' ');
      Object.assign(found, { wide: +wide, high: +high, touch: touch === 'true', buttons: +buttons, version, burns: burns === 'true' });
    } else if (what === 'memory') {
      const [when, used, of] = rest.split(' ');
      found.memory[when] = +used;
      found.of = +of;
    } else if (what === 'font') {
      const [name, high, up, sample, ...wide] = rest.replace(/[[\],]/g, ' ').trim().split(/\s+/);
      found.fonts[name] = { high: +high, up: +up, sample: +sample, wide: wide.map(Number) };
    }
  }
  return found;
}

const runs = (program, args, seconds) => new Promise((done) => {
  const child = spawn(program, args, { detached: true });
  let out = '';
  for (const from of [child.stdout, child.stderr]) from.on('data', (text) => { out += text; });
  // The whole group: monkeydo is a script that starts another program.
  const late = setTimeout(() => { out += `\nNo end after ${seconds} seconds`; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* it just ended */ } }, seconds * 1000);
  child.on('error', (e) => { out += e.message; });
  child.on('close', (code) => { clearTimeout(late); done({ code, out }); });
});

const second = () => new Promise((r) => { setTimeout(r, 1000); });

/** Garmin's simulator takes the app at this port, and takes some seconds to open it. */
const listens = () => new Promise((is) => {
  const s = connect(1234, '127.0.0.1', () => { s.destroy(); is(true); });
  s.on('error', () => is(false));
});

/** The simulator, open and listening, or nothing. */
async function simulator(bin) {
  const child = spawn(join(bin, 'connectiq'), { stdio: 'ignore', detached: true });
  const stop = async () => {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* it went by itself */ }
    for (let i = 0; i < 20 && await listens(); i++) await second();
  };
  for (let i = 0; i < 60; i++) {
    if (await listens()) return { stop };
    await second();
  }
  await stop();
  return null;
}

/**
 * Each model in turn, until `minutes` are over. One that hung or went wrong gets a second try in a new simulator, because
 * some of them hang there now and then and pass the next time.
 */
async function draw(models, bin, work, minutes) {
  const tests = (readFileSync(join(root, 'watch/garmin/test/Screens.mc'), 'utf8').match(/^\(:test\)$/gm) ?? []).length;
  const until = Date.now() + minutes * 60000;
  let open = null;
  for (const m of models) {
    if (Date.now() > until) { Object.assign(m, { passes: false, last: `not run: ${minutes} minutes were over` }); continue; }
    for (let go = 0; go < 2 && !m.passes; go++) {
      open ??= await simulator(bin);
      if (!open) { for (const left of models.slice(models.indexOf(m))) Object.assign(left, { passes: false, last: "not run: Garmin's simulator didn't start" }); return; }
      const { out } = await runs(join(bin, 'monkeydo'), [join(work, m.id, 'WEX.prg'), m.id, '-t'], 60);
      const passes = out.includes(`PASSED (passed=${tests}, failed=0, errors=0)`);
      Object.assign(m, { ran: told(out), passes, last: passes ? '' : out.replace(/^WEX font.*$/gm, '').trim().slice(-2500) });
      if (!passes) { await open.stop(); open = null; }
    }
  }
  await open?.stop();
}

async function check(asked) {
  const app = join(root, 'watch/garmin'), manifest = readFileSync(join(app, 'manifest.xml'), 'utf8');
  const named = [...manifest.matchAll(/iq:product id="([^"]+)"/g)].map((m) => m[1]);
  const every = part([...new Set([...named, ...MAYBE])], process.env.PART);
  if (asked[0] === 'names') return console.log(every.join(' '));
  const all = asked.length ? asked : every;

  const garmin = garminFolder();
  const bin = join(readFileSync(join(garmin, 'current-sdk.cfg'), 'utf8').trim(), 'bin');
  const work = join(app, 'bin/models');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, 'resources'), { recursive: true });
  writeFileSync(join(work, 'resources/largest.json'), plansFrom([join(root, LARGEST)])[0][1]);
  writeFileSync(join(work, 'resources/largest.xml'), '<resources><jsonData id="largest" filename="largest.json"/></resources>\n');
  const [jungle, products] = ['models.jungle', 'models.xml'].map((name) => join(app, name));
  writeFileSync(products, manifest.replace(/( *)<iq:product id="[^"]+"\/>\n/, (line, space) => line + all.filter((id) => !named.includes(id) && id !== 'none').map((id) => `${space}<iq:product id="${id}"/>\n`).join('')));
  writeFileSync(jungle, 'project.manifest = models.xml\nbase.sourcePath = source;test\nbase.resourcePath = resources;bin/models/resources\n');
  const clean = () => { for (const file of [jungle, products]) rmSync(file, { force: true }); };
  const compile = async (id) => {
    // In a folder of its own: the compiler puts what it makes on the way beside it, by the same names for each.
    mkdirSync(join(work, id), { recursive: true });
    const made = join(work, id, 'WEX.prg');
    const { code, out } = await runs(join(bin, 'monkeyc'), ['-f', jungle, ...(id === 'none' ? [] : ['-d', id]), '-o', made, '-y', keyFile(), '-w', '-t'], 180);
    return { compiles: code === 0 && existsSync(made), says: out.split('\n').filter((l) => /^(WARNING|ERROR)|No end after/.test(l) && !/invalid device id/i.test(l)) };
  };
  if (asked[0] === 'none') {
    const { compiles, says } = await compile('none');
    clean();
    console.log([...says, compiles ? 'The test compiles.' : 'The test doesn\'t compile.'].join('\n'));
    process.exitCode = compiles ? 0 : 1;
    return;
  }

  const listed = JSON.parse(readFileSync(join(app, 'store/listing.json'), 'utf8')).models;
  const found = all.map((id) => ({ id, listed: listed.includes(id), here: existsSync(join(garmin, 'Devices', id, 'compiler.json')) }));
  const here = found.filter((m) => m.here);
  for (const m of here) Object.assign(m, facts(join(garmin, 'Devices', m.id)));

  const waiting = [...here];
  await Promise.all(cpus().map(async () => { for (let m; (m = waiting.shift());) Object.assign(m, await compile(m.id)); }));
  // Several at once can be too much for it. "A critical error has occurred" is all it says then, so those get a try alone.
  for (const m of here) if (!m.compiles) Object.assign(m, await compile(m.id));
  clean();

  if (process.env.SIMULATOR !== 'no' && (process.env.DISPLAY || process.platform === 'darwin')) await draw(here.filter((m) => m.compiles), bin, work, process.env.PART ? 15 : 40);
  writeFileSync(join(app, 'bin/models.json'), JSON.stringify(found, null, 1));

  const kb = (n) => (n ? `${Math.round(n / 1024)}` : '');
  const row = (m) => [m.id, m.listed ? 'yes' : '', m.glass, m.display, m.touch ? 'yes' : '', m.api, m.icon, kb(m.memory), m.here ? (m.compiles ? 'yes' : 'NO') : 'no files here',
    'passes' in m ? (m.passes ? 'yes' : 'NO') : '', kb(Math.max(0, ...Object.values(m.ran?.memory ?? {}))), wrong(m)].map((x) => x ?? '');
  const table = [['Model', 'In the store', 'Glass', 'Kind', 'Touch', 'API', 'Icon', 'Memory, KB', 'Compiles', 'Draws its screens', 'Uses, KB', 'Why not'], [...'------------'], ...found.map(row)].map((r) => `| ${r.join(' | ')} |`).join('\n');
  console.log(table);
  for (const m of here) {
    if (!m.glass || !m.memory) console.log(`${m.id}: Garmin's files aren't as this script knows them`);
    for (const line of new Set(m.says)) console.log(`${m.id}: ${line}`);
    if (m.last) console.log(`${m.id}, the last it said:\n${m.last}`);
  }
  // A line for each: GitHub cuts a line that is too long.
  for (const m of here) if (m.ran?.wide) console.log(`FOR HOME-WATCH ${JSON.stringify({ [m.id]: m.ran })}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
  const bad = found.filter((m) => m.listed && wrong(m) && (m.here || process.env.GITHUB_ACTIONS)).map((m) => `${m.id} (${wrong(m)})`);
  if (bad.length) {
    console.error(`In the store's listing, and not right: ${bad.join(', ')}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await check(process.argv.slice(2));
