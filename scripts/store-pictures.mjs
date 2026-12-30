#!/usr/bin/env node
/**
 * Makes the pictures for Garmin's store: watch/garmin/store/.
 *
 *   npm install --prefix /tmp/shots playwright @fontsource/roboto-condensed && npx --prefix /tmp/shots playwright install chromium
 *   PLAYWRIGHT=/tmp/shots/node_modules/playwright node scripts/store-pictures.mjs
 *
 * Run it when the watch's screen or the name changes. The screens come from the app's own drawing code
 * (scripts/home-watch.mjs), and the watch around them is the front page's, a case of our own. CHROMIUM and
 * FONTS are as in scripts/home-shots.mjs. `SIZES=/some/folder` draws every screen for the small, the middle
 * and the large fēnix 7 into that folder instead, to look at.
 *
 * Garmin takes an icon of 500 by 500 without words, black or see-through ground, up to 300 KB; one wide picture of
 * 1440 by 720; and screens of up to 150 KB each.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { example } from '../apps/home/examples.js';
import { watchScreen } from './home-watch.mjs';
import { appName } from './watch-build.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const fonts = process.env.FONTS ?? join(process.env.PLAYWRIGHT ?? 'node_modules/playwright', '../@fontsource/roboto-condensed/files');
const OUT = new URL('../watch/garmin/store/', import.meta.url);
const name = appName();

const EMOM = `# Every Minute

EMOM 12min:
  - 10 Kettlebell Swings @ 53lb
  - 8 Box Jumps @ 24in`;

const SCREENS = [
  { file: 'screen-1', says: 'One press for each movement', source: example('time'), presses: [112, 41, 28, 24, 118], wait: 19, heart: 158 },
  { file: 'screen-2', says: 'The time left in an AMRAP', source: example('amrap'), presses: [27, 29, 31, 28, 31, 33, 30], wait: 14, heart: 167 },
  { file: 'screen-3', says: 'The time left in an EMOM', source: EMOM, presses: [22, 24, 36, 22, 40], wait: 11, heart: 149 },
  { file: 'screen-4', says: 'Send workouts to it from the web', source: example('time'), presses: [], wait: 0, screen: 'list' },
  { file: 'screen-5', says: 'Done, and saved with every split', source: example('time'), presses: [112, 41, 28, 24, 118, 47, 34, 29, 121, 50, 38, 31, 119, 52, 39, 33], wait: 1, screen: 'done' },
];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: process.env.CHROMIUM ? ['--no-sandbox', '--headless=new'] : [] });
const page = await browser.newPage();

if (process.env.SIZES) {
  mkdirSync(process.env.SIZES, { recursive: true });
  for (const size of [240, 260, 280]) for (const s of SCREENS) writeFileSync(join(process.env.SIZES, `${size}-${s.file}.png`), await watchScreen(page, { ...s, fonts, size, scale: 2 }));
  await browser.close();
  process.exit();
}

const data = (bytes, type) => `data:${type};base64,${bytes.toString('base64')}`;
const font = (weight) => data(readFileSync(`${fonts}/roboto-condensed-latin-${weight}-normal.woff2`), 'font/woff2');
const watch = data(readFileSync(new URL('../apps/home/img/watch.svg', import.meta.url)), 'image/svg+xml');
const STYLE = `<style>
  ${[400, 700].map((w) => `@font-face { font-family: Name; font-weight: ${w}; src: url(${font(w)}) }`).join('')}
  * { margin: 0; box-sizing: border-box } body { background: #14161a; color: #f2f3f5; font-family: Name; overflow: hidden }
  .watch { position: relative; aspect-ratio: 400 / 470 } .watch img { position: absolute; width: 100% }
  /* The screen is the circle of 130 in the middle of the 400 by 470. */
  .watch .glass { width: 65%; left: 17.5%; top: 22.34%; border-radius: 50% }
</style>`;
const worn = (glass) => `<div class="watch"><img src="${watch}"><img class="glass" src="${data(glass, 'image/png')}"></div>`;

async function keep(file, width, height, html, most) {
  await page.setViewportSize({ width, height });
  await page.setContent(STYLE + html);
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
  const png = await page.screenshot({ type: 'png' });
  if (png.length > most * 1000) throw new Error(`${file} is ${Math.round(png.length / 1000)} KB, and Garmin takes ${most}`);
  writeFileSync(new URL(`${file}.png`, OUT), png);
  console.log(`${file}: ${Math.round(png.length / 1000)} KB`);
}

const glasses = [];
for (const s of SCREENS) glasses.push(await watchScreen(page, { ...s, fonts }));

// The sign that the app has on the watch, where bars are movements and the arrow says which is now.
await keep('icon', 500, 500, `<svg viewBox="0 0 500 500" width="500" height="500" style="display:block"><rect width="500" height="500" fill="#ffd23f"/>
  <g fill="#14161a"><rect x="205" y="110" width="150" height="56" rx="28" opacity=".45"/><rect x="205" y="222" width="215" height="56" rx="28"/><rect x="205" y="334" width="150" height="56" rx="28" opacity=".45"/><path d="M80 178v144l92-72z"/></g></svg>`, 300);
await keep('wide', 1440, 720, `<style>.watch { width: 640px; position: absolute; right: 90px; top: -16px } h1 { font-size: 150px; line-height: 1 } p { font-size: 62px; line-height: 1.15; margin-top: 24px } .say { position: absolute; left: 100px; top: 190px; width: 640px } b { color: #ffd23f; font-weight: 700 }</style>
  <div class="say"><h1>${name}</h1><p>Your workout on your wrist, <b>one movement<br>at a time</b></p></div>${worn(glasses[0])}`, 2000);
for (const [i, s] of SCREENS.entries()) {
  await keep(s.file, 600, 600, `<style>.watch { width: 440px; margin: 72px auto 0 } p { position: absolute; top: 0; width: 100%; padding: 22px 0; text-align: center; font-size: 38px; font-weight: 700; background: #14161a; z-index: 1 }</style>
    <p>${s.says}</p>${worn(glasses[i])}`, 150);
}
await browser.close();
