import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boot, PW } from './test-helper.js';
import { base32, codeAt, matchStep } from './twofa.js';

const step = () => Math.floor(Date.now() / 30000);
const login = (c, email) => c('POST', '/api/login', { email, password: PW });
// Schaltet 2FA ein. Benutzt den vorigen Zeitschritt, damit der aktuelle Code danach noch gilt.
async function enable(c) { const { secret, qr } = (await c('POST', '/api/2fa/start', { old: PW })).j; assert.match(qr, /^data:image\/svg/); const r = await c('POST', '/api/2fa/on', { code: codeAt(secret, step() - 1) }); assert.equal(r.status, 200); return { secret, codes: r.j.codes }; }

test('Einmalcodes entsprechen RFC 6238', () => {
  const s = base32(Buffer.from('12345678901234567890')); for (const [t, c] of [[59, '287082'], [1111111109, '081804'], [20000000000, '353130']]) assert.equal(codeAt(s, Math.floor(t / 30)), c);
  assert.equal(matchStep(s, '287082', 89000), 1); assert.equal(matchStep(s, '287082', 120000), null);
});

test('Anmeldung braucht den zweiten Faktor, jeder Code gilt einmal', async t => {
  const { member, client } = await boot(t), a = await member('a@example.com'), old = client(); await login(old, 'a@example.com');
  assert.equal((await a('POST', '/api/2fa/start', { old: 'falsch' })).status, 403); await a('POST', '/api/2fa/start', { old: PW }); assert.equal((await a('POST', '/api/2fa/on', { code: '12' })).status, 400); assert.equal((await a('GET', '/api/me')).j.twofa, false);
  const { secret, codes } = await enable(a); assert.equal(codes.length, 10); assert.equal((await old('GET', '/api/me')).status, 401, 'andere Geräte abgemeldet'); assert.equal((await a('POST', '/api/2fa/start', { old: PW })).status, 409);
  const b = client(), r = await login(b, 'a@example.com'); assert.equal(r.cookie, null); assert.deepEqual(Object.keys(r.j), ['ticket']); assert.equal((await b('GET', '/api/me')).status, 401);
  const send = (c, ticket, code) => c('POST', '/api/login-code', { ticket, code }), code = codeAt(secret, step());
  assert.equal((await send(b, 'x', code)).status, 410); assert.equal((await send(b, r.j.ticket, codes[0].slice(1))).status, 403); assert.equal((await send(b, r.j.ticket, code)).status, 200); assert.equal((await b('GET', '/api/me')).status, 200);
  assert.equal((await send(client(), r.j.ticket, codes[0])).status, 410, 'Schein gilt einmal'); const c = client(), t2 = (await login(c, 'a@example.com')).j.ticket; assert.equal((await send(c, t2, code)).status, 403, 'Code schon benutzt');
  assert.equal((await send(c, t2, codes[0].toLowerCase().replaceAll('-', ' '))).status, 200); assert.equal((await c('GET', '/api/me')).j.codes, 9);
  const d = client(), t3 = (await login(d, 'a@example.com')).j.ticket; assert.equal((await send(d, t3, codes[0])).status, 403); let s; for (let i = 0; i < 6; i++) s = (await send(client(), t3, '000000')).status; assert.equal(s, 429);
});

test('Passwort-Link und Passwortwechsel umgehen 2FA nicht', async t => {
  const { member, client, admin, find } = await boot(t), a = await member('a@example.com'), { codes } = await enable(a), neu = PW + ' neu', c = client(), t1 = (await login(c, 'a@example.com')).j.ticket;
  const code = (await admin('POST', `/api/admin/users/${(await find('a@example.com')).id}/link`, {})).j.link.split('#code=')[1], r = await c('POST', '/api/password-link', { code, password: neu }); assert.ok(r.j.ticket); assert.equal(r.cookie, null); assert.equal((await c('GET', '/api/me')).status, 401);
  assert.equal((await c('POST', '/api/login-code', { ticket: t1, code: codes[0] })).status, 410, 'alter Schein ungültig'); assert.equal((await c('POST', '/api/login-code', { ticket: r.j.ticket, code: codes[0] })).status, 200);
  assert.equal((await c('POST', '/api/2fa/codes', { old: 'falsch', code: codes[1] })).status, 403); const n = (await c('POST', '/api/2fa/codes', { old: neu, code: codes[1] })).j.codes; assert.equal(n.length, 10);
  assert.equal((await c('POST', '/api/2fa/off', { old: neu, code: codes[2] })).status, 403, 'alte Ersatzcodes ungültig'); assert.equal((await c('POST', '/api/2fa/off', { old: neu, code: n[0] })).status, 200); assert.equal((await c('GET', '/api/me')).j.codes, 0);
});

test('Pflicht und Zurücksetzen in der Verwaltung, Notausgang auf dem Server', async t => {
  const { member, client, admin, find, dir, app } = await boot(t), a = await member('a@example.com'), id = (await find('a@example.com')).id, need = n => admin('PATCH', '/api/admin/twofa', { require: n });
  assert.equal((await need(2)).status, 409, 'erst das eigene Konto'); await enable(admin); assert.equal((await need(3)).status, 400); assert.equal((await need(1)).status, 200); assert.equal((await a('GET', '/api/docs')).status, 200); assert.equal((await need(2)).status, 200);
  const no = await a('GET', '/api/docs'); assert.equal(no.status, 403); assert.equal(no.j.code, '2fa'); assert.equal((await a('GET', '/')).h.get('location'), '/login?2fa'); assert.equal((await a('POST', '/api/keys', { name: 'x', old: PW })).status, 403); assert.equal((await login(a, 'a@example.com')).j.setup, true);
  const { codes } = await enable(a); assert.equal((await a('GET', '/api/docs')).status, 200); assert.equal((await a('POST', '/api/2fa/off', { old: PW, code: codes[0] })).status, 409); assert.equal((await find('a@example.com')).twofa, 1);
  assert.equal((await a('POST', `/api/admin/users/${id}/2fa-reset`, {})).status, 403); assert.equal((await admin('POST', `/api/admin/users/${id}/2fa-reset`, {})).status, 200); assert.equal((await a('GET', '/api/me')).status, 401); assert.equal((await login(client(), 'a@example.com')).j.setup, true);
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('2fa-aus.js', import.meta.url)), 'chef@example.com'], { env: { ...process.env, DATA_DIR: dir } }); assert.equal((await login(client(), 'chef@example.com')).j.ok, true);
  assert.ok(!JSON.stringify(app.db.all('SELECT * FROM backup')).includes(codes[0].replaceAll('-', '')));
});
