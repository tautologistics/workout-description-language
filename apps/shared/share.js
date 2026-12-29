/**
 * Showing a session to everyone (DEC-065): what they see, the words for it, and the
 * choice, which is the same on the board and where a session is corrected.
 */
import { forOthers, formatResult, parseResult } from '../../build/web/core/result.js';
import { saveSession } from './pocketbase.js';

/** What others get of a record, as the text the server keeps for them. */
export const textForOthers = (source) => formatResult(forOthers(parseResult(source)));

/** `saveSession`, with that text beside the record. What `sessionStore` sends with. */
export const sendSession = (session) => saveSession({ ...session, others: textForOthers(session.source) });

export const OTHERS_SEE = 'Others see the workout as written, even one you keep private, with your score, times, weights and the day.'
  + ' They don\u2019t see your notes or the time of day.';

/** Where a person's shared sessions are, and one of them, from any of the apps. */
export const publicPage = (handle, id) => `../people/?u=${encodeURIComponent(handle)}${id ? `&s=${encodeURIComponent(id)}` : ''}`;

/**
 * The choice of who can see a session, in `box`. `touched` is whether it was made
 * here: until then a save leaves what the server has.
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
  let touched = false;
  const say = () => { what.textContent = select.value ? OTHERS_SEE : ''; what.hidden = !select.value; };
  select.onchange = () => { touched = true; say(); onchange(); };
  return {
    get touched() { return touched; },
    get on() { return !!select.value; },
    /** What the server has, or what a new session starts as. */
    set(on) { touched = false; select.value = on ? 'yes' : ''; say(); },
    /** A choice made before a reload. */
    choose(on) { select.value = on ? 'yes' : ''; touched = true; say(); },
    show(yes) { box.hidden = !yes; },
  };
}
