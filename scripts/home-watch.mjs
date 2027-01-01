/**
 * The watch's screen as a picture, for `scripts/home-shots.mjs` and `scripts/store-pictures.mjs`. Drawn by the app's own code:
 * `BoardView.mc` and `Walk.mc` from watch/garmin/source/, read as JavaScript and run in a page
 * with a canvas for the glass. When the watch's screen changes, so does the picture.
 *
 * What is ours and not the watch's: the letters. Garmin's fonts aren't free to use here, so it is
 * Roboto Condensed, in sizes close to a fēnix 7's, and finer than its 260 dots. A name may break
 * or shrink a little sooner or later there.
 *
 * It stops at anything in those two files that it can't read.
 */
import { readFileSync } from 'node:fs';
import { script } from '../packages/core/test/monkeyc.ts';
import '../packages/core/node.ts';
import { parse } from '../packages/core/src/parse.ts';
import { compile } from '../packages/core/src/timeline.ts';
import { run } from '../packages/core/src/run.ts';
import { planOf } from '../apps/display/watch.js';

const read = (name, how) => script(new URL(`../watch/garmin/source/${name}.mc`, import.meta.url), how);

const APP = `${read('Walk')}
${read('BoardView', { divides: true })
  .replace(/^\s*View\.initialize\(\);/m, '        super();')
  .replace(/\.length\(\)/g, '.length')
  // The only divisions of whole numbers where the rest matters: the clocks, in up().
  .replace(/\b(ms|s|m) \/ (1000|60)\b/g, 'Math.trunc($1 / $2)')}`;

/** In the page: the app on a made-up watch, a workout pressed through, and the glass as a PNG. */
async function draw({ app, plan, title, presses, wait, heart, fonts, scale, screen, size }) {
  for (const [weight, data] of Object.entries(fonts)) {
    const font = new FontFace('Watch', `url(data:font/woff2;base64,${data})`, { weight });
    document.fonts.add(await font.load());
  }
  const define = (on, methods) => { for (const [name, value] of Object.entries(methods)) Object.defineProperty(on.prototype, name, { value, configurable: true }); };
  define(Number, { toNumber() { return Math.trunc(this); }, toFloat() { return +this; }, format(f) { return String(Math.trunc(this)).padStart(+/^%0(\d)d$/.exec(f)[1], '0'); } });
  define(String, { equals(other) { return String(this) === other; }, toLower() { return this.toLowerCase(); } });

  const SIZE = size;
  const glass = Object.assign(document.createElement('canvas'), { width: SIZE * scale, height: SIZE * scale });
  const c = glass.getContext('2d');
  c.scale(scale, scale);
  c.textAlign = 'center';
  c.lineCap = 'round';
  const type = (font) => { c.font = font; const m = c.measureText('0'); return { up: m.fontBoundingBoxAscent, tall: m.fontBoundingBoxAscent + m.fontBoundingBoxDescent }; };
  const wide = (text, font) => { c.font = font; return Math.round(c.measureText(text).width); };

  // How tall Garmin's reference says its letters are, on the 42, 47 and 51 mm fēnix 7.
  const [tiny, small, medium, large, number] = { 240: [26, 29, 34, 37, 55], 260: [28, 31, 37, 40, 59], 280: [30, 34, 39, 43, 64] }[SIZE];
  const Graphics = {
    COLOR_WHITE: '#fff', COLOR_BLACK: '#000', COLOR_LT_GRAY: '#aaa', COLOR_DK_GRAY: '#555', COLOR_YELLOW: '#fa0', COLOR_GREEN: '#0f0', COLOR_BLUE: '#0af', COLOR_RED: '#f00', COLOR_TRANSPARENT: null,
    FONT_XTINY: '400 19px Watch', FONT_TINY: `400 ${tiny}px Watch`, FONT_SMALL: `400 ${small}px Watch`, FONT_MEDIUM: `400 ${medium}px Watch`, FONT_LARGE: `400 ${large}px Watch`, FONT_NUMBER_MILD: `700 ${number}px Watch`,
    TEXT_JUSTIFY_CENTER: 1, TEXT_JUSTIFY_VCENTER: 4,
    getFontAscent: (font) => type(font).up,
    /** The text on as many lines as it takes, or nothing where it doesn't fit. */
    fitTextToArea(text, font, room, high) {
      const lines = [];
      for (const word of text.split(' ')) {
        const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
        if (lines.length && wide(longer, font) <= room) lines[lines.length - 1] = longer; else lines.push(word);
      }
      const fits = lines.every((l) => wide(l, font) <= room) && lines.length * type(font).tall <= high;
      return fits ? lines.join('\n') : undefined;
    },
  };
  let color;
  const dc = {
    getWidth: () => SIZE, getHeight: () => SIZE,
    setColor(ink) { color = ink; },
    clear() { c.fillStyle = '#000'; c.fillRect(0, 0, SIZE, SIZE); },
    getTextWidthInPixels: wide,
    getFontHeight: (font) => type(font).tall,
    drawText(x, y, font, text) {
      const { up, tall } = type(font);
      const lines = String(text).split('\n');
      c.fillStyle = color;
      lines.forEach((l, i) => c.fillText(l, x, y - lines.length * tall / 2 + i * tall + up));
    },
    fillRectangle(x, y, w, h) { c.fillStyle = color; c.fillRect(x, y, w, h); },
    // Half a dot more: a circle of whole dots takes in the ones it passes through.
    fillCircle(x, y, r) { c.fillStyle = color; c.beginPath(); c.arc(x, y, r + 0.5, 0, 7); c.fill(); },
    fillPolygon(points) { c.fillStyle = color; c.beginPath(); for (const p of points) c.lineTo(...p); c.fill(); },
    setPenWidth(n) { c.lineWidth = n; },
    drawLine(x, y, x2, y2) { c.strokeStyle = color; c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke(); },
  };

  let now = 0;
  const [PICK, LEAD, WORK, DONE, PAIR, GETTING] = [0, 1, 2, 3, 5, 6];
  const [IS_SENT, IS_RUN, IS_CONNECT, IS_LOOK] = [0, 2, 3, 4];
  const given = {
    Graphics, PICK, LEAD, WORK, DONE, PAIR, GETTING, IS_SENT, IS_RUN, IS_CONNECT, IS_LOOK, sentPlan: () => plan,
    WatchUi: { View: class {} }, System: { getTimer: () => now }, Activity: { getActivityInfo: () => ({ currentHeartRate: heart }) },
  };
  const { Walk, BoardView } = new Function(...Object.keys(given), `'use strict';\n${app}\nreturn { Walk, BoardView };`)(...Object.values(given));
  const walk = new Walk(plan);
  walk.begin(now, true);
  const pass = (seconds) => { now += seconds * 1000; let n = 0; while (walk.tick(now)) if (n++ > 5000) throw new Error('it never settles'); };
  for (const seconds of presses) { pass(seconds); walk.press(now); }
  pass(wait);
  if (walk.ended !== (screen === 'done')) throw new Error(`${title} is ${walk.ended ? '' : 'not '}over by then`);
  // Each screen reads its own part of these. On the list the workout is one that was sent.
  const page = { list: PICK, work: WORK, done: DONE }[screen];
  new BoardView({ page, clocks: false, title, walk, leadAt: 0, pick: 0, picked: () => [IS_SENT, title, 'made-up', false], choices: () => 5 }).onUpdate(dc);
  return glass.toDataURL('image/png').split(',')[1];
}

/**
 * `source` on the watch, `wait` seconds after the last of `presses`, which are the seconds that each
 * movement took. `fonts` is the folder with Roboto Condensed's files, as npm's
 * @fontsource/roboto-condensed has them. `screen` is 'work', 'list' with the workout as one that was
 * sent, or 'done'. `size` is the dots across the glass.
 */
export async function watchScreen(page, { source, presses, wait, heart, fonts, scale = 3, screen = 'work', size = 260 }) {
  const title = /^# (.*)$/m.exec(source)[1];
  // As text and back, the way it gets to the watch.
  const plan = JSON.parse(JSON.stringify(planOf({ text: source, title, laid: run(compile(parse(source).workout)) })));
  const font = (weight) => readFileSync(`${fonts}/roboto-condensed-latin-${weight}-normal.woff2`, 'base64');
  return Buffer.from(await page.evaluate(draw, { app: APP, plan, title, presses, wait, heart, scale, screen, size, fonts: { 400: font(400), 700: font(700) } }), 'base64');
}
