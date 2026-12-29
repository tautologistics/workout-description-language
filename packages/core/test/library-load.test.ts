/**
 * `workouts-to-db.mjs --from <folder> --library <handle>` against the mock
 * `/api`: a library whose workouts live outside this repo (DEC-047).
 */
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore a plain .mjs with no types
import { createMockApi } from '../../../scripts/mock-api.mjs';
// @ts-ignore
import { LIBRARIES } from '../../../apps/shared/libraries.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = mkdtempSync(join(tmpdir(), 'wdl-library-'));
const fixtures = ['users.json', 'workouts.json'].map((f) => join(root, 'fixtures', f));
const before = fixtures.map((f) => readFileSync(f, 'utf8'));
mkdirSync(join(tmp, 'fixtures'));
for (const f of ['users.json', 'workouts.json']) copyFileSync(join(root, 'fixtures', f), join(tmp, 'fixtures', f));

const folder = join(tmp, 'elsewhere');
mkdirSync(folder);
writeFileSync(join(folder, 'one.wdl'), '@id mine:first-one\n\n# First One\n\n- 10 Push-Ups\n');
writeFileSync(join(folder, 'two.wdl'), '# Second & Last\n\n- 20 Air Squats\n');
writeFileSync(join(folder, 'three.wdl'), '@id breakfast-club\n\n# Third\n\n- 30 Sit-Ups\n');
writeFileSync(join(folder, '._two.wdl'), 'what macOS leaves beside a file');
writeFileSync(join(folder, 'notes.txt'), 'not a workout');

const api = createMockApi(tmp);
const server = createServer(async (req, res) => {
  if (!await api(req, res, new URL(req.url!, 'http://x'))) { res.writeHead(404); res.end(); }
});
await new Promise<void>((r) => server.listen(0, r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('WDL_')));
const load = (...args: string[]) => new Promise<{ code: number; out: string }>((done) => {
  execFile(process.execPath, [join(root, 'scripts/workouts-to-db.mjs'), '--api', base, ...args], { cwd: root, env },
    (err: any, stdout, stderr) => done({ code: err ? err.code : 0, out: stdout + stderr }));
});
const listed = async () => (await (await fetch(`${base}/api/collections/workouts/records?perPage=500`)).json() as any).items;

const from = ['--from', folder, '--library', 'breakfast-club'];
const start = await listed();
const dry = await load(...from, '--dry-run');
const afterDry = await listed();
const first = await load(...from);
const afterFirst = await listed();
const second = await load(...from);
const afterSecond = await listed();
const halfAsked = await load('--from', folder);
const stranger = await load('--from', folder, '--library', 'nobody');
server.close();
rmSync(tmp, { recursive: true, force: true });

describe('workouts:load — a library kept outside the repo', () => {
  const org = LIBRARIES.find((l: any) => l.handle === 'breakfast-club');
  it('says what it would do and does nothing on a dry run', () => {
    eq(dry.code, 0);
    ok(/would be: 3 created, 0 updated, 0 unchanged/.test(dry.out), dry.out);
    eq(afterDry, start);
  });
  it('adds the folder\'s workouts under the library, public, and leaves every other row alone', () => {
    eq(first.code, 0);
    const added = afterFirst.filter((r: any) => r.owner === org.id);
    eq(added.map((r: any) => [r.wdlId, r.title, r.visibility]).sort(), [
      ['breakfast-club:first-one', 'First One', 'public'],
      ['breakfast-club:second-last', 'Second & Last', 'public'],
      ['breakfast-club:third', 'Third', 'public'],
    ]);
    ok(added.every((r: any) => r.source.includes(`@id ${r.wdlId}\n`)));
    eq(afterFirst.filter((r: any) => r.owner !== org.id), start);
  });
  it('changes nothing the second time', () => {
    ok(/0 created, 0 updated, 3 unchanged/.test(second.out), second.out);
    eq(afterSecond, afterFirst);
  });
  it('does not write the workouts into the committed fixtures', () => {
    eq(fixtures.map((f) => readFileSync(f, 'utf8')), before);
  });
  it('refuses a folder with no library, and a library it does not know', () => {
    eq([halfAsked.code, stranger.code], [1, 1]);
    ok(/go together/.test(halfAsked.out) && /not a library account/.test(stranger.out));
  });
});
