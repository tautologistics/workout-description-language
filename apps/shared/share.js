/**
 * Showing a session to everyone (DEC-065): what they see, the words for it, and the
 * choice, which is the same on the board and where a session is corrected.
 */
import { forOthers, formatResult, parseResult } from '../../build/web/core/result.js';
import { currentUser, saveSession } from './pocketbase.js';

/** What others get of a record, as the text the server keeps for them. */
export const textForOthers = (source) => formatResult(forOthers(parseResult(source)));

/** `saveSession`, with that text beside the record. What `sessionStore` sends with. */
export const sendSession = (session, how) => saveSession({ ...session, others: textForOthers(session.source) }, how);

export const OTHERS_SEE = 'Others see the workout as written, even one you keep private, with your score, times, weights and the day.'
  + ' They don\u2019t see your notes or the time of day.';

/** Where a person's shared sessions are, and one of them, from any of the apps. */
export const publicPage = (handle, id) => `../people/?u=${encodeURIComponent(handle)}${id ? `&s=${encodeURIComponent(id)}` : ''}`;

/**
 * The choice of who can see a session, in `box`. `touched` is whether it was made
 * here, by whoever is signed in: until then a save leaves what the server has. One
 * person's choice says nothing about the next one's session.
 */
export function sharePick(box, onchange) {
  const label = document.createElement('label');
  label.className = 'record-field';
  const select = document.createElement('select');
  select.append(new Option('Only you', ''), new Option('Everyone', 'yes'));
  label.append('Who can see it', select);
  const what = document.createElement('p');
  what.className = 'hint';
  const settings = document.createElement('a');
  settings.href = '../settings/';
  settings.textContent = 'Choose what new sessions start as';
  const more = document.createElement('p');
  more.className = 'hint';
  more.append(settings);
  box.replaceChildren(label, what, more);
  let by;   // who chose, once somebody has
  const say = () => { what.textContent = select.value ? OTHERS_SEE : ''; what.hidden = !select.value; };
  select.onchange = () => { by = currentUser()?.id; say(); onchange(); };
  return {
    get touched() { return !!by && by === currentUser()?.id; },
    /** The choice and whose it is, to put back after a reload with `choose`. */
    get choice() { return by && { on: !!select.value, by }; },
    get on() { return !!select.value; },
    /** What the server has, or what a new session starts as. */
    set(on) { by = undefined; select.value = on ? 'yes' : ''; say(); },
    /** A choice made before a reload. */
    choose(choice) { select.value = choice.on ? 'yes' : ''; by = choice.by; say(); },
    show(yes) { box.hidden = !yes; },
  };
}
