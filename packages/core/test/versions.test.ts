/**
 * The language does not change without a version saying so.
 *
 * `test/golden/ledger.json` has what every form in the vocabulary and every example file read as
 * when the current version was made. Here each is read again and has to match. What a
 * form *means* is pinned for people in `vocabulary.json`, which is regenerated whenever
 * a change is meant; the ledger is what stops a meant change from having no number.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import * as core from '../node.ts';
import { wdl } from '../src/grammar/parser.ts';
import { VERSIONS, WDL_VERSION, type ChangeKind } from '../src/version.ts';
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
