/**
 * The small button that copies a link, beside the title of what the link opens. Every page
 * that shows something others can open has this one, in the same place (DEC-071).
 *
 *     const link = copyLink(el('title'));    // puts the title and the button in a box of their own
 *     link.to(`./?w=${id}`);                 // what it copies, and the button shows
 *     link.to('');                           // nothing here for others: no button
 *
 * The address has to work for whoever gets it, so it can differ from the one in the address
 * bar: a session's owner copies its public page. Where it changes while the page stands, give
 * a function. The page also needs `copy-link.css`.
 */
const icon = (shapes) => `<svg viewBox="0 0 24 24" aria-hidden="true">${shapes}</svg>`;
const SQUARES = icon('<rect x="9" y="9" width="11.5" height="11.5" rx="2"/><path d="M5.5 15H5a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 5 3.5h8.5A1.5 1.5 0 0 1 15 5v.5"/>');
const TICK = icon('<path d="m4.5 12.5 5 5 10-11"/>');
/** How long "Link copied" stands. */
const SAID = 2500;

export function copyLink(title) {
  const box = document.createElement('div');
  box.className = 'copy-link';
  const button = document.createElement('button');
  button.type = 'button';
  button.title = 'Copy link';
  button.setAttribute('aria-label', 'Copy link');
  button.hidden = true;
  const said = document.createElement('p');
  said.setAttribute('role', 'status');
  title.replaceWith(box);
  box.append(title, button, said);

  let address = '';
  let timer;
  /** Which press or address this is: the answer to an earlier one says nothing. */
  let turn = 0;

  const away = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.contains(e.target)) quiet(); };
  function quiet() {
    turn++;
    clearTimeout(timer);
    said.replaceChildren();
    button.innerHTML = SQUARES;
    removeEventListener('pointerdown', away);
    removeEventListener('keydown', away);
  }
  quiet();

  button.addEventListener('click', async () => {
    quiet();
    const mine = turn;
    const url = new URL(typeof address === 'function' ? address() : address, location.href).href;
    try {
      await navigator.clipboard.writeText(url);
      if (mine !== turn) return;
      button.innerHTML = TICK;
      said.textContent = 'Link copied';
      timer = setTimeout(quiet, SAID);
    } catch {
      if (mine !== turn) return;
      // The browser wouldn't, so here it is to copy by hand. A link, because a phone's long press offers that.
      const link = document.createElement('a');
      link.href = url;
      link.textContent = url;
      said.replaceChildren('It could not be copied. The link is ', link);
      addEventListener('pointerdown', away);
      addEventListener('keydown', away);
    }
  });

  return {
    /** The title with its button, for a page that draws its titles itself. */
    box,
    to(where) {
      if (where === address) return;
      address = where;
      button.hidden = !where;
      quiet();
    },
  };
}
