/**
 * Undo, and the draft kept on the device (`apps/shared/edit-history.js`,
 * DEC-055). The builder's own part is wiring; every rule about what must not be
 * lost, or saved over, is here.
 */
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore plain browser module with no types
import { editHistory, changedAt, draftStore, handedOver, markOf } from '../../../apps/shared/edit-history.js';

const clock = () => { const c: any = () => c.t; c.t = 0; return c; };
const fake = () => {
  const data = new Map<string, string>();
  return Object.assign(() => ({ getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } }), { data });
};
const row = (id: string) => ({ row: id, server: `@id me:${id}\n`, open: { id } });
/** What a reload does to it. */
const again = (h: any) => { const n = editHistory('start'); ok(n.restore(JSON.parse(JSON.stringify(h)))); return n; };

describe('undo — steps', () => {
  it('takes back each edit, and gives it back', () => {
    const h = editHistory('a');
    h.edit('b'); h.edit('c');
    eq(h.undo().to.text, 'b');
    eq(h.undo().to.text, 'a');
    eq(h.undo(), null);
    eq(h.redo().to.text, 'b');
    ok(h.canRedo && h.canUndo);
    h.edit('d');
    ok(!h.canRedo, 'an edit ends what could be redone');
    eq(h.undo().to.text, 'b');
  });
  it('makes no step of an edit that changed nothing', () => {
    const h = editHistory('a');
    h.edit('a');
    ok(!h.canUndo);
  });
  it('makes one step of typing in one place, until a pause', () => {
    const now = clock(); const h = editHistory('', { now });
    for (const t of ['1', '10', '10 r']) { h.edit(t, 'row 2'); now.t += 100; }
    now.t += 2000;
    h.edit('10 ro', 'row 2');
    h.edit('x', 'row 3');
    h.edit('y');
    h.edit('z', 'row 3');
    eq([h.undo(), h.undo(), h.undo(), h.undo(), h.undo()].map((s) => s.to.text), ['y', 'x', '10 ro', '10 r', '']);
  });
  it('does not make one step of a minute of steady typing', () => {
    const now = clock(); const h = editHistory('', { now });
    for (let i = 1; i <= 120; i++) { h.edit('x'.repeat(i), 'text'); now.t += 500; }
    ok(h.undo().to.text.length > 100);
  });
  it('starts a new step after undo, even in the same place', () => {
    const h = editHistory('a', { now: clock() });
    h.edit('ab', 'text'); h.undo(); h.redo(); h.edit('abc', 'text');
    eq(h.undo().to.text, 'ab');
  });
  it('keeps the last hundred', () => {
    const h = editHistory('0');
    for (let i = 1; i <= 300; i++) h.edit(String(i));
    let n = 0; while (h.undo()) n++;
    eq([n, h.text], [99, '201']);
  });
  it('keeps no more text than a browser will store', () => {
    const h = editHistory('0');
    for (let i = 1; i <= 90; i++) h.edit(String(i) + 'x'.repeat(20_000));
    ok(JSON.stringify(h).length < 450_000);
    ok(h.canUndo);
  });
  it('says where two texts part', () => {
    eq(changedAt('a\nb\nc\n', 'a\nc\n'), { line: 2, end: 2 });
    eq(changedAt('a\nc\n', 'a\nb\nc\n'), { line: 2, end: 4 });
    eq(changedAt('a\n', 'a\nb\n'), { line: 2, end: 4 });
    eq(changedAt('same', 'same'), { line: 1, end: 4 });
  });
});

describe('undo — documents', () => {
  it('shows the text as it was stored, without a step for it', () => {
    const h = editHistory('a');
    h.edit('b'); h.amend('b, stored'); h.edit('c');
    eq(h.undo().to.text, 'b, stored');
    eq(h.undo().to.text, 'a');
  });
  it('brings back which workout Save writes to', () => {
    const h = editHistory('start');
    h.replace('one', row('1')); h.edit('one!');
    h.replace('two', row('2'));
    eq(h.doc.open.id, '2');
    const back = h.undo();
    eq([back.to.text, h.doc.open.id, h.dirty], ['one!', '1', true]);
    eq(h.redo().to.doc.open.id, '2');
  });
  it('has nothing to go back to from an untouched page', () => {
    const h = editHistory('start');
    h.replace('one', row('1'));
    ok(!h.canUndo && !h.dirty);
  });
  it('reads an unchanged workout again without a step, and a changed one with', () => {
    const h = editHistory('start');
    h.edit('mine'); h.replace('one', row('1')); h.replace('one, newer', row('1'));
    eq(h.undo().to.text, 'mine');
    h.redo(); h.edit('changed'); h.replace('one, newest', row('1'));
    eq(h.undo().to.text, 'changed');
  });
  it('knows what is saved, whichever step you are on', () => {
    const h = editHistory('start');
    h.edit('a'); h.edit('b');
    const { doc } = h;
    h.replace('other');                                  // the save is still on its way
    Object.assign(doc, { open: { id: '1' }, saved: 'b' });
    eq(h.doc.open, null, 'the workout now open is not the one that was saved');
    h.undo(); ok(!h.dirty);
    h.undo(); ok(h.dirty); eq(h.doc.open.id, '1');
  });
  it('never saves over a workout that was deleted', () => {
    const h = editHistory('start');
    h.replace('one', row('1')); h.edit('one!'); h.replace('two', row('2'));
    h.forget('1');
    eq(h.doc.open.id, '2');
    h.undo(); eq(h.doc.open, null); ok(h.dirty);
  });
  it('survives being written down and read', () => {
    const h = editHistory('start');
    h.replace('one', row('1')); h.edit('one!'); h.replace('two', row('2')); h.undo();
    const n = again(h);
    eq([n.text, n.doc.open.id, n.dirty], ['one!', '1', true]);
    eq(n.redo().to.text, 'two');
    n.undo(); n.undo();
    n.doc.open.id = 'shared';
    n.redo(); eq(n.doc.open.id, 'shared', 'steps of one document still share it');
  });
  it('refuses what it can\'t read, and stays as it was', () => {
    const h = editHistory('start');
    for (const bad of [null, {}, { steps: [], docs: [], at: 0 }, { steps: [['a', 3]], docs: [{}], at: 0 }, { steps: [[1, 0]], docs: [{}], at: 0 }]) ok(!h.restore(bad));
    eq(h.text, 'start');
  });
});

describe('the draft kept on the device', () => {
  const setUp = () => {
    const device = fake(); let n = 0; const at = clock(); const who = { id: undefined as string | undefined };
    const open = (tab = fake()) => ({ tab, store: draftStore({ tab, device, owner: () => who.id, now: at, id: () => `t${++n}` }) });
    return { device, at, who, open };
  };
  const edited = (t: string) => { const h = editHistory('start'); h.edit(t); return h; };

  it('comes back in the same tab with its steps and its address', () => {
    const { open } = setUp(); const a = open();
    a.store.keep(edited('mine'), 'crossfit:fran');
    const kept = open(a.tab).store.reopen();
    eq(kept.page, 'crossfit:fran');
    eq(again(kept.history).undo().to.text, 'start');
  });
  it('comes back in a new tab when the old one is gone, once', () => {
    const { open } = setUp();
    open().store.keep(edited('mine'), null);
    const b = open(); eq(b.store.reopen(), null);
    const h = again(b.store.pickUp()); eq([h.text, h.dirty], ['mine', true]);
    h.doc.saved = h.text; b.store.keep(h, null);
    eq(open().store.pickUp(), null, 'saved, so there is nothing left to pick up');
  });
  it('keeps two tabs apart, and offers the newest first', () => {
    const { open, at } = setUp(); const a = open(); const b = open();
    a.store.keep(edited('a'), null); at.t++; b.store.keep(edited('b'), null);
    at.t++; a.store.keep(edited('a2'), null);
    eq(again(open().store.pickUp()).text, 'a2');
    eq(again(open(b.tab).store.reopen().history).text, 'b');
  });
  it('leaves other drafts alone when a workout is only looked at', () => {
    const { open } = setUp();
    open().store.keep(edited('a'), null);
    open().store.keep(editHistory('just looking'), 'x');
    eq(again(open().store.pickUp()).text, 'a');
  });
  it('keeps ten', () => {
    const { open, at } = setUp();
    for (let i = 0; i < 14; i++) { at.t++; open().store.keep(edited(String(i)), null); }
    const got = []; for (let d; (d = open()) && got.length < 20;) { const p = d.store.pickUp(); if (!p) break; const h = again(p); got.push(h.text); h.doc.saved = h.text; d.store.keep(h, null); }
    eq(got, ['13', '12', '11', '10', '9', '8', '7', '6', '5', '4']);
  });
  it('is not given to another account, or to a new tab signed out', () => {
    const { open, who } = setUp(); const a = open();
    who.id = 'ann'; const h = edited('ann\'s'); a.store.keep(h, null);
    who.id = undefined; a.store.keep(h, null);           // signed out, the tab still open
    eq(open().store.pickUp(), null);
    ok(open(a.tab).store.reopen(), 'her own tab still has it');
    who.id = 'bob';
    eq(open().store.pickUp(), null);
    eq(open(a.tab).store.reopen(), null);
    who.id = 'ann';
    eq(again(open().store.pickUp()).text, 'ann\'s');
  });
  it('goes with you when you sign in, without what someone else left in the tab', () => {
    const { open, who } = setUp(); const a = open();
    who.id = 'ann'; const h = edited('ann\'s'); a.store.keep(h, null);
    who.id = undefined; h.replace('start'); h.edit('bob\'s'); a.store.keep(h, null);
    who.id = 'bob';
    const n = again(open(a.tab).store.reopen().history);
    eq(n.text, 'bob\'s');
    const seen = [n.text]; while (n.undo()) seen.push(n.text);
    eq(seen, ['bob\'s', 'start']);
  });
  it('does without storage that is refused', () => {
    const no: any = () => { throw new Error('SecurityError'); };
    const s = draftStore({ tab: no, device: no, owner: () => undefined });
    s.keep(edited('a'), null);
    eq([s.reopen(), s.pickUp()], [null, null]);
  });
});

describe('a text handed over in the address', () => {
  const at = (source: string) => `#${encodeURIComponent(source)}`;
  it('is read as it was written, without the end of a line at its end', () =>
    eq(handedOver(at('# A & B\n\n10 Push-Ups\n')), '# A & B\n\n10 Push-Ups'));
  it('leaves out the division a board adds', () => eq(handedOver(`${at('10 Push-Ups')}&division=women`), '10 Push-Ups'));
  it('is nothing where there is none, or where it was cut short', () => eq([handedOver(''), handedOver('#'), handedOver('#10%20Push%E2%80')], ['', '', '']));
  it('knows the saved text it was made from, whatever its lines end in', () => {
    eq(markOf('10 Push-Ups\r\n20 Lunges\r\n'), markOf('10 Push-Ups\n20 Lunges'));
    ok(markOf('10 Push-Ups') !== markOf('12 Push-Ups'));
  });
  it('is a draft from the start, so a closed tab does not lose it', () => {
    const tab = fake(); const device = fake();
    const h = editHistory('start');
    h.replace('handed', { saved: null });
    ok(h.dirty && !h.canUndo);
    draftStore({ tab, device, owner: () => undefined }).keep(h, null);
    const n = editHistory('start');
    n.restore(draftStore({ tab: fake(), device, owner: () => undefined }).pickUp());
    eq(n.text, 'handed');
  });
});
