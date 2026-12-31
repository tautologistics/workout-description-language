#!/usr/bin/env node
/**
 * Cut a browser's recording of an upload to Garmin's store down to what a program needs to know:
 *
 *     node scripts/store-recording.mjs watch/garmin/bin/recording/upload.har
 *
 * It writes outline.txt beside the recording, and prints it, so that it can be read before it goes anywhere.
 * The recording itself can hold a session, a password and the whole app, and stays on the computer it was made on.
 *
 * It keeps the order of the requests, their addresses, the names of fields, headers and cookies, and the shape of
 * what is sent and answered. A value is hidden unless it is one of a few kinds: yes or no, a small number that is
 * sent, a word that Garmin's own scripts contain (so it is the same for everybody), or what our listing says.
 * A hidden value that turns up in more than one place gets a number, `<text #3>`, so that one can see where a
 * request got it from. What was hidden is then looked for in the finished text once more, and taken out.
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Fields whose value is never shown, whatever it is. */
const secret = /pass|pwd|secret|token|auth|csrf|xsrf|session|cookie|credential|otp|mfa|pin$|code$|key$|sig|ticket|jwt|nonce|mail|phone|user|account|login|(first|last|full|given|family|nick|screen|display|developer|company|legal|real|contact)[-_ ]?name|address|city|country|region|province|postal|zip|birth|gender|bank|card|iban|tax/i;
/** Fields that say who somebody is. Their value is taken out of everything, the names of fields too. */
const person = /mail|(user|full|first|last|given|family|nick|screen|display|real|legal|contact)[-_ ]?name|^login$|phone|address|city|postal|zip|birth/i;
/** Parts of an address that are routes and not somebody's. Any other one is shown only when Garmin's scripts have it as a route. */
const routes = new Set(`api apis app apps rest graphql v1 v2 v3 v4 developer developers user users account accounts profile profiles member members me dashboard
  store stores version versions upload uploads file files iqfile iqfiles iqFile iqFiles validate validation submit submission submissions publish review reviews update updates edit new create
  beta image images icon icons screenshot screenshots hero media listing listings details detail info settings locale locales language languages category categories device devices product products
  permission permissions status config session sessions token tokens auth oauth oauth2 authorize callback login logout signin signout sso mobile embed portal web gateway service services proxy
  cdn-cgi challenge-platform rum _next data actions x en en-us en-gb en-US en-GB`.split(/\s+/));
/** Words that somebody's name or number follows. */
const owner = /^(users?|accounts?|profiles?|developers?|members?|people|persons?|authors?|owners?|customers?|u|by|~)$/i;
const signIn = (url) => /^(sso|auth|login|id|connectapi-sso)\./i.test(url.hostname) || /\/(sso|sign-?in|log-?in|oauth[^/]*|mfa|token)(\/|$)/i.test(url.pathname);
const trackers = /google|gstatic|doubleclick|facebook|onetrust|cookielaw|cookiepro|newrelic|nr-data|sentry|datadog|segment|hotjar|adobe|demdex|omtrdc|bing|clarity|qualtrics|optimizely|tealium|fullstory|dynatrace|trustarc|tiktok|linkedin|twitter|pinterest|amplitude|mixpanel/i;
const plainHeader = /^(:|sec-|accept|user-agent$|connection$|host$|content-length$|content-type$|cookie$|referer$|origin$|cache-control$|pragma$|dnt$|te$|priority$|upgrade-insecure|if-|traceparent$|tracestate$|newrelic$|range$)/i;
const isStatic = (url, type) => /^(image|font|audio|video)\/|\/css|javascript|wasm/.test(type) || /\.(m?js|css|png|jpe?g|gif|svg|ico|woff2?|ttf|webp|map|wasm)$/i.test(url.pathname);
/** Words of the outline itself, which must survive the last look. */
const ours = new Set('text number hidden file address date true false null list times empty yes none browser form with that number json multipart application html'.split(' '));

const typeOf = (mime = '') => mime.split(';')[0].trim().toLowerCase();
const bytes = (n) => `${n.toLocaleString('en-US')} bytes`;
const json = (text) => { try { return JSON.parse(text); } catch { return undefined; } };
const tryUrl = (text, base) => { try { return new URL(text, base); } catch { return null; } };
const attribute = (tag, name) => { const [, a, b, c] = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag) ?? []; return a ?? b ?? c; };
const words = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** Whether a name looks thrown together, as a token does: digits inside it, or a long one that isn't made of words. */
const random = (text) => {
  if (!/^\D*\d{0,3}$/.test(text.replace(/\[\d{1,3}\]/g, ''))) return true;
  if (text.length <= 20) return false;
  const runs = text.split(/(?<=[a-z])(?=[A-Z])|[^A-Za-z]+/).flatMap((run) => run.split(/(?<=[A-Z])(?=[A-Z][a-z])/)).filter(Boolean);
  return text.length / runs.length < 3.5 || runs.some((run) => run.length > 20);
};

/** The parts of a multipart body, as { name, file, type, text }. */
export function parts(body) {
  const mime = body.mimeType ?? '';
  const boundary = /boundary="?([^";]+)"?/i.exec(mime)?.[1] ?? /^--([^\r\n]+)\r?\n/.exec(body.text ?? '')?.[1];
  if (body.text && boundary) {
    return body.text.split(`--${boundary}`).slice(1).filter((part) => !part.startsWith('--')).map((part) => {
      const [, head, text] = /^\r?\n([\s\S]*?)\r?\n\r?\n([\s\S]*?)(?:\r?\n)?$/.exec(part) ?? [null, part, ''];
      return { name: /[; ]name="([^"]*)"/i.exec(head)?.[1] ?? '', file: /filename="([^"]*)"/i.exec(head)?.[1], type: /content-type:\s*([^\r\n;]+)/i.exec(head)?.[1], text };
    });
  }
  return (body.params ?? []).map(({ name, value, fileName, contentType }) => ({ name, file: fileName, type: contentType, text: value ?? '' }));
}

/**
 * The outline of a recording (HAR, already parsed). `known` has what our own listing says, as [value, what to call it].
 */
export function outline(har, known = []) {
  const entries = (har?.log?.entries ?? []).filter((entry) => tryUrl(entry?.request?.url)?.protocol.startsWith('http'));
  const names = new Map(known.filter(([value]) => value).map(([value, name]) => [String(value).trim().replace(/\r\n/g, '\n'), `<${name}>`]));
  const at = (entry) => tryUrl(entry.request.url);
  const answer = (entry) => {
    const { text = '', encoding } = entry.response?.content ?? {};
    return encoding === 'base64' ? Buffer.from(text, 'base64').toString('utf8') : text;
  };

  // What Garmin's scripts contain is the same for everybody. Any two of the same quote mark count, so it doesn't matter where one starts.
  const publicWords = new Set();
  const publicRoutes = new Set(); // `apps`, and `developer/dashboard` for what may follow an owner
  const identifiers = new Set();
  for (const entry of entries) {
    if (!/javascript/.test(typeOf(entry.response?.content?.mimeType)) || !/\.m?js$/i.test(at(entry).pathname)) continue;
    for (const [, , word] of answer(entry).matchAll(/(?=(["'`])([\w .\-/]{1,60})\1)/g)) publicWords.add(word);
    for (const [, before, part] of answer(entry).matchAll(/(?=(?:([\w-]+))?\/([A-Za-z][\w-]{1,40})(?=[/"'`?$#]))/g)) publicRoutes.add(part).add(`${before}/${part}`);
    for (const [word] of answer(entry).matchAll(/[A-Za-z_$][\w$]*/g)) identifiers.add(word);
  }

  const out = new Set(); // what the last look takes out of the text
  const people = new Set(); // the same, and never a name of a field either
  const seen = new Map(); // value -> the places it is in
  const numbers = new Map();
  let counting = true;
  let place = '';
  const hide = (value, field = '') => {
    const text = String(value);
    if (text.length < 3 || names.has(text)) return;
    if (person.test(field)) for (const word of [text, ...text.split(/[^\p{L}\p{N}]+/u)]) if (word.length > 2) people.add(word.toLowerCase());
    if (publicWords.has(text) || ours.has(text.toLowerCase())) return;
    if (secret.test(field) || /[\d\s@]/.test(text) || text.length > 19) out.add(text);
  };
  const tag = (value) => {
    const text = String(value);
    if (text.length < 6 || names.has(text)) return '';
    if (counting) { if (!seen.has(text)) seen.set(text, new Set()); seen.get(text).add(place); return ''; }
    const places = [...seen.get(text) ?? []];
    if (places.length < 2 || !places.some((name) => name.endsWith('sent'))) return '';
    if (!numbers.has(text)) numbers.set(text, numbers.size + 1);
    return ` #${numbers.get(text)}`;
  };

  /** A part of an address. */
  const route = (text, before) => {
    if (names.has(text)) return names.get(text);
    const known = routes.has(text) || publicRoutes.has(owner.test(before) ? `${before}/${text}` : text);
    if (known && !people.has(text.toLowerCase())) return text;
    if (owner.test(before)) people.add(text.toLowerCase());
    hide(text, random(text) || /\d/.test(text) ? 'secret' : '');
    return `<text${tag(text)}>`;
  };
  /** A key in data, which can be somebody's name. */
  const key = (text, parent) => (identifiers.has(text) || (!/\d/.test(text) && !/^(users|accounts|profiles|developers|members|people|authors|owners|by[A-Z]\w*)$/i.test(parent)) ? name(text) : (hide(text, 'secret'), `<text${tag(text)}>`));
  /** A name of a field in a form, a header or a cookie. */
  const name = (text, field = '') => {
    if (names.has(text)) return names.get(text);
    const plain = /^[A-Za-z_$@.~-][\w$.:[\]~-]{0,59}$/.test(text) && !/@./.test(text) && !random(text);
    if ((plain || publicWords.has(text)) && !people.has(text.toLowerCase())) return text;
    hide(text, field);
    return `<text${tag(text)}>`;
  };
  const kind = (text) => {
    if (/^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i.test(text)) return 'id';
    if (/^-?\d+(\.\d+)?$/.test(text)) return 'number';
    if (/^\d{4}-\d\d-\d\d/.test(text)) return 'date';
    if (/^[^\s@]+@[^\s@]+\.[a-z]+$/i.test(text)) return 'mail address';
    return text.length > 200 ? 'long text' : 'text';
  };
  const value = (text, field, sent, closed) => {
    if (text === '') return '<empty>';
    if (closed || secret.test(field)) { hide(text, field || 'secret'); return `<hidden${tag(text)}>`; }
    const own = names.get(text.trim().replace(/\r\n/g, '\n'));
    if (own) return own;
    if (/^(true|false|on|off|yes|no)$/i.test(text)) return text;
    if (sent && /^\d{1,3}$/.test(text)) return text;
    if (publicWords.has(text) && !people.has(text.toLowerCase()) && kind(text) === 'text') return JSON.stringify(text);
    const link = /^https?:\/\//.test(text) && tryUrl(text);
    hide(text, field);
    if (link) return `<address ${address(link, closed)}>`;
    return `<${kind(text)}${tag(text)}>`;
  };
  function address(url, closed = false) {
    const path = url.pathname.split('/').map((part, index, all) => {
      if (!part) return '';
      let text = part;
      try { text = decodeURIComponent(part); } catch { /* as it stands */ }
      return kind(text) === 'text' ? route(text, all[index - 1] ?? '') : value(text, '', false, closed);
    }).join('/');
    const query = [...url.searchParams].map(([field, text]) => `${name(field)}=${value(text, field, true, closed)}`).join('&');
    return `${url.protocol}//${url.host}${path}${query && `?${query}`}`;
  }

  /** The shape of a piece of JSON, as lines. */
  const shape = (data, field, sent, closed, depth = 0) => {
    const pad = '  '.repeat(depth + 1);
    if (data === null || typeof data === 'boolean') return String(data);
    if (typeof data === 'number') {
      if (/expires_?in$/i.test(field)) return `${data}`;
      return value(String(data), field, sent, closed);
    }
    if (typeof data === 'string') {
      const inner = /^\s*[[{]/.test(data) && json(data);
      return inner && typeof inner === 'object' ? `JSON as text: ${shape(inner, field, sent, closed, depth)}` : value(data, field, sent, closed);
    }
    if (Array.isArray(data)) {
      if (!data.length) return '[]';
      const shapes = [...new Set(data.map((item) => shape(item, field, sent, closed, depth)))];
      const some = shapes.slice(0, sent ? 20 : 3);
      return `[${data.length}: ${some.join(' | ')}${shapes.length > some.length ? ' | …' : ''}]`;
    }
    const lines = [...new Set(Object.entries(data).map(([one, item]) => `${pad}${key(one, field)}: ${shape(item, one, sent, closed || (typeof item === 'object' && /token|session|credential|auth(?!or)/i.test(one)), depth + 1)}`))];
    return lines.length ? `{\n${lines.join('\n')}\n${pad.slice(2)}}` : '{}';
  };

  const sentBody = (request, closed) => {
    const body = request.postData;
    const type = typeOf(body?.mimeType);
    if (!body || (!body.text && !body.params?.length)) return request.bodySize > 0 ? [`body: ${bytes(request.bodySize)}, which the recording doesn't have`] : [];
    if (type.startsWith('multipart/')) {
      return ['body, multipart:', ...parts(body).map(({ name: field, file, type: of, text }) => {
        if (file === undefined) { const data = /^\s*[[{]/.test(text) ? json(text) : undefined; return `  ${name(field)} = ${data === undefined ? value(text, field, true, closed) : shape(data, field, true, closed, 1)}${of ? ` (${name(typeOf(of).replace('/', '.')).replace('.', '/')})` : ''}`; }
        hide(file, 'filename');
        return `  ${name(field)} = <file${/\.[a-z]{1,5}$/i.exec(file)?.[0].toLowerCase() ?? ''}>, ${typeOf(of) || 'no type'}, ${bytes(text.length)} in the recording`;
      })];
    }
    const data = json(body.text ?? '');
    if (data !== undefined) return [`body, ${type || 'no type'}: ${shape(data, '', true, closed)}`];
    if (type.includes('urlencoded')) return ['body, form:', ...[...(body.text ? new URLSearchParams(body.text) : body.params.map((one) => [one.name, one.value ?? '']))].map(([field, text]) => `  ${name(field)} = ${value(text, field, true, closed)}`)];
    return [`body: ${bytes((body.text ?? '').length)} of ${type || 'no type'}`];
  };

  /** The forms of a page, with what is ticked beforehand, and the data that the page brings along. */
  const page = (html) => {
    const lines = [];
    const clean = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ');
    for (const [, tagName, rest] of clean.matchAll(/<(form|input|textarea|select|button)\b([^>]*)>/gi)) {
      const all = ` ${rest}`;
      const of = tagName.toLowerCase();
      const get = (one) => attribute(all, one);
      if (of === 'form') { const to = tryUrl(get('action') ?? '', 'https://this.page/'); lines.push(`form, ${name((get('method') ?? 'get').toLowerCase())} to ${to ? address(to) : '?'}`); continue; }
      if (get('value')) { hide(get('value'), get('name') ?? ''); }
      const flags = ['checked', 'required', 'disabled', 'multiple'].filter((flag) => new RegExp(`\\s${flag}(\\s|=|/|$)`, 'i').test(all.replace(/"[^"]*"/g, '""')));
      const limits = ['accept', 'maxlength', 'pattern'].filter(get).map((key) => `${key} ${get(key).slice(0, 80)}`);
      lines.push(`  ${of} ${name(get('type') ?? '')} ${get('name') ? name(get('name')) : '(no name)'}${[...flags, ...limits].map((one) => `, ${one}`).join('')}`.replace(/ <text>/, ''));
      const label = /checkbox/i.test(get('type') ?? '') && get('id') && new RegExp(`<label\\b[^>]*\\sfor=["']?${get('id').replace(/[^\w-]/g, '\\$&')}["'\\s>][\\s\\S]*?</label>`, 'i').exec(clean);
      if (label) lines.push(`    says: ${words(label[0]).slice(0, 300)}`);
    }
    const data = json(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i.exec(html)?.[1] ?? '');
    if (data) lines.push(`data of the page: ${shape(data, '', false, false)}`);
    return lines;
  };

  const show = (entry, index) => {
    const { request, response = {} } = entry;
    const url = at(entry);
    const closed = signIn(url);
    place = `${index} sent`;
    const lines = [`${request.method} ${address(url, closed)}`];
    const cookies = (request.cookies?.length ? request.cookies : (request.headers ?? []).filter((one) => /^cookie$/i.test(one.name)).flatMap((one) => one.value.split(/;\s*/).map((pair) => ({ name: pair.split('=')[0], value: pair.slice(pair.indexOf('=') + 1) }))));
    if (cookies.length) lines.push(`cookies: ${cookies.map((one) => { place = `${index} cookie sent`; return `${name(one.name)}${value(one.value ?? '', 'cookie', true, true).replace(/^<(hidden|empty)( #\d+)?>$/, '$2')}`; }).join(', ')}`);
    place = `${index} header sent`;
    for (const { name: header, value: text } of request.headers ?? []) {
      if (/^authorization$/i.test(header)) { hide(text, 'secret'); hide(text.split(' ').at(-1), 'secret'); lines.push(`header authorization: ${/^(bearer|basic|digest)\b/i.exec(text)?.[0] ?? ''} <hidden${tag(text.split(' ').at(-1))}>`); }
      else if (/^referer$/i.test(header)) { const from = tryUrl(text); if (from && request.method !== 'GET') lines.push(`header referer: ${address(from, closed)}`); }
      else if (!plainHeader.test(header)) lines.push(`header ${name(header)}: ${value(text, header, true, closed)}`);
    }
    place = `${index} sent`;
    lines.push(...sentBody(request, closed));
    place = `${index} answered`;
    const headers = Object.fromEntries((response.headers ?? []).map((one) => [one.name.toLowerCase(), one.value]));
    const type = typeOf(response.content?.mimeType);
    const check = headers['cf-mitigated'] || /\/cdn-cgi\/challenge/.test(url.pathname) ? ', Cloudflare checks the browser here' : /cloudflare/i.test(headers.server ?? '') ? ', through Cloudflare' : '';
    lines.push(`-> ${response.status || 'no answer'}${type && ` ${type}`}${check}`);
    const to = (headers.location || response.redirectURL) && tryUrl(headers.location || response.redirectURL, url);
    if (to) lines.push(`goes to ${address(to, closed || signIn(to))}`);
    const given = (response.cookies?.length ? response.cookies : (response.headers ?? []).filter((one) => /^set-cookie$/i.test(one.name)).flatMap((one) => one.value.split('\n').map((line) => ({ name: line.split('=')[0], value: line.slice(line.indexOf('=') + 1).split(';')[0] }))));
    if (given.length) lines.push(`sets cookies: ${given.map((one) => { hide(one.value ?? '', 'cookie'); return name(one.name); }).join(', ')}`);
    const text = answer(entry);
    const data = /json|text\/plain/.test(type) ? json(text) : undefined;
    if (data !== undefined) lines.push(`answer: ${shape(data, '', false, closed)}`);
    else if (type === 'text/html' && !closed) lines.push(...page(text));
    else if (text) lines.push(`answer: ${bytes(text.length)}`);
    return lines.join('\n').replace(/\n/g, '\n    ');
  };

  const others = new Map();
  const kept = entries.filter((entry) => {
    const url = at(entry);
    const reads = /^(GET|HEAD|OPTIONS)$/.test(entry.request.method);
    const garmins = /(^|\.)garmin\.(com|cn)$/i.test(url.hostname);
    if (garmins ? !(reads && isStatic(url, typeOf(entry.response?.content?.mimeType))) : !reads && !trackers.test(url.hostname)) return true;
    others.set(url.host, (others.get(url.host) ?? 0) + 1);
    return false;
  });
  // Twice: who somebody is and what turns up again is known only once everything has been read.
  kept.forEach(show);
  counting = false;
  const start = Date.parse(entries[0]?.startedDateTime ?? '') || 0;
  const texts = [];
  for (const [index, entry] of kept.entries()) {
    const text = show(entry, index);
    const before = texts.find((one) => one.text === text);
    if (before) before.again += 1;
    else texts.push({ text, again: 0, second: Math.round(((Date.parse(entry.startedDateTime ?? '') || start) - start) / 1000) });
  }
  let whole = texts.map(({ text, again, second }, index) => `${index + 1}. after ${second} s${again ? `, and ${again} more like it` : ''}\n    ${text}`).join('\n\n');
  const all = [...out, ...people].sort((a, b) => b.length - a.length);
  let caught = 0;
  for (const text of all) {
    if (!whole.toLowerCase().includes(text.toLowerCase())) continue;
    const edge = (side, look) => (/[\p{L}\p{N}]/u.test(side) ? look : '');
    whole = whole.replace(new RegExp(`${edge(text[0], '(?<![\\p{L}\\p{N}])')}${text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')}${edge(text.at(-1), '(?![\\p{L}\\p{N}])')}`, 'giu'), () => { caught += 1; return '<hidden>'; });
  }
  return [
    `Outline of a recording: ${entries.length} requests, ${kept.length} of them here. Garmin's scripts in it have ${publicWords.size} words.`,
    `Left out, pictures, scripts and other sites: ${[...others].map(([host, count]) => `${host} ${count}`).join(', ') || 'none'}`,
    `${out.size + people.size} values were hidden${caught ? `, ${caught} of them in the last look` : ''}.`,
    '', whole, ''].join('\n');
}

/** What our own listing says. */
async function ownWords() {
  // This may be a copy that isn't in scripts/, so go by where it is run.
  let root = process.cwd();
  while (!existsSync(join(root, 'watch/garmin/store/listing.md'))) {
    if (dirname(root) === root) throw new Error('This isn\'t run in a working copy that has the listing');
    root = dirname(root);
  }
  // An older working copy may not have it. Then the texts are hidden like any others.
  const listing = (await import(pathToFileURL(join(root, 'scripts/watch-build.mjs'))).catch(() => ({}))).listing;
  if (!listing) throw new Error('Your working copy is older than the listing');
  const own = listing(join(root, 'watch/garmin'));
  const page = /[0-9a-f-]{36}/.exec(readFileSync(join(root, 'apps/shared/watch-app.js'), 'utf8'))?.[0];
  return [[own.version, 'our version'], [own.parts.Title, 'our title'], [own.parts.Description, 'our description'], [own.parts["What's new"], 'our what\'s new'], [own.id, 'our app id'], [page, 'our page in the store']];
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file || !existsSync(file)) { console.error(file ? `No such file: ${file}` : 'Say which recording: node scripts/store-recording.mjs watch/garmin/bin/recording/upload.har'); process.exit(1); }
  const har = json(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (!har?.log?.entries) { console.error('That is not a recording of a browser (HAR). Nothing was written.'); process.exit(1); }
  const own = await ownWords().catch((error) => { console.error(`${error.message.split('\n')[0]}, so our own texts are hidden like the others. That does no harm.\n`); return []; });
  const text = outline(har, own);
  const to = join(dirname(file), 'outline.txt');
  writeFileSync(to, text);
  console.log(`${text}\nWritten to ${to}. Read it before you pass it on. The recording itself stays here.`);
}
