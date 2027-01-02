#!/usr/bin/env node
/**
 * Does PocketBase's request limit tell WEX's visitors apart? Run on the VPS, where the log and the
 * settings are (deploy/README.md §5, "Telling visitors apart").
 *
 *   node visitors.mjs [pb_data]        ~/pb/pb_data if it isn't said
 *
 * It only reads, but for one request to the site, once a header is trusted: with a made-up address
 * in that header, to see whether PocketBase believes it. It prints counts and no address, so what
 * it says can be pasted anywhere.
 */
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SITE = process.env.WDL_SITE || 'https://wex.androidempathy.com';
const MADE_UP = '203.0.113.77'; // set aside for examples, so nobody has it
const RECENT = 15; // minutes

const dir = process.argv[2] || join(homedir(), 'pb/pb_data');
const open = (file) => new DatabaseSync(join(dir, file), { readOnly: true });
const own = new Set(Object.values(networkInterfaces()).flat().map((a) => a.address));
const fromHere = (ip) => ip.startsWith('127.') || own.has(ip);

// The mail server's password is in that row too, so only these two parts are taken out of it.
const row = open('data.db').prepare(`SELECT json_extract(CAST(value AS TEXT), '$.rateLimits') AS limits,
  json_extract(CAST(value AS TEXT), '$.trustedProxy') AS proxy FROM _params WHERE id = 'settings'`).get();
const limits = JSON.parse(row.limits), proxy = JSON.parse(row.proxy);
const headers = proxy.headers ?? [];
console.log(`Request limit: ${limits.enabled ? 'on' : 'OFF'}`);
for (const r of limits.rules ?? []) console.log(`  ${r.label}${r.audience && ` ${r.audience}`}: ${r.maxRequests} in ${r.duration} s`);
console.log(`Trusted header: ${headers.join(', ') || 'none'}${headers.length && proxy.useLeftmostIP ? ', LEFTMOST address, which a visitor can make up: change it to rightmost' : ''}`);

const log = open('auxiliary.db');
const ASK = '/api/health?visitors=';
let madeUp = '';
if (headers.length) { // before the counts, as the wait for the log lets it catch up
  const path = ASK + crypto.randomUUID();
  const failed = await fetch(SITE + path, { headers: Object.fromEntries(headers.map((h) => [h, MADE_UP])) }).then(() => '', (e) => e.cause?.code ?? e.message);
  let seen;
  for (let i = 0; !failed && !seen && i < 20; i++) { // PocketBase writes its log every few seconds
    await new Promise((done) => setTimeout(done, 1000));
    seen = log.prepare(`SELECT json_extract(data, '$.userIP') AS visitor FROM _logs WHERE json_extract(data, '$.url') = ?`).get(path);
  }
  madeUp = failed ? `not known, the site didn't answer (${failed})` : !seen ? 'not known, it is not in the log'
    : seen.visitor === MADE_UP ? 'BELIEVED. Clear the trusted header again' : 'not believed, as it should be';
}
const requests = (since) => log.prepare(`SELECT json_extract(data, '$.remoteIP') AS sender, json_extract(data, '$.userIP') AS visitor, count(*) AS n
  FROM _logs WHERE json_extract(data, '$.type') = 'request' AND json_extract(data, '$.remoteIP') != ''
  AND json_extract(data, '$.url') NOT LIKE '${ASK}%' AND created >= ? GROUP BY 1, 2`).all(since);
const sum = (rows) => rows.reduce((n, r) => n + r.n, 0);
const different = (rows, key) => new Set(rows.map((r) => r[key])).size;
for (const [when, since] of [['In the whole log', ''], [`In the last ${RECENT} minutes`, new Date(Date.now() - RECENT * 60_000).toISOString().replace('T', ' ')]]) {
  const rows = requests(since);
  const loop = rows.filter((r) => r.sender.startsWith('127.'));
  const proxied = rows.filter((r) => fromHere(r.sender) && !loop.includes(r));
  const outside = rows.filter((r) => !fromHere(r.sender));
  const visitors = proxied.filter((r) => !fromHere(r.visitor)), unknown = sum(proxied) - sum(visitors);
  const most = Math.max(0, ...Object.values(Object.groupBy(outside, (r) => r.sender)).map(sum));
  console.log(`${when}: ${sum(rows)} requests
  from this server's own address, so through the proxy: ${sum(proxied)}, counted as ${different(visitors, 'visitor')} visitor(s)${unknown ? `, and ${unknown} of them as this server itself` : ''}
  from elsewhere, straight to PocketBase's port: ${sum(outside)}, from ${different(outside, 'sender')} address(es), ${most} of them from one
  from inside the server, like a tunnel or a check: ${sum(loop)}`);
}
if (madeUp) console.log(`A made-up address, sent through the site: ${madeUp}`);
