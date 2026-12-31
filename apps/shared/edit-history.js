/**
 * What the builder has open, every step that got it there, and the draft kept on
 * this device. No DOM, so `packages/core/test/edit-history.test.ts` runs it.
 *
 * A step is the whole text. A workout is a few hundred bytes, so a copy of it is
 * cheaper than an inverse for each kind of edit, and an edit nobody has written
 * yet can be undone the day it is.
 *
 * Opening another workout is a step too, or opening one by mistake would lose
 * what you had. So each step says which *document* its text belongs to: undoing
 * back to a workout must also bring back which one Save writes to. A document is
 * one object that all its steps share, because saving it, or deleting it from
 * your workouts, is true of every step of it.
 *
 *   open     the saved workout that Save updates, or null
 *   row      the id of the saved workout it was read from, yours or not
 *   saved    the text when it was opened or last saved: what "unsaved" is against
 *   server   the text the server held then, which has the `@id` it writes in
 *   owner    the account it was written in, once there was one
 */

const LIMIT = 100;
/** Steps are written to the browser's storage, which holds about 5 MB for a site. */
const MOST_TEXT = 400_000;
/** Typing in one place is one step until you pause this long, or go on for `RUN`. */
const PAUSE = 1000;
const RUN = 6000;

const newDocument = (text, about = {}) => ({ open: null, row: null, saved: text, server: null, owner: null, ...about });

export function editHistory(text, { now = Date.now } = {}) {
  let steps = [{ text, doc: newDocument(text) }];
  let at = 0;
  let typing = null;

  const here = () => steps[at];
  const dirty = () => here().text !== here().doc.saved;

  function push(step) {
    steps = [...steps.slice(0, at + 1), step];
    let size = steps.reduce((n, s) => n + s.text.length, 0);
    while (steps.length > 1 && (steps.length > LIMIT || size > MOST_TEXT)) size -= steps.shift().text.length;
    at = steps.length - 1;
  }

  function go(by) {
    if (!steps[at + by]) return null;
    const from = here();
    at += by;
    typing = null;
    return { from, to: here() };
  }

  return {
    get text() { return here().text; },
    get doc() { return here().doc; },
    get canUndo() { return at > 0; },
    get canRedo() { return at < steps.length - 1; },
    /** Whether the text has changes that were never saved. */
    get dirty() { return dirty(); },

    /**
     * The text after an edit. `group` names the place being typed in, so a word
     * is one step and not one for each letter; leave it out for everything else.
     */
    edit(next, group = null) {
      if (next === here().text) return;
      const t = now();
      const goesOn = group && typing?.group === group && at === steps.length - 1
        && t - typing.last < PAUSE && t - typing.since < RUN;
      if (goesOn) {
        here().text = next;
        typing.last = t;
        return;
      }
      push({ text: next, doc: here().doc });
      typing = group && { group, since: t, last: t };
    },

    /** This step's text as the server stored it. No step of its own: nobody edited anything. */
    amend(next) {
      here().text = next;
      typing = null;
    },

    /**
     * Another document, as a step that can be undone. An untouched page has
     * nothing worth going back to, and neither has an unchanged workout that is
     * only being read again, so those are replaced.
     */
    replace(next, about) {
      const again = about?.row && about.row === here().doc.row;
      typing = null;
      if (!dirty() && (steps.length === 1 || again)) {
        Object.assign(here().doc, newDocument(next, about));
        here().text = next;
        steps = steps.slice(0, at + 1);
      } else {
        push({ text: next, doc: newDocument(next, about) });
      }
    },

    /** `{ from, to }`, the steps before and after, or null when there is none. */
    undo: () => go(-1),
    redo: () => go(1),

    /** A saved workout was deleted: no step may offer to save over it. */
    forget(id) {
      for (const { doc } of steps) if (doc.open?.id === id) Object.assign(doc, { open: null, saved: null });
    },

    toJSON() {
      const docs = [...new Set(steps.map((s) => s.doc))];
      return { docs, steps: steps.map((s) => [s.text, docs.indexOf(s.doc)]), at };
    },

    /** Take up where `toJSON` left off. False, and nothing changed, when it can't be read. */
    restore(kept) {
      const ok = Array.isArray(kept?.steps) && Array.isArray(kept.docs) && kept.steps[kept.at]
        && kept.steps.every((s) => typeof s?.[0] === 'string' && kept.docs[s[1]]);
      if (!ok) return false;
      const docs = kept.docs.map((d) => ({ ...newDocument(null), ...d }));
      steps = kept.steps.map(([t, d]) => ({ text: t, doc: docs[d] }));
      at = kept.at;
      typing = null;
      return true;
    },
  };
}

/** Where two texts part: the 1-based line in `after`, and where its change ends. */
export function changedAt(before, after) {
  const most = Math.min(before.length, after.length);
  let a = 0;
  while (a < most && before[a] === after[a]) a++;
  let z = 0;
  while (z < most - a && before[before.length - 1 - z] === after[after.length - 1 - z]) z++;
  return { line: after.slice(0, a).split('\n').length, end: after.length - z };
}

/**
 * The workout an address carries as text, `#<source>`, as on a board's: from the front page's box,
 * or from the board with changes. Empty when there is none, or it was cut short on the way.
 */
export function handedOver(hash) {
  // A board's may end in `&division=`, and `&` in the text is escaped.
  try { return decodeURIComponent(hash.slice(1).split('&')[0]).trimEnd(); } catch { return ''; }
}

/** A short mark of a text, to tell whether a saved workout still has the one it was read with. */
export function markOf(source) {
  let h = 5381;
  for (const c of source.replace(/\r\n?/g, '\n').trimEnd()) h = (Math.imul(h, 33) ^ c.codePointAt(0)) >>> 0;
  return h.toString(36);
}

const TAB = 'wdl.edit';
const DRAFTS = 'wdl.drafts';
const MOST_DRAFTS = 10;

/**
 * The draft, in two places. `sessionStorage` has the tab's own steps, so a
 * reload changes nothing, not even what can be undone. `localStorage` has the
 * unsaved text of each tab, for when the tab itself is gone. One slot for each
 * tab, or two tabs open at once would write over each other.
 *
 * What was written signed in belongs to that account, also after signing out,
 * and is not given to another one on the same device. A tab shows its own steps
 * while signed out, because a sign-in that ran out must not take work with it; a
 * new tab doesn't. What was written signed out is anyone's.
 */
export function draftStore({ tab, device, owner, now = Date.now, id = () => Math.random().toString(36).slice(2) }) {
  const read = (from, key) => { try { return JSON.parse(from().getItem(key)); } catch { return null; } };
  const write = (to, key, value) => { try { to().setItem(key, JSON.stringify(value)); } catch { /* full, or refused */ } };
  const theirs = (doc) => doc?.owner != null && doc.owner !== owner();
  let slot = null;

  return {
    /** Write it all down. `page` is the address's own workout, if it names one. */
    keep(history, page) {
      slot ??= id();
      const steps = history.toJSON();
      if (owner()) for (const doc of steps.docs) doc.owner = owner();
      write(tab, TAB, { slot, page, history: steps });
      const drafts = read(device, DRAFTS) ?? {};
      if (!history.dirty && !(slot in drafts)) return;
      delete drafts[slot];
      if (history.dirty) {
        drafts[slot] = { at: now(), history: { docs: [history.doc], steps: [[history.text, 0]], at: 0 } };
        const old = Object.keys(drafts).sort((a, b) => drafts[b].at - drafts[a].at).slice(MOST_DRAFTS);
        for (const key of old) delete drafts[key];
      }
      write(device, DRAFTS, drafts);
    },

    /** What this tab had, before a reload or a sign-in: `{ page, history }`. */
    reopen() {
      const kept = read(tab, TAB);
      if (!Array.isArray(kept?.history?.steps)) return null;
      const { docs, steps, at } = kept.history;
      const ours = (step) => !owner() || !theirs(docs?.[step?.[1]]);
      if (!steps[at] || !ours(steps[at])) return null;
      slot = kept.slot;
      return { page: kept.page, history: { docs, steps: steps.filter(ours), at: steps.slice(0, at).filter(ours).length } };
    },

    /** The newest draft a closed tab left. This tab has it from now on. */
    pickUp() {
      const drafts = read(device, DRAFTS) ?? {};
      const [key] = Object.keys(drafts).filter((k) => !theirs(drafts[k].history?.docs?.[0]))
        .sort((a, b) => drafts[b].at - drafts[a].at);
      if (!key) return null;
      slot = key;
      return drafts[key].history;
    },
  };
}
