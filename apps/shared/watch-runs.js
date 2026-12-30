/**
 * Workouts done on a watch, made into sessions.
 *
 * The watch leaves its presses with the server, which can't read a workout. So the page
 * that lists the sessions reads them when it opens, writes each one down as the board
 * would have, and saves it. Nobody has to press anything (DEC-075). Who can see it is
 * what the owner chose for new sessions, as on the board (DEC-065).
 */

/**
 *   list()        what waits, `listRuns` in pocketbase.js
 *   remove(id)    `removeRun`
 *   read(run)     `sessionFrom` in ../display/watch.js
 *   save(session, how)  `sendSession` in share.js
 *   shares()      whether new sessions start out public, asked of the server at that moment
 *   share(id)     `shareSession`, with what others see
 *   mine()        whether whoever this began for is still signed in. If not, it stops: the
 *                 rest is theirs, and not for the account that came after
 *
 * Gives back `unread`, the ones that can't be read, as `{ id, began, why }`. They wait until
 * they are deleted by hand or can be read by a newer page. One that couldn't be saved waits
 * too, and is tried again the next time. `closed` are those that were saved and that nobody
 * else may see, though the owner may expect it, as `{ began, asked }`: `asked` where they
 * should have become public and that failed, and not where the setting couldn't be read.
 * They aren't tried again: by then, their owner may want them as they are.
 */
export async function collectRuns({ list, remove, read, save, shares, share, mine = () => true }) {
  const [unread, closed] = [[], []];
  for (const { id, began, run } of await list()) {
    if (!mine()) break;
    let session;
    try { session = read(run); }
    catch (e) { unread.push({ id, began: new Date(Number(began) * 1000), why: e.message }); continue; }
    try {
      // Is it in the account already, or was it deleted there, that was done by a person and stands.
      const row = await save({ sessionId: session.id, at: new Date(session.began).toISOString(), source: session.record, over: [] }, { again: true })
        .catch((e) => { if (!e.there && !e.deleted) throw e; });
      // Only one that is new. The account may have had it, and somebody made it private there.
      if (row && !row.had && mine()) {
        let asked = false;
        try {
          asked = await shares();
          if (asked && mine()) await share(row.id);
        } catch (e) {
          console.warn('not made public:', e.message);
          closed.push({ began: new Date(session.began), asked });
        }
      }
      if (!mine()) break;
      await remove(id);
    } catch (e) { console.warn('a workout from the watch waits:', e.message); }
  }
  return { unread, closed };
}
