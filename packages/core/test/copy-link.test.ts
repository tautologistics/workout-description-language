/**
 * The button that copies a page's link (`apps/shared/copy-link.js`), over the few parts of a
 * page it uses.
 */
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore plain .js with no types
import { copyLink } from '../../../apps/shared/copy-link.js';

class Node extends EventTarget {
  kids: Node[] = [];
  own = '';
  innerHTML = '';
  hidden = false;
  className = '';
  title = '';
  type = '';
  href = '';
  attributes: Record<string, string> = {};
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  append(...kids: Node[]) { this.kids.push(...kids); }
  replaceWith() {}
  replaceChildren(...kids: (Node | string)[]) {
    this.own = '';
    this.kids = kids.map((k) => (typeof k === 'string' ? Object.assign(new Node(), { own: k }) : k));
  }
  contains(other: unknown): boolean { return other === this || this.kids.some((k) => k.contains(other)); }
  get textContent(): string { return this.own + this.kids.map((k) => k.textContent).join(''); }
  set textContent(text: string) { this.replaceChildren(); this.own = text; }
}

/** The button on a page at `/apps/people/`, with a clipboard that answers when it is told to. */
async function page(run: (p: any) => Promise<void>) {
  const heard = new EventTarget();
  const asked: { text: string; answer: (ok: boolean) => Promise<void> }[] = [];
  const writeText = (text: string) => new Promise<void>((yes, no) => {
    asked.push({ text, answer: async (is) => { if (is) yes(); else no(new Error('refused')); await new Promise((r) => setImmediate(r)); } });
  });
  const wanted: Record<string, unknown> = {
    document: { createElement: () => new Node() },
    location: { href: 'https://wex.example/apps/people/?u=sam&s=1' },
    navigator: { clipboard: { writeText } },
    addEventListener: heard.addEventListener.bind(heard),
    removeEventListener: heard.removeEventListener.bind(heard),
  };
  const was = Object.keys(wanted).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  for (const [k, value] of Object.entries(wanted)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  try {
    const title = new Node();
    const link = copyLink(title);
    const [, button, said] = link.box.kids;
    await run({ link, title, button, said, asked, heard, press: () => button.dispatchEvent(new Event('click')) });
    link.to('');   // stops its timer
  } finally {
    for (const [k, d] of was) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as any)[k]; }
  }
}

await page(async ({ link, title, button, said, asked, press }) => {
  describe('the copy link button — beside a title', () => {
    it('stands after it, with a name, and hidden until there is something to copy', () => {
      ok(link.box.kids[0] === title);
      eq(button.attributes['aria-label'], 'Copy link');
      ok(button.hidden);
    });
    link.to('../people/?u=sam');
    it('shows once there is', () => ok(!button.hidden));
  });
  const squares = button.innerHTML;
  press();
  const before = said.textContent;
  await asked[0].answer(true);
  describe('the copy link button — a press', () => {
    it('copies the whole address of what it was given', () => eq(asked[0].text, 'https://wex.example/apps/people/?u=sam'));
    it('says so only once it is copied', () => { eq(before, ''); eq(said.textContent, 'Link copied'); ok(button.innerHTML !== squares); });
  });
  link.to('../people/?u=sam');
  const same = said.textContent;
  link.to('../people/?u=robin');
  const other = said.textContent;
  press();
  link.to('');
  await asked[1].answer(true);
  describe('the copy link button — what it said', () => {
    it('stays while the page is drawn again as it was', () => eq(same, 'Link copied'));
    it('goes with what it was about', () => { eq(other, ''); eq(button.innerHTML, squares); });
    it('is not said of a page that was left meanwhile', () => { eq(said.textContent, ''); ok(button.hidden); });
  });
});

await page(async ({ link, said, asked, heard, press }) => {
  let at = '#fran';
  link.to(() => at);
  at = '#fran&division=women';
  press();
  await asked[0].answer(false);
  const shown = said.textContent;
  const { href } = said.kids[1];
  heard.dispatchEvent(new Event('pointerdown'));
  const after = said.textContent;
  describe('the copy link button — where the browser refuses', () => {
    const url = 'https://wex.example/apps/people/?u=sam&s=1#fran&division=women';
    it('asks for a changing address when it is pressed', () => eq(asked[0].text, url));
    it('shows the link to copy by hand', () => { ok(shown.endsWith(url)); eq(href, url); });
    it('puts it away with a press elsewhere', () => eq(after, ''));
  });
});
