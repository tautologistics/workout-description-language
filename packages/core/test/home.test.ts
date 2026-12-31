/** The front page, `apps/home/`: its examples are sound, and it knows whom to send on. */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { validate } from '../src/validate.ts';
// @ts-ignore plain .js with no types
import { EXAMPLES, example, boardLink, builderLink } from '../../../apps/home/examples.js';
// @ts-ignore plain .js with no types
import { handedOver } from '../../../apps/shared/edit-history.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const page = readFileSync(join(root, 'apps/home/index.html'), 'utf8');

describe('home — the examples', () => {
  for (const { id, source } of EXAMPLES) {
    it(`${id} reads without a word from the checker`, () => {
      eq(validate(parse(source).workout).map((d) => d.message), []);
    });
  }
  it('the board gets the text as typed, and is told not to ask for weights first', () => {
    const link = new URL(boardLink('# A & B\n\n10 Push-Ups\n\n'), 'https://x');
    eq(link.search, '?try');
    eq(decodeURIComponent(link.hash.slice(1)), '# A & B\n\n10 Push-Ups');
  });
  it('the builder gets the same text, and reads it back', () => {
    for (const source of [...EXAMPLES.map((e) => e.source), '# 50% & "more" #1\n\n10 Push-Ups @ 2x24kg']) {
      const link = new URL(builderLink(`${source}\n\n`), 'https://x');
      eq([link.pathname, handedOver(link.hash)], ['/apps/builder/', source]);
    }
  });
  it('the card and the box on the page are the first example', () => {
    const card = /<pre[^>]*>([\s\S]*?)<\/pre>/.exec(page)![1].split(/<\/?(?:b|mark)>/).join('');
    const box = /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(page)![1];
    eq(box, example('time'));
    eq(card, example('time').replace('# ', '').replace('\n\n', '\n'));
  });
});

describe('home — who sees it', () => {
  const script = /<script id="known">([\s\S]*?)<\/script>/.exec(page)![1];
  /** Where a visit ends up: '' is this page. */
  const visit = (url: string, kept: string[] = [], tab = new Map<string, string>()) => {
    const { pathname, search } = new URL(url, 'https://x');
    let to = '';
    runInNewContext(script, {
      URLSearchParams,
      localStorage: Object.fromEntries(kept.map((k) => [k, '1'])),
      sessionStorage: { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => { tab.set(k, v); } },
      location: { pathname, search, replace: (u: string) => { to = u; } },
    });
    return to;
  };
  it('a first visit sees it, whatever other sites or tools keep here', () => eq([visit('/'), visit('/', ['theme'])], ['', '']));
  it('somebody who has used the apps goes on to Browse', () => eq(visit('/', ['wdl.session']), '/apps/browse/'));
  it('unless they asked for it', () => eq([visit('/?home', ['wdl.session']), visit('/apps/home/', ['wdl.session'])], ['', '']));
  it('Back from the board, in the tab that showed it, comes back to it', () => {
    const tab = new Map<string, string>();
    eq(visit('/', [], tab), '');
    eq(visit('/', ['wdl.session'], tab), '');
  });
  it('is shown where the browser refuses storage', () => {
    const refuse = () => { throw new Error('denied'); };
    runInNewContext(script, { URLSearchParams, localStorage: new Proxy({}, { ownKeys: refuse }), sessionStorage: {}, location: { pathname: '/', search: '', replace: refuse } });
    ok(true);
  });
});
