#!/usr/bin/env node
/**
 * Is a staged site whole, and is it the one being served?
 *
 *   node --experimental-vm-modules scripts/check-site.mjs <dir>
 *   node scripts/check-site.mjs <dir> --served http://127.0.0.1:8090
 *
 * The core suite never loads the apps, so a typo in `apps/builder/builder.js`
 * passes it and leaves visitors a blank page. The first form links every module
 * in the tree the way a browser does, without running any: a syntax error, an
 * import of a file that was not shipped, or of a name the file does not export
 * all fail here. It also follows the pages' own `src` and `href`, and parses the
 * JSON. The second form fetches every file and compares it byte for byte,
 * because PocketBase answers 200 with the root index.html for a missing one.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import * as vm from 'node:vm';

const [dir, mode, base] = process.argv.slice(2);
if (!dir || (mode && (mode !== '--served' || !base))) {
  console.error('usage: check-site.mjs <dir> [--served <url>]');
  process.exit(2);
}

const root = resolve(dir);
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(root, join(entry.parentPath, entry.name)));
const problems = [];

async function whole() {
  const modules = new Map();
  const load = (path) => {
    if (!modules.has(path)) {
      modules.set(path, new vm.SourceTextModule(readFileSync(path, 'utf8'), { identifier: relative(root, path) }));
    }
    return modules.get(path);
  };
  for (const file of files) {
    const path = join(root, file);
    try {
      if (file.endsWith('.js')) {
        const module = load(path);
        if (module.status === 'unlinked') {
          await module.link((specifier, from) => load(resolve(root, dirname(from.identifier), specifier)));
        }
      } else if (file.endsWith('.json')) {
        JSON.parse(readFileSync(path, 'utf8'));
      } else if (file.endsWith('.html')) {
        for (const [, url] of readFileSync(path, 'utf8').matchAll(/<(?:script|link|img|source|use)\b[^>]*?\b(?:src|href|srcset)="([^"#?]+)/g)) {
          if (/^[a-z]+:/.test(url)) continue;
          const target = url.startsWith('/') ? join(root, url) : resolve(dirname(path), url);
          if (!existsSync(target)) problems.push(`${file}: no ${url}`);
        }
      }
    } catch (error) {
      problems.push(`${file}: ${error.message}`);
    }
  }
}

async function served() {
  for (const file of files) {
    const url = new URL(file.split('/').map(encodeURIComponent).join('/').replace(/(^|\/)index\.html$/, '$1'), `${base}/`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const body = Buffer.from(await response.arrayBuffer());
      if (!response.ok) problems.push(`${file}: ${response.status}`);
      else if (!body.equals(readFileSync(join(root, file)))) problems.push(`${file}: served content differs`);
    } catch (error) {
      problems.push(`${file}: ${error.cause?.code ?? error.message}`);
    }
  }
}

if (files.length === 0) problems.push('the directory is empty');
await (mode ? served() : whole());
for (const problem of problems) console.error(problem);
console.log(`${files.length} files, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
