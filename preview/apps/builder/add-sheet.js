/**
 * The sheet that adds lines to the workout, or swaps a movement: a box to type
 * in, and under it what that would write.
 *
 * It knows nothing of workouts. Whoever opens it says what to offer for what is
 * typed, and each offer says what taking it does: it returns words to show, and
 * the sheet stays open for the next one, or nothing, and the sheet closes.
 */
export function addSheet({ dialog, title, form, input, hint, list, said, done }) {
  let now = null;
  let at = -1;   // the offer Enter takes
  let back = null;

  const items = () => [...list.querySelectorAll('button')];
  function mark(i) {
    const all = items();
    at = all.length && i != null ? (i + all.length) % all.length : -1;
    all.forEach((b, k) => { b.classList.toggle('on', k === at); b.setAttribute('aria-selected', String(k === at)); });
    if (at < 0) input.removeAttribute('aria-activedescendant');
    else { input.setAttribute('aria-activedescendant', all[at].id); all[at].scrollIntoView({ block: 'nearest' }); }
  }

  function draw() {
    if (!now) return;
    dialog.classList.toggle('typing', !!input.value.trim());
    const offers = now.offers(input.value);
    list.replaceChildren(...offers.map(({ text, amount = '', note, act }, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = `offer-${i}`;
      b.tabIndex = -1;
      b.setAttribute('role', 'option');
      const strong = document.createElement('b');
      strong.textContent = amount;
      b.append(strong, text.slice(amount.length));
      if (note) {
        const small = document.createElement('small');
        small.textContent = note;
        b.append(small);
      }
      b.onpointerdown = (e) => e.preventDefault();   // the caret, and the keyboard, stay
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => take(act);
      return b;
    }));
    list.scrollTop = 0;
    // Nothing typed is nothing asked for, so Enter has nothing to take.
    mark(input.value.trim() ? 0 : null);
  }

  function take(act) {
    const words = act();
    if (words) say(words); else close();
  }

  /** Something was added: say so, and be ready for the next. */
  function say(words) {
    if (!words || !now) return;
    said.textContent = words;
    input.value = '';
    draw();
    input.focus();
  }

  /** `about` is `{ title, placeholder, hint, done, swap, offers, closed }`, and can change while it is open. */
  function open(about) {
    now = about;
    title.textContent = about.title;
    input.placeholder = about.placeholder;
    hint.textContent = about.hint;
    done.textContent = about.done;
    dialog.classList.toggle('swap', !!about.swap);
    if (!dialog.open) {
      back = document.activeElement;
      input.value = '';
      said.textContent = '';
      fit();
      dialog.showModal();
    }
    draw();
    input.focus();
  }

  function close() {
    if (!dialog.open) return;
    dialog.close();
    const { closed } = now;
    now = null;
    if (!closed?.() && back?.isConnected) back.focus({ preventScroll: true });
    back = null;
  }

  // The keyboard covers the foot of the screen without the page being told, so
  // the sheet is fitted to what is left.
  const seen = globalThis.visualViewport;
  function fit() {
    dialog.style.setProperty('--seen', `${seen ? seen.height : innerHeight}px`);
    dialog.style.setProperty('--below', `${seen ? Math.max(0, innerHeight - seen.height - seen.offsetTop) : 0}px`);
  }
  seen?.addEventListener('resize', () => { if (dialog.open) fit(); });
  seen?.addEventListener('scroll', () => { if (dialog.open) fit(); });

  input.addEventListener('input', () => { said.textContent = ''; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (by) { e.preventDefault(); mark(at < 0 && by < 0 ? -1 : at + by); }
  });
  // Enter, whatever a phone's keyboard calls it.
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (at >= 0) items()[at].click();
    else if (!input.value.trim()) close();
  });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  done.addEventListener('click', close);

  return { open, close, draw, say, get isOpen() { return dialog.open; } };
}
