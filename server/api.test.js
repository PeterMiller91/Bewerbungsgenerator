import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot, PW } from './test-helper.js';

const PROFILE = { name: 'Eva Muster', label: 'Leitung', stations: [{ kind: 'work', period: '2020 – heute', title: 'Projektleitung', org: 'Museum', text: 'Budget\nTeam' }], skills: 'Excel\nEnglisch' };
const JOB = 'Wir suchen eine Projektleitung für unser Museum in Hamburg. '.repeat(4);
// Antwortet wie Claude auf die drei Anfragen einer Bewerbung.
const ai = async ({ prompt }) => /^(Finde|Lies)/.test(prompt) ? (prompt.includes('kaputt') ? { confidence: 'none' } : { confidence: 'exact', title: 'Projektleitung', company: 'Museum', lang: 'de', tasks: ['Planen'], requirements: ['Erfahrung'] })
  : prompt.startsWith('Du schreibst') ? { subject: 'Bewerbung', salutation: 'Guten Tag,', body: 'Text', closing: 'Viele Grüße', highlights: ['A'], fit: [] } : { summary: 'Kurz', stations: [{ i: 0, bullets: ['Team geführt'] }], skills: [1, 0] };
async function withKey(s, email) {
  const web = await s.member(email), { key, id } = (await web('POST', '/api/keys', { name: 'Test', old: PW })).j;
  const api = async (method, path, data, h = {}) => { const r = await fetch(s.url + '/api/v1' + path, { method, headers: { authorization: 'Bearer ' + key, ...(data ? { 'content-type': 'application/json' } : {}), ...h }, body: data && JSON.stringify(data) }); return { status: r.status, j: await r.json() }; };
  return { web, api, key, id };
}

test('Schlüssel: nur mit Passwort, einmal sichtbar, widerrufbar', async t => {
  const s = await boot(t), { web, api, key, id } = await withKey(s, 'a@example.com');
  assert.match(key, /^bw_/); assert.equal((await web('POST', '/api/keys', { name: 'X', old: 'falsch' })).status, 403);
  assert.ok(!(await web('GET', '/api/keys')).text.includes(key)); assert.ok(!JSON.stringify(s.app.db.all('SELECT * FROM keys')).includes(key));
  assert.equal((await api('GET', '/me')).j.email, 'a@example.com'); assert.equal((await api('GET', '/me', undefined, { authorization: '', 'x-api-key': key })).status, 200);
  assert.equal((await web('GET', '/api/v1/me')).status, 401, 'Cookie genügt nicht'); assert.equal((await s.client()('GET', '/api/me', undefined, { authorization: 'Bearer ' + key })).status, 401, 'Schlüssel gilt nur für v1');
  const other = await s.member('b@example.com'); assert.equal((await other('DELETE', '/api/keys/' + id)).status, 404);
  const uid = (await s.find('a@example.com')).id; await s.admin('PATCH', '/api/admin/users/' + uid, { status: 'blocked' }); assert.equal((await api('GET', '/me')).status, 401);
  await s.admin('PATCH', '/api/admin/users/' + uid, { status: 'active' }); assert.equal((await api('GET', '/me')).status, 200);
  await web('POST', '/api/login', { email: 'a@example.com', password: PW }); assert.equal((await web('DELETE', '/api/keys/' + id)).status, 200); assert.equal((await api('GET', '/me')).status, 401);
});

test('Profile anlegen, ändern, wählen, löschen', async t => {
  const s = await boot(t), { web, api } = await withKey(s, 'a@example.com'), b = await withKey(s, 'b@example.com');
  assert.deepEqual((await api('GET', '/profiles')).j, { profiles: [] });
  const one = await api('POST', '/profiles', PROFILE); assert.equal(one.status, 201); assert.equal(one.j.id, 'profile'); assert.equal(one.j.active, true);
  const two = (await api('POST', '/profiles', { ...PROFILE, label: 'Verwaltung' })).j; assert.equal(two.active, false); assert.match(two.id, /^profile-/);
  const p = (await api('PATCH', '/profiles/' + two.id, { headline: 'Neu', active: true })).j; assert.equal(p.headline, 'Neu'); assert.equal(p.name, 'Eva Muster'); assert.equal(p.active, true); assert.equal(p.stations.length, 1);
  assert.deepEqual((await api('GET', '/profiles')).j.profiles.map(x => x.active), [false, true]);
  const docs = (await web('GET', '/api/docs')).j.docs; assert.equal(docs.find(d => d.id === two.id).data.headline, 'Neu'); assert.equal(docs.find(d => d.id === two.id).data.active, undefined);
  for (const [m, path] of [['GET', ''], ['PATCH', ''], ['DELETE', '']]) assert.equal((await b.api(m, '/profiles/' + two.id + path, m === 'PATCH' ? { name: 'x' } : undefined)).status, 404);
  for (const bad of [{}, { name: 5 }, { ...PROFILE, foo: 1 }, { ...PROFILE, __proto__x: 1 }, { ...PROFILE, photo: 'https://x' }, { ...PROFILE, stations: [null] }, { ...PROFILE, stations: [{ kind: 'toString' }] }, { ...PROFILE, active: 'ja' }]) assert.equal((await api('POST', '/profiles', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await api('GET', '/profiles/settings')).status, 404);
  assert.equal((await api('DELETE', '/profiles/' + two.id)).status, 200); assert.equal((await api('GET', '/profiles/profile')).j.active, true);
  assert.equal((await s.find('a@example.com')).apps, 0, 'Profile zählen nicht als Bewerbungen');
});

test('Bewerbung über die Schnittstelle erstellen', async t => {
  const s = await boot(t, { ai }), { web, api } = await withKey(s, 'a@example.com');
  assert.equal((await api('POST', '/applications', { text: JOB })).status, 409); await api('POST', '/profiles', PROFILE);
  for (const bad of [{}, { text: 'kurz' }, { link: 'javascript:alert(1)' }, { link: 'x' }, { text: JOB, foo: 1 }]) assert.equal((await api('POST', '/applications', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await api('POST', '/applications', { text: JOB, profile: 'profile-nie' })).status, 404); assert.equal((await api('GET', '/me')).j.used, 0);
  const a = (await api('POST', '/applications', { text: JOB })).j; assert.equal(a.docs.letter.body, 'Text'); assert.deepEqual(a.docs.cv.skills, ['Englisch', 'Excel']); assert.deepEqual(a.docs.cv.work[0].bullets, ['Team geführt']); assert.equal(a.profile, 'profile');
  assert.equal((await api('GET', '/me')).j.used, 3); assert.equal((await api('GET', '/applications')).j.applications[0].id, a.id); assert.ok((await web('GET', '/api/docs')).j.docs.some(d => d.id === a.id)); assert.equal((await s.find('a@example.com')).apps, 1);
  assert.match((await api('POST', '/applications', { link: 'https://example.com/kaputt' })).j.error, /„text“/);
  await s.admin('PATCH', '/api/admin/users/' + (await s.find('a@example.com')).id, { limit: 6 }); assert.equal((await api('POST', '/applications', { text: JOB })).status, 429, 'nur noch zwei frei');
  assert.equal((await api('DELETE', '/applications/profile')).status, 404); assert.equal((await api('DELETE', '/applications/' + a.id)).status, 200); assert.equal((await api('GET', '/applications/' + a.id)).status, 404);
});

test('Einrichtungscode verschwindet nach der Einrichtung', async t => { const { dir, app } = await boot(t); assert.equal(existsSync(join(dir, 'einrichtungscode.txt')), false); assert.equal(app.setupCode(), null); });

// Bildet nach, was Passenger tut: Startdatei mit require() laden und listen() auf einen Unix-Socket umbiegen.
test('Start unter Plesk: zwei Prozesse, ein Einrichtungscode, gemeinsame Limits', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'bw-')), file = fileURLToPath(new URL('../app.cjs', import.meta.url)), url = 'https://bewerbung.example';
  const http = await import('node:http'), kids = [1, 2].map(n => { const sock = join(dir, n + '.sock'), k = spawn(process.execPath, ['-e', `const h=require('http'),l=h.Server.prototype.listen;h.Server.prototype.listen=function(){return l.call(this,${JSON.stringify(sock)},()=>console.log('BEREIT'))};require(${JSON.stringify(file)})`], { env: { ...process.env, PUBLIC_URL: url, DATA_DIR: join(dir, 'data'), ANTHROPIC_API_KEY: '' } }); return { k, sock, up: new Promise((ok, no) => { k.stdout.on('data', d => /BEREIT/.test(d) && ok()); k.on('exit', c => no(Error('beendet: ' + c))); }) }; });
  t.after(async () => { await Promise.all(kids.map(({ k }) => new Promise(r => { if (k.exitCode !== null) return r(); k.on('exit', r); k.kill(); }))); rmSync(dir, { recursive: true }); });
  await Promise.all(kids.map(k => k.up));
  const call = (n, path, data) => new Promise((ok, no) => { const r = http.request({ socketPath: kids[n].sock, path, method: data ? 'POST' : 'GET', headers: { host: 'bewerbung.example', origin: url, 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' } }, async x => { let s = ''; for await (const c of x) s += c; ok({ status: x.statusCode, j: JSON.parse(s) }); }); r.on('error', no); r.end(data && JSON.stringify(data)); });
  const setup = readFileSync(join(dir, 'data/einrichtungscode.txt'), 'utf8');
  assert.equal((await call(1, '/api/register', { name: 'Chef', email: 'c@example.com', password: PW, setup })).status, 200);
  assert.equal((await call(0, '/api/setup')).j.setup, false); assert.deepEqual((await call(0, '/api/register', { name: 'B', email: 'b@example.com', password: PW, setup })).j, { waiting: true });
  const st = []; for (let i = 0; i < 7; i++) st.push((await call(i % 2, '/api/login', { email: 'c@example.com', password: 'nein' })).status); assert.deepEqual(st, [401, 401, 401, 401, 401, 401, 429]);
});
