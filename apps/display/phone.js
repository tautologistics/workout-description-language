/**
 * The board on a phone.
 *
 * Nothing here knows how a workout runs. `board.js` holds the clock and the cursor
 * and says where they are; this puts that on a small screen, and its buttons call
 * what the big board's buttons call. What to say is worked out in `glance.js`, how
 * it looks is `phone.css`, and the query on that stylesheet's link is the one
 * place that says what a phone is.
 *
 * The board shows the workout as written and marks a line in it. A phone does that
 * too, behind **Workout**, and by default shows the marked line alone at the size
 * of the screen, because a phone at arm's length has no room for both.
 */
import { bars, byItself, coming, largest, parts, roundOf, row, said, together } from './glance.js';
import { fmt } from './stats.js';
import { fingers, RESTING, tapped } from './press.js';

const LOOK = 'wdl.look';
/** The small numbers from left to right, as `phone.css` has them. */
const ORDER = ['round', 'inner', 'step', 'lap', 'move', 'total'];
const el = (id) => document.getElementById(id);
const put = (id, text, part) => { const e = part ? el(id).querySelector(part) : el(id); if (e.textContent !== text) e.textContent = text; };

export const query = matchMedia(el('phone-css').media);

/**
 *   view()   where the board stands; the fields are the ones `draw` reads
 *   act      what the buttons do: `toggle`, `next`, `back`, `leave`, `order`, `reset`,
 *            `result`, `weights` and what that is called, `weightsName`, `edit`, `division(name)`, `hideProblems`
 */
export function phone({ view, act }) {
  const body = document.body;
  const box = el('glance');
  let look = 'glance';
  try { look = localStorage.getItem(LOOK) || look; } catch { /* refused */ }
  let v;             // the view as last drawn
  let drawn = '';    // what the glance last held, so that a tick only moves the count
  let leading = false; // the board counts down to the start
  let moves = false; // the round has more than one movement, so each has a time worth showing
  let line;          // the line of the workout last brought into sight
  let waiting = false; // the step on now is ended by a press, and by nothing else
  let turned = -Infinity; // when the screen last became another one, in ms

  // --- drawing ---------------------------------------------------------------

  /** Every division as a button, where there are any to choose from. */
  function choice(id) {
    const group = el(id);
    group.hidden = !v.divisions.length;
    group.replaceChildren(...(v.divisions.length ? ['', ...v.divisions] : []).map((name) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = name || 'as written';
      b.setAttribute('aria-pressed', String(name === v.division));
      b.onclick = () => act.division(name);
      return b;
    }));
  }

  /** The cursor moved, or the session changed state. */
  function draw() {
    if (!query.matches) return;
    const was = v?.phase;
    v = view();
    if (was && v.phase !== was) turned = performance.now();
    leading = v.phase === 'lead';
    if (v.phase !== was && v.phase !== 'work' && !leading) leaveFull();
    // The countdown is laid out as the work is, so that nothing moves when it is out.
    body.dataset.phase = leading ? 'work' : v.phase;
    body.dataset.look = look;
    body.classList.toggle('paused', v.phase === 'work' && !v.running);
    body.classList.toggle('capped', v.capped);
    if (v.phase !== 'work' && !leading) { line = undefined; waiting = false; }

    if (v.phase === 'ready') {
      choice('pad-division');
      choice('weights-division');
      const { all, set, name } = v.weights;
      el('pad-weights').hidden = !all;
      put('pad-weights', name, 'span');
      el('pad-watch').hidden = !v.canSend;
      put('pad-weights-n', set ? `${set} of ${all} set` : `${all} to set, now or after`);
      body.classList.remove('resting');
      return;
    }
    if (v.phase === 'empty') return;

    const work = v.phase === 'work' || leading;
    el('pad-back').disabled = !v.canBack;
    el('pad-pause').disabled = leading || v.phase === 'done';
    el('pad-more').disabled = leading;
    el('pad-call-off').hidden = !leading;
    // There for the whole of a workout or not at all, so that the buttons beside it stay put.
    el('pad-order').hidden = !v.order.any;
    el('pad-order').disabled = leading || !v.order.here;
    el('pad-order').setAttribute('aria-pressed', String(v.order.on));
    el('pad-pause').setAttribute('aria-pressed', String(v.phase === 'work' && !v.running));
    el('pad-look').setAttribute('aria-pressed', String(look === 'list'));
    // A part with no clock is ended by the person and by nobody else, so there the
    // way to do it is in sight. Where a clock will end it, it is under More.
    el('pad-leave').hidden = !(work && v.running && v.cycle && v.cycle.window === undefined);

    const { round, step } = work ? bars(v) : {};
    drawRow(el('bars-round'), round);
    drawRow(el('bars-step'), step);
    moves = !!step;

    const next = work ? coming(v) : undefined;
    el('then').hidden = !work;
    put('then-when', next?.opens ? `Next, ${next.opens}` : 'Next');
    put('then-what', next ? said(next.cue, next.round) : 'Nothing, this is the last one');
    drawn = '';

    const row = document.querySelector('.row.now');
    if (work && look === 'list' && row && row.dataset.line !== line) row.scrollIntoView({ block: 'center', behavior: line ? 'smooth' : 'auto' });
    line = look === 'list' ? row?.dataset.line : undefined;
  }

  /** A row of bars. Too many of them are one that fills, and an AMRAP's is one that empties. */
  function drawRow(box, at) {
    const list = at && at !== 'left' ? row(at) ?? ['fill'] : at ? ['left'] : [];
    box.hidden = !list.length;
    box.replaceChildren(...list.map((is) => {
      const i = document.createElement('i');
      i.className = is;
      if (is === 'fill') { i.style.setProperty('--at', at.at / at.of); i.style.setProperty('--one', 1 / at.of); }
      return i;
    }));
  }

  /**
   * The clock moved. `list` is what `slots` says, and the bar above already shows it.
   * `step` is the seconds on this step, and `left` the share of an AMRAP's clock to come.
   */
  function tick(list, { step, left }) {
    if (!query.matches || !v || !['lead', 'work', 'done'].includes(v.phase)) return;
    const { cue } = v;
    const work = v.phase === 'work' || leading;
    const slot = (id) => list.find((s) => s.id === id);
    const timed = cue?.seconds !== undefined && work;
    const early = work && slot('lap')?.early;
    body.classList.toggle('resting', leading || (work && !!(cue.kind === 'rest' || early)));

    // One number is large and the others stand in a row under the bars. What is large there
    // is not also small, and where the workout's own clock gave up its place it is in the row.
    const big = largest(v, early);
    body.dataset.big = big;
    const move = work && moves && !early && !slot('step');
    el('stat-move').hidden = !move;
    if (move) put('stat-move', fmt(step), '.n');
    if (leading) put('stat-step', 'Starts in', '.name');
    else if (v.holding) put('stat-step', 'Ready when you are', '.name');
    else if (early) put('stat-lap', `${v.rounds.findLast((l) => l.every).word} ${roundOf(v.rounds)} starts in`, '.name');
    // What is left of a cap is a deadline, so it stays, over whichever clock is large.
    const total = slot('total');
    if (big !== 'total') put(`stat-${big}`, total.label === 'Total time' ? total.note ?? '' : '', '.note');
    // `Round time left` is wider than its number, and four in a row have no room for that.
    const short = (s) => ({ ...s, label: s.label.replace(' time left', ' left') });
    const small = [...list.filter((s) => s.id !== big).map(short), ...(move ? [{ id: 'move', label: 'Movement', value: fmt(step), room: '00:00' }] : [])]
      .sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
    if (big !== 'lap' && slot('lap')) put('stat-lap', short(slot('lap')).label, '.name');
    body.dataset.last = small.length > 1 ? small[small.length - 1].id : '';
    // Over what `drawStats` put there, which counts a row without the step in it.
    for (const id of ['bar', 'stats']) el(id).style.setProperty('--ems', ems(small).toFixed(2));
    el('bar').style.setProperty('--big-ems', ems([{ value: slot(big).value, label: '', room: '' }]).toFixed(2));
    const strip = el('bars-round').querySelector('.left');
    if (strip) {
      strip.hidden = left === undefined;
      const share = ((left ?? 0) * 100).toFixed(1);
      if (strip.dataset.share !== share) { strip.dataset.share = share; strip.style.setProperty('--left', `${share}%`); }
    }

    const p = cue && work ? parts(cue, roundOf(v.rounds)) : undefined;
    const last = p && !coming(v);
    // Its own time is running down above, in the largest type there is.
    const count = p && !timed ? p.amount : '';
    const [name, load] = !p ? [v.timeUp ? 'Time' : 'Done', v.timeUp ? 'cap reached' : '']
      : [timed && (leading || early) ? together(p) : p.name, p.load];
    const now = JSON.stringify([name, load, count, p?.unit, look]);
    if (now !== drawn) {
      drawn = now;
      put('glance-name', name.replaceAll('-', '-\u2060')); // `Push-Ups` stays on one line
      put('glance-load', load);
      el('glance-load').hidden = !load;
      el('glance-count').hidden = !count;
      el('glance-count').replaceChildren(count);
      if (count && p.unit) el('glance-count').append(Object.assign(document.createElement('small'), { textContent: p.unit }));
      fit();
    }

    const b = el('pad-next');
    const clocked = leading || (!!p && !v.holding && byItself(cue, early));
    waiting = !!p && v.running && !clocked;
    const says = leading ? 'Skip the countdown' : !p ? 'See the result' : !v.running ? 'Resume'
      : v.holding ? 'Start the timer' : cue.kind === 'rest' ? (clocked ? 'Skip the rest' : 'Done resting')
      : clocked ? 'Skip ahead' : last ? 'Finish' : 'Next';
    put('pad-next', says);
    // Yellow is the board waiting for you. Where a clock moves it on, it is not.
    b.classList.toggle('by-itself', leading || (clocked && v.running));
  }

  /** How wide the numbers are together, as in `drawStats`, with the gaps between them. A word over one can be wider than it. */
  const wide = (text) => [...text].reduce((n, c) => n + (/\d/.test(c) ? 0.62 : 0.34), 0);
  const ems = (list) => list.reduce((n, s) => n + Math.max(wide(s.value + (s.of ? `/${s.of}` : '')), wide(s.room), s.label.length * 0.25) + 0.35, 0);

  /**
   * On a short screen with large type, or with the problems open, too little is left for the
   * movement, and then the clock and the buttons give some of theirs. A button that moved
   * between two steps would be missed, so this is settled for the screen and not for the step:
   * as if what comes next took two lines, and once until the screen changes. Only a step
   * that would have next to nothing left is let in after that.
   */
  let screen = '';
  function makeRoom() {
    const type = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const is = [innerWidth, innerHeight, type, el('problems').hidden].join();
    if (is === screen && (body.classList.contains('tight') || box.clientHeight >= 4 * type)) return;
    screen = is;
    body.classList.remove('tight');
    body.classList.add('two-lines');
    const little = box.clientHeight < 6 * type;
    body.classList.remove('two-lines');
    body.classList.toggle('tight', little);
  }

  /**
   * The movement as large as its space allows, with every word whole. The count stands over
   * the name, or beside it where that makes the name a good deal larger: on a short screen.
   */
  function fit() {
    if (!box.offsetParent) return;
    makeRoom();
    const most = el('glance-count').hidden ? 84 : 66;
    const largestIn = (beside) => {
      box.classList.toggle('beside', beside);
      let [low, high] = [18, most];
      while (high - low > 1) {
        const size = (low + high) / 2;
        box.style.fontSize = `${size}px`;
        const fits = box.scrollHeight <= box.clientHeight
          && [...box.children].every((c) => c.scrollWidth <= c.clientWidth + 1);
        if (fits) low = size; else high = size;
      }
      return low;
    };
    const [beside, over] = [largestIn(true), largestIn(false)];
    const better = beside > over * 1.2 || over < 20;
    box.classList.toggle('beside', better);
    box.style.fontSize = `${better ? beside : over}px`;
  }
  new ResizeObserver(fit).observe(box);

  // --- the whole screen --------------------------------------------------------

  // A browser's own bars take a fifth of a phone. It gives them up only to a press,
  // so Start is where to ask, and it may say no.
  const whole = () => !!document.fullscreenElement;
  const goFull = () => document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  const leaveFull = () => { if (whole()) document.exitFullscreen().catch(() => {}); };

  // --- a tap on the steps --------------------------------------------------------

  // Mid-workout nobody aims, so the steps are as good as Next: the movement you are
  // on, the one after it, the list, and the clocks and bars above them. Only while the board is waiting for a press.
  // A clock that is running down is not cut short by a brush of the hand, and a
  // paused workout stays paused. It goes by a finger or a mouse and nothing else, so
  // the steps are still text to a screen reader and Next is the button.
  const steps = [el('bar'), document.querySelector('main'), el('then')];
  const button = el('pad-next');
  const during = () => query.matches && ['lead', 'work', 'done'].includes(v?.phase) && !body.matches('.recording, .editing');
  const onSteps = (target) => during() && v.phase === 'work'
    && steps.some((s) => s.contains(target)) && !target.closest('a, button, .kept, .problems');
  const justTurned = () => performance.now() - turned <= 400;
  /** What is waiting to be pressed. A press meant for one step is not spent on the next. */
  const place = () => [v.phase, v.at, v.lap, v.holding].join();

  const flash = (parts, from) => { for (const e of parts) e.animate([from, {}], 450); };
  /** Next, and the whole screen says that it was taken. */
  function next() {
    const was = place();
    act.next();
    if (place() !== was) flash([...steps, button], { backgroundColor: '#6b5a14' });
  }
  /** A tap on the steps, where a clock or a pause leaves it to the button, says where to press. */
  const stepsTapped = () => (waiting ? next() : flash([button], { boxShadow: '0 0 0 .5rem #fff' }));

  // A list still running from a flick is stopped by a finger, and that is no tap.
  let flicked = false;
  let ranAt = 0;
  el('board').addEventListener('scroll', () => { ranAt = performance.now(); }, { passive: true });

  fingers(document, {
    scroll: () => el('board').scrollTop,
    on(target) {
      if (!during()) return undefined;
      const stopping = flicked && performance.now() - ranAt < 120;
      flicked = false;
      const b = target.closest('#pad-work button') ?? (target.closest('.act') && button);
      if (!b && !onSteps(target)) return undefined;
      if (justTurned() || (!b && stopping)) return { run() {} };
      const at = place();
      if (b && b !== button) return { run: () => b.click() };
      return { run: () => { if (place() === at) (b ? b.click() : stepsTapped()); }, most: b ? Infinity : RESTING };
    },
    press: (what) => what.run(),
    scrolled: () => { flicked = true; },
  });

  // A mouse. A finger's press is settled above, and what clicks without either is a
  // screen reader, which has the button.
  let from;
  document.addEventListener('pointerdown', (e) => {
    from = e.pointerType !== 'touch' && e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined;
  }, { passive: true });
  document.addEventListener('click', (e) => {
    const at = from;
    from = undefined;
    if (at && onSteps(e.target) && tapped({ travel: Math.hypot(e.clientX - at.x, e.clientY - at.y) })) stepsTapped();
  });

  // Held a moment too long, a finger would bring up a menu and the touch would be lost to it.
  document.addEventListener('contextmenu', (e) => {
    if (during() && e.pointerType === 'touch' && (el('pad-work').contains(e.target) || onSteps(e.target))) e.preventDefault();
  });

  // The second half of a double tap lands on whatever the first one brought up: a
  // weight's plus button, or Save. So for a moment a new screen takes no press.
  for (const kind of ['mousedown', 'click']) {
    document.addEventListener(kind, (e) => {
      if (!query.matches || !(e.detail > 0) || !justTurned()) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  // --- the buttons -------------------------------------------------------------

  const more = el('more');
  const on = (id, run) => { el(id).onclick = run; };
  /** From the sheet: put it away first, so what comes next is not behind it. */
  const pick = (id, run) => on(id, () => { more.close(); run(); });

  on('pad-start', () => { if (matchMedia('(pointer: coarse)').matches) goFull(); act.toggle(); });
  on('pad-weights', act.weights);
  on('pad-watch', act.watch);
  on('pad-next', () => {
    if (v.phase === 'done') act.result();
    else if (!v.running && !leading) act.toggle();
    else next();
  });
  on('pad-back', act.back);
  on('pad-pause', act.toggle);
  on('pad-order', act.order);
  on('pad-leave', act.leave);
  on('pad-call-off', act.back);
  on('problems-hide', act.hideProblems);
  on('pad-look', () => {
    look = look === 'list' ? 'glance' : 'list';
    try { localStorage.setItem(LOOK, look); } catch { /* refused */ }
    act.redraw();
  });

  on('pad-more', () => {
    el('more-stop').hidden = v.phase === 'done';
    el('more-leave').hidden = v.phase === 'done' || !v.cycle;
    el('more-weights').hidden = v.phase === 'done';
    el('more-weights').textContent = act.weightsName();
    choice('more-division');
    el('more-full').hidden = !document.fullscreenEnabled;
    el('more-full').textContent = whole() ? 'Leave full screen' : 'Full screen';
    more.showModal();
  });
  on('more-close', () => more.close());
  more.addEventListener('click', (e) => { if (e.target === more) more.close(); });
  pick('more-stop', () => { if (v.running) act.toggle(); act.result(); });
  pick('more-leave', act.leave);
  pick('more-weights', act.weights);
  pick('more-full', () => (whole() ? leaveFull() : goFull()));
  pick('more-edit', act.edit);
  pick('more-reset', act.reset);
  el('more-division').addEventListener('click', () => more.close());

  query.addEventListener('change', () => { if (more.open) more.close(); act.redraw(); });

  return { draw, tick, get on() { return query.matches; } };
}
