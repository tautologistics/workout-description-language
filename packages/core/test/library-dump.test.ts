/**
 * `workouts-from-db.mjs` against the mock `/api`: workouts edited on the site
 * come back into their files, and the load after that changes nothing (DEC-052).
 * Every workout here is made up.
 */
import { mkdtempSync, mkdirSync, copyFileSync, cpSync, existsSync, writeFileSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore a plain .mjs with no types
import { createMockApi } from '../../../scripts/mock-api.mjs';
import { describe as facts } from '../src/describe.ts';
// @ts-ignore
import { factsFor } from '../../../apps/shared/facts.js';
// @ts-ignore
import { plan } from '../../../scripts/workouts-from-db.mjs';
// @ts-ignore
import { hash } from '../../../scripts/lib/workout-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
/** A stand-in for this repo: its fixtures and its library, to be written to freely. */
const tmp = mkdtempSync(join(tmpdir(), 'wdl-dump-'));
mkdirSync(join(tmp, 'fixtures'));
for (const f of ['users.json', 'workouts.json']) copyFileSync(join(root, 'fixtures', f), join(tmp, 'fixtures', f));
cpSync(join(root, 'examples/workouts'), join(tmp, 'examples/workouts'), {
  recursive: true, filter: (p) => !/\.wdl-synced\.json$|\.old\d*$/.test(p),
});

const api = createMockApi(tmp);
const server = createServer(async (req, res) => {
  if (!await api(req, res, new URL(req.url!, 'http://x'))) { res.writeHead(404); res.end(); }
});
await new Promise<void>((r) => server.listen(0, r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('WDL_')));
const run = (script: string, ...args: string[]) => new Promise<{ code: number; out: string }>((done) => {
  execFile(process.execPath, [join(root, 'scripts', script), '--api', base, ...args], { cwd: tmp, env },
    (err: any, stdout, stderr) => done({ code: err ? err.code : 0, out: stdout + stderr }));
});
const records = `${base}/api/collections/workouts/records`;
const site = async (): Promise<any[]> => (await (await fetch(`${records}?perPage=500`)).json() as any).items;
const rowOf = async (wdlId: string) => (await site()).find((r) => r.wdlId === wdlId);
/** What the builder does when an admin saves: new text, and the ID to match. */
const edit = async (wdlId: string, from: string, to: string, newId = wdlId) => {
  const row = await rowOf(wdlId);
  const source = row.source.replace(from, to).replace(`@id ${wdlId}`, `@id ${newId}`);
  await fetch(`${records}/${row.id}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 't' },
    body: JSON.stringify({ source, wdlId: newId, facts: factsFor(source, facts) }),
  });
};
const files = (dir: string) => Object.fromEntries(readdirSync(dir).filter((f) => !f.startsWith('.')).sort()
  .map((f) => [f, readFileSync(join(dir, f), 'utf8')]));

const club = join(tmp, 'elsewhere');
mkdirSync(club);
const wdl = (slug: string, line: string) => `@id breakfast-club:${slug}\n# ${slug}\n\n- ${line}\n`;
for (const s of ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot']) writeFileSync(join(club, `${s}.wdl`), wdl(s, '10 Push-Ups'));
const at = ['--library', 'breakfast-club'];

// The outside folder.
await run('workouts-to-db.mjs', '--from', club, ...at);
const idle = await run('workouts-from-db.mjs', '--to', club, ...at);
await edit('breakfast-club:alpha', '10 Push-Ups', '11 Push-Ups'); // site only
writeFileSync(join(club, 'bravo.wdl'), wdl('bravo', '12 Push-Ups')); // file only
await edit('breakfast-club:charlie', '10 Push-Ups', '13 Push-Ups'); // both
writeFileSync(join(club, 'charlie.wdl'), wdl('charlie', '14 Push-Ups'));
await edit('breakfast-club:delta', '10 Push-Ups', '15 Push-Ups', 'breakfast-club:delta-two'); // renamed
await fetch(`${records}/${(await rowOf('breakfast-club:echo')).id}`, { method: 'DELETE' }); // deleted
await fetch(records, { // only on the site
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ owner: 'org0breakfast01', title: 'golf', wdlId: 'breakfast-club:golf', source: wdl('golf', '16 Push-Ups'), visibility: 'public', facts: factsFor(wdl('golf', '16 Push-Ups'), facts) }),
});
writeFileSync(join(club, 'hotel.wdl'), wdl('hotel', '17 Push-Ups')); // only here
const beforeDry = files(club);
const dry = await run('workouts-from-db.mjs', '--to', club, ...at, '--dry-run');
const afterDry = files(club);
const dump = await run('workouts-from-db.mjs', '--to', club, ...at);
const afterDump = files(club);
const again = await run('workouts-from-db.mjs', '--to', club, ...at);
const reload = await run('workouts-to-db.mjs', '--from', club, ...at);
const afterReload = await site();
const last = await run('workouts-from-db.mjs', '--to', club, ...at);

// The libraries in the repo, with the outside one on the same site.
const fran = join(tmp, 'examples/workouts/crossfit/fran.wdl');
await edit('crossfit:fran', '# Fran', '# Fran, Edited');
const inRepo = await run('workouts-from-db.mjs');
const franAfter = readFileSync(fran, 'utf8');
const fixtureAfter = readFileSync(join(tmp, 'fixtures/workouts.json'), 'utf8');
const libraryDirs = readdirSync(join(tmp, 'examples/workouts')).sort();

// Refusals. The stand-in becomes a checkout by having the script in it.
mkdirSync(join(tmp, 'scripts'));
writeFileSync(join(tmp, 'scripts/workouts-to-db.mjs'), '');
mkdirSync(join(tmp, 'examples/workouts/breakfast-club'));
const outsideLink = mkdtempSync(join(tmpdir(), 'wdl-link-'));
symlinkSync(join(tmp, 'examples/workouts/breakfast-club'), join(outsideLink, 'club'));
const refused = await Promise.all([
  run('workouts-from-db.mjs', '--to', join(tmp, 'examples/workouts/breakfast-club'), ...at),
  run('workouts-from-db.mjs', '--to', join(outsideLink, 'club'), ...at),
  run('workouts-from-db.mjs', ...at),
  run('workouts-from-db.mjs', '--to', club),
]);
const leaked = readdirSync(join(tmp, 'examples/workouts/breakfast-club'));
const nowhere = await run('workouts-from-db.mjs', '--to', join(outsideLink, 'missing'), ...at);

// A site that suddenly lists nothing.
const safe = join(outsideLink, 'safe');
mkdirSync(safe);
await run('workouts-from-db.mjs', '--to', safe, ...at);
const safeBefore = files(safe);
for (const r of (await site()).filter((x) => x.owner === 'org0breakfast01')) await fetch(`${records}/${r.id}`, { method: 'DELETE' });
const emptied = await run('workouts-from-db.mjs', '--to', safe, ...at);
const safeAfter = files(safe);

server.close();
for (const d of [tmp, outsideLink]) rmSync(d, { recursive: true, force: true });

describe('workouts:dump: a library kept outside the repo', () => {
  it('changes nothing right after a load', () => {
    ok(/0 updated, 0 added, 0 removed, 0 left as they are here, 6 unchanged/.test(idle.out), idle.out);
  });
  it('a dry run says what it would do and does none of it', () => {
    eq(dry.code, 0);
    ok(/would be: 3 updated, 1 added, 1 removed, 2 left as they are here, 1 unchanged/.test(dry.out), dry.out);
    eq(afterDry, beforeDry);
  });
  it('takes an edit made on the site', () => eq(afterDump['alpha.wdl'], wdl('alpha', '11 Push-Ups')));
  it('leaves an edit made only in the file', () => eq(afterDump['bravo.wdl'], wdl('bravo', '12 Push-Ups')));
  it('takes the site\'s when both changed, and keeps yours beside it', () => {
    eq(afterDump['charlie.wdl'], wdl('charlie', '13 Push-Ups'));
    eq(afterDump['charlie.wdl.old'], wdl('charlie', '14 Push-Ups'));
    ok(/changed here and on the site; yours is in charlie\.wdl\.old/.test(dump.out), dump.out);
  });
  it('renames the file of a workout renamed on the site', () => {
    ok(!('delta.wdl' in afterDump));
    ok(afterDump['delta-two.wdl'].includes('@id breakfast-club:delta-two\n') && afterDump['delta-two.wdl'].includes('15 Push-Ups'));
  });
  it('sets aside the file of a workout deleted on the site', () => {
    ok(!('echo.wdl' in afterDump));
    eq(afterDump['echo.wdl.old'], wdl('echo', '10 Push-Ups'));
  });
  it('adds a workout that is only on the site, and leaves one that is only here', () => {
    eq(afterDump['golf.wdl'], wdl('golf', '16 Push-Ups'));
    eq(afterDump['hotel.wdl'], wdl('hotel', '17 Push-Ups'));
  });
  it('has nothing more to do the second time', () => {
    ok(/0 updated, 0 added, 0 removed, 2 left as they are here, 5 unchanged/.test(again.out), again.out);
  });
  it('the load after it keeps every edit made on the site, and sends only the file\'s own', () => {
    ok(/1 created, 1 updated, 5 unchanged/.test(reload.out), reload.out);
    const now = Object.fromEntries(afterReload.filter((r) => r.owner === 'org0breakfast01')
      .map((r) => [r.wdlId.split(':')[1], r.source.match(/- (\d+)/)[1]]));
    eq(now, { alpha: '11', bravo: '12', charlie: '13', 'delta-two': '15', foxtrot: '10', golf: '16', hotel: '17' });
    ok(/0 left as they are here, 7 unchanged/.test(last.out), last.out);
  });
  it('stops when the site lists none of a library it had', () => {
    eq(emptied.code, 1);
    ok(/lists no breakfast-club workouts at all/.test(emptied.out), emptied.out);
    eq(safeAfter, safeBefore);
  });
});

describe('workouts:dump: the libraries in this repo', () => {
  it('takes the edit into the file and the fixture', () => {
    eq(inRepo.code, 0);
    ok(/1 updated, 0 added, 0 removed, 0 left as they are here, 84 unchanged/.test(inRepo.out), inRepo.out);
    ok(franAfter.includes('# Fran, Edited\n'));
    ok(fixtureAfter.includes('# Fran, Edited\\n'));
  });
  it('never writes the outside library here', () => {
    eq(libraryDirs, ['crossfit', 'hyrox', 'tabata', 'wex']);
    ok(!/breakfast-club/.test(inRepo.out) && !fixtureAfter.includes('breakfast-club:'));
  });
  it('refuses to be pointed at a folder in a checkout, directly or through a link', () => {
    eq(refused.map((r) => r.code), [1, 1, 1, 1]);
    ok(refused.slice(0, 2).every((r) => /inside this repo, which is public/.test(r.out)), refused[1].out);
    ok(refused.slice(2).every((r) => /go together/.test(r.out)));
    eq(leaked, []);
    ok(nowhere.code === 1 && /make it first/.test(nowhere.out));
  });
});

describe('workouts:dump: which file and which side', () => {
  const file = (name: string, slug: string, source: string) => ({ file: name, wdlId: `x:${slug}`, source });
  const row = (id: string, slug: string, source: string) => ({ id, wdlId: `x:${slug}`, source });
  const brief = (p: any) => p.steps.map((s: any) => [s.what, s.file, s.to].filter(Boolean).join(' ')).sort();

  it('with no note, a file that differs is replaced and kept', () => {
    const p = plan([file('a.wdl', 'a', 'mine')], [row('1', 'a', 'site')], {});
    eq(brief(p), ['both a.wdl']);
    ok(p.steps[0].aside && p.steps[0].noNote);
  });
  it('with no note, a file the site doesn\'t have is left alone', () => {
    eq(brief(plan([file('a.wdl', 'a', 's')], [row('1', 'b', 't')], {})), ['added b.wdl', 'filesOnly a.wdl']);
  });
  it('two workouts that swapped IDs swap files', () => {
    const synced = { 1: { file: 'a.wdl', hash: hash('A') }, 2: { file: 'b.wdl', hash: hash('B') } };
    const p = plan([file('a.wdl', 'a', 'A'), file('b.wdl', 'b', 'B')], [row('1', 'b', 'A2'), row('2', 'a', 'B2')], synced);
    eq(brief(p), ['updated a.wdl b.wdl', 'updated b.wdl a.wdl']);
  });
  it('keeps a file name that was never the ID', () => {
    const p = plan([file('My One.wdl', 'a', 'A')], [row('1', 'b', 'A2')], { 1: { file: 'My One.wdl', hash: hash('A') } });
    eq(brief(p), ['updated My One.wdl']);
  });
  it('does not write a new workout over a file that holds another', () => {
    eq(brief(plan([file('b.wdl', 'a', 'A')], [row('1', 'a', 'A'), row('2', 'b', 'B')], {})), ['added b-2.wdl', 'unchanged b.wdl']);
  });
  it('a workout deleted and made again on the site is the same file', () => {
    eq(brief(plan([file('a.wdl', 'a', 'A')], [row('9', 'a', 'A2')], { 1: { file: 'a.wdl', hash: hash('A') } })), ['updated a.wdl']);
  });
  it('a last line with or without its newline is the same text', () => {
    eq(brief(plan([file('a.wdl', 'a', 'A')], [row('1', 'a', 'A\n')], {})), ['unchanged a.wdl']);
  });
  it('an edit left for the load is still known as yours the next time', () => {
    const synced = { 1: { file: 'a.wdl', hash: hash('A') } };
    const p = plan([file('a.wdl', 'a', 'mine')], [row('1', 'a', 'A')], synced);
    eq([brief(p), p.note], [['yours a.wdl'], synced]);
  });
});
