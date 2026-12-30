import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './index.js';
import { makeAi, parseJson } from './ai.js';
import { hashPassword, checkPassword, passwordProblem } from './security.js';

const PW = 'Wolke Tisch Lampe 7 Fluss';
async function boot(t, o = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bw-')), port = 20000 + Math.floor(Math.random() * 30000), url = `http://localhost:${port}`; let printed = '';
  const app = createApp({ dataDir: dir, publicUrl: url, trustProxy: true, ai: async a => ({ echo: a.prompt, web: a.web }), log: s => printed += s, ...o });
  await new Promise(r => app.server.listen(port, r)); t.after(async () => { await app.close(); rmSync(dir, { recursive: true }); });
  const client = (ip = '10.0.0.' + Math.floor(Math.random() * 250)) => { let jar = ''; return Object.assign(async (method, path, data, h = {}) => {
    const r = await fetch(url + path, { method, redirect: 'manual', headers: { ...(jar ? { cookie: jar } : {}), 'x-forwarded-for': ip, ...(method === 'GET' ? {} : { origin: url }), ...(data ? { 'content-type': 'application/json' } : {}), ...h }, body: data && JSON.stringify(data) });
    const c = r.headers.get('set-cookie'); if (c) jar = c.split(';')[0]; const text = await r.text(); let j; try { j = JSON.parse(text); } catch {} return { status: r.status, j, text, h: r.headers, cookie: c }; }, { jar: () => jar, set: v => jar = v }); };
  const code = app.setupCode(), admin = client(); assert.ok(printed.includes(code));
  assert.equal((await admin('POST', '/api/register', { name: 'Chef', email: 'chef@example.com', password: PW, setup: 'falsch' })).status, 403);
  assert.deepEqual((await admin('POST', '/api/register', { name: 'Chef', email: 'chef@example.com', password: PW, setup: code })).j, { ok: true });
  assert.equal((await admin('POST', '/api/login', { email: 'CHEF@example.com', password: PW })).status, 200);
  const list = async () => (await admin('GET', '/api/admin/users')).j.users, find = async e => (await list()).find(u => u.email === e);
  const member = async (email, c = client()) => { await c('POST', '/api/register', { name: email, email, password: PW }); await admin('PATCH', '/api/admin/users/' + (await find(email)).id, { status: 'active' }); assert.equal((await c('POST', '/api/login', { email, password: PW })).status, 200); return c; };
  return { app, url, client, admin, code, list, find, member };
}

test('Einrichtungscode gilt nur einmal, neue Konten warten auf Freischaltung', async t => {
  const { client, admin, code, find } = await boot(t), c = client();
  assert.deepEqual((await c('POST', '/api/register', { name: 'Eva', email: 'eva@example.com', password: PW, setup: code })).j, { waiting: true });
  assert.equal((await find('eva@example.com')).role, 'user');
  assert.match((await c('POST', '/api/login', { email: 'eva@example.com', password: PW })).j.error, /Freischaltung/);
  await admin('PATCH', '/api/admin/users/' + (await find('eva@example.com')).id, { status: 'active' });
  const r = await c('POST', '/api/login', { email: 'eva@example.com', password: PW }); assert.equal(r.status, 200); assert.match(r.cookie, /HttpOnly; SameSite=Lax/);
  assert.equal((await c('GET', '/api/admin/users')).status, 403); assert.equal((await c('GET', '/admin')).status, 303);
});

test('Antworten verraten nicht, ob es ein Konto gibt', async t => {
  const { client } = await boot(t), c = client();
  const a = await c('POST', '/api/register', { name: 'X', email: 'chef@example.com', password: PW }), b = await c('POST', '/api/register', { name: 'X', email: 'neu@example.com', password: PW }); assert.deepEqual(a.j, b.j);
  const d = await c('POST', '/api/login', { email: 'chef@example.com', password: 'falsch' }), e = await c('POST', '/api/login', { email: 'nie@example.com', password: 'falsch' }); assert.deepEqual([d.status, d.j], [e.status, e.j]);
});

test('Daten sind je Konto getrennt', async t => {
  const { client, member, admin } = await boot(t), a = await member('a@example.com'), b = await member('b@example.com');
  await a('PUT', '/api/docs/profile', { name: 'A geheim' }); await b('PUT', '/api/docs/profile', { name: 'B' });
  assert.equal((await a('GET', '/api/docs')).j.docs[0].data.name, 'A geheim'); await b('DELETE', '/api/docs/profile');
  assert.equal((await a('GET', '/api/docs')).j.docs.length, 1); assert.equal((await b('GET', '/api/docs')).j.docs.length, 0); assert.equal((await admin('GET', '/api/docs')).j.docs.length, 0);
  assert.ok(!JSON.stringify((await admin('GET', '/api/admin/users')).j).includes('geheim'));
  const g = client(); for (const [m, p] of [['GET', '/api/docs'], ['GET', '/api/me'], ['PUT', '/api/docs/profile'], ['POST', '/api/ai'], ['GET', '/api/admin/users'], ['GET', '/api/admin/log']]) assert.equal((await g(m, p, m === 'GET' ? undefined : {})).status, 401, p);
  assert.equal((await g('GET', '/')).h.get('location'), '/login');
});

test('Sperren, Rechteentzug und Löschen wirken sofort', async t => {
  const { member, admin, find } = await boot(t), a = await member('a@example.com'), id = (await find('a@example.com')).id;
  await admin('PATCH', '/api/admin/users/' + id, { role: 'admin' }); assert.equal((await a('GET', '/api/me')).status, 401);
  await a('POST', '/api/login', { email: 'a@example.com', password: PW }); assert.equal((await a('GET', '/api/admin/users')).status, 200);
  await admin('PATCH', '/api/admin/users/' + id, { role: 'user' }); assert.equal((await a('GET', '/api/admin/users')).status, 401);
  await a('POST', '/api/login', { email: 'a@example.com', password: PW }); await admin('PATCH', '/api/admin/users/' + id, { status: 'blocked' });
  assert.equal((await a('GET', '/api/me')).status, 401); assert.match((await a('POST', '/api/login', { email: 'a@example.com', password: PW })).j.error, /gesperrt/);
  await admin('DELETE', '/api/admin/users/' + id); assert.equal(await find('a@example.com'), undefined); assert.equal((await a('POST', '/api/login', { email: 'a@example.com', password: PW })).status, 401);
});

test('Es bleibt immer eine Admin-Person', async t => {
  const { admin, find } = await boot(t), id = (await find('chef@example.com')).id;
  for (const r of [await admin('PATCH', '/api/admin/users/' + id, { role: 'user' }), await admin('DELETE', '/api/admin/users/' + id), await admin('POST', '/api/delete-account', { old: PW })]) assert.equal(r.status, 409);
});

test('Einladungslink: einmalig, meldet alte Sitzungen ab', async t => {
  const { admin, client, find, member } = await boot(t), r = await admin('POST', '/api/admin/users', { name: 'Neu', email: 'neu@example.com' }), code = r.j.link.split('#code=')[1], c = client();
  assert.equal((await c('POST', '/api/login', { email: 'neu@example.com', password: '' })).status, 401);
  assert.equal((await c('POST', '/api/password-link', { code, password: 'kurz' })).status, 400); assert.equal((await c('POST', '/api/password-link', { code, password: PW })).status, 200);
  assert.equal((await c('GET', '/api/me')).j.name, 'Neu'); assert.equal((await client()('POST', '/api/password-link', { code, password: PW })).status, 410);
  const a = await member('a@example.com'), l = async () => (await admin('POST', `/api/admin/users/${(await find('a@example.com')).id}/link`, {})).j.link.split('#code=')[1], l1 = await l(), l2 = await l();
  assert.equal((await client()('POST', '/api/password-link', { code: l1, password: PW })).status, 410); assert.equal((await client()('POST', '/api/password-link', { code: l2, password: PW + 'x' })).status, 200); assert.equal((await a('GET', '/api/me')).status, 401);
});

test('Passwort ändern, abmelden, Konto löschen', async t => {
  const { member, client, find } = await boot(t), a = await member('a@example.com'), a2 = client(), neu = PW + ' neu'; await a2('POST', '/api/login', { email: 'a@example.com', password: PW });
  assert.equal((await a('POST', '/api/password', { old: 'falsch', password: neu })).status, 403); const before = a.jar(); assert.equal((await a('POST', '/api/password', { old: PW, password: neu })).status, 200);
  assert.notEqual(a.jar(), before); assert.equal((await a('GET', '/api/me')).status, 200); assert.equal((await a2('GET', '/api/me')).status, 401);
  const old = a.jar(); await a('POST', '/api/logout', {}); a.set(old); assert.equal((await a('GET', '/api/me')).status, 401);
  await a('POST', '/api/login', { email: 'a@example.com', password: neu }); await a('PUT', '/api/docs/profile', { x: 1 }); assert.equal((await a('POST', '/api/delete-account', { old: neu })).status, 200); assert.equal(await find('a@example.com'), undefined);
});

test('Fremde Herkunft, Rateversuche und verdeckte Dateien', async t => {
  const { url, admin, client } = await boot(t);
  assert.equal((await admin('POST', '/api/logout', {}, { origin: 'https://boese.example' })).status, 403); assert.equal((await admin('GET', '/api/me')).status, 200);
  assert.equal((await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403);
  const c = client('10.9.9.9'); let s; for (let i = 0; i < 7; i++) s = (await c('POST', '/api/login', { email: 'chef@example.com', password: 'nein' })).status; assert.equal(s, 429); assert.equal((await client('10.9.9.8')('POST', '/api/login', { email: 'chef@example.com', password: PW })).status, 200);
  for (const p of ['/.env', '/data/app.db', '/package.json', '/server/index.js', '/../package.json', '/fonts/..%2f.env', '/.git/config', '/README.md']) assert.equal((await c('GET', p)).status, 404, p);
  const h = (await c('GET', '/login')).h; assert.match(h.get('content-security-policy'), /script-src 'self';/); assert.equal(h.get('cache-control'), 'no-store');
});

test('Claude-Anfragen: Limit je Tag und ungültige Eingaben', async t => {
  const { member, admin, find } = await boot(t), a = await member('a@example.com'), id = (await find('a@example.com')).id; assert.equal((await admin('PATCH', '/api/admin/users/' + id, { limit: 2 })).status, 200); assert.equal((await admin('PATCH', '/api/admin/users/' + id, { limit: -1 })).status, 400);
  assert.deepEqual((await a('POST', '/api/ai', { prompt: 'Hi', web: true })).j.data, { echo: 'Hi', web: true }); assert.equal((await a('POST', '/api/ai', { prompt: '' })).status, 400); assert.equal((await a('POST', '/api/ai', { prompt: 'x', images: [{ type: 'image/svg+xml', data: 'AA' }] })).status, 400);
  assert.equal((await a('POST', '/api/ai', { prompt: 'Hi' })).status, 200); assert.equal((await a('POST', '/api/ai', { prompt: 'Hi' })).status, 429); assert.equal((await a('GET', '/api/me')).j.used, 2);
});

test('Passwörter und Claude-Antworten', async () => {
  const h = await hashPassword(PW); assert.ok(!h.includes('Wolke')); assert.equal(await checkPassword(PW, h), true); assert.equal(await checkPassword(PW + '.', h), false); assert.equal(await checkPassword(PW, ''), false);
  for (const p of ['kurz', 'aaaaaaaaaaaaaaa', 'passwort1234', '123456789012', 'maxmuster1234']) assert.ok(passwordProblem(p, 'maxmuster@example.com'), p); assert.equal(passwordProblem(PW, 'a@b.de'), undefined);
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 }); assert.throws(() => parseJson('{"a":'), /unvollständig/);
  const seen = [], reply = [{ stop_reason: 'pause_turn', container: { id: 'c1' }, content: [{ type: 'server_tool_use' }] }, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ich suche {…}' }, { type: 'web_search_tool_result' }, { type: 'text', text: '{"ok":' }, { type: 'text', text: 'true}' }] }];
  const ai = makeAi({ client: { beta: { messages: { stream: p => (seen.push(structuredClone(p)), { finalMessage: async () => reply.shift() }) } } } });
  assert.deepEqual(await ai({ prompt: 'x', web: true }), { ok: true }); assert.equal(seen[1].messages.length, 2); assert.equal(seen[1].container, 'c1');
  reply.push({ stop_reason: 'refusal', content: [] }); await assert.rejects(ai({ prompt: 'x' }), /abgelehnt/);
});
