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

import { fromWatch } from './watch.js';

const NOW = 'wdl.session';
const LAST = 'wdl.session.last';

/** How old a session may be and still be the one being done. */
const FRESH = 2 * 60 * 60 * 1000;

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

export const keep = {
  /**
   * Another tab's session in the way is put aside, not written over. But two from
   * a watch, one after the other, leave the session of this board that the first put aside:
   * the watch has its own still.
   */
  save(session) {
    const there = read(NOW);
    const last = read(LAST);
    const yields = fromWatch(session.id) && fromWatch(there?.id) && last && !fromWatch(last.id);
    if (there && there.id !== session.id && !yields) write(LAST, there);
    return write(NOW, session);
  },
  /** Put a session away. It can still be brought back, until the next one is. */
  putAway(session) {
    write(LAST, session);
    if (read(NOW)?.id === session.id) try { localStorage.removeItem(NOW); } catch { /* refused */ }
  },
  /** The session in progress, or just finished, on this workout or on any. */
  current(source) {
    const s = read(NOW);
    return s && (source === undefined || s.source === source) && Date.now() - s.savedAt < FRESH ? s : null;
  },
  /**
   * A session kept here was corrected on the sessions page. The board takes it from
   * `corrected` when it next looks, or it would save the old one over the correction.
   * `saved` is what the account has now, if it was sent.
   */
  correct(id, corrected, saved) {
    for (const key of [NOW, LAST]) {
      const s = read(key);
      if (s?.id === id) write(key, { ...s, corrected, account: { ...s.account, ...(saved && { saved }) } });
    }
  },
  /** A session read before, as it is kept now. */
  latest: (was) => [read(LAST), read(NOW)].find((s) => s?.id === was.id) ?? was,
  /** The session `id` as it is kept, where it was corrected since the board wrote it. */
  corrected(id) {
    const s = read(NOW);
    return s?.id === id && s.corrected ? s : null;
  },
};
