/**
 * The workout's text, to change where it is run.
 *
 * It takes the workout's place on the board. Done puts the new text there and Cancel leaves the
 * old one. It is an entry in the browser's history, so Back closes it and doesn't leave the board,
 * and after Done, Back goes to the workout as it was.
 *
 * What is typed is kept for this tab: a phone may drop a page it has put away, and a reload opens
 * the text again as it stood.
 */
import { coloredText } from '../shared/colored-text.js';

const DRAFT = 'wdl.board.text';
const el = (id) => document.getElementById(id);

/**
 *   source()       the text on the board
 *   wrong(text)    what can't be read in it, in one line, or nothing
 *   opens()        it is about to open: stop the clock. What it says is shown over the text
 *   builder(text)  the address that opens this text in the builder
 *   use(text)      Done, with changes
 *   left(text)     closed without Done. `text` is what was typed, or undefined if nothing was
 */
export function editText({ source, wrong, opens, builder, use, left }) {
  const panel = el('edit-panel');
  const box = el('edit-text');
  const paint = coloredText(box, el('edit-colors'));
  const { body } = document;
  let from = '';
  let was = '';   // the same as the box has it, which ends every line in one way

  const keep = () => { try { sessionStorage.setItem(DRAFT, JSON.stringify({ from, text: box.value })); } catch { /* full, or refused */ } };
  /** What was being typed over the text that is on the board now. */
  function kept() {
    try {
      const draft = JSON.parse(sessionStorage.getItem(DRAFT));
      return draft?.from === source() ? draft.text : undefined;
    } catch { return undefined; }
  }

  function look() {
    const text = box.value;
    paint();
    el('edit-done').disabled = !text.trim();
    const problem = text.trim() ? wrong(text) : '';
    if (el('edit-wrong').textContent !== problem) el('edit-wrong').textContent = problem;
    el('edit-builder').href = builder(text === was ? from : text);
  }

  function show(text) {
    leaving = false;
    el('edit-note').textContent = opens();
    from = source();
    box.value = from;
    was = box.value;
    if (text !== undefined) box.value = text;
    panel.hidden = false;
    body.classList.add('editing');
    // On a phone the keyboard would cover half of what is there to choose from.
    if (matchMedia('(pointer: fine)').matches) { box.setSelectionRange(0, 0); box.focus(); } else el('edit-title').focus();
    box.scrollTop = 0;   // last, because the focus scrolls to the caret
    look();
    keep();
  }

  function close() {
    panel.hidden = true;
    body.classList.remove('editing');
    try { sessionStorage.removeItem(DRAFT); } catch { /* refused */ }
  }

  /** Once: a second press before the page has moved would go back out of the board. */
  let leaving = false;
  function cancel() {
    if (leaving) return;
    leaving = true;
    history.back();
  }
  function done() {
    if (el('edit-done').disabled) return;
    const text = box.value;
    if (text === was) { cancel(); return; }
    close();
    use(text);
  }

  box.oninput = () => { look(); keep(); };
  el('edit-done').onclick = done;
  el('edit-cancel').onclick = cancel;
  panel.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); done(); } });
  // A keyboard on the screen covers the foot of the page and doesn't make the page shorter.
  const seen = globalThis.visualViewport;
  seen?.addEventListener('resize', () => body.style.setProperty('--seen', `${Math.round(seen.height * seen.scale)}px`));

  return {
    get isOpen() { return !panel.hidden; },
    open(text) {
      if (!panel.hidden) return;
      history.pushState({ editing: true }, '');
      show(text);
    },
    close,
    /** Back or Forward was pressed. */
    moved() {
      const on = !!history.state?.editing;
      if (on === !panel.hidden) return;
      if (on) { show(kept()); return; }
      const text = box.value === was ? undefined : box.value;
      close();
      left(text);
    },
    /** After a reload, once the workout is on the board. */
    takeUp() {
      if (!history.state?.editing || !panel.hidden) return;
      const text = kept();
      if (text === undefined) history.replaceState(null, ''); else show(text);
    },
  };
}
