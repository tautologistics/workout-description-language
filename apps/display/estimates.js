/**
 * For a press that was forgotten: what each movement's times did over the session, and how
 * the time that several of them share most likely falls between them.
 *
 * It is only ever there once the clock has stopped, and it writes nothing by itself. What
 * it offers comes from `estimate.ts` in the core, can be changed a second at a time, and
 * goes into the record when the person takes it. The time that was measured stays beside it.
 */
import { adjust, splitsOf, trendOf } from '../../build/web/core/estimate.js';
import { amount, cap, clock, nameOf, roundName } from '../shared/times-view.js';
import { cannot, restsOn, whereOf } from './estimate-words.js';
import { holdButton } from './hold.js';

const node = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

/**
 * A movement each time it came round: a bar as high as a rep took, and the time over it.
 * `guess(i)` is the estimate for a place in `data.movements`, and `here` the one this is about.
 */
function trend(data, here, guess) {
  const all = trendOf(data, here);
  const varies = new Set(all.map((t) => t.text)).size > 1;
  const secondsOf = (t) => t.seconds ?? guess(t.at);
  const pace = (t) => (secondsOf(t) && t.finished && !t.skipped ? secondsOf(t) / t.size : 0);
  const most = Math.max(...all.map(pace));
  const box = node('div', { className: 'trend' });
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `${nameOf(data.movements[here])}: ${all.map((t) => {
    const where = t.rounds.map(roundName).join(', ');
    const time = t.seconds !== null ? clock(t.seconds) + (t.finished ? '' : ', unfinished') : guess(t.at) ? `about ${clock(guess(t.at))}` : t.skipped ? 'skipped' : 'not timed alone';
    return `${where}${where ? ' ' : ''}${time}`;
  }).join('; ')}`);
  for (const [i, t] of all.entries()) {
    const is = t.seconds !== null ? '' : guess(t.at) ? ' guessed' : ' unknown';
    const bar = node('i', { className: `bar${is}` });
    bar.style.height = `${most ? (2.75 * pace(t)) / most : 0}rem`;
    const of = amount(t);
    box.append(node('span', { className: `time-of${t.at === here ? ' here' : ''}` },
      node('b', { textContent: secondsOf(t) ? `${t.seconds === null ? '~' : ''}${clock(secondsOf(t))}${t.finished ? '' : '…'}` : t.skipped ? '–' : '?' }), bar,
      node('small', { textContent: t.rounds.map((r) => r.round).join('.') || String(i + 1) }),
      ...(varies ? [node('small', { textContent: /^\d+$/.test(of) ? `×${of}` : of })] : [])));
  }
  return box;
}

/**
 *   button, box   where it is opened, and what it opens
 *   take(parts)   the estimates the person took, by shared time, or none to take them out. The
 *                 record they go in is the caller's, which has what was typed since
 */
export function estimates({ button, box, take }) {
  let over = false;   // the clock has stopped
  let data;
  let splits = [];
  let mine;   // what is on the screen, by group: `{ parts, held, out }`, while it is open
  let first;  // and as it was opened, to tell whether anything was changed
  let times = '';

  const now = () => new Map(splits.filter((s) => s.parts).map((s) => [s.group, s]));
  const had = (s) => {
    const is = s.items.map((i) => data.movements[i].estimatedSeconds);
    return is.every((n) => n >= 1) && is.reduce((a, b) => a + b, 0) === s.seconds ? is : undefined;
  };
  const any = () => data.movements.some((m) => m.estimatedSeconds !== null);
  const fresh = (s, parts) => ({ parts, held: new Set(), out: false });
  const state = () => JSON.stringify([...mine].map(([g, m]) => [g, m.parts, m.out]));
  const guess = (at) => {
    const s = splits.find((x) => x.items.includes(at));
    const is = s && mine.get(s.group);
    return is && !is.out ? is.parts[s.items.indexOf(at)] : undefined;
  };

  function close(focus = false) {
    mine = undefined;
    box.hidden = true;
    box.replaceChildren();
    button.hidden = !over || (!now().size && !any());
    if (focus && !button.hidden) button.focus({ preventScroll: true });
  }

  function open() {
    // One that is there already is where it goes on from.
    mine = new Map([...now().values()].map((s) => [s.group, fresh(s, had(s) ?? s.parts)]));
    first = state();
    box.hidden = false;
    button.hidden = true;
    draw();
    box.scrollIntoView({ block: 'nearest' });
    box.querySelector('h4').focus({ preventScroll: true });
  }

  /** One shared time: its movements with the trend of each, and what the split rests on. */
  function splitBox(s, several, wasOpen) {
    const is = mine.get(s.group);
    const head = node('span', { className: 'split-of' }, ...(whereOf(s, data) ? [node('b', { textContent: whereOf(s, data) }), ' '] : []), `${clock(s.seconds)} together`);
    const parts = node('div');
    const rows = s.items.map((at, k) => {
      const m = data.movements[at];
      const out = node('output', { textContent: clock(is.parts[k]) });
      const step = (by) => holdButton({ text: by < 0 ? '−' : '+', label: `${m.text}, a second ${by < 0 ? 'less' : 'more'}`, className: 'nudge', act() {
        is.held.add(k);
        is.parts = adjust(is.parts, k, is.parts[k] + by, is.held);
        again();
      } });
      const line = node('div', { className: 'split-part' }, node('span', { className: 'split-name', textContent: cap(m.text) }),
        node('span', { className: 'split-step' }, step(-1), node('span', { className: 'split-time' }, node('small', { textContent: 'about' }), out), step(1)));
      const row = node('div', { className: 'split-row' }, line);
      parts.append(row);
      return { out, row, k, at };
    });
    const again = () => {
      for (const { out, row, k, at } of rows) {
        out.textContent = clock(is.parts[k]);
        row.querySelector('.trend')?.remove();
        row.append(trend(data, at, guess));
        const it = row.querySelector('.here');
        if (it) it.parentElement.scrollLeft = it.offsetLeft - it.parentElement.clientWidth / 2;
      }
      acts();
    };
    parts.append(node('p', { className: 'hint', textContent: restsOn(s, data).join(' ') }));
    if (several) {
      const leave = node('button', { type: 'button', className: 'quiet', onclick() { is.out = !is.out; draw(); } });
      leave.textContent = is.out ? 'Estimate this one too' : 'Leave this one out';
      parts.append(leave);
    }
    const whole = several ? node('details', { open: wasOpen }, node('summary', {}, head), parts) : node('section', {}, node('p', {}, head), parts);
    whole.classList.add('split');
    whole.classList.toggle('out', is.out);
    whole.dataset.group = s.group;
    return { whole, again };
  }

  let acts = () => {};
  function draw() {
    const list = [...now().values()];
    const were = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.group));
    if (!were.size && list.length) were.add(String(list[0].group));
    const title = node('h4', { textContent: 'Estimate the missing times', tabIndex: -1 });
    const how = node('p', { className: 'hint', textContent: 'A guess, and nothing is changed until you use it. Solid bars are times that were measured, '
      + 'dashed ones are estimates. Taller is a slower pace.' });
    const boxes = list.map((s) => splitBox(s, list.length > 1, were.has(String(s.group))));
    const cant = cannot(splits, data).map((textContent) => node('p', { className: 'hint', textContent }));
    const use = node('button', { type: 'button', className: 'primary', onclick() {
      const taken = new Map([...mine].filter(([, m]) => !m.out).map(([g, m]) => [g, m.parts]));
      mine = undefined;
      take(taken);
      button.focus({ preventScroll: true });
    } });
    const back = node('button', { type: 'button', textContent: 'Back to the suggestion', onclick() {
      for (const s of list) mine.set(s.group, fresh(s, s.parts));
      draw();
    } });
    const remove = node('button', { type: 'button', textContent: 'Remove the estimates', hidden: !any(), onclick() {
      mine = undefined;
      take(new Map());
      button.focus({ preventScroll: true });
    } });
    const leave = node('button', { type: 'button', textContent: 'Cancel', onclick: () => close(true) });
    acts = () => {
      const on = [...mine.values()].filter((m) => !m.out).length;
      use.textContent = on > 1 ? `Use these ${on} estimates` : 'Use this estimate';
      use.disabled = !on || (any() && state() === first);
      back.hidden = list.every((s) => String(mine.get(s.group).parts) === String(s.parts));
    };
    box.replaceChildren(title, how, ...boxes.map((b) => b.whole), ...cant, node('div', { className: 'split-acts' }, use, leave, back, remove));
    for (const b of boxes) b.again();
    acts();
  }

  button.onclick = open;
  return {
    /** The record moved on, or only its notes did: what is being worked on stays unless the times are others. */
    update(next, nextData, live) {
      const was = JSON.stringify([live, next.times]);
      [over, data] = [!live, nextData];
      if (was === times) return;
      times = was;
      splits = live ? [] : splitsOf(data);
      close();
      button.textContent = any() ? 'Change the estimates' : 'Estimate the missing times';
    },
    /** What to say where nothing can be estimated, so nobody looks for a button. */
    get none() { return splits.length && button.hidden && !mine ? cannot(splits, data) : []; },
  };
}
