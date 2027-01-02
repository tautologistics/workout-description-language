# deploy/ — hosting runbook

The public WDL instance: the static apps plus **PocketBase** beside them for
Google sign-in and saved/shared workouts. Rationale, and the alternatives that
were rejected, are in
[`../docs/context/topics/settled-decisions.md`](../docs/context/topics/settled-decisions.md)
(DEC-016). This file is the operational how-to.

- **Item 18** (done 2026-08-30): PocketBase up on the VPS behind the panel proxy
  + TLS, same-origin, with the `workouts` collection and Google OAuth2.
- **Item 19** (done 2026-08-30): the static-app deploy. Because the panel proxy
  sends the **whole domain** to PocketBase, the apps ship into PocketBase's
  `pb_public/` (served at `/` for any non-`/api/`, non-`/_/` path) — not a
  separate nginx root. `scripts/deploy-web.mjs` builds the served subtree and
  rsyncs it there. See "## 10. Static apps" below.
- **Item 20** (code landed 2026-08-30, live verification pending a paired Google
  sign-in): the frontend that calls `/api/...` — `apps/shared/pocketbase.js`
  (hand-rolled `fetch` client, no SDK), the builder's **Sign in with Google** /
  **My workouts** / share controls, `apps/builder/auth-callback.html` (the OAuth
  redirect target), and the board resolving `/apps/display/?w=<id>`. All of it
  ships inside the existing `apps/` wholesale copy — no `deploy-web.mjs` change.
  **Before it works live:** register the second redirect URI in §8, then
  `node scripts/deploy-web.mjs`.

## As-built (the live instance)

| Thing            | Value                                                        |
|------------------|-------------------------------------------------------------|
| Host             | DreamHost **managed** VPS `<vps-host>` — Ubuntu 22.04, **no root** |
| OS account       | `<ssh-user>`, home `/home/<ssh-user>`       |
| Domain           | `https://wex.androidempathy.com`                            |
| PocketBase       | v0.40.1, `~/pb/pocketbase`, data `~/pb/pb_data`             |
| Bind             | `0.0.0.0:8090` (see "Known issue" below)                    |
| Process          | **user** systemd unit `~/.config/systemd/user/pocketbase.service`, linger enabled |
| Web / TLS        | DreamHost panel **Proxy Server** (`/` → port 8090) + panel Let's Encrypt |
| Admin UI         | `https://wex.androidempathy.com/_/` , superuser `<superuser-email>` (pw in password manager) |
| API              | `https://wex.androidempathy.com/api/...`                    |
| OAuth redirect   | `https://wex.androidempathy.com/api/oauth2-redirect`        |

**No secrets in this directory.** `deploy/.gitignore` excludes `*.env`,
`pb_data/`, the `pocketbase` binary, logs and pidfiles. The Google client
secret and the superuser password live in Chris's password manager and (as a
convenience backup, mode `600`) in `deploy/pocketbase/pocketbase.env` on the box
— never committed. `env.example` is the template.

## Files here

| File | Role |
|---|---|
| `pocketbase/pocketbase.user.service` | **the unit that runs the live instance** (per-user, no root) |
| `pocketbase/pocketbase.service` | system unit — reference only, for a host where you have root |
| `pocketbase/run-pocketbase.sh` + `crontab.fragment` | cron keepalive (fallback for a host with neither root nor user-linger) **+ the nightly SQLite backup line (task M6) — wanted on every box, systemd or not**|
| `pocketbase/pb_migrations/` | collection schema migrations (`workouts`, `users.admin`, `movements`), auto-applied on start ([README](pocketbase/pb_migrations/README.md)) |
| `pocketbase/env.example` | secret-file template |
| `pocketbase/backup-to-s3.mjs` | encrypts the nightly snapshot and copies it to Wasabi or Backblaze B2, and checks a copy before a restore (§9); its tests run with `make test:deploy` |
| `pocketbase/visitors.mjs` | run on the VPS: whether the request limit tells visitors apart (§5) |
| `nginx/wdl.conf` | a hand-managed nginx vhost — **not used on DreamHost** (panel does it); kept for a self-managed host |
| `../scripts/deploy-web.mjs` | builds + stages the static builder/board, checks it loads, and rsyncs it into `pb_public/` (item 19) |
| `dreamhost/deploy.sh` | publishes `origin/main` on the VPS; run by the GitHub Action (§11) |
| `dreamhost/database.sh` | the part of `deploy.sh` that applies migrations and hooks, when a person starts it (§11, "Database changes") |
| `dreamhost/deploy.test.mjs`, `dreamhost/database.test.mjs` | those two against a pretend VPS (`make test:deploy`, Linux) |
| `dreamhost/connect.test.mjs` | when a run may connect again, with a pretend `ssh` |
| `pocketbase/pb_hooks.test.mjs`, `pocketbase/pb_rules.test.mjs`, `pocketbase/proxy.test.mjs` | the hooks, the access rules and the request limit, asked of a real PocketBase. `pocketbase/test-server.mjs` starts it, and ends one that hangs |
| `../.github/workflows/deploy.yaml` | on a push to `main`: tests, then `deploy.sh` over SSH. By hand with "database" ticked: the database step (§11) |
| `../.github/workflows/test.yaml` | those tests, which every pull request runs too |

---

## 0. Architecture

```
  browser ──HTTPS──▶ DreamHost panel Proxy Server ──HTTP──▶ <vps-ip>:8090
  https://wex.androidempathy.com   (terminates TLS,          (PocketBase, user
                                    Let's Encrypt cert)        systemd service)
                                                              ├─ /api/  REST + OAuth
                                                              ├─ /_/    admin UI
                                                              └─ /      pb_public/ (item 19)
```

Same-origin: the browser only ever talks to `https://wex.androidempathy.com`, so
the apps call `/api/collections/...` with **no CORS**.

---

## 1. VPS capability check (run once, on a new box)

```sh
whoami; uname -a; cat /etc/os-release | head -3
sudo -n true 2>&1                         # root? (managed VPS: no)
loginctl enable-linger "$USER" 2>&1       # user units at boot? (managed VPS: yes)
systemctl --user show-environment >/dev/null 2>&1 && echo "user systemd OK"
crontab -l >/dev/null 2>&1 && echo "crontab OK"    # keepalive fallback
uname -m                                  # x86_64 -> linux_amd64
curl -sS -o /dev/null -w '%{http_code}\n' -L https://github.com/pocketbase/pocketbase/releases/latest
```

**Decision gate.** PocketBase needs a persistent process (systemd — system or
lingering-user — or `@reboot` cron), plus something in front doing TLS. On the
DreamHost managed VPS that resolves to: lingering user unit + panel Proxy
Server. If a box has none of those, stop and raise the fallback with Chris
(DreamHost DreamCompute, or a small box elsewhere) rather than hacking around it.

---

## 2. Domain / DNS

`wex.androidempathy.com` was already a hosted domain in the DreamHost panel
(it is the VPS's own hostname), so DNS was already pointed. For a fresh
subdomain: add it in the panel, point an `A` record at the VPS IP, wait for
`dig +short <domain>` to return it.

---

## 3. Install PocketBase

As the VPS user, `$PB_DIR` = `$HOME/pb`:

```sh
mkdir -p ~/pb/pb_data ~/pb/pb_migrations ~/pb/pb_backups && cd ~/pb
PB_VER=$(curl -fsSL https://api.github.com/repos/pocketbase/pocketbase/releases/latest \
  | grep -oP '"tag_name":\s*"v\K[^"]+')
curl -fsSL -o pb.zip \
  "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VER}/pocketbase_${PB_VER}_linux_amd64.zip"
unzip -o pb.zip pocketbase && rm pb.zip
./pocketbase --version
```

Put the collection migrations in place:

```sh
cp /path/to/repo/deploy/pocketbase/pb_migrations/*.js ~/pb/pb_migrations/
```

From then on, from a repo checkout with SSH to the box, **`make deploy:db`** does
this and restarts PocketBase to apply — `rsync` (no `--delete`, so admin-UI
snapshot migrations on the box are left alone) of
`deploy/pocketbase/pb_migrations/*.js` then `systemctl --user restart pocketbase`
+ a health check. *Since 2026-12-29 the usual way is the Deploy workflow with "database"
ticked (§11, "Database changes"), which takes a backup first and puts things back when a
step fails. `make deploy:db` does neither. It is for a day when GitHub can't be used.*

---

## 4. Process supervision — user systemd (the live path)

```sh
loginctl enable-linger "$USER"
mkdir -p ~/.config/systemd/user
cp /path/to/repo/deploy/pocketbase/pocketbase.user.service \
   ~/.config/systemd/user/pocketbase.service
systemctl --user daemon-reload
systemctl --user enable --now pocketbase
systemctl --user status pocketbase --no-pager
curl -sS http://127.0.0.1:8090/api/health        # {"code":200,...}
```

The unit binds `0.0.0.0:8090` — **required**, see the known issue below; a
`127.0.0.1` bind makes the panel proxy return 503.

**Reboot test** (item-18 deliverable): a managed VPS reboots from the panel
(*Servers & Usage → Manage → Reboot*). After it is back:
`curl -sS https://wex.androidempathy.com/api/health`.

Alternatives, if a box can't do the above: `pocketbase.service` (system unit,
needs root) or `run-pocketbase.sh` + `crontab.fragment` (cron keepalive).

---

## 5. Web + TLS — DreamHost panel Proxy Server

No nginx editing, no certbot (no root). In the panel:

1. **Servers & Usage → Manage** (this VPS) → scroll to **Proxy Server**.
2. Add a proxy: **URL** = `wex.androidempathy.com`, **path** = `/` (the form
   rejects a blank path even though the help text says otherwise — `/`
   prefix-matches the whole domain), **port** = `8090` → **Add Proxy**.
3. Enable the free **Let's Encrypt** certificate for the domain
   (*Websites → Secure Certificates*, or the domain's *Security* tab). The proxy
   terminates TLS with it.
4. Turn the **Web Application Firewall** off for this domain: *Manage Websites → Manage → Security → Website
   Security* ([DreamHost's guide](https://help.dreamhost.com/hc/en-us/articles/215947927)). On, it refuses saves in PocketBase's admin UI.

Verify: `curl -sS https://wex.androidempathy.com/api/health` → `{"code":200,...}`,
and `https://wex.androidempathy.com/_/` loads the admin UI.

### DreamHost's web application firewall is off

Off since 2027-01-01. It reads requests for what looks like an attack, and answers those with **418** before PocketBase sees
them. It did so to every save of the `users` collection that day, a harmless one included, and the admin UI only said "Something went
wrong". Once it was off, the same save worked.

**What that gives up:** a filter in front of PocketBase and its admin sign-in for known kinds of attack. DreamHost's guide names injected SQL and
scripts, and some password guessing. So a hole in PocketBase itself has one layer less over it, and upgrades (§9) matter more.
Against guessing there are now the superuser's password and the rate limiter alone. What guards WEX was never this: it is the collection rules,
the hooks, PocketBase's rate limiter and the superuser's password. (The limiter tells visitors apart by the setting in
"Telling visitors apart", below.) Nothing in
[the security audit](../docs/context/topics/security-audit.md) counted on it, and port 8090 (below) went past it all along.

**If it comes back,** after a change in the panel for instance, saves in the admin UI fail again. Try one, then look for a new line here,
on the server:

```sh
grep '" 418 ' ~/logs/wex.androidempathy.com/https/access.log | tail -n 5
```

That file has the current day alone, and `access.log.0` the day before. The lines hold visitors' addresses, so keep them out of this repo.

Turn it off again (step 4). When a save can't wait, go past it with a tunnel, as Chris did that day:

```sh
ssh -N -L 8091:127.0.0.1:8090 <alias>
```

`<alias>` is the WEX entry in `~/.ssh/config`. Then sign in at `http://127.0.0.1:8091/_/` on the same computer.
Ctrl-C ends the tunnel.

### Telling visitors apart

**On since 2027-01-02:** the setting below is made, and `visitors.mjs` said that a made-up address is not believed. Two
visitors at once (step 4) were seen on a copy only.

PocketBase's request limit counts by address, and without the setting every visitor behind the proxy has the server's own. So all of them would share one
limit: two sign-ins in three seconds, with PocketBase's own rules, for the whole site. Tried on a copy of 0.40.1 behind Apache and nginx
([DEC-088](../docs/context/topics/settled-decisions.md#dec-088-a-visitors-address-is-believed-from-the-proxy-alone)).

**Whether it is so on the server** is for `visitors.mjs` to say. It reads the log and the settings, and prints counts without an address:

```sh
ssh <alias> '~/.local/node/bin/node --no-warnings ~/wdl/deploy/pocketbase/visitors.mjs'
```

Most requests should be under "through the proxy". If they are under "from elsewhere" and mostly from one address, the hook below doesn't know the
proxy's address and would take its header away: change `lib/proxy.js` first.

**To switch it on,** in this order, because of port 8090 (below):

1. Run the database step (§11), so that `pb_hooks/wdl_proxy.pb.js` is there. Without it, anybody who goes straight to port 8090 could
   name a new address with every request and never be limited, where now they are.
2. In the admin UI, at the site's own address and not through the tunnel, *Settings → Application → IP proxy headers*: type `X-Forwarded-For`, leave *IP priority* on **Use rightmost IP**, and
   save. Leftmost is the one a visitor can make up.
3. **Resolved user IP** there must now be your own address, the one a "what is my IP" page shows. If it still is the server's, the proxy sends no such
   header: clear the field again, because then what a visitor writes in it would be believed.
4. Open the site on a phone without Wi-Fi and on a computer, then run `visitors.mjs` again. *In the last 15 minutes* it must count two
   visitors or more through the proxy, with none "as this server itself" a quarter of an hour after the save, and say that a made-up address was not believed.

*Detected proxy header* says N/A before step 2 whatever the proxy sends: PocketBase 0.40.1 looks for `X‑Forwarded-For`, with a
hyphen that isn't one (`apis/health.go`).

**What else changes with it:** the log and "Login from a new location" (§8a) go by the visitor's address too. So everybody who signed in before gets that mail
once at their next sign-in, and then from each new network, as a phone has often.

### Known issue: port 8090 exposure

The panel proxy connects to the daemon over the VPS **public IP**, so PocketBase
must bind `0.0.0.0` and `http://<vps-ip>:8090` is reachable from the
internet, bypassing the HTTPS proxy. Loopback and private-IP binds were both
tested and both make the proxy 503.

- **Mitigation in place:** every PocketBase route requires auth; collection
  rules are the real gate; superuser password is strong and in a password
  manager; PocketBase's built-in rate limiting is on (Chris enabled it 2026-11-21), and
  what comes in on this port can't name an address of its own ("Telling visitors apart", above);
  the app sets **Application URL** = `https://wex.androidempathy.com`
  so all generated links/redirects are HTTPS regardless of which port a request
  came in on. All real traffic uses the `https://` origin.
- **Residual risk:** an on-path attacker could read a token *if* a client ever
  used the plaintext `:8090` endpoint — no client does.
- **Real fix (open):** DreamHost support ticket asking them to firewall external
  inbound TCP 8090 (proxy still allowed). No root to do it locally.

---

## 6. Superuser

```sh
cd ~/pb && ./pocketbase superuser create you@example.com 'a-strong-password'
```

Chris created the superuser. Its email and password are in his password manager — not
the repo, not `pocketbase.env`. Log in at `https://wex.androidempathy.com/_/`.

### What a save in the admin UI leaves behind

When a save there won't go through, see §5, "DreamHost's web application firewall is off".

PocketBase writes down each change to a collection as `<time>_updated_<collection>.js` in `~/pb/pb_migrations`, and records it as
applied. A publish and a database run both leave such a file alone and don't warn about it. Commit one only when the
repo needs the change to rebuild the schema, as with `1788125462_updated_users.js`. Look first that no secret is in it, keep its
name, and try it on a fresh `pb_data`: it runs in the order of the names, and the repo's own are dated ahead of the clock.

---

## 7. The `workouts` collection

Created by `pb_migrations/1756600000_create_workouts.js` on first serve
(applied cleanly on v0.40.1). In the admin UI → *Collections* → `workouts`:

| field        | type                | notes                                   |
|--------------|---------------------|-----------------------------------------|
| `owner`      | relation → `users`  | required, single, cascade delete        |
| `title`      | text                | optional                                |
| `source`     | text                | required — the `.wdl` body              |
| `visibility` | select (single)     | `private` / `unlisted` / `public`       |
| `wdlId`      | text                | nullable — set on save from `@id` (`<handle>:<slug>`), tasks L2/L3, DEC-021; search key for L4 |
| `created`    | autodate            | on create                               |
| `updated`    | autodate            | on create + update                      |

Indexes: plain on `owner`, on `visibility`, and on `wdlId` (`idx_workouts_wdl_id`
— not unique; search/lookup key, tasks L2–L4).

API rules:

| rule       | value                                                     |
|------------|-----------------------------------------------------------|
| List       | `(owner = @request.auth.id \|\| visibility = "public") && deleted = null` |
| View       | `(owner = @request.auth.id \|\| visibility != "private") && deleted = null` |
| Create     | `@request.auth.id != "" && owner = @request.auth.id`     |
| Update     | `owner = @request.auth.id`                               |
| Delete     | `owner = @request.auth.id`                               |

The client always sends `visibility: "private"` on create. `public` is listed;
`unlisted` opens by its record id only (DEC-045,
`1798300000_list_public_only.js`). `movement_sets` has the same two rules.

If a future PocketBase version rejects the migration, set the collection up by
hand to match the tables above, then snapshot it —
`./pocketbase migrate collections` — and commit the generated file (see
[`pocketbase/pb_migrations/README.md`](pocketbase/pb_migrations/README.md)).

No `profiles` collection — item 20 adds one only if it turns out to need it.

---

## 7a. The `users.admin` field

Added by `pb_migrations/1756700000_add_users_admin.js` (queue task M2) on serve:
a `bool admin` field on the built-in `users` collection, so the `movements`
collection (task M1) can gate create/update/delete on
`@request.auth.admin = true`. The field is `false` for every record until set,
so the migration on its own changes nothing.

**After the migration applies, grant yourself admin:** admin UI → *Collections →
`users`* → open your own row (your Google sign-in email) → tick **admin** → Save. The
migration can't do this — it doesn't know the user id. Do the same for any other
account that should curate global movements.

**Since `1757600000_lock_users_rules.js` (SEC-1), granting admin is
superuser-only.** The `users` rules reject any client write that sets `admin`
or `org`, including a user's write to their own row. The admin UI (a
superuser) is unaffected, and so is this step.

---

## 7b. The `movements` collection

Created by `pb_migrations/1756800000_create_movements.js` (queue task M1,
DEC-020) on serve — applied cleanly on v0.40.1. The curated movement layer
(~972 rows) that lived in `registry/movements.json` moves here; that file stays
in the repo as the reviewable dump (`make movements:dump`, M4). One column per
per-movement field, so a dump/ingest round-trip is shape-for-shape:

| field               | type                | notes                                             |
|---------------------|---------------------|---------------------------------------------------|
| `movementId`        | text                | required — the registry `id` (not `id`, which is PocketBase's own record id) |
| `title`             | text                | required                                          |
| `aliases`           | json                | string[]                                          |
| `muscles`           | json                | `{ primary, secondary, support, sources }`        |
| `pattern`           | json                | string[]                                          |
| `laterality`        | json                | `("both"\|"split"\|"per-side")[]`                 |
| `measures`          | json                | `("distance"\|"calories")[]`                      |
| `implements`        | json                | scalar number in the data; json keeps load/dump uniform |
| `equipment`         | json                | string[] (always an array in the data)            |
| `related`           | json                | string[]                                          |
| `sameAs`            | json                | string[]                                          |
| `force`             | select (single)     | `push` / `pull` / `static`                        |
| `mechanic`          | select (single)     | `compound` / `isolation`                          |
| `load`              | select (single)     | `total` / `per-implement`                         |
| `defaultLaterality` | select (single)     | `both` / `split` / `per-side`                     |
| `lateralityAxis`    | select (single)     | `arm` / `leg` / `side` / `hand` / `direction`     |
| `source`            | text                | import provenance string                          |
| `scope`             | select (single)     | required — `global` / `user`; M3 writes every row `global` |
| `user`              | relation → `users`  | single, nullable, cascade delete — unused in Phase 1, present for Phase 2 |
| `created`           | autodate            | on create                                         |
| `updated`           | autodate            | on create + update                               |

Indexes: unique on `movementId` (M3's idempotency key), plain on `scope`.

API rules:

| rule       | value                          |
|------------|--------------------------------|
| List/View  | `scope = "global"`             |
| Create     | `@request.auth.admin = true`   |
| Update     | `@request.auth.admin = true`   |
| Delete     | `@request.auth.admin = true`   |

Global movements are readable signed-out; only an admin (§7a) may create, edit
or delete one. Phase 2 will widen List/View to also expose a viewer's own
`scope = "user"` rows.

If a future PocketBase version rejects the migration, set the collection up by
hand to match the tables above, then snapshot it —
`./pocketbase migrate collections` — and commit the generated file.

---

## 7c. `users.org` / `users.handle` + the org accounts

Added by `pb_migrations/1756900000_add_users_handle_and_orgs.js` (queue task
L1, the *workout library* epic,
[DEC-021](../docs/context/topics/settled-decisions.md#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it))
on serve — verified against a real v0.40.1 binary (`migrate up` / `down 1`
clean, a duplicate `handle` insert rejected by the index).

| field    | type          | notes                                              |
|----------|---------------|-----------------------------------------------------|
| `org`    | bool          | `false` for every record until set — flags a non-interactive account (owns a curated public set) |
| `handle` | text, unique  | the `@id` namespace prefix for the account's workouts; `[a-z0-9-]+`, user-editable |

Index: `CREATE UNIQUE INDEX idx_users_handle ON users (handle)`.

The same migration inserts three org rows — no OAuth identity, no sign-in,
`verified: true`, `org: true`, an unusable random password (an auth-collection
record needs one even though nobody authenticates as these):

| handle     | id                | notes                        |
|------------|-------------------|-------------------------------|
| `crossfit` | `org0crossfit001` | the CrossFit benchmark set (L5)|
| `hyrox`    | `org0hyrox000001` | the HYROX race + stations (L5) |
| `tabata`   | `org0tabata00001` | the Tabata protocol + variants (L5) |

A fourth, `breakfast-club` (`org0breakfast01`), comes from
`1798400000_add_breakfast_club_org.js`. Its workouts are not in this repo
([DEC-047](../docs/context/topics/settled-decisions.md#dec-047-breakfast-club-is-a-library-account-whose-workouts-are-only-in-the-database)).
After `make deploy:db`, load them from the folder they are kept in (add `--dry-run` inside
the quotes to see what it would do first):

```sh
make workouts:load ARGS="--from <folder> --library breakfast-club"
```

Before any later load, copy what was edited on the site back into that folder, or the load
undoes it:

```sh
make workouts:dump ARGS="--to <folder> --library breakfast-club"
```

A fifth, `wex` (`org0wex00000001`), comes from `1799150000_add_wex_org.js`. Its strength and
endurance workouts are in `examples/workouts/wex/`
([DEC-089](../docs/context/topics/settled-decisions.md#dec-089-the-wex-library-holds-strength-and-endurance-workouts-and-lifting-is-found-under-strength)).
After the database step, load them alone, so that no other library is touched:

```sh
make workouts:load ARGS="--from examples/workouts/wex --library wex"
```

**After the migration applies, glance at the admin UI**: *Collections →
`users`* — confirm the three org rows landed with `org` ticked and the right
`handle`, and that the `handle` field shows a unique-index badge. Nothing to
grant — org rows never sign in, so there's no admin flag or password to set
(contrast §7a). A real account gets its own handle automatically (a random
`adjective-noun` pair) on first sign-in via `apps/shared/pocketbase.js`
(`ensureHandle()`); the builder header lets a user change it afterward.

If a future PocketBase version rejects the migration, add the two fields and
the index by hand to match the table above, insert the three rows with the
fixed ids above, then snapshot the schema
(`./pocketbase migrate collections`) and commit the generated file.

---

## 7d. `workouts.wdlId`

Added by `pb_migrations/1757000000_add_workouts_wdlid.js` (queue task L2, the
*workout library* epic,
[DEC-021](../docs/context/topics/settled-decisions.md#dec-021-an-accounts-handle-is-the-id-namespace-forced-onto-every-workout-on-save-workoutswdlid-mirrors-it))
on serve — verified against a real v0.40.1 binary (`migrate up` / `down 1` /
`up` all clean; `wdlId` + `idx_workouts_wdl_id` land and revert together).

| field   | type          | notes                                                                 |
|---------|---------------|----------------------------------------------------------------------|
| `wdlId` | text (max 260)| nullable, no default — mirrors the `@id` (`<handle>:<slug>`); `null` for every existing row until re-saved (L3) or loaded (L6) |

Index: `CREATE INDEX idx_workouts_wdl_id ON workouts (wdlId)` — **plain, not
unique** (two owners may hold the same slug; same-owner collisions get L3's
`-2`/`-3` suffix). No API-rule change — the item-18 visibility rules are
untouched.

L2 is schema only: nothing sets `wdlId` yet. **L3** makes
`apps/shared/pocketbase.js` write it on every create/update (from the forced
`@id` line) and adds `getByAnyId`; **L4** searches on it; **L6**'s loader sets
it for the org library rows.

**After the migration applies, glance at the admin UI**: *Collections →
`workouts`* — confirm the `wdlId` text column is present and that
`idx_workouts_wdl_id` shows in the collection's index list. Nothing to
backfill or grant.

If a future PocketBase version rejects the migration, add the field and the
index by hand to match the above, then snapshot the schema
(`./pocketbase migrate collections`) and commit the generated file.

---

## 7e. Server-side write guards and CORS (security audit, 2026-11-21)

- **`pb_hooks/wdl_guards.pb.js`** (SEC-2, SEC-4): a non-superuser can only
  save a namespaced key (`wdlId`, `setId`, a `user` goal's `goalId`) under
  their own `<handle>:`, and only a handle that passes the app's
  `validateHandle()` rules. `make deploy:db` syncs `pb_hooks/` to
  `~/pb/pb_hooks` (with `--delete`), and PocketBase loads it by default.
- **`1798420000_admin_edits_org_workouts.js`**
  ([DEC-048](../docs/context/topics/settled-decisions.md#dec-048-an-admin-may-save-over-an-organizations-workout-and-the-builder-asks-which-every-time)):
  an admin may save over an organization's workout, and its key then stays under the
  organization's `<handle>:`. Needs the hooks that ship with it; `make deploy:db` syncs both.
- **`pb_hooks/wdl_proxy.pb.js`** ([DEC-088](../docs/context/topics/settled-decisions.md#dec-088-a-visitors-address-is-believed-from-the-proxy-alone)):
  a visitor's address in a header is believed from the proxy alone (§5, "Telling visitors apart").
- **`pb_hooks/wdl_cache.pb.js`** isn't a guard: it has browsers check the site's files for
  a new version (§10, "Cache headers").
- **`pb_hooks/wdl_watch.pb.js`** isn't a guard either: it is what a Garmin watch may ask
  (`/api/watch/…`, [DEC-075](../docs/context/topics/settled-decisions.md#dec-075-a-watch-is-connected-to-an-account-by-a-tap-on-the-phone-and-has-a-token-of-its-own)).
  Needs `1798800000_create_watches.js`, which ships with it.
- **`1757800000_guard_ownership_rules.js`** (SEC-3, SEC-6): rows can't be
  handed to another account, and a goal can't be flipped into the global tier
  by its owner.
- **CORS** (SEC-7): the unit passes `--origins https://wex.androidempathy.com`,
  so browsers on other sites can't call the API. A unit change needs `make
  deploy:unit`, which overwrites `~/.config/systemd/user/pocketbase.service`
  with the repo's copy, then daemon-reloads and restarts. If the box's unit has
  diverged from the repo, diff it first.

---

## 8. Google OAuth2

Cloud Console half (Chris's Google account):

1. <https://console.cloud.google.com/> → project "WDL hosted".
2. *APIs & Services → OAuth consent screen* (now *Google Auth Platform*) → **External**; app name, support +
   developer email; scopes `openid` / `email` / `profile`. It was in "Testing" mode, with Chris and training
   partners as test users, until 2027-01-02. See "Before strangers sign in", below.
3. *APIs & Services → Credentials → Create credentials → OAuth client ID → Web
   application*:
   - **Authorized JavaScript origin:** `https://wex.androidempathy.com`
   - **Authorized redirect URIs** (both):
     - `https://wex.androidempathy.com/api/oauth2-redirect` — PocketBase's own
       handler (the admin UI "Test" button, the SDK popup flow).
     - `https://wex.androidempathy.com/apps/builder/auth-callback.html` — the
       builder's redirect flow (queue item 20). `apps/shared/pocketbase.js`
       sends the browser to Google with this as `redirect_uri` and posts it
       back to `auth-with-oauth2` as `redirectURL`; the two must match a
       registered URI exactly or Google returns `redirect_uri_mismatch`.
4. Copy the client ID + secret.

PocketBase half: admin UI → *Collections → `users` → Options → OAuth2* → enable
**Google**, paste client ID + secret, Save. Back up id/secret in
`deploy/pocketbase/pocketbase.env` (mode `600`) and the password manager.

`users` is OAuth2 only (`1788200000_users_oauth_only.js`): leave **Identity/Password**
off. New accounts can be created only by the OAuth2 flow (or a superuser).

Verify:

```sh
curl -sS 'https://wex.androidempathy.com/api/collections/users/auth-methods'
# -> the response should list an oauth2 provider "google"
```

Then drive the flow with any Google account — the admin UI's provider
"Test" button, or the builder's **Sign in with Google** (item 20): complete
Google, confirm the redirect lands back on the app (`.../api/oauth2-redirect`
for the Test button, `.../apps/builder/auth-callback.html` for the builder)
with a `code`, and a `users` record is created.

### Before strangers sign in

**"Testing" mode keeps nobody out.** Google [lets anyone in](https://support.google.com/cloud/answer/15549945) without a list or a warning where an app asks for
no more than name, email and profile, and WEX asks for `userinfo.profile` and `userinfo.email` alone (read from the address of Google's page,
2027-01-02). *Corrected 2027-01-02:* this file said that it was for test users.

**They see "to continue to WEX", with the logo,** since Chris took the steps below (seen on the live site, signed out, 2027-01-02). Before, it was
"androidempathy.com". Google shows the name once the brand is [verified](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification). All of it is Chris's, and a change to the name, the logo or the links may have to be verified again:

1. In [Search Console](https://search.google.com/search-console), with the Google account that owns the project, add `androidempathy.com` as a **Domain** property. It gives a TXT
   record to add to the domain's DNS in DreamHost's panel. *It worked* when Search Console says "Ownership verified". Right after the record is added it may fail, until the record can be seen.
2. In [*Branding*](https://console.cloud.google.com/auth/branding), project "WDL hosted": **App name** `WEX`, **home page** `https://wex.androidempathy.com/`, **privacy policy**
   `https://wex.androidempathy.com/apps/privacy/`, **authorized domain** `androidempathy.com`. The logo is optional. *It worked* when it still says so after a reload.
   Google wants the home page to link to the privacy policy, and the front page does since this was written: publish that first.
3. In [*Audience*](https://console.cloud.google.com/auth/audience): **Publish app**. *It worked* when the publishing status is "In production".
4. Back in *Branding*: **Verify branding**. Google says a few minutes, or two to three working days when a person looks at it. At "Ready to publish", press
   **Publish branding** there, within seven days: step 3 published the app and not the brand. *It worked* when **Sign in with Google**, in a private
   window, says "to continue to WEX".

---

## 8a. Outgoing mail

WEX's own mail says that something was reported
([DEC-084](../docs/context/topics/settled-decisions.md#dec-084-anyone-signed-in-can-report-what-is-shared-and-an-admin-hides-it-or-blocks-the-person)).
It goes to the mailbox on the privacy page, `wex@androidempathy.com`, which DreamHost hosts.
Who is an admin makes no difference to it. Without a mail server set, PocketBase hands it to the VPS's `sendmail`,
and PocketBase's own guide says that such mail is often lost or taken for spam. To send it through the mailbox
instead, in the admin UI, *Settings → Mail settings*:

| Field | Value |
| --- | --- |
| Sender address | the mailbox itself, `wex@androidempathy.com`. Reports use it too |
| Use SMTP mail server | on |
| Host, port | `smtp.dreamhost.com`, `587` |
| TLS encryption | Auto (StartTLS) |
| Username | the whole address |
| Password | that mailbox's own (password manager). Never in this repo |

*On 2027-01-01 Chris reported a workout on the live site and the email arrived.* These are the settings Chris was
given, and nothing was said of changing one. Nobody has looked in the admin UI whether it was
this server or `sendmail` that sent it. The `Received` lines of the email would say so too.

Save, then **Send test email**, to the same mailbox. To try a real one, report a library workout on Browse, then press
**Leave it** on `/apps/reports/`. While a report is open, the same person's next one on the same thing sends nothing.

If the test is refused at sign-in, try the username without `@androidempathy.com`: DreamHost's guide gives both.

**When no email comes,** look at the thing's card on `/apps/reports/`:

- **It says "No email was sent about this".** The log (*Logs* in the admin UI) has "no email about a report" with
  the reason. With nothing in the log, ten emails had gone out that day, which is the limit.
- **It doesn't.** The mail server took it, so look in spam and in the mailbox for a bounce.

**PocketBase has a mail of its own,** which starts to arrive once this is set: "Login from a new location", to anyone
who signs in again from another network or browser. It is on unless somebody turned it off, and nothing in this
repo does. Its own words tell people to change their WEX password, and they have none, as they sign in with Google.
So Chris set the words below on 2027-01-01. They go in *Collections → `users` → Edit → Options →
Default Login alert email template*, with `{ALERT_INFO}` as it is, because PocketBase fills that in. They live in the
database: a restored snapshot has them, and a server set up without one needs them pasted again. *Settings →
Mail settings → Send test email → Login alert* shows them.

Subject:

```
New sign-in to your WEX account
```

Body:

```html
<p>Hi,</p>
<p>Someone just signed in to your WEX account from a new device or network:</p>
<p><em>{ALERT_INFO}</em></p>
<p>If that was you, there's nothing to do.</p>
<p><strong>If it wasn't you, check your Google account first,</strong> because that's what you sign in to WEX with. Google's security page shows your recent sign-ins and lets you change your password. Then reply to this email, and we'll help with your WEX account.</p>
<p>WEX, where you write, run and share workouts<br/>
https://wex.androidempathy.com</p>
```

The password is in PocketBase's database, so in every snapshot of it too. If the mailbox gets a new password,
it has to be entered here again, or the emails stop.

---

## 9. Operations

### Upgrade PocketBase

```sh
cd ~/pb
cp pocketbase "pocketbase.$(./pocketbase --version | awk '{print $NF}')"   # keep the old binary
# download the new release as in step 3, overwriting ./pocketbase
systemctl --user restart pocketbase
./pocketbase --version && curl -sS http://127.0.0.1:8090/api/health
```

Back up first (below). Read release notes for breaking changes to collection
rules or the migration API.

### Back up (SQLite)

Ad hoc, any time:

```sh
# admin UI: Settings -> Backups -> "Create backup"  (downloadable zip), or:
cd ~/pb
sqlite3 pb_data/data.db ".backup '$HOME/pb/pb_backups/data-$(date -u +%Y%m%dT%H%M%SZ).db'"
```

**Automated nightly backup — task M6.** Once the curated movement layer lives in
the DB (DEC-020), `~/pb/pb_data/data.db` is the primary copy of ~972 curated
movements plus every saved workout; `registry/movements.json` in the repo is only
as current as the last `make movements:dump`. So the box takes a dated snapshot
every night and a second copy is pulled off the box.

The mechanism is a **shell cron line**, not PocketBase's built-in scheduler: the
box already carries a per-user `crontab` for the keepalive fallback, so one more
greppable, version-controlled line beside it — with the schedule, the retention
prune and the path all visible in the repo — beats a setting buried in PB's
own DB that still needs a separate off-box cron anyway. The "box down at 03:17"
risk is equal for either scheduler and small (the keepalive means the box is
almost always up; a missed night loses at most a day of edits, and the off-box
pull only ever copies what exists). PB's scheduler is the fallback below, for a
box without `sqlite3`.

**On the VPS** — one line in the PocketBase account's `crontab -e`, from
[`pocketbase/crontab.fragment`](pocketbase/crontab.fragment) (which now carries
it next to the keepalive):

```
17 3 * * * sqlite3 "$HOME/pb/pb_data/data.db" ".backup '$HOME/pb/pb_backups/data-$(date -u +\%F).db'" >> "$HOME/pb/pb_backups/backup.log" 2>&1 && find "$HOME/pb/pb_backups" -name 'data-*.db' -mtime +30 -delete
```

- `.backup` is SQLite's online hot-copy — safe to run while PocketBase is live.
  It captures `pb_data/data.db` only: users, workouts, movements. `auxiliary.db`
  (request logs) and `storage/` (uploaded files — none yet, workouts are text)
  are **not** in it; if either becomes load-bearing, switch to the PB zip below.
- `\%F` — cron turns an unescaped `%` into a newline, so every `%` in a crontab
  command must be backslash-escaped. `\%F` reaches the shell as `%F`, giving one
  `data-YYYY-MM-DD.db` per night.
- `find … -mtime +30 -delete` keeps ~30 days on the box; the off-box copy keeps
  the long tail.
- This line is wanted **whether or not** the box uses the systemd unit — it is
  supervision-independent.

**Off the box** — pull to Chris's machine over the same `~/.ssh/config` alias
`make deploy` uses (so no new key material anywhere; the VPS never needs an
outbound credential). From a repo checkout:

```sh
make backups:pull   # rsync -av <ssh-alias>:pb/pb_backups/ db-backups/  (WDL_BACKUP_DIR to override)
```

The snapshots land in **`db-backups/`** at the repo root — repo-relative on
purpose, not a home-directory path. Its contents (and `pull.log`) are
git-ignored; `db-backups/README.md` is the only tracked file, so the directory
exists in a fresh clone. Set `WDL_BACKUP_DIR` (absolute path) in `.env` or the
environment to keep backups elsewhere.

No `--delete`: the local copy accumulates history past the VPS's 30-day prune.
A **pull** is chosen over a VPS **push cron** deliberately — a push would need an
outbound keypair minted on the managed box and Chris's laptop reachable at backup
time; a pull reuses the credential direction that already works for `make deploy`.
*Since 2026-12-26 there is also a push, to Wasabi and Backblaze B2 (below).* Neither
reason holds there: they are always up, and the keys they need can only add files. The
pull stays, as a copy that depends on neither.
For a hands-off copy, add a line to Chris's *own* crontab (not the fragment,
which is the VPS's):

```
0 6 * * * cd /path/to/repo && make backups:pull >> db-backups/pull.log 2>&1
```

**Alternative mechanism — PocketBase built-in scheduled backups.** If `sqlite3`
is not on the box, or a whole-`pb_data/` zip (including `storage/`) is wanted:
admin UI → *Settings → Backups* → set **Auto backups cron** to `0 3 * * *` and
**Max keep** to `30`. This is a still-to-do-on-the-box item like §7a — it cannot
be set by a migration. Backups then land in `pb_data/backups/*.zip`; point the
off-box `rsync` at `~/pb/pb_data/backups/` instead, and restore via *Settings →
Backups → Restore*.

**Status (2026-09-02): complete.** The backup line is installed in the
PocketBase account's `crontab -e` and running — `~/pb/pb_backups/` holds
`data-2026-09-01.db` (a manual test) and `data-2026-09-02.db` (written by cron
at 03:17 UTC), `backup.log` empty. `make backups:pull` has been run and both
snapshots landed in the repo-relative `db-backups/` (git-ignored contents).

To force a snapshot by hand on the VPS (e.g. before a PocketBase upgrade):

```sh
mkdir -p ~/pb/pb_backups   # the cron line does not create it
sqlite3 "$HOME/pb/pb_data/data.db" ".backup '$HOME/pb/pb_backups/data-$(date -u +%F).db'"
ls -la ~/pb/pb_backups/            # the dated .db is there
```

(run by hand `%F` is plain — the `\%F` in the crontab line is only cron's
`%`-escaping) —

— and run the off-box `rsync` from Chris's machine once, confirming the file
lands. Same "still to do on deploy" caveat M1/M2/M3 carry.

### Copy to Wasabi and Backblaze B2 (task BK1, [DEC-046](../docs/context/topics/settled-decisions.md#dec-046-the-vps-pushes-each-nights-snapshot-to-wasabi-and-backblaze-b2-with-keys-that-can-only-add))

Half an hour after the snapshot, two more cron lines run
[`pocketbase/backup-to-s3.mjs`](pocketbase/backup-to-s3.mjs) on the VPS, one for each
service. A run checks that the snapshot is tonight's, passes SQLite's integrity check
and still has users, workouts and movements. Then it encrypts it and uploads the result
as `snapshots/data-YYYY-MM-DD.db.age`. Each run knows one service, so one that is down
cannot stop or hide the other. It needs the Node that §11 step 1 installs, and
[age](https://github.com/FiloSottile/age), one program file. The 03:17 snapshot line does
not change, and neither does `make backups:pull`.

**Status (2026-12-26): run by hand from the VPS, and both services took the encrypted copy.
Not switched on:** steps 8 and 9 below are still to do, so nothing runs at night yet.

**Every copy is encrypted before it leaves the VPS.** A snapshot can be used to take over
the site: it holds the keys that sign logins, which are enough to forge a sign-in as
anyone, the superuser included. It also holds the Google client secret in plain text,
every account's email address and all private workouts.

- **The VPS has only the public key**, which encrypts and cannot decrypt. If age or that
  key is missing, or what age wrote is not an encrypted file, nothing is sent and the
  run fails.
- **The private key belongs in Chris's password manager** and nowhere else. Without it nobody
  can read the copies at Wasabi or Backblaze, Chris included.
- **Two sets of snapshots are not encrypted:** the last 30 days in `~/pb/pb_backups`, and
  whatever `make backups:pull` has brought to the Mac. They cover a lost key. They hold
  the same secrets, so keep FileVault on.

What else limits a break-in:

- **The buckets** are private and hold nothing else.
- **The keys on the VPS can add files.** They cannot read, list or permanently delete.
  What they can still do is overwrite a snapshot, and on B2 hide one. Both services
  then keep the old copy for 90 days, so that is how long there is to notice.
- **The services do the expiring**, not the script, so no key needs a right to delete.

**Nothing tells you when a run fails.** It is a `FAILED` line in
`~/pb/pb_backups/s3.log` on the VPS, and a night that cron did not run at all is a missing
line. To look, from the Mac:

```sh
ssh <alias> 'tail -4 ~/pb/pb_backups/s3.log'
```

A good night adds one `uploaded encrypted` line for each service, with that night's date.

#### Your choices

Chris chose the two services and encryption on 2026-12-26, and decided against a
monitoring service. These are the rest:

| Choice | Recommendation | Why |
|---|---|---|
| Buckets and keys | New ones in the accounts you have | The key on the VPS must not reach your other backups |
| Regions | Any | Both are away from the VPS, which is the point. A B2 account has one region, set when it was made |
| Bucket names | Keep them out of this repo | It is public |
| Kept for | 365 days, then 90 more as a hidden old version | Damage can take months to be noticed |

#### Setup (Chris, once)

`<alias>` is the WEX entry in `~/.ssh/config`. The script reaches the VPS when this is
merged, through the `~/wdl` checkout that §11 keeps up to date. The two services do not
depend on each other, so either can be set up alone: leave out the other's steps.

1. **Make the key pair, on the Mac:**

   ```sh
   brew install age
   age-keygen | grep '^AGE' | pbcopy
   ```

   It prints the public key. The private key, one line that starts with
   `AGE-SECRET-KEY`, is on the clipboard and nowhere else. Save it in the password
   manager now.

2. **Put age and the public key on the VPS.** The first command needs no root. It
   installs age 1.4.0 in `~/.local/bin`, where the script looks, and prints the version:

   ```sh
   ssh <alias> 'bash -s' <<'EOF'
   set -e
   cd "$(mktemp -d)"
   file=age-v1.4.0-linux-amd64.tar.gz
   curl -fsSLO "https://github.com/FiloSottile/age/releases/download/v1.4.0/$file"
   echo "63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd  $file" | sha256sum -c -
   tar -xzf "$file"
   mkdir -p ~/.local/bin
   install -m 755 age/age ~/.local/bin/age
   ~/.local/bin/age --version
   EOF
   ```

   Then copy the private key from the password manager to the clipboard, and run:

   ```sh
   pbpaste | age-keygen -y | ssh <alias> 'cat > ~/pb/backup-key.pub'
   ```

   `age-keygen -y` turns it into the public key, and only that reaches the VPS. Making it
   from the saved copy also shows that what you saved is the key.

3. **Wasabi: make the bucket.** In the [Wasabi console](https://console.wasabisys.com),
   create a bucket and turn on **Bucket Versioning** under Set Properties. Then, in the
   bucket's settings, open **Lifecycle** and create a rule for the prefix `snapshots/`:
   - **Expire current version of objects:** 365 days.
   - **Permanently delete noncurrent versions of objects:** 90 days.

4. **Wasabi: make the key.** Under **Policies**, create a policy from this, with your
   bucket's name in it:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Effect": "Allow",
       "Action": "s3:PutObject",
       "Resource": "arn:aws:s3:::<bucket>/snapshots/*"
     }]
   }
   ```

   Look at the saved policy once more. With `<bucket>` still in it, Wasabi saves it all the
   same, and the first upload is refused with `403 AccessDenied`.

   Under **Users**, create the user `wex-backup` with programmatic access only, and
   attach that policy and nothing else. It shows the access key and the secret once.

5. **Backblaze: make the bucket and the key.** Use its command-line tool, because the
   website does not say exactly what its "Write Only" key may do. `account authorize`
   asks for the master key, from **Application Keys** on the website. The last-but-one
   line prints the new key id and key once, and the last one takes the master key off
   your computer again:

   ```sh
   brew install b2-tools
   BUCKET=<bucket>
   b2 account authorize
   b2 bucket create --lifecycle-rule '{"fileNamePrefix": "snapshots/", "daysFromUploadingToHiding": 365, "daysFromHidingToDeleting": 90}' "$BUCKET" allPrivate
   b2 key create --bucket "$BUCKET" --name-prefix snapshots/ wex-backup writeFiles
   b2 account clear
   ```

6. **Put the settings on the VPS,** one file for each service. This opens new files that
   only your account can read:

   ```sh
   ssh -t <alias> 'umask 077; nano ~/pb/backup-wasabi.env'
   ssh -t <alias> 'umask 077; nano ~/pb/backup-b2.env'
   ```

   `backup-wasabi.env`. The region is the one you picked for the bucket, written like
   `us-east-1`, and it goes in twice:

   ```
   S3_ENDPOINT=https://s3.<region>.wasabisys.com
   S3_REGION=<region>
   S3_BUCKET=<bucket>
   S3_KEY_ID=<access key>
   S3_SECRET=<secret key>
   ```

   `backup-b2.env`. Each Backblaze account has one region, so this is not a choice. The
   bucket's page on the website shows its endpoint, `s3.<region>.backblazeb2.com`, and the
   region is the middle part, written like `us-west-004`. It goes in twice:

   ```
   S3_ENDPOINT=https://s3.<region>.backblazeb2.com
   S3_REGION=<region>
   S3_BUCKET=<bucket>
   S3_KEY_ID=<key id>
   S3_SECRET=<key>
   ```

7. **Run both once by hand.** The first line takes a fresh snapshot, because a run
   refuses one that is more than an hour old:

   ```sh
   ssh <alias> 'sqlite3 ~/pb/pb_data/data.db ".backup $HOME/pb/pb_backups/data-$(date -u +%F).db"'
   ssh <alias> 'for s in wasabi b2; do ~/.local/node/bin/node --env-file=$HOME/pb/backup-$s.env ~/wdl/deploy/pocketbase/backup-to-s3.mjs; done'
   ```

   It should print one `uploaded encrypted data-…` line for each service, with the row
   counts.

8. **Prove that both copies can be restored,** before relying on them. Download the file
   from each website and do this with each. Copy the private key from the password
   manager to the clipboard first:

   ```sh
   pbpaste | age -d -i - -o db-backups/restored.db ~/Downloads/data-YYYY-MM-DD.db.age
   make backups:check FILE=db-backups/restored.db
   ```

   It should print `fit to restore` with the same counts as step 7. Then start a throwaway
   PocketBase on one of them:

   ```sh
   brew install pocketbase
   mkdir -p /tmp/wex-restore/pb_data
   cp db-backups/restored.db /tmp/wex-restore/pb_data/data.db
   pocketbase serve --dir /tmp/wex-restore/pb_data --http 127.0.0.1:8099
   ```

   Open `http://127.0.0.1:8099/_/`, sign in with the superuser's password and look at the
   workouts. Stop it with Ctrl-C and clean up:

   ```sh
   rm -r /tmp/wex-restore db-backups/restored.db ~/Downloads/data-*.db.age
   pbcopy < /dev/null
   ```

9. **Switch it on.** `ssh -t <alias> crontab -e`, and add the last two lines of
   [`pocketbase/crontab.fragment`](pocketbase/crontab.fragment). The next morning
   `s3.log` should have a new line for each service.

Repeat step 8 a few times a year. It is the only check that the private key you saved
still opens what the VPS sends.

#### If the private key is lost or leaked

Make a new pair (steps 1 and 2). It holds from the next night on.

- **Lost:** the copies made before are unreadable for good. Use the unencrypted snapshots
  on the VPS or the Mac.
- **Leaked:** whoever has it and a copy can read that copy. Change what a snapshot holds:
  the Google client secret, the superuser's password and the keys that sign logins.

#### When a run failed

`ssh <alias> 'tail -5 ~/pb/pb_backups/s3.log ~/pb/pb_backups/backup.log'` says why. Each
line of `s3.log` names its service.

- **`403 InvalidAccessKeyId`:** the service does not know this key at this address. On
  Backblaze, check the region first: a good key sent to another region's endpoint
  [gets this same answer](https://github.com/peak/s5cmd/issues/269). Compare `S3_ENDPOINT`
  and `S3_REGION` with the endpoint on the bucket's page, then `S3_KEY_ID` with the key.
- **`403 AccessDenied`:** the service knows the key, but the key may not add this file. On
  Wasabi, check first that the policy has the bucket's real name and not `<bucket>`, the
  same as in `S3_BUCKET` and with `/snapshots/*` after it. Then check that the policy is
  attached to the `wex-backup` user. On Backblaze, check that `S3_BUCKET` is the bucket
  the key was made for.
- **`403 SignatureDoesNotMatch`:** `S3_SECRET` is not the secret of this `S3_KEY_ID`.
- **Any other `403`:** make a new key (step 4 or 5) and put it in that service's settings
  file.
- **`301`, or a message about the region:** `S3_ENDPOINT` or `S3_REGION` is not the
  bucket's.
- **`not encrypted, so nothing was sent`:** age or `~/pb/backup-key.pub` is missing or
  damaged. The rest of the line is what age said. Repeat step 2.
- **`the upload is not confirmed`:** the service said yes, but to other bytes than were
  sent. Run it again by hand. Both services answered with the right MD5 on 2026-12-26, so
  if every run says this, one of them has changed its answer and the script needs a change.
- **`the snapshot was not written`:** the 03:17 line failed, and `backup.log` says why.
  Both services' runs report this one.
- **`the table … is empty`:** look at the site before anything else. Data may be gone,
  and yesterday's snapshot is the one to keep.
- **No new line at all:** cron did not run it. Check `crontab -l`.

A night that failed is not sent later. Its snapshot stays on the VPS for 30 days.

### Restore

**From Wasabi or Backblaze,** decrypt it on the Mac first. Download the file from their
website and copy the private key from the password manager to the clipboard. If the name is
there but the file is wrong, look at the file's older versions there.

```sh
pbpaste | age -d -i - -o db-backups/restored.db ~/Downloads/data-YYYY-MM-DD.db.age
make backups:check FILE=db-backups/restored.db
scp db-backups/restored.db <alias>:pb/pb_backups/data-YYYY-MM-DD.db
```

A copy that was never encrypted, on the VPS or from `make backups:pull`, skips the first
line. Then, on the VPS:

```sh
systemctl --user stop pocketbase
cd ~/pb
cp pb_backups/data-YYYY-MM-DD.db pb_data/data.db      # the dated snapshot you want
rm -f pb_data/data.db-wal pb_data/data.db-shm         # a stale WAL over a restored DB corrupts it
systemctl --user start pocketbase
curl -sS http://127.0.0.1:8090/api/health
```

This restores app data (users, workouts, movements) — the `.backup` snapshot's
scope. `auxiliary.db` (logs) is left as-is; `storage/` is unaffected (empty).
After a restore that rolled movements back, re-run `make movements:dump` against
prod to bring `registry/movements.json` into line, or `make movements:load` to
push the repo's copy forward — whichever direction is correct.

From a PocketBase backup zip: *Settings → Backups → Restore*, or unzip over a
stopped `pb_data/`.

---

## 10. Static apps (item 19)

The builder and board are plain static files. The DreamHost panel proxy sends
the **whole domain** to PocketBase (item 18's known constraint), so there is no
separate web root to point nginx at — the apps live in **PocketBase's own
`pb_public/`** (`~/pb/pb_public/`), which `apis.Static` serves at `/` for every
path that is not `/api/…` or `/_/…`. Same-origin with the API for free.

### What ships

`scripts/deploy-web.mjs` assembles the served subtree **repo-shaped** — the apps
fetch everything by relative path (`../../build/web/core/…`,
`../../spec/grammar.ohm`, `../../registry/*.json`,
`../../examples/goals/…`, `../shared/…`), so the tree under `pb_public/` has to
mirror the repo:

```
pb_public/
  index.html                       the front page, a copy of apps/home/index.html
  apps/          home/ browse/ builder/ display/ shared/ …   (verbatim copy of apps/)
  build/web/core/                   from `node scripts/build-web.mjs`
  spec/grammar.ohm              the only spec/ file the apps fetch
  registry/movements.json  movements.canonical.json  muscles.json
  examples/goals/                   *.wdlg the builder's goal picker loads
```

Nothing else is shipped — no `packages/`, `node_modules`, `docs/`, `.git`,
`test/`, and no other `spec/` / `registry/` / `examples/` files. The list of
what to copy is `COPY` at the top of `scripts/deploy-web.mjs`; if an app grows a
new relative fetch, add it there.

Item 20's additions — `apps/shared/pocketbase.js` and
`apps/builder/auth-callback.html` — need no `COPY` entry: `apps/` is copied
wholesale. The apps talk to the co-located PocketBase at `/api/...` (same
origin, no CORS); a `private`/missing workout id returns 404 and the board
renders a "not found" line rather than failing.

### Deploy

A push to `main` publishes the apps (§11). This is the same thing by hand, for
when GitHub is down or §11 is not switched on:

```sh
# from the repo root, with SSH access to the VPS
WDL_DEPLOY_SSH=<ssh-user>@<vps-host> node scripts/deploy-web.mjs
```

It (1) runs `npm --prefix packages/core test` and bails on a red suite,
(2) runs `node scripts/build-web.mjs`, (3) rebuilds `build/deploy/pb_public/`
from scratch, (4) links every module and page in it with
`scripts/check-site.mjs`, because the suite never loads the apps,
(5) `rsync -az --delete` that tree to `~/pb/pb_public/` on the box. `--delete` means **anything in `pb_public/` the script did not write is
removed** — hence an `index.html` the script copies rather than a hand-placed one.

Flags: `--ssh user@host` / `WDL_DEPLOY_SSH` (required for the rsync; without it
the script stages and prints the exact `rsync` line for a hand run),
`--remote-dir` / `WDL_DEPLOY_DIR` (default `pb/pb_public`, home-relative),
`--dry-run` (rsync `-n`), `--stage-only` (stop after assembling the tree),
`--skip-tests` (layout iteration only — never a real deploy).

No PocketBase restart is needed; `apis.Static` reads the directory per request.

Once §11 has run, `pb_public` is a symlink and this rsync writes through it into
the live release. That works, and the next push to `main` replaces it.

### `/` routing

`pb_public/index.html` is a copy of `apps/home/index.html`, the front page (Chris, 2026-12-29;
a redirect to the browse page before that, and to the builder before 2026-12-26). PocketBase also
answers with it where a file is missing, so its links and pictures are addressed from the root. In a
browser that has used the apps it goes on to `/apps/browse/`, and `/?home` shows it anyway.

### MIME types

PocketBase serves `pb_public` through Go's `http.ServeContent`, which sets the
`Content-Type` from the file extension and falls back to content sniffing.
`.js` / `.json` / `.css` / `.html` / `.svg` are all known. `.ohm` and `.wdlg`
are unknown to Go, but they are UTF-8 text so the sniffer returns
`text/plain; charset=utf-8` — **and it does not matter anyway**: both apps read
those two with `fetch(...).then(r => r.text())`, which ignores the content type.
Verified by serving the staged tree with a server that returns
`application/octet-stream` for every unknown extension: the parser and the goal
picker both loaded clean. No rename-on-deploy, no `pb_hooks` route, no MIME
config — nothing needed.

### Cache headers

PocketBase sends **`Last-Modified`** for `pb_public` and answers `If-Modified-Since`
with a 304. By itself it sends **no `Cache-Control`** and **no `ETag`** (its
`max-age=1209600` is for the `/_/` admin UI only), and without one a browser may use its
copy for about a tenth of the file's age before it asks.

**`pocketbase/pb_hooks/wdl_cache.pb.js` adds `Cache-Control: no-cache`**
([DEC-054](../docs/context/topics/settled-decisions.md#dec-054-browsers-check-for-a-new-version-of-every-file-they-hold)),
since 2026-12-28. The browser keeps its copy and asks each time: a 304 with no body when
nothing changed. It covers pages, modules, the grammar, the registry, redirects and the
front page that stands in for a missing file, and leaves `/api/` and `/_/` alone. It is a
hook, so `make deploy:db` puts it on the server and a push to `main` does not.

To see it: `curl -sI https://wex.androidempathy.com/apps/display/ | grep -i cache-control`.

*Corrected 2026-12-28.* This section used to say to accept the old behaviour and add
nothing, since one deploy replaces every file together. It does on the server. It doesn't
in a browser, where each file has its own clock: after the publish of 8ef5548 the live
board came up empty in browsers that had been there before. New modules imported names
that their old copies of other modules don't export, and one of those stops the page.

---

## 11. Publishing from main (GitHub Action)

`.github/workflows/deploy.yaml` runs on every push to `main`: the core suite, a
full build of the site, and the deploy script's own tests. A failure stops
there. Then one SSH call runs [`dreamhost/deploy.sh`](dreamhost/deploy.sh) on the
VPS, naming the commit that was tested. It publishes nothing until the secret
`DEPLOY_HOST` exists, so the workflow is safe to merge first. The pattern is
Talespinner's.

On the VPS the script builds in its own checkout, `~/wdl`, into a new directory
under `~/pb/pb_releases/`. `~/pb/pb_public` is a symlink to one of those, so going
live is one rename and a visitor gets the old site or the new one, never half of
each. It then fetches every file through PocketBase and compares it with the
release. On any difference, or if it is killed before that, it points
`pb_public` back at the previous release and fails. Five releases are kept.

It refuses, changing nothing, when: the commit is not on `origin/main`; it lacks
the apps or the script; `main` was rewritten; the checkout has local changes;
PocketBase is not answering; Node is too old or cannot strip TypeScript. A commit older than the live one is
"nothing to do".

**Not included: the database.** A push never touches migrations, hooks or data. If the
repo's `pb_migrations/` or `pb_hooks/` differ from the box's, the run carries a warning,
`DATABASE CHANGES NOT APPLIED`, naming the files, and so does every later run until they
match. "Database changes", below, applies them.

**What it trusts.** Whoever can push to `main` runs code as the VPS user, and
serves JavaScript on the origin of the admin UI. The key itself can only name a
commit already on `main`. This repo and its logs are public, so the host, user and
host key are secrets, and tool output is shown only on failure, without the home
directory.

### Database changes

**Actions → Deploy → Run workflow, tick "Back up the database…", Run.** It applies the
migrations and hooks that wait on `main`, and publishes nothing. Chris starts it, or a
session that Chris told to in that session. The tests run first, then
[`dreamhost/database.sh`](dreamhost/database.sh) on the VPS:

1. **Rehearses on a copy** of the live database, while the site goes on as it was. It runs
   the migrations, starts PocketBase with the new hooks, reads a workout as a visitor, and
   checks that users, workouts and movements are still there. A failure stops here, and
   nothing has changed.
2. **Stops PocketBase.** From here the site is away, for about three seconds in the tests.
   Nobody can save anything in that time, so a way back loses nothing.
3. **Takes a snapshot and checks it:** `pb_backups/data-<time>-before-<commit>.db`. The
   nightly line removes it after 30 days, and `make backups:pull` copies it.
4. **Moves the new files in, runs the migrations, starts PocketBase and checks it.**

**When something fails after step 2,** it puts the old files and the snapshot back, starts
PocketBase and says whether it is healthy. If PocketBase had already started on the new
version, somebody may have saved something in the seconds before the check failed. The
database as it was then is kept too, as `data-<time>-undone.db`, for picking that out by hand.

**A lost connection** doesn't stop it: the server goes on to the end. Start it again, and
it says "nothing to do" if all went well. It can't run beside a publish or a second time at
once, because they wait for each other. It refuses a commit that isn't on `main`, and one
that has older database files than `main` has.

**When the apps need the change,** land the migration or hook first, in a pull request of
its own, run this, and then merge the apps. A push publishes the apps and can't wait.

What it doesn't cover: `auxiliary.db` (the request logs) and `storage/` (uploaded files,
none so far) are not in the snapshot. A migration that changes either needs its own plan.
What PocketBase said is not in GitHub's public log beyond the lines that name an error. The
whole of the last failure is in `~/pb/pb_releases/last-database-failure.log`.

**To have GitHub ask Chris before every run** (optional, once): the repository's Settings →
Environments → `database` (New environment, with that name, if it isn't there yet) →
Required reviewers → Chris → Save protection rules. "Prevent self-review" stays off, because
runs count as started by Chris. Each run then waits until Chris approves it on its page.

### When a database run was cut off

"An earlier run was cut off while it changed the database" means that the script was killed,
or the VPS went down, between step 2 and the end, with no chance to put things back. The
site can be down until somebody starts PocketBase, and a run then says "PocketBase is not
answering, and a database run was cut off". The files from before are in
`~/pb/pb_database/before/`, and the snapshot is that run's `data-<time>-before-<commit>.db`
in `~/pb/pb_backups/`. On the VPS, look first:

```sh
systemctl --user start pocketbase; sleep 2; curl -sS http://127.0.0.1:8090/api/health
ls -l ~/pb/pb_database/before ~/pb/pb_migrations ~/pb/pb_hooks; ls -t ~/pb/pb_backups | head -3
```

- **When `before/` is empty,** nothing had been changed yet. `rm -r ~/pb/pb_database` is all.
- **To keep the new version,** when the site works: put back what is missing from
  `~/pb/pb_migrations` or `~/pb/pb_hooks`, if one of them is, then `rm -r ~/pb/pb_database`.
  Run the step again. It applies whatever is left.
- **To go back,** losing what was saved since:

  ```sh
  systemctl --user stop pocketbase
  cd ~/pb
  for d in pb_migrations pb_hooks; do [ ! -d "pb_database/before/$d" ] || { rm -rf "$d"; mv "pb_database/before/$d" "$d"; }; done
  cp pb_backups/data-<time>-before-<commit>.db pb_data/data.db
  rm -f pb_data/data.db-wal pb_data/data.db-shm
  systemctl --user start pocketbase
  rm -r pb_database
  ```

### Setup (Chris, once)

`<alias>` is the WEX entry in `~/.ssh/config`, the value of `WDL_DEPLOY_SSH`.

1. **Check Node and git on the VPS.** This runs the way the Action will, with no
   profile loaded:

   ```sh
   ssh <alias> 'PATH=~/.local/node/bin:$PATH; git --version; uname -m; node -v; node -p "require(\"node:module\").stripTypeScriptTypes(\"let ok: number\")"'
   ```

   It needs Node 22.13 or later, and the last line must be `let ok`: the build
   strips types with Node itself. The version alone is not enough. *Corrected
   2026-12-26: this step only asked for the version, and the VPS's own Node
   22.22.1 passed it, then failed the build with `ERR_NO_TYPESCRIPT`, because that
   package is compiled without TypeScript support.*

   If Node is missing, older, or gives that error, install the nodejs.org build in
   `~/.local/node`, where the script looks first. The system's Node stays as it is.
   For a `uname -m` of `aarch64`, change `linux-x64` to `linux-arm64`:

   ```sh
   ssh <alias> 'bash -s' <<'EOF'
   set -e
   cd "$(mktemp -d)"
   from=https://nodejs.org/dist/latest-v22.x
   curl -fsSLO "$from/SHASUMS256.txt"
   file=$(awk '/linux-x64.tar.gz$/ {print $2}' SHASUMS256.txt)
   curl -fsSLO "$from/$file"
   grep " $file\$" SHASUMS256.txt | sha256sum -c -
   mkdir -p ~/.local/node
   tar -xzf "$file" -C ~/.local/node --strip-components=1
   EOF
   ```

   Then run the check again.

2. **Make the checkout and publish once by hand.** This goes live:

   ```sh
   ssh <alias> 'git clone https://github.com/tautologistics/workout-description-language ~/wdl && ~/wdl/deploy/dreamhost/deploy.sh'
   ```

   It should end with `healthy at` and a commit. The site as it was stays in
   `~/pb/pb_releases/` as `…-by-hand`.

3. **Make a key for this only, and limit it to the script:**

   ```sh
   ssh-keygen -t ed25519 -N "" -C wex-github-actions -f ~/.ssh/wex_actions
   { printf '\ncommand="%s/wdl/deploy/dreamhost/deploy.sh",restrict ' "$(ssh <alias> 'echo $HOME')"; cat ~/.ssh/wex_actions.pub; } | ssh <alias> 'cat >> ~/.ssh/authorized_keys'
   ```

4. **Give GitHub the settings,** `DEPLOY_HOST` last because it is the switch:

   ```sh
   R=tautologistics/workout-description-language
   H=$(ssh -G <alias> | awk '$1=="hostname"{print $2}')
   U=$(ssh -G <alias> | awk '$1=="user"{print $2}')
   ssh-keygen -F "$H" | grep -v '^#' | gh secret set DEPLOY_KNOWN_HOSTS -R $R
   gh secret set DEPLOY_SSH_KEY -R $R < ~/.ssh/wex_actions
   gh secret set DEPLOY_USER -R $R --body "$U"
   gh secret set DEPLOY_HOST -R $R --body "$H"
   ```

   `ssh-keygen -F` must print a key: it is the one this computer already trusts.
   For a port other than 22, look up `"[$H]:<port>"` and set `DEPLOY_PORT` too.

5. **Test it:** Actions → Deploy → Run workflow, with the box not ticked. "Nothing to do"
   is a pass.

### When it fails

- **What is live:** `curl https://wex.androidempathy.com/commit.txt`. A site put
  there by `make deploy` has no such file and answers with the index page.
- **Try again:** Actions → Deploy → Run workflow, or the script by hand.
- **"The server didn't answer in three tries":** nothing was sent to it, so nothing ran. 4 of the first 82 runs met a server that
  didn't answer for 20 seconds, two of them on 2027-01-02, while the site was up. Why isn't known. A run now tries three times, half a minute apart, and says
  whether the server didn't take the connection or took it and then said nothing or hung up. That is worth telling DreamHost. It never tries again once something may have been sent.
- **Go back to an older release:** revert the commit on `main` and push. If the
  site cannot wait: `ls ~/pb/pb_releases`, then `cd ~/pb && find
  pb_releases/<name> -type f -exec touch {} + && ln -sfn pb_releases/<name>
  pb_public.next && mv -T pb_public.next pb_public`. The `touch` matters: with the
  old dates, browsers that cached the bad files are told nothing changed.
- **"main was rewritten":** `cd ~/wdl && git fetch && git reset --hard
  origin/main`, then run the script.
- **Turn it off:** `gh secret delete DEPLOY_HOST`.

---

## Site notes — as-built 2026-08-30

- **VPS:** DreamHost managed `<vps-host>`, Ubuntu 22.04.5, no root, 1 GB RAM,
  16 GB free on `/home`.
- **Persistence:** `loginctl enable-linger` succeeded → user systemd unit
  `~/.config/systemd/user/pocketbase.service`, `WantedBy=default.target`.
  (`crontab -e` also works, kept as documented fallback.)
- **`WDL_DOMAIN`:** `wex.androidempathy.com` (already panel-hosted).
- **PocketBase:** v0.40.1, linux_amd64, `~/pb`. Idles ~10-15 MB RSS.
- **Proxy:** panel Proxy Server, path `/`, port `8090`. Panel Let's Encrypt.
- **Bind:** `0.0.0.0:8090` forced by the proxy connecting over the public IP —
  loopback and `<private-ip>` (private) both 503 the proxy. Port 8090 is
  therefore internet-reachable in plaintext; **DreamHost support ticket to
  firewall it is open** (see "Known issue" above).
- **Superuser:** `<superuser-email>` (password manager).
- **Migration:** `1756600000_create_workouts.js` applied clean on v0.40.1;
  `workouts` collection + rules verified in the admin UI.
- **Reboot test:** _pending_
- **Google OAuth verified:** _in progress_
