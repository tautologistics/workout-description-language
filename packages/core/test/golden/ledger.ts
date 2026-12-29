/**
 * Make `ledger.json` and `spec/versions.md`: which version first read each form.
 *
 *   make versions
 *
 * Run it after adding a version to `src/version.ts`, or a case to the vocabulary. The
 * answer is measured, not remembered: every earlier version's parser is taken out of
 * git and asked to read the text. A case that is new here but always worked is found to
 * be old, so nothing has to be dated by hand.
 *
 * It refuses when a reading differs from `main` and no new version says so. That is the
 * whole point of it, so there is no flag to get past it.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as now from '../../node.ts';
import { VERSIONS, WDL_VERSION, type Version } from '../../src/version.ts';
import { allTexts, hash, readingFrom, type Core, type Entry, type Reading, type Text } from './readings.ts';
import { versionsPage } from './versions-page.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '../../../..');
const LEDGER = 'packages/core/test/golden/ledger.json';
const SOURCE = 'packages/core/src/version.ts';
const MAIN = 'origin/main';

const git = (...args: string[]) =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const onMain = (path: string) => { try { return git('show', `${MAIN}:${path}`); } catch { return undefined; } };
const stop = (message: string): never => { console.error(message); process.exit(1); };

try { git('rev-parse', '--verify', MAIN); } catch { stop(`there is no ${MAIN} here to compare with: git fetch origin main`); }
if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
  stop('this clone has no history, and the earlier parsers are in it: git fetch --unshallow');
}

/** The commit a version came with. Every one after 0.1 is where its entry was added. */
function commitOf(v: Version): string | undefined {
  if (v.commit) return v.commit;
  return git('log', '--reverse', '--format=%H', `-Sversion: '${v.version}'`, MAIN, '--', SOURCE).split('\n')[0] || undefined;
}

const registry = now.canonicalRegistry();
const known = new Map<string, boolean>();
const resolves = (name: string) => {
  if (!known.has(name)) known.set(name, registry.resolve(name).status === 'ok');
  return known.get(name)!;
};

const temp = mkdtempSync(join(tmpdir(), 'wdl-versions-'));
process.on('exit', () => rmSync(temp, { recursive: true, force: true }));

async function readerOf(commit: string): Promise<(text: Text) => Reading> {
  const dir = join(temp, commit);
  execFileSync('sh', ['-c', 'mkdir "$1" && git -C "$2" archive "$3" packages/core spec registry | tar x -C "$1"', '-', dir, repo, commit]);
  return readingFrom(await import(pathToFileURL(join(dir, 'packages/core/node.ts')).href) as Core);
}

const released: { version: string; read: (text: Text) => Reading }[] = [];
for (const v of VERSIONS) {
  const commit = commitOf(v);
  if (commit) released.push({ version: v.version, read: await readerOf(commit) });
}
const isNew = !released.some((v) => v.version === WDL_VERSION);
const read = readingFrom(now);

/**
 * From what each version made of a text, in order, to what the ledger says of it.
 *
 * A version *read* it if nothing was refused or held and it knew every movement: a
 * forgiving parser puts what it can't read into the movement's name, and says nothing.
 * Reading it as it is read today counts too, since plenty of real movements are in no
 * registry.
 */
function entryOf(readings: { version: string; reading: Reading }[]): Entry {
  const last = readings[readings.length - 1].reading;
  const did = ({ reading: r }: { reading: Reading }) =>
    !r.unread.length && (r.meaning === last.meaning || r.movements.every(resolves));
  let since: string | null = null;
  const changed: string[] = [];
  const respelled: string[] = [];
  readings.forEach((one, i) => {
    const before = i ? readings[i - 1] : undefined;
    if (before && did(before)) {
      if (before.reading.meaning !== one.reading.meaning) changed.push(one.version);
      else if (before.reading.text !== one.reading.text) respelled.push(one.version);
    }
    since = did(one) ? since ?? one.version : null;
  });
  return {
    since,
    ...(changed.length ? { changed } : {}),
    ...(respelled.length ? { respelled } : {}),
    text: hash(last.text),
    meaning: hash(last.meaning),
  };
}

const kept: Record<string, Entry> = JSON.parse(onMain(LEDGER) ?? '{}');
const ledger: Record<string, Entry> = {};
const unnamed: string[] = [];
const moved: string[] = [];
for (const one of allTexts()) {
  const { key } = one;
  const reading = read(one);
  const was = kept[key];
  if (was && was.text === hash(reading.text) && was.meaning === hash(reading.meaning)) { ledger[key] = was; continue; }

  const history = released.map((v) => ({ version: v.version, reading: v.read(one) }));
  const latest = history[history.length - 1].reading;
  const differs = latest.text !== reading.text || latest.meaning !== reading.meaning;
  const line = `  ${key}\n      was  ${latest.text.replace(/\n\s*/g, ' ⏎ ')}\n      now  ${reading.text.replace(/\n\s*/g, ' ⏎ ')}`;
  if (differs) (isNew ? moved : unnamed).push(line);
  ledger[key] = entryOf(isNew ? [...history, { version: WDL_VERSION, reading }] : history);
}

if (unnamed.length) {
  stop(`${unnamed.length} texts read differently from WDL ${WDL_VERSION}, which is on ${MAIN} already:\n${unnamed.join('\n')}\n\n`
    + `If that is meant, it is a new version: add an entry after ${WDL_VERSION} in ${SOURCE}, say in it what was\n`
    + 'added, changed or respelled, and run this again. If it isn\'t, the change is a bug.');
}

writeFileSync(join(repo, LEDGER), `${JSON.stringify(ledger, null, 1)}\n`);
writeFileSync(join(repo, 'spec/versions.md'), versionsPage(VERSIONS, ledger));
if (process.argv.includes('--show')) console.log(moved.join('\n'));
const entries = Object.values(ledger);
console.log(`WDL ${WDL_VERSION}${isNew ? ` (new: ${moved.length} texts read or are written differently, \`--show\` lists them)` : ''}`);
for (const { version } of VERSIONS) {
  const count = (f: (e: Entry) => unknown) => entries.filter(f).length;
  console.log(`  ${version}  ${count((e) => e.since === version)} first read, ${count((e) => e.changed?.includes(version))} changed, `
    + `${count((e) => e.respelled?.includes(version))} respelled`);
}
console.log(`  ${entries.filter((e) => e.since === null).length} held or refused`);
