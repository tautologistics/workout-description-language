/**
 * The session on the board, saved to the account.
 *
 * One button, which says what it would do: sign in first, save, or save what has
 * changed since. Signing in leaves the page, so the wish to save goes into the
 * session kept on this device and is granted on the way back.
 */
import { beginGoogleSignIn, currentUser, getSession, saveSession } from '../shared/pocketbase.js';
import { sessionStore } from '../shared/session-store.js';
import { fromWatch } from './watch.js';

/**
 *   button, link  the button, and the way to the saved sessions once there is one
 *   say(text)     one line beside them
 *   session()     `{ id, at, source, ready }` for what is on the board, `ready`
 *                 when it is over or held and can be read
 *   keep()        write the board down on this device; false where that is refused
 */
export function account({ button, link, say, session, keep }) {
  const store = sessionStore({ send: saveSession, user: () => currentUser()?.id, storage: () => localStorage });
  let saved;         // `{ owner, source }`, as it was last saved
  let want = false;  // to be saved as soon as someone is signed in
  let busy = false;

  const isSaved = () => !!saved && saved.owner === currentUser()?.id && saved.source === session().source;

  function draw() {
    const { ready } = session();
    const done = isSaved();
    button.hidden = !ready;
    button.disabled = busy || done;
    button.textContent = !currentUser() ? 'Sign in to save it'
      : busy ? 'Saving…'
      : done ? 'Saved to your account'
      : saved && saved.owner === currentUser().id ? 'Save the changes' : 'Save to your account';
    link.hidden = !ready || !done;
  }

  /** What the account has of this session, where that is news: `{ owner, source }`, for `saved`. */
  async function find() {
    const owner = currentUser()?.id;
    if (!owner || saved?.owner === owner) return undefined;
    const row = await getSession(session().id);
    return row ? { owner, source: row.source } : undefined;
  }

  /**
   * A watch can send a session again after it was saved and given its weights, and to
   * save the bare one over that would take them away. So the account is asked first, and
   * where it has one, it takes a second press. Says whether to stop here.
   */
  async function replaces() {
    if (!fromWatch(session().id)) return false;
    try {
      const there = await find();
      if (!there || there.source === session().source) return false;
      saved = there;
      say('This session is in your account already. Saving the changes replaces what is there.');
    } catch (e) {
      say(`It could not be saved just now. Try again in a moment. (${e.message})`);
    }
    return true;
  }

  async function save() {
    busy = true;
    draw();
    const stop = await replaces();
    busy = false;
    draw();
    if (stop) { keep(); return; }
    const { id, at, source } = session();
    const owner = currentUser().id;
    busy = true;
    say('');
    draw();
    try {
      await store.save({ sessionId: id, at, source });
      // Reset may have put another session on the board meanwhile.
      if (session().id === id) saved = { owner, source };
    } catch (e) {
      say(!e.kept ? 'It could not be saved, and this browser will not keep it either. Save it as a file.'
        : e.auth === 'expired' || e.auth === 'signed-out' ? 'Your sign-in has run out. The session is kept on this device: sign in to save it.'
        : `It could not be saved just now. It is kept on this device and will be sent when you open the board again. (${e.message})`);
    }
    busy = false;
    draw();
    keep();
  }

  async function signIn() {
    want = true;
    if (!keep()) {
      want = false;
      say('This browser will not keep the session while you sign in. Save it as a file first.');
      return;
    }
    try { await beginGoogleSignIn(location.href); }
    catch (e) { want = false; keep(); say(`Sign-in could not start: ${e.message}`); }
  }

  button.onclick = () => (currentUser() ? save() : signIn());

  /** Send what an earlier try left on this device. */
  async function flush() {
    if (!currentUser() || busy) return;
    const { sent } = await store.flush();
    const now = sent.find((e) => e.sessionId === session().id);
    if (now) { saved = { owner: now.owner, source: now.source }; say(''); keep(); }
    draw();
  }
  addEventListener('online', flush);
  addEventListener('wdl-auth-change', draw);

  return {
    draw,
    flush,
    find,
    dump: () => ({ saved, want }),
    restore(kept) { ({ saved, want = false } = kept ?? {}); draw(); },
    clear() { saved = undefined; want = false; },
    /** Back from signing in: what was asked for before leaving. Says whether it was. */
    resume() {
      if (!want) return false;
      want = false;
      if (currentUser()) save(); else { say('You are not signed in, so it is not saved yet.'); keep(); }
      return true;
    },
  };
}
