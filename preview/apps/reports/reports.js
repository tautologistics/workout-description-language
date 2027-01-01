/**
 * The reports, for an admin (DEC-084): what was reported, by how many and whom, and why. Each can
 * be hidden or left, and the person who shares it blocked. What is hidden and who is blocked is
 * listed below, with the way back.
 */
import { beginGoogleSignIn, currentUser, dealWith, listReports, refreshAuth } from '../shared/pocketbase.js';
import { preview } from '../shared/browse-model.js';
import { REASONS } from '../shared/report.js';
import { publicPage } from '../shared/share.js';

const el = (id) => document.getElementById(id);
const make = (tag, className, ...content) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...content);
  return node;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (date) => new Date(date.replace(' ', 'T')).toLocaleDateString([], { dateStyle: 'medium' });

/** A session has no title of its own: its first line says of what it was. */
const nameOf = (thing) => (thing.kind === 'workout' ? thing.title || 'Untitled workout'
  : `A session of ${/^result: (.+)/.exec(thing.text)?.[1] ?? 'a workout'}`);
const linkOf = (thing) => (thing.kind === 'workout' ? `../display/?w=${encodeURIComponent(thing.item)}`
  : publicPage(thing.by.handle, thing.item));

/** `[label, what it is about, what it does, what to ask first]`, where nothing to ask does it at once. */
function buttons(acts) {
  return make('div', 'actions', ...acts.map(([label, about, [act, what], ask]) => {
    const button = make('button', '', label);
    button.type = 'button';
    if (!label.includes(about)) button.setAttribute('aria-label', `${label}: ${about}`);
    button.onclick = async () => {
      if (ask && !confirm(ask)) return;
      for (const b of document.querySelectorAll('main button')) b.disabled = true;
      try { await dealWith(act, what); await load(`${DONE[act]}: ${about}.`); }
      catch (e) { await load(`That didn't work: ${e.message}`); }
      el('title').focus();
    };
    return button;
  }));
}
const DONE = { hide: 'Hidden', show: 'Shown again', leave: 'Left as it is', block: 'Blocked', unblock: 'Not blocked any more' };

function whole(text) {
  const { text: start, more } = preview(text.trimEnd(), 12);
  if (!more) return [make('pre', '', start)];
  const rest = make('details', '', make('summary', '', `All ${text.trimEnd().split('\n').length} lines`), make('pre', '', text));
  return [make('pre', '', start), rest];
}

function card(thing, acts, ...between) {
  const name = nameOf(thing);
  const link = make('a', '', name);
  link.href = linkOf(thing);
  return make('li', 'card', make('h3', '', thing.hidden ? name : link),
    make('p', 'from', `${thing.by.org ? 'From the library' : `Shared by @${thing.by.handle}`}${thing.unlisted ? ', by its link only' : ''}`),
    ...between, ...whole(thing.text), buttons(acts(name)));
}

function reported(thing) {
  const { kind, item, by, reports, before, mailed } = thing;
  const people = make('ul', 'who', ...reports.map((r) => make('li', '',
    make('b', '', REASONS[r.reason] ?? r.reason), `, @${r.handle}, ${day(r.at)}`, ...(r.note ? [make('q', '', r.note)] : []))));
  const notes = [before && `Reported by ${plural(before, 'other person', 'other people')} before, and dealt with then.`, !mailed && 'No email was sent about this.'].filter(Boolean);
  return card(thing, (name) => [
    ['Hide it', name, ['hide', { kind, item }]],
    ['Leave it', name, ['leave', { kind, item }]],
    ...(by.org || by.admin ? [] : [[`Block @${by.handle}`, `@${by.handle}`, ['block', { user: by.id }],
      `Block @${by.handle}? Nobody else sees anything they share, now or later, until you undo it here.`]]),
  ], make('p', 'count-of', `Reported by ${plural(reports.length, 'person', 'people')}`), people, ...notes.map((note) => make('p', 'from', note)));
}

async function load(done = '') {
  const user = currentUser();
  el('sign-in').hidden = !!user;
  el('retry').hidden = true;
  let got = { reported: [], gone: 0, hidden: [], blocked: [] };
  let said = 'Sign in with the account that looks after WEX.';
  if (user) {
    try {
      got = await listReports();
      said = got.reported.length ? `${plural(got.reported.length, 'thing')} to look at.` : 'Nothing to look at.';
      if (got.gone) said += ` ${plural(got.gone, 'thing')} reported this week ${got.gone === 1 ? "isn't" : "aren't"} shared any more.`;
    } catch (e) {
      said = e.status === 403 ? 'This page is for whoever looks after WEX.' : `The reports could not be loaded: ${e.message}`;
      el('retry').hidden = e.status === 403;
      el('sign-in').hidden = !!currentUser();
    }
  }
  el('said').textContent = [done, said].filter(Boolean).join(' ');
  el('reported').replaceChildren(...got.reported.map(reported));
  el('hidden-list').replaceChildren(...got.hidden.map((thing) => card({ ...thing, hidden: true },
    (name) => [['Show it again', name, ['show', { kind: thing.kind, item: thing.item }]]])));
  el('blocked-list').replaceChildren(...got.blocked.map((person) => make('li', 'card', make('h3', '', `@${person.handle}`),
    buttons([['Unblock', `@${person.handle}`, ['unblock', { user: person.id }]]]))));
  el('hidden-part').hidden = !got.hidden.length;
  el('blocked-part').hidden = !got.blocked.length;
}

el('sign-in').onclick = async () => {
  try { await beginGoogleSignIn(location.href); }
  catch (e) { el('said').textContent = `Sign-in could not start: ${e.message}`; }
};
el('retry').onclick = () => load();
// Signed out by it, the event loads the page again.
refreshAuth().then((user) => { if (user || !currentUser()) load(); });
addEventListener('wdl-auth-change', () => load());
