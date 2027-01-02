/**
 * A hand-rolled PocketBase client — the ~8 calls the apps need, no SDK.
 *
 * **Why hand-rolled.** DEC-003 / DEC-008: the apps take no npm runtime
 * dependency and add no build step — the same rule that vendors `ohm-js` by
 * relative path rather than installing it. The official `pocketbase` JS SDK is
 * tens of KB of machinery (realtime, file fields, auto-cancellation, the admin
 * API, a batch builder) for what is, here, a handful of REST calls plus one
 * OAuth2 redirect. So this is plain `fetch` against the documented endpoints.
 *
 * **Which PocketBase.** Targeted at the live instance — **v0.40.1**
 * (`deploy/README.md`), served same-origin under `/api` (no CORS). Routes used:
 *
 *   GET    /api/collections/users/auth-methods       — the Google authURL + PKCE verifier
 *   POST   /api/collections/users/auth-with-oauth2   — exchange the `?code` for a token
 *   POST   /api/collections/users/auth-refresh       — revalidate a stored token
 *   GET    /api/collections/users/records            — handle-free lookup (best-effort; see `handleTaken`)
 *   PATCH  /api/collections/users/records/:id        — set the signed-in user's own `handle`
 *   DELETE /api/collections/users/records/:id        — delete the signed-in user's own account, and all it owns (DEC-079)
 *   GET    /api/collections/workouts/records         — list (filter by owner)
 *   GET    /api/collections/workouts/records/:id     — one record
 *   POST   /api/collections/workouts/records         — create
 *   PATCH  /api/collections/workouts/records/:id     — update, and soft-delete (`{ deleted }`, DEC-029)
 *   GET    /api/collections/movements/records        — list / lookup by movementId (open)
 *   POST   /api/collections/movements/records        — create a global movement (admin)
 *   PATCH  /api/collections/movements/records/:id    — update a global movement (admin)
 *   GET    /api/collections/sessions/records         — your own sessions, and one by `sessionId`
 *   POST   /api/collections/sessions/records         — save one; PATCH to change, share, or empty and hide it
 *   GET    /api/collections/public_sessions/records  — the shared ones, anyone's, as others may see them (open)
 *   GET    /api/collections/{equipment,patterns}/records      — list a vocabulary (open)
 *   POST   /api/collections/{equipment,patterns}/records      — create a global term (admin, V9)
 *
 * The auth route names have changed across versions (pre-0.23 it was
 * `auth-via-oauth2`; the record CRUD path was `/api/collections/:c/records`
 * throughout 0.2x–0.40). If a PocketBase upgrade breaks sign-in, re-check
 * `GET /api/collections/users/auth-methods` and the admin UI's API preview,
 * and adjust the three constants below.
 *
 * **The OAuth2 flow is the redirect flow**, not the SDK's popup+realtime dance:
 *   1. GET auth-methods → `{ state, codeVerifier, authURL }` for Google.
 *   2. Stash `state` + `codeVerifier` (localStorage, survives the round trip),
 *      then full-page-navigate to `authURL` with our `redirect_uri` appended.
 *   3. Google bounces back to `AUTH_CALLBACK` with `?code=&state=`.
 *   4. That page calls `completeSignInFromRedirect()`: check `state`, POST the
 *      code + verifier + the *same* `redirectURL` to `auth-with-oauth2`, store
 *      `{ token, record }`.
 * The `redirect_uri` (`AUTH_CALLBACK`) must be registered in the Google Cloud
 * Console OAuth client as an authorised redirect URI — see `deploy/README.md`
 * §8. PocketBase itself does not need it configured; it only echoes it back in
 * the token exchange.
 */

import { validateHandle, randomHandle } from './handle.js';
import { cleanList } from './set-fragments.js';
import { factsFor } from './facts.js';
import { LIBRARIES, byTitle, libraryNamed } from './libraries.js';
import { baseSlug, slugify, slugOfIdValue, writeIdLine } from './workout-id.js';

const API = '/api';
const USERS = '/collections/users';
const USER_RECORDS = '/collections/users/records';
const RECORDS = '/collections/workouts/records';
const SETS = '/collections/movement_sets/records';
const GOALS = '/collections/goals/records';
const SESSIONS = '/collections/sessions/records';
const PUBLIC_SESSIONS = '/collections/public_sessions/records';
const MOVEMENTS = '/collections/movements/records';
const EQUIPMENT = '/collections/equipment/records';
const PATTERNS = '/collections/patterns/records';
const REPORTS = '/reports';

/** Retries before the random-handle assignment falls back to a numeric suffix. */
const HANDLE_ASSIGN_TRIES = 6;

/** Where Google returns the browser after sign-in. Must be a registered URI. */
export const AUTH_CALLBACK = `${location.origin}/apps/builder/auth-callback.html`;

const AUTH_KEY = 'wdl.pb-auth';     // { token, record } — the signed-in identity
const PENDING_KEY = 'wdl.pb-oauth'; // { state, codeVerifier, provider, returnTo }, mid-redirect only

let auth = readAuth();

function readAuth() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY)) || null; }
  catch { return null; }
}

function writeAuth(next) {
  const wasSignedIn = Boolean(auth?.token);
  auth = next;
  try {
    if (next) localStorage.setItem(AUTH_KEY, JSON.stringify(next));
    else localStorage.removeItem(AUTH_KEY);
  } catch { /* private mode — the session just won't persist */ }
  // Tell the host when the session appears or disappears (a sign-out, or a
  // token found expired mid-session by `explainAuthFailure`) so it can repaint
  // its identity UI. A token refresh that keeps you signed in is not a change.
  if (wasSignedIn !== Boolean(next?.token)) {
    try { window.dispatchEvent(new CustomEvent('wdl-auth-change')); } catch { /* no window (tests) */ }
  }
}

/** Another tab signed in or out or changed a setting, or Back brought this page out of the browser's memory. */
function reread() {
  const was = JSON.stringify(auth?.record);
  auth = readAuth();
  if (JSON.stringify(auth?.record) !== was) window.dispatchEvent(new CustomEvent('wdl-auth-change'));
}
globalThis.addEventListener?.('storage', (e) => { if (e.key === AUTH_KEY || e.key === null) reread(); });
globalThis.addEventListener?.('pageshow', (e) => { if (e.persisted) reread(); });

/** The signed-in `users` record, or `null`. Synchronous — reads the cached auth. */
export function currentUser() {
  return auth?.record ?? null;
}

/** The bare auth token, or `null`. */
export function authToken() {
  return auth?.token ?? null;
}

/**
 * The signed-in account's handle — the `@id` namespace prefix for the workouts
 * it owns (DEC-021) — or `null` when signed out or not yet assigned. `null` is
 * transient after a first sign-in: `ensureHandle()` fills it in.
 */
export function currentHandle() {
  return auth?.record?.handle || null;
}

/**
 * One `fetch` against `/api`. Adds the `Authorization` header when signed in
 * (unless `auth: false`), JSON-encodes a body, and turns a non-2xx into an
 * `Error` carrying `.status` and PocketBase's `.data` field errors. `explain: false`
 * is for the sign-in check itself: explaining its 401 would ask it again, for ever.
 */
async function call(path, { method = 'GET', body, auth: useAuth = true, explain = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (useAuth && auth?.token) headers.Authorization = auth.token;
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    cache: 'no-store',   // or Back to a page may bring the answer from before an edit
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || `${res.status} ${res.statusText}`);
    err.status = res.status;
    err.fields = data?.data ?? {};
    if (explain && looksLikeRuleFailure(method, res.status, err.fields)) await explainAuthFailure(err, useAuth);
    throw err;
  }
  return data;
}

/**
 * Whether a failed write is PocketBase refusing it on an API rule rather than
 * on the record's contents. PocketBase does **not** answer a failed rule with a
 * 403 the way a reader would expect (found 2026-10-06 — a signed-out "create
 * movement" on prod came back as a bare `400 "Failed to create record."`):
 *
 *   create → 400 "Failed to create record." with an empty `data`
 *   update / delete → 404 "The requested resource wasn't found."
 *   superuser-only (null) rule, or a route that needs auth → 403 / 401
 *
 * A field-validation 400 always carries per-field `data`, so an empty `data`
 * is what tells the two 400s apart. A write 404 is ambiguous (the row may truly
 * be gone), which `explainAuthFailure` says in its message.
 */
function looksLikeRuleFailure(method, status, fields) {
  if (method === 'GET') return false;
  if (status === 401 || status === 403) return true;
  const noFields = !fields || Object.keys(fields).length === 0;
  if (status === 400 && method === 'POST') return noFields;
  if (status === 404) return noFields;
  return false;
}

/**
 * Rewrite a rule-failure error's message to say what is actually wrong, and tag
 * it `err.auth` = `'signed-out' | 'expired' | 'forbidden'` so a host can offer a
 * sign-in. With a stored token the server cannot tell us *why* the rule failed —
 * an expired token is silently treated as a guest — so ask `auth-refresh`: a 401
 * there means the session is gone (cleared here, which fires `wdl-auth-change`);
 * anything else means the account itself is not allowed.
 */
async function explainAuthFailure(err, usedAuth) {
  if (!usedAuth || !auth?.token) {
    err.auth = 'signed-out';
    err.message = 'You are not signed in — sign in to do this.';
    return;
  }
  try {
    await call(`${USERS}/auth-refresh`, { method: 'POST', explain: false });
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      writeAuth(null);
      err.auth = 'expired';
      err.message = 'Your sign-in has expired — sign in again, then retry.';
      return;
    }
    // The check itself failed (offline, server down) — fall through to the
    // permission reading, which is the likelier one with a token that just
    // refreshed fine on page load.
  }
  err.auth = 'forbidden';
  err.message = err.status === 404
    ? 'Not found — or your account does not have permission to change it.'
    : 'Your account does not have permission to do this.';
}

// --- auth ------------------------------------------------------------------

/**
 * Step 1–2 of the redirect flow: get Google's `authURL` + PKCE verifier, stash
 * what step 3 will need, and navigate away. `returnTo` is where the callback
 * page sends the browser once sign-in completes (defaults to the current URL,
 * hash and all).
 */
export async function beginGoogleSignIn(returnTo = location.href) {
  const methods = await call(`${USERS}/auth-methods`, { auth: false });
  const providers = methods.oauth2?.providers ?? methods.authProviders ?? [];
  const google = providers.find((p) => p.name === 'google');
  if (!google) throw new Error('Google sign-in is not enabled on the server');

  localStorage.setItem(PENDING_KEY, JSON.stringify({
    state: google.state,
    codeVerifier: google.codeVerifier,
    provider: 'google',
    returnTo,
  }));

  const url = new URL(google.authURL || google.authUrl);
  url.searchParams.set('redirect_uri', AUTH_CALLBACK);
  location.assign(url.toString());
}

/**
 * Step 3–4, run by `auth-callback.html`. Reads `?code`/`?state` off the current
 * URL, checks the state against what `beginGoogleSignIn` stashed, exchanges the
 * code for a token, and stores the identity. Returns `{ record, returnTo }`.
 * Throws (with a readable message) on a cancelled sign-in or a state mismatch.
 */
export async function completeSignInFromRedirect() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const returnedState = params.get('state');
  const oauthError = params.get('error');

  const pendingRaw = localStorage.getItem(PENDING_KEY);
  localStorage.removeItem(PENDING_KEY);

  if (oauthError) throw new Error(`sign-in did not complete (${oauthError})`);
  if (!code || !pendingRaw) throw new Error('no sign-in is in progress');

  const pending = JSON.parse(pendingRaw);
  if (!returnedState || returnedState !== pending.state) {
    throw new Error('sign-in state did not match — please try again');
  }

  const result = await call(`${USERS}/auth-with-oauth2`, {
    method: 'POST',
    auth: false,
    body: {
      provider: pending.provider,
      code,
      codeVerifier: pending.codeVerifier,
      redirectURL: AUTH_CALLBACK,
    },
  });

  // Google's picture URL comes back on `meta`, not on the record (PocketBase
  // does not download it). Carry it on the stored record so the header can show
  // an avatar without another request.
  const record = {
    ...result.record,
    avatarUrl: result.meta?.avatarURL || result.meta?.avatarUrl || '',
  };
  writeAuth({ token: result.token, record });
  await ensureHandle();
  return { record: currentUser(), returnTo: pending.returnTo || '/apps/builder/' };
}

/**
 * Revalidate a stored token on startup. Refreshes the cached `{ token, record }`
 * on success; clears it on a 401/403 (the token is stale — the server is the
 * authority). Returns the current user or `null`. Never throws.
 */
export async function refreshAuth() {
  if (!auth?.token) return null;
  // Signed out, in as somebody else, or a setting changed before the answer came: it is about what was before.
  const was = auth;
  const stale = () => auth !== was;
  try {
    const result = await call(`${USERS}/auth-refresh`, { method: 'POST', explain: false });
    if (stale()) return currentUser();
    const record = { ...result.record, avatarUrl: auth?.record?.avatarUrl || '' };
    writeAuth({ token: result.token, record });
    await ensureHandle();
    return currentUser();
  } catch (e) {
    if (!stale() && (e.status === 401 || e.status === 403)) writeAuth(null);
    return currentUser();
  }
}

/** Where the sign-in in progress was started from, for the page that says it failed. */
export function signInReturnTo() {
  try { return JSON.parse(localStorage.getItem(PENDING_KEY))?.returnTo ?? ''; }
  catch { return ''; }
}

/** Forget the signed-in identity. Local only — PocketBase tokens are stateless. */
export function signOut() {
  writeAuth(null);
}

/**
 * Delete the signed-in account and everything it owns, at once and for good (DEC-079): every
 * collection's `owner` cascades. Gives back the id it had, for what this device kept under it.
 */
export async function deleteAccount() {
  const id = currentUser()?.id;
  // An old token is a guest to the server, which then says the account isn't there. And another tab
  // may have signed in as somebody else.
  await refreshAuth();
  if (!id || currentUser()?.id !== id) throw Object.assign(new Error('your sign-in has run out or changed. Sign in again, then delete it.'), { auth: 'expired' });
  await call(`${USERS}/records/${encodeURIComponent(id)}`, { method: 'DELETE' });
  writeAuth(null);
  return id;
}

// --- handle (DEC-021, L1) ----------------------------------------------------
//
// `users.handle` is the `@id` namespace prefix for every account's workouts.
// A handle-less account gets a random `adjective-noun` one so onboarding never
// blocks on it (`ensureHandle`, called after sign-in resolves); the user can
// change it later (`updateHandle`). The `users` collection's list/view rule is
// `id = @request.auth.id` (nobody may browse other accounts), so `handleTaken`
// below is a **best-effort** pre-check — it only ever confirms *your own*
// handle, never a foreign one — and the unique index's 400 on `PATCH` is the
// real, server-authoritative reject in both `ensureHandle` and `updateHandle`.
// The mock `/api` (`scripts/mock-api.mjs`) has no such rule restriction and
// answers `filter=handle="…"` for any row, so the pre-check is fully accurate
// there.

/**
 * Best-effort: is `h` already held by some *other* account? Never throws —
 * an inconclusive check (blocked by the list rule, or a network error) reads
 * as "not visibly taken", leaving the `PATCH` 400 as the real guard.
 */
// --- soft delete (DEC-029) ------------------------------------------------
//
// Every user-facing record type carries a nullable `deleted` timestamp: unset
// = live, an ISO-8601 string = soft-deleted and *when*. D1's migration already
// ANDs `deleted = null` into the four collections' list/view rules, so the
// server hides tombstones from every reader. The `&& deleted = null` clause
// repeated in each read filter below is defence-in-depth: a caller that ever
// lists with superuser auth (rules bypassed) still gets live-only rows. The
// `remove*` methods (`remove`, `removeSet`, `removeGoal`, `removeMovement`)
// `PATCH` a timestamp rather than issuing a `DELETE` — hard delete is retired
// (no `purge*`). `removeSession` empties the row as well, and `deleteAccount` is
// the one real `DELETE` of all of it (DEC-079).

/** The ISO timestamp a soft-delete stamps onto `deleted`. */
const deletedNow = () => new Date().toISOString();

/** AND `deleted = null` onto an existing PocketBase filter string. */
const liveOnly = (filter) => `${filter} && deleted = null`;

/**
 * Strip the two characters that could break out of a `"…"` literal in the
 * hand-built `filter=` strings below — a double-quote and a backslash. Those
 * strings interpolate values (record ids, `[a-z0-9-]` handles/slugs, search
 * substrings) straight into `field="<value>"`; a legitimate value never
 * contains either character, so this only ever bites a crafted one (a `?w=` /
 * `setId` / `goalId` that carries `"` to inject filter DSL). Not a general
 * escaper — this is a single-instance tool, not a query builder (the same
 * stance `searchWorkouts` already took for its term).
 */
const filterValue = (v) => String(v ?? '').replace(/["\\]/g, '');

async function handleTaken(h) {
  try {
    const q = new URLSearchParams({ filter: `handle="${filterValue(h)}"`, perPage: '1' });
    const data = await call(`${USER_RECORDS}?${q}`, { auth: !!authToken() });
    const hit = data.items?.[0];
    return !!hit && hit.id !== currentUser()?.id;
  } catch {
    return false;
  }
}

/** `true` iff a PocketBase field error names `handle` as not-unique. */
function isHandleUniqueError(e) {
  return e?.status === 400 && e.fields?.handle?.code === 'validation_not_unique';
}

/**
 * Assign a random `adjective-noun` handle to the signed-in user if they don't
 * already have one. Called after every sign-in/refresh resolves — onboarding
 * must never block on a handle, so this never throws; a failure just leaves
 * `currentHandle()` `null` for this session and the next refresh tries again.
 */
export async function ensureHandle() {
  const user = currentUser();
  if (!user || user.handle) return;
  try {
    for (let i = 0; i < HANDLE_ASSIGN_TRIES; i++) {
      const candidate = randomHandle();
      if (await handleTaken(candidate)) continue;
      try {
        const rec = await call(`${USER_RECORDS}/${encodeURIComponent(user.id)}`, {
          method: 'PATCH',
          body: { handle: candidate },
        });
        writeAuth({ token: auth.token, record: { ...auth.record, handle: rec.handle } });
        return;
      } catch (e) {
        if (!isHandleUniqueError(e)) throw e;
        // collided with another account between the check and the write — retry
      }
    }
    // Every plain pair was taken (very unlikely — ~14k pairs) — disambiguate
    // with a short numeric suffix rather than leave the account handle-less.
    const candidate = `${randomHandle()}-${Math.floor(Math.random() * 90 + 10)}`;
    const rec = await call(`${USER_RECORDS}/${encodeURIComponent(user.id)}`, {
      method: 'PATCH',
      body: { handle: candidate },
    });
    writeAuth({ token: auth.token, record: { ...auth.record, handle: rec.handle } });
  } catch (e) {
    console.warn('could not assign a handle:', e.message);
  }
}

/** uid -> handle, memoised for the session (see `getHandle`). */
const handleByUid = new Map();

/**
 * Best-effort: the handle for an arbitrary account id. Used to label a public
 * search hit with whose set it is (L4). Against real PocketBase the `users`
 * list/view rule is `id = @request.auth.id`, so only *your own* uid resolves
 * and every other returns `null` — the caller then labels the row "public".
 * The mock `/api` leaves the list open, so it resolves for everyone locally.
 * Never throws; caches the answer (including `null`).
 */
export async function getHandle(uid) {
  if (!uid) return null;
  if (handleByUid.has(uid)) return handleByUid.get(uid);
  let handle = null;
  try {
    const q = new URLSearchParams({ filter: `id="${filterValue(uid)}"`, perPage: '1' });
    const data = await call(`${USER_RECORDS}?${q}`, { auth: !!authToken() });
    handle = data.items?.[0]?.handle ?? null;
  } catch { /* blocked by the list rule, or offline — the caller degrades */ }
  handleByUid.set(uid, handle);
  return handle;
}

/**
 * Change the signed-in user's handle. Validates client-side first (shape,
 * reserved words), pre-checks freeness (best-effort — see the section note),
 * then `PATCH`es; a unique-index 400 from the server is the authoritative
 * "taken" answer regardless of what the pre-check said. Throws a plain `Error`
 * with a message fit to show the user; updates local state and returns the
 * new handle on success.
 */
export async function updateHandle(h) {
  const user = currentUser();
  if (!user) throw new Error('not signed in');
  const candidate = (h ?? '').trim().toLowerCase();
  const { ok, error } = validateHandle(candidate);
  if (!ok) throw new Error(error);
  if (candidate === user.handle) return candidate;
  if (await handleTaken(candidate)) throw new Error('That handle is already taken.');
  try {
    const rec = await call(`${USER_RECORDS}/${encodeURIComponent(user.id)}`, {
      method: 'PATCH',
      body: { handle: candidate },
    });
    writeAuth({ token: auth.token, record: { ...auth.record, handle: rec.handle } });
    return rec.handle;
  } catch (e) {
    if (isHandleUniqueError(e)) throw new Error('That handle is already taken.');
    throw e;
  }
}

/**
 * Whether the signed-in account can share sessions at all, and whether a new one
 * starts out shared (DEC-065). A server without that migration sends no such field,
 * and the apps then offer nothing to do with sharing.
 */
export const canShare = () => typeof currentUser()?.shareSessions === 'boolean';
export const sharesByDefault = () => currentUser()?.shareSessions === true;

/** The same, as the server has it now: it may have been changed on another device. */
export async function sharesByDefaultNow() {
  return (await call(`${USER_RECORDS}/${encodeURIComponent(currentUser()?.id)}`)).shareSessions === true;
}

/** Whether new sessions start out shared, from now on. */
export async function shareByDefault(on) {
  const rec = await call(`${USER_RECORDS}/${encodeURIComponent(currentUser().id)}`, { method: 'PATCH', body: { shareSessions: on } });
  writeAuth({ token: auth.token, record: { ...auth.record, shareSessions: rec.shareSessions } });
}

// --- @id namespace + wdlId (DEC-021, L3) -----------------------------------
//
// Every create/update of a workout by a signed-in user force-writes the `@id`
// directive line in `source` to `<owner-handle>:<slug>` and sends `wdlId` set
// to the identical string, so the column and the text never disagree and there
// is no un-namespaced saved workout (DEC-021 — "it always writes back,
// silently, every time"). `<slug>` is the slug of an existing `@id` in the text
// if there is one, else a slug of the `# title` line, else `untitled`; a clash
// with another of the *same owner's* workouts gets a deterministic,
// re-save-stable `-2` / `-3` … suffix. Reading and writing the line, and what
// counts as a slug in it, is `workout-id.js`.

/** This account's handle, assigning a random one first if needed (post-L1: a no-op). */
async function requireHandle() {
  let h = currentHandle();
  if (!h) { await ensureHandle(); h = currentHandle(); }
  if (!h) throw new Error('no account handle — cannot namespace this workout');
  return h;
}

/**
 * `<handle>:<base>` unless `taken` (this owner's other namespaced keys) already
 * holds it, in which case `-2`, `-3`, … until free. Pure — the caller decides
 * what "taken" means and excludes the record being written. Shared by the
 * workout `@id` rule (DEC-021) and the movement-set `setId` rule (DEC-027).
 */
function disambiguateNamespace(handle, base, taken) {
  let slug = base;
  for (let n = 2; taken.has(`${handle}:${slug}`); n++) slug = `${base}-${n}`;
  return `${handle}:${slug}`;
}

/**
 * `<handle>:<base>` unless another of this owner's workouts already holds it,
 * in which case `-2`, `-3`, … until free. Stable across re-saves: the scan
 * skips only *other* records, and `base` is re-derived from the stored `@id`,
 * so a record already carrying `-2` keeps it.
 */
async function namespacedId(owner, base, excludeId) {
  let taken = new Set();
  try {
    const siblings = await listOwned(owner.id);
    taken = new Set(siblings.filter((w) => w.id !== excludeId && w.wdlId).map((w) => w.wdlId));
  } catch { /* not signed in / offline — no siblings to clash with */ }
  return disambiguateNamespace(owner.handle, base, taken);
}

/**
 * Force `source`'s `@id` to `<owner-handle>:<slug>`; returns `{ source, wdlId }`
 * to send. `excludeId` is the record being updated (so it can't clash with
 * itself) — omit it for a create. `owner` is the `{ id, handle }` the workout
 * belongs to: the signed-in user, unless an admin is saving an organization's
 * (DEC-048). `keep` is an ID to hold on to whatever the text asks for.
 */
async function forceNamespace(source, { excludeId, owner, keep } = {}) {
  const who = owner ?? { handle: await requireHandle(), id: currentUser()?.id };
  const slug = slugOfIdValue(keep) || baseSlug(source, [who.handle, currentHandle()]);
  const wdlId = await namespacedId(who, slug, excludeId);
  return { source: writeIdLine(source, wdlId), wdlId };
}

/**
 * The `setId` for a movement set (DEC-027): `<owner-handle>:<slug(name)>`, with
 * a deterministic `-2` / `-3` … suffix on a same-owner slug clash. `excludeId`
 * is the set being updated so it cannot clash with itself — omit it for a
 * create. Simpler than `forceNamespace`: a set is not a text document and has
 * no `@id` directive, so the slug comes from `name` alone (no title / `@id`
 * tail fallback chain) — the `disambiguateNamespace` suffix logic is the only
 * part shared with the workout rule.
 */
export async function forceSetNamespace(name, excludeId) {
  const handle = await requireHandle();
  const base = slugify(name) || 'untitled';
  let taken = new Set();
  try {
    const mine = await listMineSets();
    taken = new Set(mine.filter((s) => s.id !== excludeId && s.setId).map((s) => s.setId));
  } catch { /* not signed in / offline — no siblings to clash with */ }
  return disambiguateNamespace(handle, base, taken);
}

/**
 * The `goalId` for a `user` goal ruleset (DEC-028): `<owner-handle>:<slug(title)>`,
 * with a deterministic `-2` / `-3` … suffix on a same-owner clash. `excludeId`
 * is the row being updated so a rename cannot clash with itself — omit it for a
 * create. Like `forceSetNamespace` (and unlike `forceNamespace`): a `.wdlg` has
 * no `@id` directive, so the slug comes from the ruleset title alone;
 * `disambiguateNamespace` is the only piece shared with the workout `@id` rule.
 * `global` rows carry a fixed `wdl:<slug>` set by the loader (G3) and never pass
 * through here.
 */
export async function forceGoalNamespace(title, excludeId) {
  const handle = await requireHandle();
  const base = slugify(title) || 'untitled';
  let taken = new Set();
  try {
    const mine = await listMineGoals();
    taken = new Set(mine.filter((g) => g.id !== excludeId && g.goalId).map((g) => g.goalId));
  } catch { /* not signed in / offline — no siblings to clash with */ }
  return disambiguateNamespace(handle, base, taken);
}

// --- workouts ------------------------------------------------------------------

/** The signed-in user's workouts, newest edit first. */
export async function listMine() {
  const uid = currentUser()?.id;
  if (!uid) throw new Error('not signed in');
  return listOwned(uid);
}

/** One account's workouts, newest edit first: all of your own, or another's `public` ones. */
async function listOwned(uid) {
  const q = new URLSearchParams({
    filter: liveOnly(`owner="${uid}"`),
    sort: '-updated',
    perPage: '200',
  });
  const data = await call(`${RECORDS}?${q}`);
  return data.items ?? [];
}

/**
 * One workout by id. Sends the auth header only when signed in — an anonymous
 * board reading a shared link relies on the collection's **view** rule
 * (`visibility != "private"`), and a `private` record then 404s, which the
 * caller renders as "not found" rather than a crash.
 */
export function getById(id) {
  return call(`${RECORDS}/${encodeURIComponent(id)}`, { auth: !!authToken() });
}

/**
 * Resolve *either* a 15-char PocketBase record id *or* a `<handle>:<slug>`
 * `wdlId` to one record (DEC-021). The colon is the discriminator — a `wdlId`
 * always carries one, a record id never does. A value with a `:` goes straight
 * to `filter=wdlId="…"`; a plain value is fetched by record id, then retried as
 * a `wdlId` on a 404. Not-found surfaces the same `Error` + `.status` shape as
 * `getById`, so the board's existing `catch` is unchanged.
 *
 * A `wdlId` lookup is a list request, so the **list** rule bounds it: your own
 * rows and `public` ones (DEC-045). Someone else's `unlisted` workout resolves
 * by record id only — see `linkKey`.
 */
export async function getByAnyId(x) {
  const key = filterValue(x);
  const byWdlId = async () => {
    const q = new URLSearchParams({ filter: liveOnly(`wdlId="${key}"`), perPage: '1' });
    const data = await call(`${RECORDS}?${q}`, { auth: !!authToken() });
    return data.items?.[0] ?? null;
  };
  if (key.includes(':')) {
    const hit = await byWdlId();
    if (hit) return hit;
    const e = new Error("The requested resource wasn't found.");
    e.status = 404;
    throw e;
  }
  try {
    return await getById(key);
  } catch (e) {
    if (e.status === 404) {
      const hit = await byWdlId();
      if (hit) return hit;
    }
    throw e;
  }
}

/**
 * Search hits pulled per page — a debounced dropdown, not a paged results view.
 * A search of a library isn't held to it: `searchLibrary` reads every page.
 */
const SEARCH_PER_PAGE = 50;

/**
 * Search over *your own* workouts plus *every public* one, by title or `wdlId`
 * substring (DEC-021). One `GET …/workouts/records` with the parenthesised
 * filter PocketBase understands:
 *
 *   (visibility="public" || owner="<uid>") && (title~"<q>" || wdlId~"<q>")
 *
 * `~` is PocketBase's case-insensitive "contains". Signed out there is no
 * `owner` clause and no auth header — just `visibility="public" && (…)`.
 *
 * `q` is trimmed; a `"` is stripped from it (it sits inside `"…"` in the filter
 * and this is a single-instance tool, not a query builder). An empty/whitespace
 * `q` returns `[]` with no request. Returns the matching records, newest edit
 * first — the same row shape `listMine` / `getById` return, `wdlId` included.
 *
 * A `q` that starts with a library's prefix, which is what the builder's
 * **Libraries** chips type, is a search of that library: `searchLibrary`.
 */
export async function searchWorkouts(q, { page = 1 } = {}) {
  const term = filterValue(String(q ?? '').trim());
  if (!term) return [];
  const library = libraryNamed(term);
  if (library) return searchLibrary(library, term);
  const uid = currentUser()?.id;
  const scope = uid ? `(visibility="public" || owner="${filterValue(uid)}")` : 'visibility="public"';
  const filter = liveOnly(`${scope} && (title~"${term}" || wdlId~"${term}")`);
  const search = new URLSearchParams({
    filter,
    sort: '-updated',
    page: String(page),
    perPage: String(SEARCH_PER_PAGE),
  });
  const data = await call(`${RECORDS}?${search}`, { auth: !!authToken() });
  return data.items ?? [];
}

/** Whose rows are the library's. */
const OF_LIBRARIES = LIBRARIES.map((l) => `owner="${l.id}"`).join(' || ');

/** Rows a page of the library holds. Past one page, `publicRows` asks again. */
const LIBRARY_PER_PAGE = 200;

/** Every public workout that `where` leaves, however many pages that is, asked for as a guest. */
async function publicRows(where, query = {}) {
  const rows = [];
  for (let page = 1; ; page++) {
    const search = new URLSearchParams({
      filter: liveOnly(`visibility="public" && ${where}`),
      ...query,
      sort: 'title,id',
      page: String(page),
      perPage: String(LIBRARY_PER_PAGE),
    });
    const { items = [] } = await call(`${RECORDS}?${search}`, { auth: false });
    rows.push(...items);
    if (items.length < LIBRARY_PER_PAGE) return rows;
  }
}

/**
 * A library's workouts that hold `term`, all of them, from A to Z. When each was
 * last saved says only when somebody loaded or corrected it, so that order looked
 * like none at all. The server compares titles byte by byte, which puts every
 * small letter after Z, so they are put in order here.
 */
async function searchLibrary(library, term) {
  const rows = await publicRows(`owner="${library.id}" && (title~"${term}" || wdlId~"${term}")`);
  const name = (row) => row.title || row.wdlId || '';
  return rows.sort((a, b) => byTitle(name(a), name(b)));
}

/**
 * Every public workout the curated library accounts own: what the browse page
 * shows. Asked for as a guest whoever is signed in, since it is the same list for
 * everyone and a stale token shouldn't come between a visitor and it. Filtering
 * on the owner is what keeps other people's public workouts off that page until
 * there is a way to approve them (docs/browse_page_plan.md, stage 4).
 */
export function listLibrary() {
  return publicRows(`(${OF_LIBRARIES})`, { fields: 'id,owner,wdlId,title,source,created,facts' });
}

/**
 * Create a workout: `private`, or under `org`, a `LIBRARIES` entry, and `public`,
 * which the server allows to admins only (DEC-059).
 * Forces `@id` / `wdlId` to `<owner-handle>:<slug>` first (DEC-021, L3).
 * `describe` is the core's, where the caller has it: what the browse page filters by is
 * then stored with the text (`facts.js`).
 */
export async function create({ title = '', source, org, describe }) {
  const uid = currentUser()?.id;
  if (!uid) throw new Error('not signed in');
  const ns = await forceNamespace(source, { owner: org });
  return call(RECORDS, {
    method: 'POST',
    body: {
      owner: org?.id ?? uid, title, source: ns.source, wdlId: ns.wdlId, visibility: org ? 'public' : 'private',
      ...(describe && { facts: factsFor(ns.source, describe) }),
    },
  });
}

/**
 * Patch a workout — pass only the fields that change (`source`, `title`,
 * `visibility`). When `source` is in the patch it is re-namespaced and `wdlId`
 * is set alongside it (DEC-021, L3); a patch without `source` leaves `wdlId`
 * untouched.
 *
 * `org` is the `LIBRARIES` entry that owns the workout, for an admin saving an
 * organization's: the ID then stays under the organization's handle instead of
 * moving to the admin's. The server allows it to admins only (DEC-048).
 *
 * `wdlId` is the ID the workout has, and it keeps it. Without that it takes the one
 * the text asks for, and links with the old one stop working (DEC-059).
 *
 * `describe` is as for `create`, and is only asked about a new `source`.
 */
export async function update(id, patch, { org, wdlId, describe } = {}) {
  let body = patch;
  if (patch && typeof patch.source === 'string') {
    const ns = await forceNamespace(patch.source, { excludeId: id, owner: org ?? undefined, keep: wdlId });
    body = { ...patch, source: ns.source, wdlId: ns.wdlId, ...(describe && { facts: factsFor(ns.source, describe) }) };
  }
  return call(`${RECORDS}/${encodeURIComponent(id)}`, { method: 'PATCH', body });
}

/** Soft-delete a workout — `PATCH` a `deleted` timestamp (DEC-029). */
export function remove(id) {
  return update(id, { deleted: deletedNow() });
}

/**
 * The `?w=` key to link a fetched workout by: the readable `<handle>:<slug>`
 * when anyone could look it up, else the record id, which is the only key that
 * opens an `unlisted` workout for someone who doesn't own it (DEC-045).
 */
export function linkKey(rec) {
  return (rec.visibility === 'public' && rec.wdlId) || rec.id;
}

/**
 * What to give somebody for a saved workout, by its record's id, which outlives a changed `@id`:
 * the workout's own page, or the board with the workout on it. Real file paths, so no rewrite.
 */
const appUrl = (app, id) => `${location.origin}/apps/${app}/?w=${encodeURIComponent(id)}`;
export const pageUrl = (id) => appUrl('browse', id);
export const boardUrl = (id) => appUrl('display', id);

// --- movement sets (DEC-027, S2) -------------------------------------------
// The `movement_sets` collection — the palette modal's compose-by-hand
// repertoire, promoted out of the flat `localStorage['wdl.sets']` blob. Same
// collection pattern as `workouts`: `owner`-scoped, `visibility` list/view
// rules, a namespaced natural key (`setId` = `<owner-handle>:<slug(name)>`, the
// `wdlId` analog but unique). `apps/shared/sets.js` is the host-agnostic model
// over these calls; the builder renders from that cache. Signed-in only —
// DEC-027 declines a `localStorage` fallback.

/** The signed-in user's movement sets, newest edit first. */
export async function listMineSets() {
  const uid = currentUser()?.id;
  if (!uid) throw new Error('not signed in');
  const q = new URLSearchParams({
    filter: liveOnly(`owner="${uid}"`),
    sort: '-updated',
    perPage: '200',
  });
  const data = await call(`${SETS}?${q}`);
  return data.items ?? [];
}

/**
 * Every `public` movement set — the `org-library` sets (owned by the
 * `crossfit` / `hyrox` / `tabata` rows, DEC-027) plus any other person's
 * `public` set. An `unlisted` one is never listed (DEC-045). The caller (`sets.js`) drops its own
 * rows and treats the rest as read-only. Sends the auth header only when signed
 * in, like `getById`.
 */
export async function listPublicSets() {
  const q = new URLSearchParams({
    filter: liveOnly(`visibility="public" && (${OF_LIBRARIES})`),
    sort: '-updated',
    perPage: '200',
  });
  const data = await call(`${SETS}?${q}`, { auth: !!authToken() });
  return data.items ?? [];
}

/**
 * Resolve *either* a 15-char PocketBase record id *or* a `<handle>:<slug>`
 * `setId` to one movement set — the `getByAnyId` twin (DEC-027). The colon is
 * the discriminator: a `setId` always carries one, a record id never does.
 */
export async function getSetByAnyId(x) {
  const key = filterValue(x);
  const bySetId = async () => {
    const q = new URLSearchParams({ filter: liveOnly(`setId="${key}"`), perPage: '1' });
    const data = await call(`${SETS}?${q}`, { auth: !!authToken() });
    return data.items?.[0] ?? null;
  };
  if (key.includes(':')) {
    const hit = await bySetId();
    if (hit) return hit;
    const e = new Error("The requested resource wasn't found.");
    e.status = 404;
    throw e;
  }
  try {
    return await call(`${SETS}/${encodeURIComponent(key)}`, { auth: !!authToken() });
  } catch (e) {
    if (e.status === 404) {
      const hit = await bySetId();
      if (hit) return hit;
    }
    throw e;
  }
}

/**
 * Create a movement set. Forces `visibility: "private"` when not given (the
 * client contract — S1 set no schema default, exactly as `create` does for
 * `workouts`) and `setId` from `forceSetNamespace(name)` so the key and the
 * name never disagree. `movements` is an ordered array of WDL cue-line
 * fragments (DEC-030, `"10 Back Squat @ 100kg"` — see `set-fragments.js`),
 * cleaned on the way out: bullet-stripped, empties dropped.
 */
export async function createSet({ name, movements = [], visibility = 'private' }) {
  const uid = currentUser()?.id;
  if (!uid) throw new Error('not signed in');
  const setId = await forceSetNamespace(name);
  return call(SETS, {
    method: 'POST',
    body: { owner: uid, name, setId, movements: cleanList(movements).movements, visibility },
  });
}

/**
 * Patch a movement set — pass only the fields that change (`name`, `movements`,
 * `visibility`, `description`). When `name` is in the patch the `setId` is
 * recomputed via `forceSetNamespace(name, id)` (self excluded from the clash
 * check) and written alongside it, so a rename re-slugs (DEC-027); a patch
 * without `name` leaves `setId` untouched.
 */
export async function updateSet(id, patch) {
  let body = patch;
  if (body && Array.isArray(body.movements)) body = { ...body, movements: cleanList(body.movements).movements };
  if (patch && typeof patch.name === 'string') {
    const setId = await forceSetNamespace(patch.name, id);
    body = { ...body, setId };
  }
  return call(`${SETS}/${encodeURIComponent(id)}`, { method: 'PATCH', body });
}

/** Soft-delete a movement set — `PATCH` a `deleted` timestamp (DEC-029). */
export function removeSet(id) {
  return updateSet(id, { deleted: deletedNow() });
}

// --- goals (DEC-028, G2) --------------------------------------------------
// The `goals` collection — the builder's Analysis-tab "Against your goals"
// saved rulesets, promoted out of the flat `localStorage['wdl.goals']` blob.
// Unlike `movement_sets` (the `workouts` pattern) this follows the **vocab
// scope model** (DEC-025): a real `scope` column (`global | user`) and a
// nullable `user` relation. `global` rows are ownerless first-party defaults —
// `examples/goals/*.wdlg` ingested by `make goals:load` (G3), `goalId`
// `wdl:<slug>`; a `user` row is owned, `goalId` `<owner-handle>:<slug(title)>`
// re-slugged on rename. `apps/shared/goals-store.js` is the host-agnostic model
// over these calls, with a bundled offline fallback for the `global` list.

/** Every `global` goal ruleset, in `goalId` order. Reads need no auth. */
export async function listGlobalGoals() {
  const q = new URLSearchParams({ filter: liveOnly('scope="global"'), sort: 'goalId', perPage: '1000' });
  const data = await call(`${GOALS}?${q}`, { auth: !!authToken() });
  return data.items ?? [];
}

/**
 * The signed-in user's goal rulesets, in `goalId` order. Returns `[]` when
 * signed out (not an error — the Saved group just does not render).
 */
export async function listMineGoals() {
  const uid = currentUser()?.id;
  if (!uid) return [];
  const q = new URLSearchParams({ filter: liveOnly(`user="${uid}"`), sort: 'goalId', perPage: '1000' });
  const data = await call(`${GOALS}?${q}`);
  return data.items ?? [];
}

/**
 * Resolve *either* a 15-char PocketBase record id *or* a `<ns>:<slug>` `goalId`
 * to one goal ruleset — the `getByAnyId` / `getSetByAnyId` twin (DEC-028). The
 * colon is the discriminator: `wdl:…` and `<handle>:…` both carry one, a record
 * id never does.
 */
export async function getGoalByAnyId(x) {
  const key = filterValue(x);
  const byGoalId = async () => {
    const q = new URLSearchParams({ filter: liveOnly(`goalId="${key}"`), perPage: '1' });
    const data = await call(`${GOALS}?${q}`, { auth: !!authToken() });
    return data.items?.[0] ?? null;
  };
  if (key.includes(':')) {
    const hit = await byGoalId();
    if (hit) return hit;
    const e = new Error("The requested resource wasn't found.");
    e.status = 404;
    throw e;
  }
  try {
    return await call(`${GOALS}/${encodeURIComponent(key)}`, { auth: !!authToken() });
  } catch (e) {
    if (e.status === 404) {
      const hit = await byGoalId();
      if (hit) return hit;
    }
    throw e;
  }
}

/**
 * Create a goal ruleset. Always `scope: "user"` with `user` = the caller
 * (DEC-028 — the builder never writes a `global` row); `goalId` from
 * `forceGoalNamespace(title)` so the key and the title never disagree.
 */
export async function createGoal({ title, source }) {
  const uid = currentUser()?.id;
  if (!uid) throw new Error('not signed in');
  const goalId = await forceGoalNamespace(title);
  return call(GOALS, {
    method: 'POST',
    body: { title, source, scope: 'user', user: uid, goalId },
  });
}

/**
 * Patch a goal ruleset — pass only what changes (`title`, `source`). When
 * `title` is in the patch the `goalId` is recomputed via
 * `forceGoalNamespace(title, id)` (self excluded from the clash check) and
 * written alongside it, so a rename re-slugs (DEC-028); a patch without `title`
 * leaves `goalId` untouched.
 */
export async function updateGoal(id, patch) {
  let body = patch;
  if (patch && typeof patch.title === 'string') {
    const goalId = await forceGoalNamespace(patch.title, id);
    body = { ...patch, goalId };
  }
  return call(`${GOALS}/${encodeURIComponent(id)}`, { method: 'PATCH', body });
}

/** Soft-delete a goal ruleset — `PATCH` a `deleted` timestamp (DEC-029). */
export function removeGoal(id) {
  return updateGoal(id, { deleted: deletedNow() });
}

// --- sessions (DEC-051) ------------------------------------------------------
// What someone did, saved to their account. A row is the whole `.wdlr` in
// `source`, and it is its owner's alone. `session-store.js` is what the pages
// call to save: it keeps the session on the device until this has answered.
//
// `shared` is what others may see of it, empty while it is private (DEC-065), and
// `public_sessions` is where they see it. `share.js` says what goes in.

/** The signed-in user's sessions, newest first. All of them: progress is read across years. */
export async function listSessions() {
  const uid = currentUser()?.id;
  if (!uid) throw new Error('not signed in');
  const all = [];
  for (let page = 1; ; page++) {
    const q = new URLSearchParams({
      filter: liveOnly(`owner="${filterValue(uid)}"`), sort: '-at,-id', perPage: '200', page: String(page),
    });
    const data = await call(`${SESSIONS}?${q}`);
    all.push(...(data.items ?? []));
    if (page >= (data.totalPages ?? 1)) return all;
  }
}

/** True for PocketBase saying that a row with this key is there already. */
const isTaken = (e) => e?.status === 400
  && Object.values(e.fields ?? {}).some((f) => f?.code === 'validation_not_unique');

/**
 * Save a session, or the changes to one saved before. `sessionId` says which it
 * is, so sending the same one twice, from two tabs or after an answer that never
 * came, leaves one row.
 *
 * Never changes who can see it: a new one is private, and one saved before stays as it
 * is on the server, wherever that was changed. `others` is the record as others may see
 * it, for one that is public. The server holds to that too. It takes a session public
 * only when asked in as many words (`?share=yes`), which `shareSession` does, and one
 * sent `again` after it was deleted is refused, which throws with `deleted` on it (DEC-065).
 *
 * `over`, where it is given, is every text of it this device knows the account to have
 * had. Is there another, it was changed elsewhere, and this throws, with that row as
 * `there`, and changes nothing. A watch sends its session bare as often as it is asked.
 * What comes back then has `had` on it, where the account had the session already.
 */
export async function saveSession({ sessionId, at, source, others, over }, { again = false } = {}) {
  const uid = currentUser()?.id;
  if (!uid) {
    throw Object.assign(new Error('You are not signed in. Sign in to do this.'), { auth: 'signed-out' });
  }
  const there = () => findSession(sessionId);
  const change = async (rec, retry = true) => {
    if (over && ![source, ...over].some((known) => known.trim() === rec.source.trim())) {
      throw Object.assign(new Error('the account has another version of this session'), { there: rec });
    }
    try {
      const row = await call(`${SESSIONS}/${encodeURIComponent(rec.id)}`, {
        method: 'PATCH', body: { at, source, ...(rec.shared && { shared: others }) },
      });
      // Deleted from another device after it was looked up: this filled the emptied row again, where nobody sees it.
      if (row.deleted) {
        await removeSession(row.id);
        throw Object.assign(new Error('this session was deleted meanwhile'), { deleted: true });
      }
      return over ? { ...row, had: true } : row;
    } catch (e) {
      // The server refuses it where who can see it was changed since it was looked up.
      const now = retry && e.status === 404 && await there();
      if (now && !!now.shared !== !!rec.shared) return change(now, false);
      throw e;
    }
  };
  const had = await there();
  if (had) return change(had);
  try {
    return await call(`${SESSIONS}${again ? '?again=yes' : ''}`, { method: 'POST', body: { owner: uid, sessionId, at, source } });
  } catch (e) {
    if (e.fields?.sessionId?.code === 'session_deleted') throw Object.assign(e, { deleted: true });
    const now = isTaken(e) && await there();
    if (now) return change(now);
    throw e;
  }
}

/** The signed-in user's session with this `sessionId`, or nothing where the account has none. */
export async function findSession(sessionId) {
  const q = new URLSearchParams({
    filter: liveOnly(`owner="${filterValue(currentUser()?.id)}" && sessionId="${filterValue(sessionId)}"`), perPage: '1',
  });
  return (await call(`${SESSIONS}?${q}`)).items?.[0];
}

/**
 * Show a session to everyone, or with no `textForOthers` to nobody else. What others
 * get is written from the record as it is now, which may be newer than on the page.
 * What it throws has `sent` on it where the server may have changed something all the same.
 */
export async function shareSession(id, textForOthers) {
  const at = `${SESSIONS}/${encodeURIComponent(id)}`;
  const put = (query, shared) => call(at + query, { method: 'PATCH', body: { shared } }).catch((e) => { throw Object.assign(e, { sent: true }); });
  if (!textForOthers) return put('', '');
  let { source } = await call(at);
  for (;;) {
    const row = await put('?share=yes', textForOthers(source));
    // Corrected between the two, by somebody who took it for private.
    if (row.source === source) return row;
    ({ source } = row);
  }
}

/**
 * Shared sessions, all that `query` leaves, in the order of their ids: the server doesn't
 * say when in the day one was. Asked for as a guest, like the library, since everyone gets the same.
 */
async function sharedSessions(query) {
  const all = [];
  for (let page = 1; ; page++) {
    const q = new URLSearchParams({ sort: 'id', perPage: '200', ...query, page: String(page) });
    const data = await call(`${PUBLIC_SESSIONS}?${q}`, { auth: false });
    all.push(...(data.items ?? []));
    if (page >= (data.totalPages ?? 1)) return all;
  }
}

/** The ones an account shares. */
export const listPublicSessions = (handle) => sharedSessions({ filter: `handle="${filterValue(handle)}"` });

/**
 * The ones of a workout, by its ID (`crossfit:fran`), whoever did them (DEC-070). Which
 * workout a session was of is the first line of its text, as `formatResult` in the core
 * writes it. The server can only be asked for the words anywhere in it, which brings
 * `fran-2` along, so the line is read here. (A pattern with a `%` could ask for the line,
 * but the web server in front of the live database answers any `%` with an error.)
 */
async function ofWorkout(id, query) {
  if (!/^[a-z0-9-]+:[a-z0-9-]+$/.test(id)) return [];
  const rows = await sharedSessions({ filter: `source~"result: ${id}"`, ...query });
  return rows.filter((r) => /^result: (\S+)(?:\s|$)/.exec(r.source)?.[1].toLowerCase() === id);
}
export const listWorkoutSessions = (id) => ofWorkout(id);

/** How many of those there are, and of how many people, fetching no more of each than that line. */
export async function countWorkoutSessions(id) {
  return headcount(await ofWorkout(id, { fields: `handle,source:excerpt(${id.length + 20})`, perPage: '1000' }));
}
export const headcount = (rows) => ({ sessions: rows.length, people: new Set(rows.map((r) => r.handle)).size });

/** One shared session, `{ id, handle, source }`. A private one is a 404, like one that never was. */
export function getPublicSession(id) {
  return call(`${PUBLIC_SESSIONS}/${encodeURIComponent(id)}`, { auth: false });
}

/**
 * Delete a session for good (DEC-079). The row stays, hidden, because a device that still has the
 * session waiting is told by it that it was deleted. What was in it goes: the text and what
 * others saw. The server wants a text and a time in every row, so there is a dash and the time
 * of the deletion. When the session began stays all the same: its `sessionId` is made of it.
 */
export function removeSession(id) {
  const now = deletedNow();
  return call(`${SESSIONS}/${encodeURIComponent(id)}`, { method: 'PATCH', body: { deleted: now, at: now, source: '-', shared: '' } });
}

// --- movements (curated layer, DEC-020) --------------------------------------
// The `movements` collection: list/view are open (`scope = "global"`), writes
// are admin-only (`@request.auth.admin = true`). The M5 movement editor writes
// through these; `scripts/movements-to-db.mjs` (M3) does the bulk ingest over
// the same routes. All Phase-1 rows are `scope: "global"`.

/** Every global movement, in `movementId` order. Reads need no auth. */
export async function listMovements() {
  const q = new URLSearchParams({ filter: liveOnly('scope="global"'), sort: 'movementId', perPage: '1000' });
  const data = await call(`${MOVEMENTS}?${q}`, { auth: !!authToken() });
  return data.items ?? [];
}

/** One global movement by its registry id (`movementId`), or `null` if absent. */
export async function getMovementByMovementId(movementId) {
  const q = new URLSearchParams({ filter: liveOnly(`movementId="${filterValue(movementId)}"`), perPage: '1' });
  const data = await call(`${MOVEMENTS}?${q}`, { auth: !!authToken() });
  return data.items?.[0] ?? null;
}

/**
 * Create a global movement. Always `scope: "global"` (Phase 1). The server
 * enforces admin — a signed-out or non-admin caller gets PocketBase's bare
 * `400 "Failed to create record."`, which `call()` rewrites into a sign-in /
 * permission message (`err.auth`) the caller surfaces.
 */
export function createMovement(fields) {
  return call(MOVEMENTS, { method: 'POST', body: { ...fields, scope: 'global' } });
}

/** Patch a movement by its PocketBase record id. Admin-only, server-enforced. */
export function updateMovement(id, patch) {
  return call(`${MOVEMENTS}/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
}

/** Soft-delete a movement — `PATCH` a `deleted` timestamp (DEC-029). Admin-only. */
export function removeMovement(id) {
  return updateMovement(id, { deleted: deletedNow() });
}

// --- vocabularies (equipment + patterns, DEC-025) --------------------------
// The `equipment` and `patterns` collections: list/view open (`scope =
// "global"`), writes admin-only (`@request.auth.admin = true`) — the same rules
// `movements` carries. `apps/shared/vocab.js` reads these through the two
// helpers below and falls back to its bundled literals when the call fails;
// `scripts/vocab-to-db.mjs` (V8) does the bulk ingest over the same routes.
// Sorted by `termId`, which is what the editor's picker shows and, for
// equipment, the order `registry/equipment.json` is already written in.

/** Every global equipment term, in `termId` order. Reads need no auth. */
export async function listEquipment() {
  const q = new URLSearchParams({ filter: 'scope="global"', sort: 'termId', perPage: '1000' });
  const data = await call(`${EQUIPMENT}?${q}`, { auth: !!authToken() });
  return data.items ?? [];
}

/** Every global movement pattern, in `termId` order. Reads need no auth. */
export async function listPatterns() {
  const q = new URLSearchParams({ filter: 'scope="global"', sort: 'termId', perPage: '1000' });
  const data = await call(`${PATTERNS}?${q}`, { auth: !!authToken() });
  return data.items ?? [];
}

/**
 * Create a global vocabulary term (V9's inline "＋ new term"). Always
 * `scope: "global"`, `synonyms` defaulting to `[]` — the twin of `createMovement`.
 * The server enforces admin (`@request.auth.admin = true`); a signed-out or
 * non-admin caller gets PocketBase's bare 400, which `call()` rewrites into a
 * sign-in / permission message the caller surfaces inline.
 * `fields` is `{ termId, name }` (plus an optional `synonyms`).
 */
const createVocabTerm = (route) => (fields) =>
  call(route, { method: 'POST', body: { synonyms: [], ...fields, scope: 'global' } });

export const createEquipmentTerm = createVocabTerm(EQUIPMENT);
export const createPatternTerm = createVocabTerm(PATTERNS);

// --- a watch -------------------------------------------------------------------
//
// A watch is connected to an account by its owner, on a page the watch opened (DEC-075).
// What it does by itself goes through routes of its own, in pb_hooks/wdl_watch.pb.js.

const WATCHES = '/collections/watches/records';
const SENT = '/collections/watch_workouts/records';
const RUNS = '/collections/watch_runs/records';

/** Every row of one's own, or none where the server hasn't got the collection yet. */
const listOwn = (path, sort) => call(`${path}?${new URLSearchParams({ sort, perPage: '200' })}`)
  .then((data) => data.items ?? [], (e) => { if (e.status === 404) return []; throw e; });

/** The watch that waits to be connected with this code: `{ check, name }`. */
export const waitingWatch = (code) => call(`/watch/pair/${encodeURIComponent(code)}`);
/** What the server says of one it refuses is about the watch, and not about the sign-in. */
export const connectWatch = (code) => call(`/watch/pair/${encodeURIComponent(code)}`, { method: 'POST', explain: false });

/** The watches of whoever is signed in: `{ id, name, created, seen }`. */
export const listWatches = () => listOwn(WATCHES, '-created');
/** Throws where whoever is signed in has none, and says what to do. Asked on the press, so one connected just now counts. */
export async function needWatch() {
  if ((await listWatches()).length) return;
  // A sign-in that has run out gets an empty list too.
  if (!await refreshAuth()) throw new Error('your sign-in has run out. Sign in again, then send it.');
  throw Object.assign(new Error('none is connected to your account yet. Open WEX on the watch, pick Connect to WEX, and press Connect on your phone.'), { noWatch: true });
}
export const removeWatch = (id) => call(`${WATCHES}/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** What was sent and is still there, newest first: `{ id, title, plan, keep, created }`. The ten newest stay, and those to `keep`. */
export const listSent = () => listOwn(SENT, '-created');
export const removeSent = (id) => call(`${SENT}/${encodeURIComponent(id)}`, { method: 'DELETE' });
/** Whether it always stays on the watch, or goes once ten newer ones were sent (DEC-077). */
export const keepOnWatch = (id, keep) => call(`${SENT}/${encodeURIComponent(id)}`, { method: 'PATCH', body: { keep } });

/** Send a workout to every watch of one's own, in the place of older ones that are the `same`, by their plan. */
export async function sendToWatch({ title, plan }, same) {
  const older = await listSent().then((all) => all.filter((w) => same(JSON.parse(w.plan)))).catch(() => []);
  const keep = older.some((w) => w.keep) || undefined;
  const row = await call(SENT, { method: 'POST', body: { owner: currentUser()?.id, title, plan: JSON.stringify(plan), keep } });
  // It is there, whatever becomes of the older ones.
  await Promise.all(older.map((w) => removeSent(w.id))).catch(() => {});
  return row;
}

/** What was done on a watch and isn't a session yet: `{ id, began, run }`. */
export const listRuns = () => listOwn(RUNS, 'created');
export const removeRun = (id) => call(`${RUNS}/${encodeURIComponent(id)}`, { method: 'DELETE' });

// --- reports (DEC-084) -----------------------------------------------------------
// Anyone signed in may report what somebody shares, and an admin deals with it. The routes and
// what they refuse are in deploy/pocketbase/pb_hooks/wdl_reports.pb.js.

/** These routes say themselves what is wrong, except that a sign-in has run out. */
const ask = (path, options) => call(path, { ...options, explain: false })
  .catch(async (e) => { if (e.status === 401) await explainAuthFailure(e, true); throw e; });

/** Whether the server takes reports: until its database step has run, an account has no `blocked`. */
export async function takesReports() {
  const there = () => typeof currentUser()?.blocked === 'boolean';
  if (currentUser() && !there()) await refreshAuth();
  return there();
}
/** Report `{ kind, item, reason, note }`, where `item` is a row's id. */
export const sendReport = (what) => ask(REPORTS, { method: 'POST', body: what });
/** For an admin: `{ reported, gone, hidden, blocked }`. */
export const listReports = () => ask(REPORTS);
/** `hide`, `show` or `leave` a `{ kind, item }`, or `block` or `unblock` a `{ user }`. */
export const dealWith = (act, what) => ask(`${REPORTS}/${act}`, { method: 'POST', body: what });
