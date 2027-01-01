/**
 * Sessions saved to an account (DEC-051): the store that must never lose one,
 * the client against the mock `/api`, and what the sessions page makes of them.
 * The collection's rules are checked against a real PocketBase when their
 * migration changes (pb_migrations/README.md).
 */
import { mkdtempSync, mkdirSync, copyFileSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { formatResult, forOthers, parseResult, resultData } from '../src/result.ts';
import { parse } from '../src/parse.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { movementRecords } from '../src/weights.ts';
import { movementLookup, sameMovement } from '../src/variants.ts';
import { canonicalRegistry, defaultRegistry } from '../src/registry.ts';
// @ts-ignore plain .js and .mjs with no types
import { createMockApi } from '../../../scripts/mock-api.mjs';
// @ts-ignore
import { sessionStore } from '../../../apps/shared/session-store.js';
// @ts-ignore
import { cuesDone, merge, overTime, savedId, titleOf, workoutKey, workoutLink } from '../../../apps/shared/session-model.js';
// @ts-ignore
import { keep } from '../../../apps/display/keep.js';
// @ts-ignore
import { levels } from '../../../apps/display/stats.js';
// @ts-ignore
import { timesOf } from '../../../apps/display/session.js';
// @ts-ignore
import { boxText, explain, roundTime, timeText } from '../../../apps/shared/times-view.js';

// --- the store -------------------------------------------------------------------

const box = (refuse = false) => {
  const held: Record<string, string> = {};
  const no = () => { if (refuse) throw new Error('refused'); };
  return {
    held,
    getItem: (k: string) => { no(); return held[k] ?? null; },
    setItem: (k: string, v: string) => { no(); held[k] = v; },
    removeItem: (k: string) => { no(); delete held[k]; },
  };
};
const one = { sessionId: 's1', at: '2026-12-27T23:05:00.000Z', source: 'result: x' };

const got: Record<string, unknown> = {};
{
  const storage = box();
  let who = 'ann';
  let fail: Error | undefined = new Error('offline');
  const sent: any[] = [];
  const store = sessionStore({ user: () => who, storage: () => storage, send: async (e: any) => { if (fail) throw fail; sent.push(e); return e; } });
  got.failed = await store.save(one).catch((e: any) => [e.message, e.kept]);
  await store.save({ ...one, source: 'result: y' }).catch(() => {});
  got['one entry, the newest'] = store.waiting().map((e: any) => e.source);
  fail = undefined;
  who = 'bob';
  got['another account sees'] = store.waiting().length;
  got['another account sends'] = (await store.flush()).sent.length;
  who = 'ann';
  got['its owner sends'] = (await store.flush()).sent.length;
  got['what was sent'] = sent;
  got['left on the device'] = Object.keys(storage.held);

  // Changed while the first was on its way.
  let release = () => {};
  const slow = sessionStore({ user: () => 'ann', storage: () => storage, send: () => new Promise<void>((r) => { release = r; }) });
  const first = slow.save(one);
  const letGo = release;
  slow.save({ ...one, source: 'result: later' });
  letGo();
  await first;
  got['the later change still waits'] = slow.waiting().map((e: any) => e.source);

  // Two wait, and the second is saved anew while the first is on its way (DEC-065).
  {
    const kept = box();
    const calls: any[] = [];
    let answer: (e: any) => any = () => { throw new Error('offline'); };
    const s = sessionStore({ user: () => 'ann', storage: () => kept, send: async (e: any, how: any) => { calls.push([e.sessionId, e.source, how.again]); return answer(e); } });
    await s.save(one).catch(() => {});
    await s.save({ ...one, sessionId: 's2' }).catch(() => {});
    let go = () => {};
    answer = (e) => (e.sessionId === 's1' ? new Promise((r) => { go = () => r({}); }) : {});
    calls.length = 0;
    const flushing = s.flush();
    await s.save({ ...one, sessionId: 's2', source: 'result: new' });
    go();
    got['what waited is not sent over what was saved since'] = [(await flushing).sent.length, [...calls], s.waiting()];

    answer = () => { throw Object.assign(new Error('gone'), { deleted: true }); };
    kept.setItem('wdl.sessions.waiting', JSON.stringify([{ owner: 'ann', ...one }]));
    got['deleted meanwhile'] = [await s.flush(), s.waiting()];
  }

  {
    const both = box();
    both.setItem('wdl.sessions.waiting', JSON.stringify([{ owner: 'ann', ...one }, { owner: 'bob', ...one }]));
    sessionStore({ user: () => 'ann', storage: () => both, send: async () => {} }).dropAll();
    got['what waits of a deleted account'] = JSON.parse(both.getItem('wdl.sessions.waiting')!).map((e: any) => e.owner);
  }

  const refused = sessionStore({ user: () => 'ann', storage: () => box(true), send: async () => { throw new Error('offline'); } });
  got['storage refused'] = await refused.save(one).catch((e: any) => e.kept);
}

// --- the client, against the mock --------------------------------------------------

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = mkdtempSync(join(tmpdir(), 'wdl-sessions-'));
mkdirSync(join(tmp, 'fixtures'));
copyFileSync(join(root, 'fixtures/users.json'), join(tmp, 'fixtures/users.json'));
{
  // Other people's sessions, for the ones of one workout (DEC-070): the text others see as the core writes it.
  const [hyrox, tabata] = ['org0hyrox000001', 'org0tabata00001'];
  const did = (owner: string, workout: string, over = {}) => ({
    owner, shared: formatResult(forOthers(parseResult(`result:${workout}\ndate: 2026-12-27 18:05\nsnapshot:\n  result: crossfit:fran\n  - 10 Burpees\n`))), ...over,
  });
  writeFileSync(join(tmp, 'fixtures/sessions.local.json'), JSON.stringify({ records: [
    did(hyrox, ' crossfit:fran'), did(hyrox, ' crossfit:fran'), did(tabata, ' crossfit:fran'),
    did(tabata, ' crossfit:fran', { shared: '' }), did(tabata, ' crossfit:fran', { deleted: '2026-12-29' }),
    did(tabata, ' crossfit:fran-2'), did(tabata, ' x:crossfit:fran'), did(tabata, ''),
  ].map((r, i) => ({ id: `other${i}`, sessionId: `o${i}`, at: '', source: 'result: x', deleted: '', ...r })) }));
}
const api = createMockApi(tmp);
const server = createServer(async (req, res) => {
  if (!await api(req, res, new URL(req.url!, 'http://x'))) { res.writeHead(404); res.end(); }
});
await new Promise<void>((r) => server.listen(0, r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const g = globalThis as any;
const was = { location: g.location, localStorage: g.localStorage, fetch: g.fetch };
try {
  g.location = { origin: base };
  g.localStorage = box();
  g.localStorage.setItem('wdl.pb-auth', JSON.stringify({ token: 't', record: { id: 'u_mock_chris_0001', handle: 'sam' } }));
  g.fetch = (u: string, o: any) => was.fetch(String(u).startsWith('/') ? base + u : u, o);
  // @ts-ignore a query, so this is a client of its own and not listing.test's
  const pb: any = await import('../../../apps/shared/pocketbase.js?sessions');
  got['of one workout'] = [(await pb.listWorkoutSessions('crossfit:fran')).map((r: any) => r.id), await pb.countWorkoutSessions('crossfit:fran')];
  got['of another'] = await Promise.all(['crossfit:fran-2', 'crossfit:fra', 'crossfit:helen'].map((id) => pb.countWorkoutSessions(id)));
  {
    const calm = g.fetch;
    let sent: string[] = [];
    g.fetch = (u: string, o: any) => { sent.push(String(u)); return calm(u, o); };
    got['not an ID'] = [await Promise.all(['%:%', 'crossfit:%', 'a:b" || id!="', 'fran', ''].map(async (id) => (await pb.listWorkoutSessions(id)).length)), sent.length];
    await pb.countWorkoutSessions('crossfit:fran');
    got['a % on the way'] = [sent.length, sent.some((u) => /%25/.test(u))];
    g.fetch = calm;
  }
  const a = await pb.saveSession(one);
  const b = await pb.saveSession({ ...one, source: 'result: z' });
  got['saved twice, one row'] = [a.id === b.id, (await pb.listSessions()).map((r: any) => r.source)];
  {
    // The account has `rich`; a watch sends it bare, through the queue and all.
    const rows = async () => (await pb.listSessions()).filter((r: any) => r.sessionId === 'w').map((r: any) => r.source);
    const queue = box();
    let down = false;
    const store = sessionStore({ user: () => 'ann', storage: () => queue, send: async (e: any) => { if (down) throw new Error('offline'); return pb.saveSession(e); } });
    const w = { ...one, sessionId: 'w' };
    await store.save({ ...w, source: 'bare', over: [] });
    await store.save({ ...w, source: 'rich', over: ['bare'] });
    const again = await store.save({ ...w, source: 'bare', over: [] }).catch((e: any) => e.there?.source);
    got['sent again'] = [again, await rows(), store.waiting().length];
    down = true;
    await store.save({ ...w, source: 'bare', over: [] }).catch(() => {});
    down = false;
    got['and from the queue'] = [(await store.flush()).failed.map((f: any) => f.error.there?.source), await rows()];
    store.drop('w');
    // One with weights waits, and it is sent again.
    down = true;
    await store.save({ ...w, source: 'heavy', over: ['rich'] }).catch(() => {});
    const over = await store.save({ ...w, source: 'bare', over: [] }).catch((e: any) => e.there?.source);
    down = false;
    got['over one that waits'] = [over, store.waiting().map((e: any) => e.source)];
    store.drop('w');
    // The first try got there and its answer did not; then it was changed here.
    await pb.saveSession({ ...w, source: 'typed 1', over: ['rich'] });
    down = true;
    await store.save({ ...w, source: 'typed 1', over: ['rich'] }).catch(() => {});
    await store.save({ ...w, source: 'typed 2', over: ['rich', 'typed 1'] }).catch(() => {});
    down = false;
    await store.flush();
    got['its own earlier try'] = await rows();
    await pb.removeSession((await pb.listSessions()).find((r: any) => r.sessionId === 'w').id);
  }
  await Promise.all([1, 2, 3].map(() => pb.saveSession({ ...one, sessionId: 's2' })));
  got['three at once, one row'] = (await pb.listSessions()).filter((r: any) => r.sessionId === 's2').length;
  // Shared, corrected by somebody who only knows it is saved, made private elsewhere, and corrected again (DEC-065).
  // `textForOthers` from the source: the suite runs before there is a build to import `share.js` with.
  const textForOthers = (source: string) => formatResult(forOthers(parseResult(source)));
  await pb.updateHandle('sam-ple');
  const sees = async () => (await pb.listPublicSessions(pb.currentHandle())).map((r: any) => r.source);
  got['nobody sees a private one'] = await sees();
  const dated = 'result: x\ndate: 2026-12-27 18:05\nnotes: mine\n';
  const save = (over: object) => pb.saveSession({ ...one, source: dated, others: textForOthers(dated), ...over });
  await save({ share: true, shared: 'x' });
  got['a save shows it to nobody'] = await sees();
  await pb.shareSession(a.id, textForOthers);
  got['what others see'] = await sees();
  await save({ source: dated.replace('x', 'y'), others: textForOthers(dated.replace('x', 'y')) });
  got['a correction reaches them'] = await sees();
  await pb.shareSession(a.id);
  await save({});
  got['private again, and still private when corrected'] = await sees();
  // Made private in the moment between looking it up and saving a correction of it.
  await pb.shareSession(a.id, textForOthers);
  const calm = g.fetch;
  g.fetch = async (u: string, o: any) => { if (o.method === 'PATCH') { g.fetch = calm; await pb.shareSession(a.id); } return calm(u, o); };
  await save({});
  got['made private just before'] = await sees();
  // The other way about: made public in the moment before a correction that took it for private, and after one that did.
  g.fetch = async (u: string, o: any) => { if (o.method === 'PATCH') { g.fetch = calm; await pb.shareSession(a.id, textForOthers); } return calm(u, o); };
  await save({ source: dated.replace('x', 'z'), others: textForOthers(dated.replace('x', 'z')) });
  got['made public just before'] = await sees();
  await pb.shareSession(a.id);
  g.fetch = async (u: string, o: any) => { if (o.method === 'PATCH') { g.fetch = calm; await save({}); } return calm(u, o); };
  await pb.shareSession(a.id, textForOthers);
  got['corrected while it was made public'] = await sees();
  await pb.shareSession(a.id);
  // The page that shares it may hold an older one than the server.
  await save({ source: dated.replace('x', 'newer') });
  got['shared as it is now'] = (await pb.shareSession(a.id, textForOthers)).shared;
  got['one, by its id'] = (await pb.getPublicSession(a.id)).handle === pb.currentHandle();
  got['the setting'] = [pb.canShare(), await pb.refreshAuth().then(() => [pb.canShare(), pb.sharesByDefault()]), await pb.shareByDefault(true).then(pb.sharesByDefault)];
  await pb.removeSession(a.id);
  {
    // Deleted on another device between looking it up and saving a correction of it.
    const was = await pb.saveSession({ ...one, sessionId: 'crossed' });
    const calm = g.fetch;
    g.fetch = async (u: string, o: any) => { if (o.method === 'PATCH') { g.fetch = calm; await pb.removeSession(was.id); } return calm(u, o); };
    const said = await pb.saveSession({ ...one, sessionId: 'crossed', source: 'notes: again' }).catch((e: any) => e.deleted);
    got['a save that crossed with it'] = [said, JSON.parse(readFileSync(join(tmp, 'fixtures/sessions.local.json'), 'utf8')).records.find((r: any) => r.id === was.id).source];
  }
  const stored = () => JSON.parse(readFileSync(join(tmp, 'fixtures/sessions.local.json'), 'utf8')).records;
  {
    const { source, shared, at, deleted } = stored().find((r: any) => r.id === a.id);
    got['what is left of a deleted one'] = [source, shared, at !== one.at && at === deleted];
  }
  got['deleted, for others'] = [await sees(), await pb.getPublicSession(a.id).catch((e: any) => e.status)];
  got['deleted'] = (await pb.listSessions()).map((r: any) => r.sessionId);
  got['sent again after it was deleted'] = [await pb.saveSession({ ...one, others: 'o' }, { again: true }).catch((e: any) => e.deleted), await sees()];
  for (let i = 0; i < 205; i++) await pb.saveSession({ ...one, sessionId: `many-${i}` });
  got['more than a page'] = (await pb.listSessions()).length;
  {
    // Another tab signed in as somebody else between the press and the delete: nobody's account goes.
    const calm = g.fetch;
    const mine = g.localStorage.getItem('wdl.pb-auth');
    const asked: string[] = [];
    g.fetch = async (u: string, o: any) => {
      asked.push(o.method);
      return String(u).includes('auth-refresh') ? new Response(JSON.stringify({ token: 't2', record: { id: 'somebody', handle: 'else' } }), { status: 200 }) : calm(u, o);
    };
    got['somebody else by then'] = [await pb.deleteAccount().catch((e: any) => e.auth), asked.includes('DELETE')];
    g.fetch = calm;
    g.localStorage.setItem('wdl.pb-auth', mine);
    // @ts-ignore as above
    const again: any = await import('../../../apps/shared/pocketbase.js?sessions-leave');
    const id = again.currentUser().id;
    const theirs = () => stored().filter((r: any) => r.owner === id).length;
    const before = theirs();
    got['the account'] = [before > 200, await again.deleteAccount() === id, theirs(), again.currentUser(), stored().length, await again.deleteAccount().catch((e: any) => e.auth)];
  }
  pb.signOut();
  got['signed out'] = await pb.saveSession(one).catch((e: any) => e.auth);

  // A sign-in that ran out, as PocketBase answers it: lists are empty, a create is
  // the bare 400, and the check is a 401. Asked about itself, the check used to
  // ask itself again without end.
  for (const act of ['refreshAuth', 'saveSession']) {
    let asked = 0;
    g.localStorage.setItem('wdl.pb-auth', JSON.stringify({ token: 'old', record: { id: 'me' } }));
    g.fetch = async (u: string, o: any) => {
      if (++asked > 20) throw new Error('asking for ever');
      const [status, body] = u.includes('auth-refresh') ? [401, { data: {} }]
        : o.method === 'POST' ? [400, { data: {} }] : [200, { items: [], totalPages: 0 }];
      return new Response(JSON.stringify(body), { status: status as number });
    };
    // @ts-ignore as above
    const old: any = await import(`../../../apps/shared/pocketbase.js?old-${act}`);
    const said = await old[act](one).catch((e: any) => e.auth ?? e.message);
    got[`run out, ${act}`] = [said, old.currentUser(), asked];
  }
} finally {
  Object.assign(g, was);
  server.close();
}

describe('sessions — saving one never loses it', () => {
  it('says what went wrong, and that it is kept', () => eq(got.failed, ['offline', true]));
  it('keeps the newest of one session', () => eq(got['one entry, the newest'], ['result: y']));
  it('is not another account’s to see or send', () => eq([got['another account sees'], got['another account sends']], [0, 0]));
  it('is sent once its owner is back', () => eq([got['its owner sends'], got['what was sent']], [1, [{ ...one, source: 'result: y' }]]));
  it('leaves the device once it is saved', () => eq(got['left on the device'], []));
  it('a change made while it was on its way still waits', () => eq(got['the later change still waits'], ['result: later']));
  it('says when the browser will not keep it', () => eq(got['storage refused'], false));
});

describe('sessions — everyone’s of one workout', () => {
  it('are the public ones with its ID, and as many people as did them', () => {
    eq(got['of one workout'], [['other0', 'other1', 'other2'], { sessions: 3, people: 2 }]);
  });
  it('and not of one whose ID only starts the same', () => {
    eq(got['of another'], [{ sessions: 1, people: 1 }, { sessions: 0, people: 0 }, { sessions: 0, people: 0 }]);
  });
  it('asked without a %, which the live site answers with an error', () => eq(got['a % on the way'], [1, false]));
  it('nothing is asked for what can’t be an ID', () => eq(got['not an ID'], [[0, 0, 0, 0, 0], 0]));
});

describe('sessions — showing one to everyone', () => {
  it('starts with nobody', () => eq(got['nobody sees a private one'], []));
  it('without the notes or the time of day', () => eq(got['what others see'], ['result: x\ndate: 2026-12-27\n']));
  it('a correction reaches them', () => eq(got['a correction reaches them'], ['result: y\ndate: 2026-12-27\n']));
  it('one made private elsewhere is not shown again by a correction', () => eq(got['private again, and still private when corrected'], []));
  it('a save shows it to nobody, whatever comes with it', () => eq(got['a save shows it to nobody'], []));
  it('nor by one that crossed with it', () => eq(got['made private just before'], []));
  it('a correction that crosses with it reaches others too', () => eq([got['made public just before'], got['corrected while it was made public']], [['result: z\ndate: 2026-12-27\n'], ['result: x\ndate: 2026-12-27\n']]));
  it('is shown as the server has it, not as an old page does', () => eq(got['shared as it is now'], 'result: newer\ndate: 2026-12-27\n'));
  it('a deleted one is not brought back by a save that waited', () => eq(got['sent again after it was deleted'], [true, []]));
  it('a brace somebody typed does not pull the notes into the score', () => {
    eq(formatResult(forOthers(parseResult('result: x\nscore: 5 {rx\nnotes: knee hurt\n'))), 'result: x\nscore: 5 {rx\n');
  });
  it('what waited is not sent over what was saved since', () => eq(got['what waited is not sent over what was saved since'], [1, [['s1', 'result: x', true], ['s2', 'result: new', false]], []]));
  it('one deleted elsewhere waits no more', () => eq(got['deleted meanwhile'], [{ sent: [], failed: [] }, []]));
  it('opens by its id, under its handle', () => eq(got['one, by its id'], true));
  it('a deleted one is gone', () => eq(got['deleted, for others'], [[], 404]));
  it('nothing to do with sharing until the server has the setting', () => eq(got['the setting'], [false, [true, false], true]));
  it('leaves out who, the notes, the slot and the clock time, and keeps what was done', () => {
    const source = 'result: a:b\ndate: 2026-12-27 18:05\nathlete: Ann\ndivision: rx\nslot: mondays\nscore: 1:00\npaused: 0:10\nnotes: knee hurt\n\nloads:\n  - Thruster @ 95lb\n\ntimes:  // 1:00 in all\n  - 21 Thrusters in 1:00\n\nsnapshot:\n  # T\n\n  - 21 Thrusters\n';
    eq(formatResult(forOthers(parseResult(source))), source.replace(' 18:05', '').replace(/(athlete|slot|notes): .*\n/g, ''));
  });
});

describe('sessions — the client', () => {
  it('the same session saved again is the same row', () => eq(got['saved twice, one row'], [true, ['result: z']]));
  it('nor over what waits on this device', () => eq(got['over one that waits'], ['heavy', ['heavy']]));
  it('one from a watch is not saved over what the account has more of', () => eq(got['sent again'], ['rich', ['rich'], 0]));
  it('nor when it waited for a connection', () => eq(got['and from the queue'], [['rich'], ['rich']]));
  it('but its own earlier try is no other version', () => eq(got['its own earlier try'], ['typed 2']));
  it('and from three tabs at once', () => eq(got['three at once, one row'], 1));
  it('a deleted one is gone from the list', () => eq(got.deleted, ['s2']));
  it('the list goes past one page', () => eq(got['more than a page'], 206));
  it('signed out, it says so', () => eq(got['signed out'], 'signed-out'));
  it('a sign-in that ran out is asked about once', () => eq(got['run out, refreshAuth'], [null, null, 1]));
  it('and a save with it says to sign in again', () => eq(got['run out, saveSession'], ['expired', null, 3]));
});

describe('sessions — deleting really deletes', () => {
  it('nothing of a session is left but that it was there', () => eq(got['what is left of a deleted one'], ['-', '', true]));
  it('nor is it filled again by a save that crossed with it', () => eq(got['a save that crossed with it'], [true, '-']));
  it('an account goes with all it has, and nobody else’s does', () => eq(got['the account'], [true, true, 0, null, 8, 'expired']));
  it('but not when somebody else is signed in by then', () => eq(got['somebody else by then'], ['expired', false]));
  it('and what waited here to be saved to it goes, not what another account has waiting', () => eq(got['what waits of a deleted account'], ['bob']));
});

// --- what the page makes of them ---------------------------------------------------

const record = (body: string, snapshot: string) => parseResult(`${body}\n\nsnapshot:\n${snapshot.split('\n').map((l) => (l ? `  ${l}` : l)).join('\n')}\n`);
const squat = (n: number) => `# Back squat\n5 sets:\n  - 5 Back Squat @ ${n}lb\n  rest 3min`;

describe('sessions — the same workout, done again', () => {
  it('an id is enough', () => {
    eq(workoutKey(record('result: crossfit:fran', '# Fran\n10 Pull-Ups')), workoutKey(record('result: crossfit:fran', '# Fran\n10 Pull-Up')));
  });
  it('without one, more weight is still the same workout', () => {
    eq(workoutKey(record('result:', squat(225))) === workoutKey(record('result:', squat(235))), true);
  });
  it('and the same title over other work is not', () => {
    eq(workoutKey(record('result:', '# WOD\n10 Burpees')) === workoutKey(record('result:', '# WOD\n10 Pull-Ups')), false);
  });
  it('is called by its title, its id, or its first line', () => {
    eq([
      titleOf(record('result: crossfit:fran', '# Fran\n10 Pull-Ups')),
      titleOf(parseResult('result: crossfit:fight-gone-bad\n')),
      titleOf(record('result:', 'AMRAP 10min:\n  - 10 Burpees')),
    ], ['Fran', 'fight gone bad', 'AMRAP 10min:']);
  });
});

describe('sessions — side by side', () => {
  const fran = (loads: string, times: string) => resultData(parseResult(`result: crossfit:fran\n${loads}times:\n${times}`));
  const list = [
    { id: 'b', score: '1:55', data: fran('', '  round 1 of 2:\n    together in 1:00:\n      - 21 Thrusters\n      - 21 Pull-Ups\n  round 2 of 2:\n    - 15 Thrusters in 0:30\n    - 15 Pull-Ups in 0:25\n') },
    { id: 'a', score: '1:50', data: fran('loads:\n  - Thruster @ 75lb, 65lb\n', '  round 1 of 2:\n    - 21 Thrusters in 0:40\n    - 21 Pull-Ups in 0:20\n  round 2 of 2:\n    - 15 Thrusters in 0:30\n    - 15 Pull-Ups in 0:20\n') },
  ];
  const all = overTime(list);
  it('a column for each movement', () => eq(all.movements, ['Thruster', 'Pull-Up']));
  it('a movement’s time over the session, and its weight', () => {
    eq(all.rows[1].movements, [{ used: '75lb, 65lb', seconds: 70, about: 0, shared: false, skipped: false, missed: 0 }, { used: '', seconds: 40, about: 0, shared: false, skipped: false, missed: 0 }]);
  });
  it('says when part of it was only timed together', () => {
    eq(all.rows[0].movements.map((m: any) => [m.seconds, m.shared]), [[30, true], [25, true]]);
  });
  it('and tells what was skipped from what was timed together', () => {
    const [row] = overTime([{ id: 'c', score: '', data: fran('', '  together in 0:02, skipped:\n    round 1 of 2:\n      - 21 Thrusters\n      - 21 Pull-Ups\n  round 2 of 2:\n    - 15 Thrusters in 0:30\n    - 15 Pull-Ups in 0:01, skipped\n') }]).rows;
    eq([row.movements.map((m: any) => [m.shared, m.skipped]), row.rounds.map((r: any) => r.skipped)], [[[false, false], [false, true]], [true, false]]);
  });
  it('and a column for each round', () => eq([all.rounds, all.rows.map((r: any) => r.rounds.map((x: any) => x.seconds))], [[1, 2], [[60, 55], [60, 50]]]));
});

describe('sessions — the list', () => {
  it('shows what the account has, where a watch\'s bare one waits beside it', () => {
    const at = '2026-12-10T10:00:00.000Z';
    const list = (over: string[]) => merge([{ id: 'r', sessionId: 'watch-1', at, source: 'rich' }], [{ sessionId: 'watch-1', at, source: 'typed', over }])
      .map((s: any) => [s.source, s.waiting]);
    eq([list([]), list(['rich'])], [[['rich', false]], [['typed', true]]]);
  });
  const row = (id: string, sessionId: string, at: string) => ({ id, sessionId, at, source: `${id}` });
  it('is newest first, with what waits on the device in its place', () => {
    const list = merge(
      [row('r1', 'a', '2026-12-01 10:00:00.000Z'), row('r2', 'b', '2026-12-20 10:00:00.000Z')],
      [{ sessionId: 'c', at: '2026-12-10T10:00:00.000Z', source: 'new' }, { sessionId: 'a', at: '2026-12-01T10:00:00.000Z', source: 'changed' }],
    );
    eq(list.map((s: any) => [s.sessionId, s.id, s.source, s.waiting]), [['b', 'r2', 'r2', false], ['c', '', 'new', true], ['a', 'r1', 'changed', true]]);
  });
});

// --- a weight and its movement ------------------------------------------------------

// The board writes a weight under the movement's own name, and the name can be in
// either list. Read back with one of them, it was found nowhere, and said nothing.
describe('sessions — a weight finds its movement again', () => {
  const look = movementRecords();
  const lookup = movementLookup();
  it('whatever name the workout used', () => {
    const lost: string[] = [];
    for (const e of [...defaultRegistry().entries, ...canonicalRegistry().entries]) {
      for (const name of [e.title, ...(e.aliases ?? [])]) {
        const kept = look(name)[0]?.title ?? name;
        if (!sameMovement(kept, name, lookup)) lost.push(`${name} -> ${kept}`);
      }
    }
    eq(lost, []);
  });
  it('and is on its line of the data', () => {
    const { movements } = resultData(parseResult('result: x\nloads:\n  - Kettlebell Deadlift @ 53lb\ntimes:\n  - 10 KB Deadlifts in 0:40\n  - 5 Burpees in 0:20\n'));
    eq(movements.map((m) => m.used?.weight ?? null), [53, null]);
  });
  it('whatever works a record out loads both lists', () => {
    const apps = join(root, 'apps');
    const pages = readdirSync(apps).filter((d) => d === 'shared' || existsSync(join(apps, d, 'index.html'))).map((d) => ({
      name: d, code: readdirSync(join(apps, d)).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(apps, d, f), 'utf8')).join('\n'),
    })).filter((p) => /\bresultData\(/.test(p.code));
    eq(pages.map((p) => p.name), ['display', 'shared']);
    for (const p of pages) {
      for (const list of ['registry/movements.json', 'registry/movements.canonical.json']) ok(p.code.includes(`'../../${list}'`), `${p.name} loads ${list}`);
    }
  });
});

// --- the times, in words --------------------------------------------------------------

describe('sessions — a time that is not one movement’s own says so', () => {
  const words = (times: string) => {
    const data = resultData(parseResult(`result: x\ntimes:\n${times}`));
    const groups = [...new Set(data.movements.flatMap((m) => m.together?.group ?? []))];
    return {
      lines: data.movements.map((m) => timeText(m)),
      boxes: groups.map((n) => boxText(data.movements.filter((m) => m.together?.group === n), data)),
      rounds: data.rounds.map((_, i) => roundTime(i, data)),
    };
  };
  it('given once, in the box around them', () => {
    eq(words('  round 1 of 2:\n    - 10 Lunges in 0:30\n    together in 0:50:\n      - 10 Sit-Ups\n      - 5 Burpees\n'),
      { lines: ['0:30', '', ''], boxes: ['0:50'], rounds: ['1:20'] });
  });
  it('a round it runs across says which times it is in', () => {
    eq(words('  together in 0:12:\n    round 1 of 3:\n      - 10 Lunges\n      - 5 Burpees\n    round 2 of 3:\n      - 10 Lunges\n'
      + '  together in 0:17:\n    round 2 of 3:\n      - 5 Burpees\n    round 3 of 3:\n      - 10 Lunges\n'
      + '  round 3 of 3:\n    - 5 Burpees in 0:20\n'), {
      lines: ['', '', '', '', '', '0:20'], boxes: ['0:12', '0:17'],
      rounds: ['part of the 0:12', 'part of the 0:12 and the 0:17', 'partly in the 0:17'],
    });
  });
  it('a box with only some of them in it, as in one round on a phone, says part of', () => {
    const data = resultData(parseResult('result: x\ntimes:\n  together in 0:12:\n    round 1 of 2:\n      - 10 Lunges\n    round 2 of 2:\n      - 10 Lunges\n'));
    eq(boxText(data.movements.slice(0, 1), data), 'part of 0:12');
  });
  it('and it says why, first of all where most movements have no time of their own', () => {
    const said = (times: string) => {
      const was = g.document;
      const box = () => ({ kids: [] as any[], append(x: any) { this.kids.push(x); }, prepend(x: any) { this.kids.unshift(x); } });
      g.document = { createDocumentFragment: box, createElement: () => ({}) };
      try {
        const on = box();
        on.append('times');
        explain(on, resultData(parseResult(`result:\ntimes:\n${times}\nsnapshot:\n  - 10 Burpees\n`)));
        return on.kids.map((k) => (k === 'times' ? k : k.kids.map((n: any) => n.textContent.split(' ')[0]).join()));
      } finally { g.document = was; }
    };
    eq([
      said('  together in 0:20, skipped:\n    - 21 Thrusters\n    - 21 Pull-Ups\n'),
      said('  together in 0:16:\n    - 21 Thrusters\n    - 21 Pull-Ups\n  - 9 Thrusters in 0:04\n  - rest in 0:03\n  - rest in 0:03\n'),
      said('  together in 0:20:\n    - 21 Thrusters\n    - rest\n  - 5 Burpees in 0:20\n  - 5 Lunges in 0:01, skipped\n  - 10 Lunges in 0:20\n'),
      said('  - 10 Lunges in 0:20\n'),
      said('  - 10 Lunges in 0:20\n  - 5 Burpees in 0:00, skipped\n'),
    ], [['Skipped,WEX', 'times'], ['Movements,WEX', 'times'], ['times', 'Movements,Skipped,WEX'], ['times', ''], ['times', 'Skipped']]);
  });
  it('and nothing is left blank or marked with a sign', () => {
    const { lines, rounds } = words('  round 1 of 1:\n    - 5 Burpees in 0:01, skipped\n    - 10 Lunges in 0:20, unfinished\n');
    eq([lines, rounds], [['skipped', '0:20, unfinished'], ['0:21']]);
  });
});

describe('sessions — the way to the workout', () => {
  const of = (head: string) => savedId(parseResult(`${head}\nsnapshot:\n  - 10 Burpees\n`));
  const row = { id: 'r1', wdlId: 'crossfit:fran', title: 'Fran', source: '# Fran\n- 10 Burpees', owner: 'org0crossfit001', visibility: 'public' };
  it('an id with its owner in it can be looked up, and no other', () => {
    eq(['result: crossfit:fran', 'result:', 'result: tuesday', 'result: a b:c'].map(of), ['crossfit:fran', '', '', '']);
  });
  it('goes to its page under Browse, where Browse lists it', () => {
    eq(workoutLink(row, 'crossfit:fran'), { href: '../browse/?w=crossfit:fran', title: 'Fran', from: 'CrossFit' });
  });
  it('and to the board where it does not', () => {
    eq(workoutLink({ ...row, owner: 'me', wdlId: 'sam:legs', title: '' }, 'sam:legs'), { href: '../display/?w=sam%3Alegs', title: 'sam:legs', from: '' });
    eq(workoutLink({ ...row, visibility: 'private' }, 'r1').href, '../display/?w=r1');
  });
});

// --- correcting a saved one ------------------------------------------------------------

// The board knows which cue each movement was. A saved record has only its text, and
// the weights are asked for by cue, so the way back has to be the same for any workout.
describe('sessions — a saved record finds its way back to the workout', () => {
  /** Every cue in order, a section that repeats `laps` times, as the board marks it and as it comes back from the text. */
  const both = (source: string, laps: number) => {
    const { cues, cycles } = run(compile(parse(source).workout));
    const marks: any[] = [];
    for (let i = 0; i < cues.length;) {
      const c = cycles.find((x) => x.from === i);
      const to = c ? c.to ?? cues.length : i + 1;
      for (let lap = 0; lap < (c ? laps : 1); lap++) for (let k = i; k < to; k++) marks.push({ cue: k, lap, at: marks.length * 600, by: 'press' });
      i = to;
    }
    if (!marks.length) return undefined;
    const times = timesOf({ marks, end: { at: marks.length * 600, how: 'done' }, cues, levels: levels(cues, cycles) });
    const read = parseResult(formatResult({ ...parseResult('result: x'), times }));
    return {
      board: marks.filter((m) => cues[m.cue].kind === 'step').map((m) => [m.cue, m.lap]),
      record: cuesDone(cues, levels(cues, cycles), read.times).filter((d: any) => cues[d.cue].kind === 'step').map((d: any) => [d.cue, d.lap]),
    };
  };
  it('for every example workout, whatever comes round in it', () => {
    const wrong: string[] = [];
    let n = 0;
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const at = join(dir, e.name);
        if (e.isDirectory()) { walk(at); continue; }
        if (!e.name.endsWith('.wdl')) continue;
        const is = both(readFileSync(at, 'utf8'), 3);
        if (!is) continue;
        n++;
        if (JSON.stringify(is.board) !== JSON.stringify(is.record)) wrong.push(at.slice(root.length));
      }
    };
    walk(join(root, 'examples'));
    ok(n > 50, `${n} workouts`);
    eq(wrong, []);
  });
  it('a count that grows each round is still its own line', () => {
    const is = both('AMRAP 10min:\n  - 5 Burpees, +1 each round\n  - 10 Air Squats\n', 4)!;
    eq(is.record, is.board);
  });
  it('what was never reached comes last, and a line put in by hand is nobody\u2019s', () => {
    const { cues } = run(compile(parse('- 10 Burpees\n- 20 Lunges\n- 30 Sit-Ups\n').workout));
    eq(cuesDone(cues, levels(cues, []), parseResult('result: x\ntimes:\n  - 10 Burpees in 1:00\n  - 5 Yoga in 1:00\n  - 30 Sit-Ups in 1:00\n').times),
      [{ cue: 0, lap: 0 }, { cue: 2, lap: 0 }, { cue: 1, lap: 0 }]);
  });
});

describe('sessions — a correction and the board that still has the session', () => {
  const on = (f: () => void) => { const had = g.localStorage; g.localStorage = box(); try { f(); } finally { g.localStorage = had; } };
  const session = (id: string) => ({ id, source: 'w', record: 'old', savedAt: Date.now(), account: { saved: { owner: 'ann', source: 'old' }, want: false } });
  it('is taken by the session on the board, and by the one put away', () => on(() => {
    keep.save(session('a'));
    keep.save(session('b'));
    const saved = { owner: 'ann', source: 'new' };
    keep.correct('a', 'new', saved);
    keep.correct('b', 'new', saved);
    eq([keep.changed('b').corrected, keep.changed('b').account], ['new', { saved, want: false }]);
    eq(keep.latest(session('a')).corrected, 'new');
  }));
  it('one that was put away, brought back and typed in is the one on the board', () => on(() => {
    keep.putAway(session('a'));
    keep.save({ ...session('a'), record: 'typed' });
    eq(keep.latest(session('a')).record, 'typed');
  }));
  it('one that another text took from the board says so, and one that was reset does not', () => on(() => {
    const going = { ...session('a'), record: 'typed' };
    keep.save(going);
    keep.putAway(going, true);
    eq([keep.current(), keep.aside().id, keep.aside().left], [null, 'a', true]);
    keep.putAway(going);
    eq(keep.aside().left, false);
  }));
  it('one that came back to the board is not offered a second time', () => on(() => {
    const going = { ...session('a'), record: 'typed' };
    keep.putAway(going, true);
    keep.save(going);
    eq(keep.aside(), null);
  }));
  it('one that has not reached the account is still to be saved there', () => on(() => {
    keep.save(session('a'));
    keep.correct('a', 'new', undefined);
    eq(keep.changed('a').account.saved.source, 'old');
  }));
  it('one only made public or private keeps what was typed on the board since', () => on(() => {
    keep.save({ ...session('a'), account: { want: false } });
    keep.saved('a', { owner: 'ann', source: 'sent' });
    const kept = keep.changed('a');
    eq([kept.corrected, kept.record, kept.account], [undefined, 'old', { want: false, saved: { owner: 'ann', source: 'sent' } }]);
    keep.correct('a', 'new', undefined);
    keep.saved('a', { owner: 'ann', source: 'new' });
    eq(keep.changed('a').corrected, 'new');
  }));
  it('one deleted there is off the board too, and the other one stays', () => on(() => {
    keep.save(session('a'));
    keep.save(session('b'));
    keep.drop('a');
    eq([keep.latest({ id: 'a' }), keep.current().id], [{ id: 'a' }, 'b']);
    keep.drop('b');
    eq(keep.current(), null);
  }));
  it('and touches no other', () => on(() => {
    keep.save(session('a'));
    keep.correct('b', 'new', undefined);
    eq([keep.changed('a'), keep.changed('b'), keep.latest(session('c')).id], [null, null, 'c']);
  }));
});
