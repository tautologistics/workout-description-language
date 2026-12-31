/**
 * `node --test scripts/store-recording.test.mjs`: what must never get out of a recording doesn't, wherever it sits,
 * and what a program needs to know does. The recording here is made up.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outline } from './store-recording.mjs';

const secrets = {
  password: 'correct-horse 9!', mail: 'pat.example@mail.test', person: 'Pat Exampleton', nick: 'patlifts', member: '88213377',
  account: '0f8fad5b-d9cb-469f-a165-70867728950e', cookie: 'c00kieValueABCDEF123', session: 'Fe26.2**sessionvalue', bearer: 'eyJhbGciOi.payloadpart.signaturepart',
  csrf: 'csrf-7f3a9b1c22', refresh: 'refreshme0987654321', ticket: 'ST-0123456-abcdef-cas', signed: 'AWSsignature%2Fzz99', letters: 'QwErTyUiOpAsDfGhJkLzXcVb',
  app: 'PK\u0003\u0004the-whole-app-is-here', filename: 'Pats private build 7.iq', phone: '+1 555 010 9999', city: 'Exampleville', upload: 'up_55aa66bb77cc', user: 'SECRETabc99', plain: 'justletters', owner: 'onlyinpath', keyed: 'keyedname', digits: 'abc7',
};
const headers = (all) => Object.entries(all).map(([name, value]) => ({ name, value }));
let second = 0;
const entry = (method, url, { send, type, head = {}, status = 200, back, mime = 'application/json', answered = {}, base64, params } = {}) => ({
  startedDateTime: new Date(Date.UTC(2027, 0, 1) + 1000 * second++).toISOString(),
  request: { method, url, headers: headers(head), cookies: [], bodySize: send?.length ?? 0, ...((send || params) && { postData: { mimeType: type, text: send, params } }) },
  response: { status, headers: headers(answered), cookies: [], content: { mimeType: mime, ...(back !== undefined && (base64 ? { text: Buffer.from(back).toString('base64'), encoding: 'base64' } : { text: back })) } },
});
const jar = `SESSIONID=${secrets.session}; csrf_cookie=${secrets.csrf}; ${secrets.letters}=1`;
const multipart = (fields) => `${fields.map(([head, text]) => `------WebKitXyz\r\nContent-Disposition: form-data; ${head}\r\n\r\n${text}\r\n`).join('')}------WebKitXyz--\r\n`;
const store = 'https://apps.garmin.com';

const recording = { log: { pages: [{ title: `${secrets.person} | dashboard` }], entries: [
  entry('POST', `https://sso.garmin.com/sso/signin?service=x&username=${encodeURIComponent(secrets.mail)}&ticket=${secrets.ticket}`, {
    type: 'application/x-www-form-urlencoded', send: new URLSearchParams({ username: secrets.mail, password: secrets.password, embed: 'false', _csrf: secrets.csrf }).toString(),
    head: { Cookie: jar }, status: 302, mime: 'text/html', back: `<html>${secrets.person}</html>`,
    answered: { Location: `${store}/callback?ticket=${secrets.ticket}`, 'Set-Cookie': `SESSIONID=${secrets.session}; Path=/; HttpOnly\nGARMIN-SSO=1; Path=/` } }),
  entry('POST', 'https://sso.garmin.com/mobile/api/login', { type: 'application/json', send: JSON.stringify({ username: secrets.mail, password: secrets.password, note: 'plainword' }), back: JSON.stringify({ refresh_token: secrets.refresh, expires_in: 3600 }) }),
  entry('GET', `${store}/_next/static/app.js`, { mime: 'application/javascript', back: 'let a="PUBLISHED",b="STRENGTH_TRAINING",c=\'en\',d="password",e="patlifts",f="/developer/dashboard",g=`/manage/${x}/stats`' }),
  entry('GET', `${store}/icons/${secrets.member}.png`, { mime: 'image/png' }),
  entry('GET', 'https://www.google-analytics.com/collect?uid=1', {}),
  entry('POST', `https://www.google-analytics.com/collect?email=${secrets.mail}`, { type: 'text/plain', send: secrets.mail }),
  entry('GET', `${store}/api/developers/${secrets.nick}/profile/${secrets.account}`, {
    head: { Authorization: `Bearer ${secrets.bearer}`, Cookie: jar, 'x-csrf-token': secrets.csrf, 'x-app-language': 'en' }, base64: true,
    back: JSON.stringify({ displayName: secrets.nick, fullName: secrets.person, email: secrets.mail, phoneNumber: secrets.phone, city: secrets.city, memberId: Number(secrets.member), byName: { [secrets.person]: 1, [secrets.mail]: 2 }, status: 'PUBLISHED', uploadId: secrets.upload, tokens: { a: 'plainword', b: [secrets.refresh] } }) }),
  entry('GET', `${store}/developer/${secrets.account}/apps/dfa38503-06b5-4a5f-a8a2-185a27a8adc3/update`, { mime: 'text/html; charset=utf-8',
    back: `<h1>Hello ${secrets.person}</h1><form method="post" action="/api/upload?s=${secrets.upload}"><input type="hidden" name="_csrf" value="${secrets.csrf}"><input type="text" name="appVersion" maxlength="20" value="${secrets.city}">
      <input type="checkbox" id="agree" name="agreement" checked required><label for="agree">I, ${secrets.person}, accept the <b>developer agreement</b></label><input type=file name=appFile accept=".iq"><button type="submit">Go ${secrets.nick}</button></form>
      <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { user: { nickName: secrets.nick }, beta: false } })}</script>` }),
  entry('POST', `${store}/api/upload/${secrets.upload}`, { type: 'multipart/form-data; boundary=----WebKitXyz', head: { 'x-csrf-token': secrets.csrf, cookie: jar, referer: `${store}/developer/${secrets.account}` },
    send: multipart([['name="appVersion"', '1.1.0'], ['name="title"', 'WEX: Write'], ['name="description"', 'Line one\r\n\r\nLine two'], ['name="whatsNew"', secrets.person], ['name="category"', '12'], ['name="agreement"', 'true'], ['name="_csrf"', secrets.csrf],
      ['name="meta"\r\nContent-Type: application/json', JSON.stringify({ kind: 'STRENGTH_TRAINING', owner: secrets.account })], [`name="appFile"; filename="${secrets.filename}"\r\nContent-Type: application/octet-stream`, secrets.app]]),
    back: JSON.stringify({ versionId: secrets.member, errors: [] }) }),
  entry('PUT', `https://bucket.s3.amazonaws.com/${secrets.letters}/x?X-Amz-Signature=${secrets.signed}`, { type: 'application/octet-stream', send: secrets.app, mime: '' }),
  entry('POST', `${store}/api/pictures`, { type: 'multipart/form-data', params: [{ name: 'icon', fileName: secrets.filename, contentType: 'image/png' }, { name: 'who', value: secrets.person }], status: 403, mime: 'text/html', answered: { Server: 'cloudflare', 'cf-mitigated': 'challenge' } }),
  entry('GET', `${store}/api/users/${secrets.user}/apps`, { back: JSON.stringify({ users: { [secrets.keyed]: { apps: 1 } }, seen: { [secrets.digits]: 1 }, note: secrets.user, users2: [] }) }),
  entry('GET', `${store}/en-US/developer/${secrets.owner}/apps`, { back: JSON.stringify({ label: `By ${secrets.owner}`, [secrets.owner]: true }) }),
  entry('GET', `${store}/${secrets.plain}/dashboard/manage/stats`, { back: '{}' }),
  entry('GET', `${store}/api/versions/${secrets.member}`, { back: '{}' }),
  entry('GET', `${store}/api/versions/${secrets.member}`, { back: '{}' }),
] } };
const known = [['1.1.0', 'our version'], ['WEX: Write', 'our title'], ['Line one\n\nLine two', 'our description'], ['dfa38503-06b5-4a5f-a8a2-185a27a8adc3', 'our page in the store']];
const text = outline(recording, known);

test('nothing secret or personal gets out', () => {
  const also = { firstName: 'Exampleton', plainInSignIn: 'plainword', signedPlain: 'zz99', halfToken: 'payloadpart', halfApp: 'the-whole-app' };
  for (const [what, value] of Object.entries({ ...secrets, ...also })) {
    for (const form of [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1), Buffer.from(value).toString('base64')]) assert.ok(!text.toLowerCase().includes(form.toLowerCase()), `${what} is in the outline`);
  }
});

test('what a program needs to know is there', () => {
  for (const part of [
    'POST https://sso.garmin.com/sso/signin?', 'sets cookies: SESSIONID, GARMIN-SSO', 'expires_in: 3600', '/api/developers/<text', '/apps/<our page in the store>/update',
    'status: "PUBLISHED"', 'x-app-language: "en"', 'appVersion = <our version>', 'title = <our title>', 'description = <our description>', 'category = 12', 'agreement = true', 'kind: "STRENGTH_TRAINING"',
    'input checkbox agreement, checked, required', 'accept the developer agreement', 'input file appFile, accept .iq', 'beta: false', '<file.iq>, application/octet-stream', '<file.iq>, image/png', 'cookies: SESSIONID #', '/api/users/<text', '/en-US/developer/<text', '/<text>/dashboard/manage/stats',
    'PUT https://bucket.s3.amazonaws.com/', 'X-Amz-Signature=<hidden>', '-> 403 text/html, Cloudflare checks the browser here', ', and 1 more like it',
  ]) assert.ok(text.includes(part), `missing: ${part}\n\n${text}`);
});

test('a value that is handed on can be followed', () => {
  const [, csrf] = /x-csrf-token: <hidden (#\d+)>/.exec(text) ?? [];
  assert.ok(csrf && text.includes(`_csrf = <hidden ${csrf}>`));
  const [, upload] = /uploadId: <text (#\d+)>/.exec(text) ?? [];
  assert.ok(upload && text.includes(`/api/upload/<text ${upload}>`));
});

test('an empty recording, and entries with next to nothing in them', () => {
  assert.match(outline({ log: { entries: [] } }), /0 requests/);
  assert.match(outline({ log: { entries: [{ request: { method: 'POST', url: `${store}/a` } }, { request: { url: 'data:x' } }, {}] } }), /POST https:\/\/apps\.garmin\.com\/<text>/);
});
