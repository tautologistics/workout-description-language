#!/usr/bin/env node
/**
 * Tries the Garmin app on every model in its manifest: `make watch:models`, or for some
 * `make watch:models DEVICE="fr965 fenix6pro"`. For each it compiles the app, and with Garmin's simulator
 * it draws every screen (watch/garmin/test/Screens.mc) and says how much memory the largest workout takes.
 *
 * A model whose files aren't on this computer is left out and named. It stops with an error when a model that the
 * listing in Garmin's store has (watch/garmin/store/listing.json) doesn't pass.
 *
 * The simulator needs a screen. Without one, or with SIMULATOR=no, it only compiles. What it found
 * is in watch/garmin/bin/models.json too.
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { garminFolder, keyFile } from './watch-build.mjs';
import { plansFrom } from './watch-plans.mjs';

/** The most that the watch is given to hold at once: of all the workouts in this repository the longest plan. */
export const LARGEST = 'examples/workouts/crossfit/chelsea.wdl';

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

async function check(asked) {
  const garmin = garminFolder();
  const bin = join(readFileSync(join(garmin, 'current-sdk.cfg'), 'utf8').trim(), 'bin');
  const app = join(root, 'watch/garmin'), work = join(app, 'bin/models');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, 'resources'), { recursive: true });
  writeFileSync(join(work, 'resources/largest.json'), plansFrom([join(root, LARGEST)])[0][1]);
  writeFileSync(join(work, 'resources/largest.xml'), '<resources><jsonData id="largest" filename="largest.json"/></resources>\n');
  const jungle = join(app, 'models.jungle');
  writeFileSync(jungle, 'project.manifest = manifest.xml\nbase.sourcePath = source;test\nbase.resourcePath = resources;bin/models/resources\n');

  const all = asked.length ? asked : [...readFileSync(join(app, 'manifest.xml'), 'utf8').matchAll(/iq:product id="([^"]+)"/g)].map((m) => m[1]);
  const listed = JSON.parse(readFileSync(join(app, 'store/listing.json'), 'utf8')).models;
  const found = all.map((id) => ({ id, listed: listed.includes(id), here: existsSync(join(garmin, 'Devices', id, 'compiler.json')) }));
  const here = found.filter((m) => m.here);
  for (const m of here) Object.assign(m, facts(join(garmin, 'Devices', m.id)));

  const waiting = [...here];
  await Promise.all(cpus().map(async () => {
    for (let m; (m = waiting.shift());) {
      const { code, out } = await runs(join(bin, 'monkeyc'), ['-f', jungle, '-d', m.id, '-o', join(work, `${m.id}.prg`), '-y', keyFile(), '-w', '-t'], 180);
      m.says = out.split('\n').filter((l) => /^(WARNING|ERROR)/.test(l) && !/invalid device id/i.test(l));
      m.compiles = code === 0 && existsSync(join(work, `${m.id}.prg`));
    }
  }));
  rmSync(jungle, { force: true });

  if (process.env.SIMULATOR !== 'no' && (process.env.DISPLAY || process.platform === 'darwin')) {
    const simulator = spawn(join(bin, 'connectiq'), { stdio: 'ignore', detached: true });
    await new Promise((r) => { setTimeout(r, 8000); });
    for (const m of here.filter((one) => one.compiles)) {
      const { out } = await runs(join(bin, 'monkeydo'), [join(work, `${m.id}.prg`), m.id, '-t'], 60);
      Object.assign(m, { ran: told(out), passes: /PASSED \(passed=2/.test(out), last: /PASSED \(passed=2/.test(out) ? '' : out.replace(/^WEX font.*$/gm, '').slice(-1500) });
    }
    try { process.kill(-simulator.pid); } catch { /* it went by itself */ }
  }
  writeFileSync(join(app, 'bin/models.json'), JSON.stringify(found, null, 1));

  const kb = (n) => (n ? `${Math.round(n / 1024)}` : '');
  const row = (m) => [m.id, m.listed ? 'yes' : '', m.glass, m.display, m.touch ? 'yes' : '', m.api, m.icon, kb(m.memory), m.here ? (m.compiles ? 'yes' : 'NO') : 'no files here',
    'passes' in m ? (m.passes ? 'yes' : 'NO') : '', kb(Math.max(0, ...Object.values(m.ran?.memory ?? {})))].map((x) => x ?? '');
  const table = [['Model', 'In the store', 'Glass', 'Kind', 'Touch', 'API', 'Icon', 'Memory, KB', 'Compiles', 'Draws every screen', 'Uses, KB'], [...'-----------'], ...found.map(row)].map((r) => `| ${r.join(' | ')} |`).join('\n');
  console.log(table);
  for (const m of here) {
    for (const line of new Set(m.says)) console.log(`${m.id}: ${line}`);
    if (m.last) console.log(`${m.id}, the last it said:\n${m.last}`);
  }
  console.log(`\nFOR HOME-WATCH ${JSON.stringify(Object.fromEntries(here.filter((m) => m.ran?.wide).map((m) => [m.id, m.ran])))}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
  const bad = found.filter((m) => m.listed && (!m.here || !m.compiles || m.passes === false)).map((m) => m.id);
  if (bad.length) {
    console.error(`In the store's listing, and not right: ${bad.join(', ')}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await check(process.argv.slice(2));
