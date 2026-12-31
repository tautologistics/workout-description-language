/**
 * The language does not change without a version saying so.
 *
 * `test/golden/ledger.json` has what every form in the vocabulary and every example file read as
 * when the current version was made. Here each is read again and has to match. What a
 * form *means* is pinned for people in `vocabulary.json`, which is regenerated whenever
 * a change is meant; the ledger is what stops a meant change from having no number.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import * as core from '../node.ts';
import { wdl } from '../src/grammar/parser.ts';
import { VERSIONS, WDL_VERSION, checkVersion, compareVersions, isNewer, type ChangeKind, type Version } from '../src/version.ts';
import { allCases } from './golden/vocabulary.ts';
import { allTexts, hash, readingFrom, type Entry } from './golden/readings.ts';
import { versionsPage } from './golden/versions-page.ts';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const file = (path: string) => readFileSync(join(repo, path), 'utf8');
const ledger: Record<string, Entry> = JSON.parse(file('packages/core/test/golden/ledger.json'));
const read = readingFrom(core);
const some = (keys: string[]) => `${keys.slice(0, 5).join('; ')}${keys.length > 5 ? `; and ${keys.length - 5} more` : ''}`;

describe('versions of the language', () => {
  it(`reads all ${Object.keys(ledger).length} recorded texts as WDL ${WDL_VERSION} does`, () => {
    const texts = allTexts();
    const moved = texts.filter((text) => {
      const { key } = text;
      if (!ledger[key]) return false;
      const r = read(text);
      return hash(r.text) !== ledger[key].text || hash(r.meaning) !== ledger[key].meaning;
    }).map(({ key }) => key);
    ok(!moved.length, `${moved.length} read differently: ${some(moved)}. If that is meant, it is a new version: `
      + 'add one to packages/core/src/version.ts and run `make versions`');
    const undated = texts.filter(({ key }) => !ledger[key]).map(({ key }) => key);
    ok(!undated.length, `not in the ledger: ${some(undated)}. Run \`make versions\``);
    const live = new Set(texts.map(({ key }) => key));
    eq(Object.keys(ledger).filter((key) => !live.has(key)), [], 'in the ledger with no text; run `make versions`');
  });

  it('has a vocabulary case for every named alternative of the grammar', () => {
    // So that a form nobody added a case for fails here, and not in a workout. It sees
    // the grammar only: a change made in `parse.ts` or `timeline.ts` still needs a
    // person to add the case.
    const { grammar } = wdl() as any;
    const seen = new Set<string>();
    const semantics = grammar.createSemantics();
    semantics.addOperation('reached()', {
      _nonterminal(this: any, ...children: any[]) { seen.add(this.ctorName); for (const c of children) c.reached(); },
      _iter(...children: any[]) { for (const c of children) c.reached(); },
      _terminal() {},
    });
    const match = grammar.match;
    grammar.match = function (...args: unknown[]) {
      const m = match.apply(this, args);
      if (m.succeeded()) semantics(m).reached();
      return m;
    };
    try { for (const { src } of allCases()) core.parse(src); } finally { grammar.match = match; }
    const named = Object.keys(grammar.rules).filter((r) => Object.hasOwn(grammar.rules, r) && r.includes('_'));
    ok(named.length > 100, `only ${named.length} alternatives found`);
    eq(named.filter((r) => !seen.has(r)), [], 'add a line to test/golden/vocabulary.ts that uses');
  });

  it('says in each version what kind of change the record found', () => {
    const numbers = VERSIONS.map((v) => v.version);
    for (const [i, v] of VERSIONS.entries()) {
      ok(/^\d+\.\d+$/.test(v.version) && /^\d{4}-\d\d-\d\d$/.test(v.date), `${v.version} ${v.date}`);
      if (!i) continue;
      const [a, b] = [numbers[i - 1], v.version].map((n) => n.split('.').map(Number));
      ok(b[0] === a[0] ? b[1] === a[1] + 1 : b[0] === a[0] + 1 && b[1] === 0, `${v.version} after ${numbers[i - 1]}`);
      ok(v.date >= VERSIONS[i - 1].date, `${v.version} is dated before ${numbers[i - 1]}`);
      const found: Record<ChangeKind, boolean> = {
        added: Object.values(ledger).some((e) => e.since === v.version),
        changed: Object.values(ledger).some((e) => e.changed?.includes(v.version)),
        respelled: Object.values(ledger).some((e) => e.respelled?.includes(v.version)),
      };
      ok(v.changes.length, `${v.version} says nothing`);
      for (const kind of Object.keys(found) as ChangeKind[]) {
        if (found[kind]) ok(v.changes.some((c) => c.kind === kind), `${v.version} has nothing under \`${kind}\``);
      }
      if (b[0] === a[0] && b[0] >= 1) ok(!found.changed, `${v.version} changes a meaning, which from 1.0 is a major version`);
    }
  });

  it('is the same number everywhere it is written', () => {
    eq(file('spec/versions.md'), versionsPage(VERSIONS, ledger), 'spec/versions.md is out of date; run `make versions`');
    const pkg = JSON.parse(file('packages/core/package.json')).version;
    eq(pkg.split('.').slice(0, 2).join('.'), WDL_VERSION, 'packages/core/package.json');
    for (const path of ['spec/spec.md', '.agents/skills/wdl-author/references/cheatsheet.md']) {
      const written = [...file(path).matchAll(/@wdl (\d+\.\d+)/g)].map((m) => m[1]);
      ok(written.length, `${path} shows no \`@wdl\` line`);
      eq([...new Set(written)], [WDL_VERSION], path);
    }
  });
});

describe('a file that says its version', () => {
  const body = 'for time:\n  - 10 Burpees\n';
  const at = (v: string) => `@wdl ${v}\n\n${body}`;
  const said = (src: string) => core.validate(core.parse(src).workout).filter((d) => d.code.endsWith('-version'));
  const newest = `${Number(WDL_VERSION.split('.')[0]) + 1}.0`;

  it('is left alone where it says nothing, or the current one', () => {
    eq(said(body), []);
    eq(said(at(WDL_VERSION)), []);
  });

  it('is told what came to mean something else since', () => {
    const [d, ...rest] = said(at('0.1'));
    eq(rest, []);
    eq([d.severity, d.code], ['note', 'older-version']);
    ok(d.candidates!.some((c) => c.includes('is pounds')), d.candidates!.join('; '));
    ok(!d.candidates!.some((c) => c.includes('ten reps')), 'only what changed, not what was added');
  });

  it('hears nothing of a version that only added to the language', () => {
    const list: Version[] = [
      { version: '0.1', date: '2026-01-01', changes: [] },
      { version: '0.2', date: '2026-01-02', changes: [{ kind: 'changed', what: 'one' }] },
      { version: '0.10', date: '2026-01-03', changes: [{ kind: 'added', what: 'two' }, { kind: 'respelled', what: 'three' }] },
    ];
    eq(checkVersion('0.2', 'written for', list), undefined);
    eq(checkVersion('0.1', 'written for', list)?.candidates, ['one']);
    eq(checkVersion('0.11', 'written for', list)?.code, 'newer-version');
    const about: Version[] = [list[0], { version: '0.2', date: '2026-01-02', changes: [{ kind: 'changed', what: 'one', about: /tabata/i }] }];
    eq(checkVersion('0.1', 'written for', about, 'Tabata')?.candidates, ['one']);
    eq(checkVersion('0.1', 'written for', about, '3 rounds'), undefined, 'a change about words the text has not got');
    ok(compareVersions('0.10', '0.9')! > 0 && compareVersions('1.0', '0.10')! > 0, '0.10 comes after 0.9');
  });

  it('is a warning where it is newer than this, or no version', () => {
    eq(said(at(newest)).map((d) => [d.severity, d.code]), [['warning', 'newer-version']]);
    for (const v of ['banana', '0', '0.2.1', '']) eq(said(at(v)).map((d) => [d.severity, d.code]), [['warning', 'unread-version']], v);
    ok(isNewer(newest) && !isNewer(WDL_VERSION) && !isNewer('banana') && !isNewer(undefined), 'isNewer');
  });

  it('is brought up to date by `fmt`, which never adds a line', () => {
    const fmt = (src: string) => core.format(core.parse(src).workout);
    eq(fmt(at('0.1')), at(WDL_VERSION));
    eq(fmt(body), body);
    for (const v of [newest, 'banana']) eq(fmt(at(v)), at(v));
  });

  it('is not written over by `fmt -w` where it is newer', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wdl-version-'));
    try {
      const path = join(dir, 'a.wdl');
      const run = (src: string) => {
        writeFileSync(path, src);
        const r = spawnSync(process.execPath, [join(repo, 'packages/core/bin/wdl.ts'), 'fmt', '-w', path], { encoding: 'utf8' });
        return { status: r.status, err: r.stderr, after: readFileSync(path, 'utf8') };
      };
      const untidy = `@wdl ${newest}\nfor time:\n    - 10 Burpee`;
      const newer = run(untidy);
      eq([newer.status, newer.after], [1, untidy]);
      ok(newer.err.includes('not written'), newer.err);
      const older = run(untidy.replace(newest, '0.1'));
      eq([older.status, older.after], [0, at(WDL_VERSION)]);
      ok(older.err.includes('means something else') && older.err.includes('is pounds'), older.err);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('counts for a session too, by the version that recorded it', () => {
    const record = (wdl: string, snapshot = 'snapshot:\n  for time:\n    - 10 Burpees\n') => core.checkResult(core.parseResult(
      `result: x\ndate: 2026-12-29\n${wdl}\n\n${snapshot}`)).diagnostics
      .filter((d) => d.code.endsWith('-version')).map((d) => d.code);
    eq(record(`wdl: ${WDL_VERSION}`), []);
    eq(record('wdl: 0.1'), ['older-version']);
    eq(record(`wdl: ${newest}`), ['newer-version']);
    eq([record(`wdl: ${newest}`, ''), record('wdl: 0.1', '')], [['newer-version'], []], 'with no workout in it');
  });
});
