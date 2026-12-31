/**
 * The session on the board, kept on this device while it runs.
 *
 * A phone drops a page it has not shown for a while, and a reload is one stray
 * swipe away. The board writes itself here as it goes, so neither costs a
 * session, and neither does Reset.
 *
 * Two places and no more: the session on the board, and the last one put away.
 * It is a safety net and not a history. Everything is wrapped, because a browser
 * may refuse storage altogether and a board that then stopped would be worse.
 */

const NOW = 'wdl.session';
const LAST = 'wdl.session.last';

/** How old a session may be and still be the one being done. */
const FRESH = 2 * 60 * 60 * 1000;

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

/** Change the session `id` wherever it is kept. The board reads it again from there. */
function change(id, to) {
  for (const key of [NOW, LAST]) {
    const s = read(key);
    if (s?.id !== id) continue;
    write(key, { ...s, ...to(s.account), changed: true });
  }
}

export const keep = {
  /** Another tab's session in the way is put aside, not written over. */
  save(session) {
    const there = read(NOW);
    if (there && there.id !== session.id) write(LAST, there);
    return write(NOW, session);
  },
  /**
   * Put a session away. It can still be brought back, until the next one is. `left` is for one that
   * was on the board when another text came there, and not one that was over with: going back to its
   * text is going back to it.
   */
  putAway(session, left = false) {
    write(LAST, { ...session, left });
    if (read(NOW)?.id === session.id) try { localStorage.removeItem(NOW); } catch { /* refused */ }
  },
  /** The session `id` was deleted on the sessions page, and the board forgets it too. */
  drop(id) { for (const key of [NOW, LAST]) if (read(key)?.id === id) try { localStorage.removeItem(key); } catch { /* refused */ } },
  /** The session in progress, or just finished, on this workout or on any. */
  current(source) {
    const s = read(NOW);
    return s && (source === undefined || s.source === source) && Date.now() - s.savedAt < FRESH ? s : null;
  },
  /**
   * A session kept here was corrected on the sessions page. The board takes it from
   * `corrected` when it next looks, or it would save the old one over the correction.
   * `saved` is what the account has now, if it was sent. If not, it waits to be, and the
   * board may save over it.
   */
  correct: (id, corrected, saved) => change(id, (account) => ({
    corrected, account: { ...account, ...(saved ? { saved } : { known: [...(account?.known ?? []), corrected] }) },
  })),
  /** The account has it as `saved`, sent from there. What was typed on the board since stays. */
  saved: (id, saved) => change(id, (account) => ({ account: { ...account, saved } })),
  /** The one put away beside the session `id`, a while ago at most, where the account doesn't have it and it didn't come back. */
  aside(id) {
    const s = read(LAST);
    return s && s.id !== id && s.id !== read(NOW)?.id && Date.now() - s.savedAt < FRESH && s.account?.saved?.source !== s.record ? s : null;
  },
  /** A session read before, as it is kept now. One brought back is in both places, and older where it was put away. */
  latest: (was) => [read(NOW), read(LAST)].find((s) => s?.id === was.id) ?? was,
  /** The session `id` as it is kept, where the sessions page changed it since the board wrote it. */
  changed(id) {
    const s = read(NOW);
    return s?.id === id && s.changed ? s : null;
  },
};
