/**
 * Workouts done on a watch, made into sessions.
 *
 * The watch leaves its presses with the server, which can't read a workout. So the page
 * that lists the sessions reads them when it opens, writes each one down as the board
 * would have, and saves it for its owner alone. Nobody has to press anything (DEC-075).
 */

/**
 *   list()        what waits, `listRuns` in pocketbase.js
 *   remove(id)    `removeRun`
 *   read(run)     `sessionFrom` in ../display/watch.js
 *   save(session, how)  `sendSession` in share.js
 *
 * Gives back the ones that can't be read, as `{ id, began, why }`. They wait until they
 * are deleted by hand or can be read by a newer page. One that couldn't be saved waits too,
 * and is tried again the next time.
 */
export async function collectRuns({ list, remove, read, save }) {
  const unread = [];
  for (const { id, began, run } of await list()) {
    let session;
    try { session = read(run); }
    catch (e) { unread.push({ id, began: new Date(Number(began) * 1000), why: e.message }); continue; }
    try {
      // Is it in the account already, or was it deleted there, that was done by a person and stands.
      await save({ sessionId: session.id, at: new Date(session.began).toISOString(), source: session.record, over: [] }, { again: true })
        .catch((e) => { if (!e.there && !e.deleted) throw e; });
      await remove(id);
    } catch (e) { console.warn('a workout from the watch waits:', e.message); }
  }
  return unread;
}
