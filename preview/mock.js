(() => {
  const L = localStorage, KEY = 'mock-db', SEED = {"users":[{"id":"me","handle":"sam","name":"Sam","email":"sam@example.com","admin":true,"shareSessions":false,"blocked":false},{"id":"robin","handle":"robin"},{"id":"kit","handle":"kit"},{"id":"alex","handle":"alex"},{"id":"org0crossfit001","handle":"crossfit","org":true}],"workouts":[{"collectionName":"workouts","created":"2026-12-31 15:00:00.000Z","updated":"2026-12-31 15:00:00.000Z","deleted":"","hidden":true,"id":"mine00000000001","owner":"me","wdlId":"sam:river-day","title":"River Day","visibility":"public","source":"@id sam:river-day\n\n# River Day\n\n3 rounds for time:\n  - 200m Run\n  - 12 Burpees\n"},{"collectionName":"workouts","created":"2026-12-31 15:00:00.000Z","updated":"2026-12-31 15:00:00.000Z","deleted":"","hidden":false,"id":"theirs000000001","owner":"robin","wdlId":"robin:hill-day","title":"Hill Day","visibility":"public","source":"@id robin:hill-day\n\n# Hill Day\n\nAMRAP 12min:\n  - 10 Push-Ups\n  - 15 Air Squats\n"},{"collectionName":"workouts","created":"2026-12-31 15:00:00.000Z","updated":"2026-12-31 15:00:00.000Z","deleted":"","hidden":false,"id":"theirs000000002","owner":"kit","wdlId":"kit:cheap-pills","title":"Cheap Pills Here","visibility":"public","source":"@id kit:cheap-pills\n\n# Cheap Pills Here\n\n// Write to me for the best prices\n- 1 Burpee\n"},{"collectionName":"workouts","created":"2026-12-31 15:00:00.000Z","updated":"2026-12-31 15:00:00.000Z","deleted":"","hidden":false,"id":"lib000000000001","owner":"org0crossfit001","wdlId":"crossfit:fran","title":"Fran","visibility":"public","source":"@id crossfit:fran\n\n# Fran\n\n21-15-9 for time:\n  - Thruster @ 95/65lb\n  - Pull-Up\n"}],"sessions":[{"id":"sess00000000001","owner":"robin","hidden":false,"shared":"result: crossfit:fran\ndate: 2026-12-30\nscore: 6:12\n\nsnapshot:\n  @id crossfit:fran\n\n  # Fran\n\n  21-15-9 for time:\n    - Thruster @ 95/65lb\n    - Pull-Up\n"}],"reports":[{"by":"robin","kind":"workout","item":"theirs000000002","reason":"spam","note":"","at":"2026-12-31 15:00:00.000Z"},{"by":"alex","kind":"workout","item":"theirs000000002","reason":"spam","note":"It sells something and has no workout in it.","at":"2026-12-31 15:00:00.000Z"},{"by":"alex","kind":"workout","item":"theirs000000001","reason":"copied","note":"This is from my gym.","at":"2026-12-30 15:00:00.000Z"}]};
  const q = new URLSearchParams(location.search);
  if (q.has('fresh')) L.clear();
  const db = JSON.parse(L.getItem(KEY)) ?? SEED, put = () => L.setItem(KEY, JSON.stringify(db));
  const me = db.users[0], user = (id) => db.users.find((u) => u.id === id);
  if (q.has('me')) { me.admin = q.get('me') !== 'user'; put(); L.setItem('wdl.pb-auth', JSON.stringify({ token: 'me', record: q.has('old') ? { ...me, blocked: undefined } : me })); }
  if (q.has('out')) L.removeItem('wdl.pb-auth');
  const real = fetch, json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
  const list = (items) => json({ items, page: 1, totalPages: 1, totalItems: items.length });
  window.fetch = async (url, o = {}) => {
    const u = new URL(url, location.href);
    if (!u.pathname.startsWith('/api/')) return real(url, o);
    const mine = o.headers?.Authorization === 'me', body = o.body ? JSON.parse(o.body) : {}, f = u.searchParams.get('filter') ?? '';
    const back = (r) => r.hidden || user(r.owner)?.blocked;
    const sees = (r) => (mine && r.owner === 'me') || (r.visibility !== 'private' && !back(r));
    if (u.pathname.endsWith('/auth-refresh')) return mine ? json({ token: 'me', record: q.has('old') ? { ...me, blocked: undefined } : me }) : json({}, 401);
    if (u.pathname === '/api/reports' || u.pathname.startsWith('/api/reports/')) {
      if (q.has('old')) return json({ message: "The requested resource wasn't found.", data: {} }, 404);
      if (!mine) return json({ message: 'no' }, 401);
      const act = u.pathname.split('/')[3], of = { workout: db.workouts, session: db.sessions }, find = (k, i) => of[k].find((r) => r.id === i);
      const person = (id) => { const p = user(id); return { id, handle: p.handle, org: !!p.org, admin: !!p.admin, blocked: !!p.blocked }; };
      const show = (k, r) => ({ kind: k, item: r.id, by: person(r.owner), title: r.title ?? '', text: r.source ?? r.shared, unlisted: false });
      if (!act && o.method === 'POST') { if (!db.reports.some((r) => r.by === 'me' && r.item === body.item)) db.reports.push({ by: 'me', at: new Date().toISOString(), ...body }); put(); return json({ reported: true }); }
      if (!me.admin) return json({ message: 'Only an admin can do this.' }, 403);
      if (!act) return json({ gone: 0,
        reported: [...new Set(db.reports.filter((r) => !r.settled).map((r) => r.item))].map((i) => { const all = db.reports.filter((r) => r.item === i), now = all.filter((r) => !r.settled); return { ...show(now[0].kind, find(now[0].kind, i)), before: all.length - now.length, mailed: true, reports: now.map((r) => ({ handle: user(r.by).handle, reason: r.reason, note: r.note, at: r.at })) }; }),
        hidden: Object.entries(of).flatMap(([k, rs]) => rs.filter((r) => r.hidden).map((r) => show(k, r))), blocked: db.users.filter((p) => p.blocked).map((p) => person(p.id)) });
      const settle = (is) => db.reports.forEach((r) => { if (is(r)) r.settled = true; });
      if (/block/.test(act)) { user(body.user).blocked = act === 'block'; if (act === 'block') settle((r) => find(r.kind, r.item).owner === body.user); }
      else { if (act !== 'leave') find(body.kind, body.item).hidden = act === 'hide'; if (act !== 'show') settle((r) => r.item === body.item); }
      put(); return json({ done: true });
    }
    const ps = /public_sessions\/records(?:\/(\w+))?$/.exec(u.pathname);
    if (ps) { const all = db.sessions.filter((s) => !back(s)).map((s) => ({ id: s.id, handle: user(s.owner).handle, source: s.shared })); const one = all.find((s) => s.id === ps[1]); return ps[1] ? (one ? json(one) : json({}, 404)) : list(all); }
    const wk = /workouts\/records(?:\/(\w+))?$/.exec(u.pathname);
    if (!wk) return /users\/records/.test(u.pathname) ? list(db.users.filter((p) => f.includes('"' + p.id + '"'))) : list([]);
    if (wk[1]) { const r = db.workouts.find((x) => x.id === wk[1] && sees(x)); return r ? json(r) : json({}, 404); }
    const id = /wdlId ?= ?"([^"]*)"/.exec(f)?.[1], term = /title~"([^"]*)"/.exec(f)?.[1]?.toLowerCase();
    return list(db.workouts.filter((r) => sees(r) && (id ? r.wdlId === id : term !== undefined ? r.title.toLowerCase().includes(term) : /org0/.test(f) ? user(r.owner).org : r.owner === 'me')));
  };
})();
