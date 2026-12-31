(() => {
  const L = localStorage, KEY = 'mock-rows', SEED = [{"collectionName":"workouts","created":"2026-12-01 09:00:00.000Z","updated":"2026-12-01 09:00:00.000Z","id":"mineprivate0001","owner":"me","wdlId":"sam:river-day","title":"River Day","visibility":"private","source":"@id sam:river-day\n\n# River Day\n\n3 rounds for time:\n  - 200m Run\n  - 12 Burpees\n  - 9 Deadlifts @ 135lb\n"},{"collectionName":"workouts","created":"2026-12-01 09:00:00.000Z","updated":"2026-12-01 09:00:00.000Z","id":"theirspublic001","owner":"you","wdlId":"robin:hill-day","title":"Hill Day","visibility":"public","source":"@id robin:hill-day\n\n# Hill Day\n\nAMRAP 12min:\n  - 10 Push-Ups\n  - 15 Air Squats\n"}];
  const q = new URLSearchParams(location.search);
  if (q.has('me')) L.setItem('wdl.pb-auth', JSON.stringify({ token: 'me', record: { id: 'me', handle: 'sam', name: 'Sam' } }));
  if (q.has('out')) L.clear();
  const get = () => JSON.parse(L.getItem(KEY)) ?? SEED, put = (d) => L.setItem(KEY, JSON.stringify(d));
  const real = fetch, json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (url, o = {}) => {
    const u = new URL(url, location.href);
    if (!u.pathname.startsWith('/api/')) return real(url, o);
    const mine = o.headers?.Authorization === 'me', sees = (r) => r.visibility !== 'private' || mine;
    if (u.pathname.endsWith('/auth-refresh')) return mine ? json({ token: 'me', record: { id: 'me', handle: 'sam', name: 'Sam' } }) : json({}, 401);
    const at = /workouts\/records(?:\/(\w+))?$/.exec(u.pathname);
    if (!at) return json({ items: [], page: 1, totalPages: 1, totalItems: 0 });
    const all = get();
    if (o.method === 'POST') { const r = { id: 'new' + Date.now(), owner: 'me', visibility: 'private', created: '', updated: '', ...JSON.parse(o.body) }; put([...all, r]); return json(r); }
    if (at[1]) { const r = all.find((x) => x.id === at[1] && sees(x)); if (!r) return json({}, 404);
      if (o.method === 'PATCH') { Object.assign(r, JSON.parse(o.body), { updated: new Date().toISOString() }); put(all); } return json(r); }
    const id = /wdlId ?= ?"([^"]*)"/.exec(u.searchParams.get('filter') ?? '')?.[1];
    const items = all.filter((r) => sees(r) && (id ? r.wdlId === id : r.owner === 'me'));
    return json({ items, page: 1, totalPages: 1, totalItems: items.length });
  };
})();
