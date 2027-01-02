#!/usr/bin/env node
/**
 * Takes the front page's pictures again, from the real apps: apps/home/img/.
 *
 *   make serve                        # in another terminal
 *   npm install --prefix /tmp/shots playwright @fontsource/roboto-condensed && npx --prefix /tmp/shots playwright install chromium
 *   PLAYWRIGHT=/tmp/shots/node_modules/playwright node scripts/home-shots.mjs [http://localhost:8081]
 *
 * Run it when the board, the builder, the sessions page or the watch's screen looks different. With
 * ONLY=watch it takes the watch's two alone, and needs no server. CHROMIUM is the
 * path of another Chromium to use, and FONTS of the folder with Roboto Condensed's files, for the watch.
 * Neither package is a dependency of the repo (it has none).
 *
 * Nothing in a picture is anybody's: the workouts are apps/home/examples.js, and the
 * sessions are made up below and handed to the page in place of the server's answer. The
 * clock is a pretend one, so the times come out the same every run. The pictures are cut so
 * that the product's name isn't in them.
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { example } from '../apps/home/examples.js';
import { watchScreen } from './home-watch.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const base = process.argv[2] ?? 'http://localhost:8081';
const OUT = new URL('../apps/home/img/', import.meta.url);
const PHONE = { width: 412, height: 860 };
const LAPTOP = { width: 1280, height: 760 };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: process.env.CHROMIUM ? ['--no-sandbox', '--headless=new'] : [] });

async function open(path, size, { scheme = 'dark', routes } = {}) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2, colorScheme: scheme, isMobile: size === PHONE, hasTouch: size === PHONE, timezoneId: 'America/New_York', locale: 'en-US' });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => { console.error(`${path.slice(0, 40)}: ${e.message}`); process.exitCode = 1; });
  await page.clock.install({ time: new Date('2026-12-29T12:15:00-05:00') });
  // A phone keeps its screen on for the board. A browser without a screen can't, and the board would say so.
  await page.addInitScript(() => Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => Object.assign(new EventTarget(), { release: async () => {}, released: false }) } }));
  await routes?.(page);
  await page.goto(base + path);
  await page.waitForLoadState('networkidle');
  await pass(page, 1);
  return page;
}
/** Let the page's own clock run on, and the page draw. */
async function pass(page, seconds) { await page.clock.runFor(seconds * 1000); await page.waitForTimeout(150); }

/** A PNG as a file for the page, `width` wide. The browser does the encoding. */
async function keep(png, name, width, type = 'webp') {
  const page = await browser.newPage();
  const url = await page.evaluate(async ({ data, width, type }) => {
    const image = Object.assign(new Image(), { src: `data:image/png;base64,${data}` });
    await image.decode();
    const w = Math.min(width, image.width);
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: Math.round(image.height * w / image.width) });
    const c = canvas.getContext('2d'); c.imageSmoothingQuality = 'high';
    c.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL(`image/${type}`, 0.86);
  }, { data: png.toString('base64'), width, type });
  await page.close();
  const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  writeFileSync(new URL(`${name}.${type === 'jpeg' ? 'jpg' : type}`, OUT), bytes);
  console.log(`${name}: ${Math.round(bytes.length / 1024)} KB`);
}

const board = (id) => `/apps/display/?try#${encodeURIComponent(example(id))}`;
const press = async (page, next, times) => { for (const t of times) { await pass(page, t); await page.click(next); } };

async function boards() {
  let page = await open(board('time'), PHONE);
  await page.click('#pad-start'); await pass(page, 11);
  await press(page, '#pad-next', [112, 41, 28, 24, 118, 44]); await pass(page, 19);
  await keep(await page.screenshot(), 'run', 824);

  page = await open(board('amrap'), PHONE);
  await page.click('#pad-start'); await pass(page, 11);
  await press(page, '#pad-next', [27, 29, 31, 28, 31, 33, 30]); await pass(page, 14);
  await keep(await page.screenshot(), 'amrap', 824);

  page = await open(board('race'), LAPTOP);
  await page.click('#start'); await pass(page, 11);
  await press(page, '#next', [268, 74, 281, 236]); await pass(page, 97);
  await keep(await page.screenshot(), 'board', 1800);
}

async function builder(scheme) {
  const text = `${example('time')}\n`;
  let page = await open('/apps/builder/', LAPTOP, { scheme });
  await page.fill('#text', text); await pass(page, 2);
  await page.click('[data-side=analysis]'); await pass(page, 1);
  await keep(await page.locator('#bodymap').screenshot(), `muscles-${scheme}`, 900);

  page = await open('/apps/builder/', PHONE, { scheme });
  await page.click('[data-view=text]'); await page.fill('#text', text); await pass(page, 2);
  await page.click('[data-view=outline]'); await pass(page, 1);
  await page.getByText('Wall Ball').first().click(); await pass(page, 1);
  await keep(await page.screenshot(), `builder-phone-${scheme}`, 824);
}

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const DONE = [
  ['2026-10-30', 115, [[118, 52, 49, 41], [131, 61, 58, 47], [136, 66, 63, 50], [132, 66, 65, 51]]],
  ['2026-11-17', 125, [[115, 49, 44, 40], [127, 56, 51, 44], [133, 61, 59, 49], [130, 63, 62, 50]]],
  ['2026-12-08', 135, [[113, 45, 38, 38], [123, 52, 46, 42], [128, 57, 52, 46], [126, 58, 55, 47]]],
  ['2026-12-29', 135, [[112, 41, 34, 36], [118, 47, 40, 38], [121, 50, 44, 41], [119, 52, 45, 40]]],
].map(([day, clean, rounds]) => {
  const steps = ['400m Run', '15 Wall Balls', '12 Toes-to-Bar', '9 Power Cleans'];
  const times = rounds.map((r, i) => `  round ${i + 1} of 4:\n${r.map((t, k) => `    - ${steps[k]} in ${clock(t)}\n`).join('')}`).join('');
  return {
    id: `made-up-${day}`, owner: 'made-up', sessionId: day, at: `${day} 17:15:00.000Z`, shared: '', deleted: '',
    source: `result:\ndate: ${day} 12:15\nscore: ${clock(rounds.flat().reduce((a, b) => a + b))}\n\nloads:\n  - Wall Ball @ 20lb\n  - Power Clean @ ${clean}lb\n\ntimes:\n${times}\nsnapshot:\n${example('time').replace(/^(?=.)/gm, '  ')}\n`,
  };
}).reverse();

async function sessions(scheme) {
  const me = { token: 'made-up', record: { id: 'made-up', handle: 'sam', name: 'Sam' } };
  const page = await open('/apps/sessions/', { width: 500, height: 900 }, { scheme, routes: async (p) => {
    await p.addInitScript((who) => localStorage.setItem('wdl.pb-auth', JSON.stringify(who)), me);
    await p.route('**/api/collections/users/**', (r) => r.fulfill({ json: me }));
    await p.route('**/api/collections/sessions/records*', (r) => r.fulfill({ json: { page: 1, perPage: 200, totalPages: 1, totalItems: DONE.length, items: DONE } }));
  } });
  await page.click('#cards a'); await pass(page, 1);
  await keep(await page.locator('#over-time').screenshot(), `sessions-${scheme}`, 900);
}

/** The watch's screen, by the app's own drawing code. The watch around it is apps/home/img/watch.svg. */
async function watches() {
  const fonts = process.env.FONTS ?? join(process.env.PLAYWRIGHT ?? 'node_modules/playwright', '../@fontsource/roboto-condensed/files');
  const page = await browser.newPage();
  const time = { source: example('time'), presses: [112, 41, 28, 24, 118], wait: 19, heart: 158 };
  const amrap = { source: example('amrap'), presses: [27, 29, 31, 28, 31, 33, 30], wait: 14, heart: 167 };
  await keep(await watchScreen(page, { ...time, fonts }), 'watch-time', 780);
  await keep(await watchScreen(page, { ...amrap, fonts }), 'watch-amrap', 780);
  await page.close();
}

/** What a chat or a feed shows for a link to the site: the first screen, without the header and the logo. */
async function card() {
  const page = await open('/apps/home/', { width: 1200, height: 800 });
  await page.evaluate(() => { document.querySelector('header').remove(); document.querySelector('.say .logo').remove(); document.querySelector('.btns').remove(); document.querySelector('#top .small').remove(); });
  await keep(await page.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 630 } }), 'card', 1200, 'jpeg');
}

await watches();
if (process.env.ONLY !== 'watch') {
  await Promise.all([boards(), builder('light'), builder('dark'), sessions('light'), sessions('dark')]);
  await card(); // after `run`, which is on it
}
await browser.close();
