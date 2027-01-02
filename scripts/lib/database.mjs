/**
 * The `workouts` collection, for the scripts that write to it: signed in as a superuser
 * with what the environment holds (`.env.example`), or through the mock `/api`.
 */

/** `what` is the script's name. It reads everything as whoever it signed in as, private rows too. */
export async function database(base, what) {
  const token = await authenticate(base, what);
  const records = `${base}/api/collections/workouts/records`;
  return {
    async rows(query = {}) {
      const all = [];
      for (let page = 1; ; page++) {
        const q = new URLSearchParams({ sort: 'wdlId', ...query, perPage: '500', page: String(page) });
        const { items = [], totalPages } = await send('GET', `${records}?${q}`, token);
        all.push(...items);
        if (!totalPages || page >= totalPages) return all;
      }
    },
    add: (body) => send('POST', records, token, body),
    change: (id, patch) => send('PATCH', `${records}/${encodeURIComponent(id)}`, token, patch),
  };
}

async function authenticate(base, what) {
  if (process.env.WDL_PB_ADMIN_TOKEN) {
    return process.env.WDL_PB_ADMIN_TOKEN;
  }
  const email = process.env.WDL_PB_ADMIN_EMAIL;
  const password = process.env.WDL_PB_ADMIN_PASSWORD;
  if (email && password) {
    const coll = process.env.WDL_PB_ADMIN_COLLECTION || '_superusers';
    const out = await send('POST', `${base}/api/collections/${coll}/auth-with-password`, null, {
      identity: email,
      password,
    });
    if (!out?.token) throw new Error(`auth-with-password against '${coll}' returned no token`);
    console.log(`  authed as ${email} (collection '${coll}')`);
    return out.token;
  }
  // No explicit credentials. `make serve`'s mock accepts a stubbed OAuth
  // exchange and does not gate `workouts` writes at all; a real PocketBase
  // rejects both, and the catch below says what to set.
  try {
    const out = await send('POST', `${base}/api/collections/users/auth-with-oauth2`, null, {
      provider: 'google',
      code: what,
      codeVerifier: what,
      redirectURL: `${base}/`,
    });
    if (!out?.token) throw new Error('no token');
    console.log('  authed via the dev mock (no WDL_PB_ADMIN_* set)');
    return out.token;
  } catch {
    throw new Error(
      'writing to a real PocketBase needs superuser auth (the workouts write rule is owner-only).\n' +
      '  set WDL_PB_ADMIN_TOKEN, or WDL_PB_ADMIN_EMAIL + WDL_PB_ADMIN_PASSWORD\n' +
      "  (WDL_PB_ADMIN_COLLECTION defaults to '_superusers' here).\n" +
      `  target: ${base}  (override with --api <base> or WDL_PB_URL)`,
    );
  }
}

/** One request, as JSON. Anything but a success is an error that says what the server said. */
async function send(method, url, token, body) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = token;
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.data && Object.keys(data.data).length ? ` ${JSON.stringify(data.data)}` : '';
    const err = new Error(`${method} ${new URL(url).pathname} — ${res.status} ${data?.message || res.statusText}${detail}`);
    err.status = res.status;
    throw err;
  }
  return data;
}
