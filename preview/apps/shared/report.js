/**
 * Reporting a workout or a session that somebody shares (DEC-084): one dialog for every page
 * that shows one. The page has the button and says what it is about.
 *
 *     askReport({ kind: 'workout', item: rec.id, name: 'Fran' });
 *
 * Only an admin sees who reported what. It needs an account, so that there is somebody to
 * ask, and so that one person can't report a thing ten times. Without one the dialog gives
 * the address to write to. The page also needs `report.css`.
 */
import { beginGoogleSignIn, currentUser, sendReport, takesReports } from './pocketbase.js';

export const CONTACT = 'wex@androidempathy.com';
/** The reasons, by what the server calls them. In step with pb_hooks/lib/reports.js. */
export const REASONS = {
  offensive: 'Offensive or hateful',
  unsafe: 'Could hurt somebody',
  spam: 'Spam or advertising',
  copied: 'Copied without permission',
  other: 'Something else',
};
const NOTE_MAX = 500;

const make = (tag, props = {}, ...content) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...content);
  return node;
};

/** A mail about it, with the page's address in it so that it can be found. */
const mailLink = (name) => make('a', {
  href: `mailto:${CONTACT}?subject=${encodeURIComponent('Report on WEX')}&body=${encodeURIComponent(`${name}\n${location.href}\n\n`)}`,
  textContent: CONTACT,
});

/**
 * Opens the dialog, and takes it off the page again when it closes. It opens before the server has
 * said whether it takes reports, so that a second press, or a workout started meanwhile, can't get in.
 */
export async function askReport({ kind, item, name }) {
  const dialog = make('dialog', { className: 'report' });
  const title = make('h2', { id: 'report-title', textContent: `Report this ${kind}` });
  dialog.setAttribute('aria-labelledby', title.id);
  const said = make('p', { className: 'report-said' });
  said.setAttribute('role', 'status');
  const close = make('button', { type: 'button', textContent: 'Cancel' });
  close.onclick = () => dialog.close();
  const about = make('p', { className: 'report-about', textContent: name });
  said.textContent = 'One moment…';
  dialog.append(title, about, said, make('div', { className: 'report-acts' }, close));
  // What is typed here is not for the page under it: on the board the space bar is Next.
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();

  const canSend = await takesReports();
  if (!dialog.open) return;
  said.textContent = '';
  if (canSend) {
    const reasons = Object.entries(REASONS).map(([value, label]) =>
      make('label', {}, make('input', { type: 'radio', name: 'reason', value, required: true }), label));
    const note = make('textarea', { id: 'report-note', rows: 3, maxLength: NOTE_MAX });
    const go = make('button', { className: 'primary', textContent: 'Send report' });
    const form = make('form', {},
      make('fieldset', {}, make('legend', { textContent: 'What is wrong with it?' }), ...reasons),
      make('label', { htmlFor: note.id, textContent: 'Anything to add? You can leave it empty.' }), note,
      make('p', { className: 'report-hint', textContent: `Only the person who runs WEX sees this, and that it is from you. Whoever shared the ${kind} doesn't.` }),
      said, make('div', { className: 'report-acts' }, go, close));
    form.onsubmit = async (e) => {
      e.preventDefault();
      go.disabled = true;
      said.textContent = 'Sending…';
      try {
        await sendReport({ kind, item, reason: new FormData(form).get('reason'), note: note.value });
        close.textContent = 'Close';
        const thanks = make('p', { tabIndex: -1, textContent: 'Thank you. Your report is sent, and somebody will look at it.' });
        form.replaceWith(thanks, make('div', { className: 'report-acts' }, close));
        thanks.focus();
      } catch (err) {
        said.replaceChildren(`It could not be sent: ${err.message} You can also write to `, mailLink(name), '.');
        go.disabled = false;
      }
    };
    dialog.replaceChildren(title, about, form);
  } else if (currentUser()) {
    close.textContent = 'Close';
    dialog.replaceChildren(title, about, make('p', {}, 'To report it, write to ', mailLink(name), '.'), make('div', { className: 'report-acts' }, close));
  } else {
    const go = make('button', { type: 'button', className: 'primary', textContent: 'Sign in with Google' });
    go.onclick = async () => {
      try { await beginGoogleSignIn(location.href); }
      catch (err) { said.textContent = `Sign-in could not start: ${err.message}`; }
    };
    dialog.replaceChildren(title, about,
      make('p', {}, 'Sign in to send a report from here, or write to ', mailLink(name), '.'),
      said, make('div', { className: 'report-acts' }, go, close));
  }
  dialog.querySelector('input, a, button').focus();
}
