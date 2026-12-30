// Startet für jeden Test einen eigenen Server mit leerer Datenbank.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './index.js';

export const PW = 'Wolke Tisch Lampe 7 Fluss';
export async function boot(t, o = {}) {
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
  return { app, dir, url, client, admin, code, list, find, member };
}
