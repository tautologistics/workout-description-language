(() => {
  const L = localStorage, KEY = 'mock-sessions', SEED = [{"collectionName":"sessions","id":"sess00000000001","owner":"me","sessionId":"s1","at":"2026-12-30 23:05:00.000Z","source":"result:\ndate: 2026-12-30 18:05\nscore: 14:10\n\ntimes:\n  round 1 of 3:\n    - 400m Run or Row or Ski Erg or Bike in 1:50\n    - 10 Deadlifts or Kettlebell Swings in 0:40\n  round 2 of 3:\n    - 400m Run or Row or Ski Erg or Bike in 1:45\n    - 10 Deadlifts or Kettlebell Swings in 0:45\n  round 3 of 3:\n    - 400m Run or Row or Ski Erg or Bike in 1:55\n    - 10 Deadlifts or Kettlebell Swings in 0:50\n\nwdl: 0.4\n\nsnapshot:\n  # Mixed engine\n  3 rounds for time:\n    - 400m Run or Row or Ski Erg or Bike\n    - 10 Deadlift @ 135lb or Kettlebell Swing @ 53lb\n","shared":"","deleted":"","created":"","updated":""}];
  const q = new URLSearchParams(location.search);
  if (q.has('fresh')) L.clear();
  if (q.has('me')) L.setItem('wdl.pb-auth', JSON.stringify({ token: 'me', record: { id: 'me', handle: 'sam', name: 'Sam' } }));
  const get = () => JSON.parse(L.getItem(KEY)) ?? SEED, put = (d) => L.setItem(KEY, JSON.stringify(d));
  const real = fetch, json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (url, o = {}) => {
    const u = new URL(url, location.href);
    if (!u.pathname.startsWith('/api/')) return real(url, o);
    if (u.pathname.endsWith('/auth-refresh')) return json({ token: 'me', record: { id: 'me', handle: 'sam', name: 'Sam' } });
    const at = /sessions\/records(?:\/(\w+))?$/.exec(u.pathname);
    if (!at) return json({ items: [], page: 1, totalPages: 1, totalItems: 0 });
    const all = get();
    if (o.method === 'POST') { const r = { id: 'new' + Date.now(), owner: 'me', shared: '', deleted: '', ...JSON.parse(o.body) }; put([...all, r]); return json(r); }
    if (at[1]) { const r = all.find((x) => x.id === at[1]); if (!r) return json({}, 404); if (o.method === 'PATCH') { Object.assign(r, JSON.parse(o.body)); put(all); } return json(r); }
    const id = /sessionId ?= ?"([^"]*)"/.exec(u.searchParams.get('filter') ?? '')?.[1];
    const items = all.filter((r) => !id || r.sessionId === id);
    return json({ items, page: 1, totalPages: 1, totalItems: items.length });
  };
})();
