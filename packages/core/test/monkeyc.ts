/**
 * Just enough Monkey C, Garmin's language, to run one file of the watch app here.
 *
 * Garmin's compiler needs its licence accepted and its simulator needs a screen, so
 * neither can check a pull request. But `watch/garmin/source/Walk.mc` is written in
 * the part of the language that is JavaScript with types, and this takes the types
 * off. It is not a translator for the rest of the app: what it does not know it
 * refuses, and says where.
 *
 * What stays unchecked is what only the watch has: 32-bit numbers, and its compiler.
 *
 * `scripts/home-watch.mjs` draws the front page's watch from `BoardView.mc` with it, and
 * sees to the divisions in there itself.
 */
import { readFileSync } from 'node:fs';

/** Past a type, `Array<Dictionary>?` or `Number or Null`, from where it starts. */
function pastType(text: string, at: number): number {
  const name = /^[A-Z][\w.]*/.exec(text.slice(at));
  if (!name) throw new Error(`not a type: ${text.slice(at, at + 30)}`);
  at += name[0].length;
  if (text[at] === '<') {
    let depth = 0;
    do { if (text[at] === '<') depth++; if (text[at] === '>') depth--; at++; } while (depth);
  }
  if (text[at] === '?') at++;
  const or = /^ or (?=[A-Z])/.exec(text.slice(at));
  return or ? pastType(text, at + or[0].length) : at;
}

/** A line without its comment and its types. */
function bare(line: string): string {
  let text = line.replace(/(^|\s)\/\/.*$/, '');
  for (let i; (i = text.search(/ as [A-Z]/)) >= 0;) text = text.slice(0, i) + text.slice(pastType(text, i + 4));
  return text;
}

/** The file as JavaScript. `divides` lets a division through, for a caller who knows which ones round. */
export function script(path: URL, { divides = false } = {}): string {
  const out: string[] = [];
  let inClass = false;
  readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
    let text = bare(line);
    const no = (why: string) => { throw new Error(`${path.pathname.split('/').pop()}:${i + 1}: ${why}: ${line.trim()}`); };
    if (/^import /.test(text)) text = '';
    if (/^class /.test(text)) inClass = true; else if (/^}/.test(text)) inClass = false;
    // A member: a field, or a method, where JavaScript wants no keyword.
    const member = inClass && /^ {4}(?:private |hidden )?(?:var|function) /.exec(text);
    if (member) {
      text = text.replace(member[0], '    ').replace(/^ {4}initialize\(/, '    constructor(');
    }
    // Inside a string nothing is code.
    const code = text.replace(/"[^"]*"/g, '""');
    if (/(^|[^\w.]):[a-zA-Z]|=>|\b(enum|has|instanceof|switch|module|using|try)\b/.test(code.replace(/\? .* : /, ''))) no('not in the plain style');
    if (!divides && /[^/]\/[^/]/.test(code)) no('a division, which Monkey C rounds');
    out.push(text
      .replace(/\bself\b/g, 'this').replace(/\bnull\b/g, 'undefined')
      .replace(/\.size\(\)/g, '.length').replace(/\.add\(/g, '.push('));
  });
  return out.join('\n');
}

export function monkeyc(path: URL, exported: string[]): Record<string, any> {
  return new Function(`'use strict';\n${script(path)}\nreturn { ${exported.join(', ')} };`)();
}
