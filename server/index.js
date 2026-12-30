import http from 'node:http';
import { readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { openDb } from './db.js';
import { token, sha, hashPassword, checkPassword, passwordProblem, limiter } from './security.js';
import { newSecret, matchStep, backupCodes, cleanCode, qr } from './twofa.js';
import { makeAi } from './ai.js';
import { makeApi } from './api.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), WEB = join(ROOT, 'server/web'), DAY = 864e5;
const IDLE = 7 * DAY, MAXAGE = 30 * DAY, LINK = DAY, TICKET = 10 * 6e4, MB = 1024 * 1024, MAXLIMIT = 100000;
const bad = (status, m) => Object.assign(Error(m), { status, shown: true });

/* Nur diese Dateien werden ausgeliefert. */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8' };
function loadFiles() {
  const f = new Map(), add = (url, path, open) => { const body = readFileSync(path); f.set(url, { body, type: TYPES[extname(path)], etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`, open }); };
  for (const n of ['app.js', 'generate.js', 'export.js', 'templates.js', 'style.css', 'doc.css']) add('/' + n, join(ROOT, n), true);
  for (const n of readdirSync(join(ROOT, 'fonts'))) add('/fonts/' + n, join(ROOT, 'fonts', n), true);
  for (const n of ['server.css', 'login.js', 'platform.js', 'admin.js']) add('/' + n, join(WEB, n), true);
  for (const p of ['jspdf/dist/jspdf.umd.min.js', 'docx/build/index.umd.js', 'mammoth/mammoth.browser.min.js', 'pdfjs-dist/build/pdf.min.js', 'pdfjs-dist/build/pdf.worker.min.js']) add('/vendor/' + p.split('/').pop(), join(ROOT, 'node_modules', p), true);
  return f;
}
const page = n => readFileSync(join(WEB, n), 'utf8');
// Die App selbst bleibt dieselbe Datei wie in der Claude-Fassung; hier kommen Konto und Server dazu.
const appPage = () => readFileSync(join(ROOT, 'index.html'), 'utf8').replace(/<link rel="stylesheet" href="https:[^>]*>\n?/, '').replace(/<meta name="claude:search"[^>]*>\n?/, '')
  .replace('</head>', '<link rel="stylesheet" href="server.css">\n</head>').replace('<script src="templates.js">', '<script src="platform.js"></script><script src="templates.js">');

export function createApp({ dataDir, publicUrl, ai, trustProxy = false, defaultLimit = 40, totalLimit = 500, log = console.log }) {
  const origin = new URL(publicUrl).origin, secure = origin.startsWith('https:'), COOKIE = secure ? '__Host-sid' : 'sid';
  const db = openDb(dataDir), rate = limiter(db), files = loadFiles(), running = new Map();
  const html = { app: appPage(), login: page('login.html'), admin: page('admin.html') };
  const now = () => Date.now(), today = () => new Date().toISOString().slice(0, 10);
  const note = (who, what) => db.run('INSERT INTO log (at, who, what) VALUES (?, ?, ?)', now(), who, what);

  // Limits: null heißt nach außen unbegrenzt, in der Datenbank steht dafür -1. Was in der Verwaltung gespeichert ist, geht vor .env.
  const shown = n => n < 0 ? null : n, setting = (key, fallback) => db.get('SELECT value FROM settings WHERE key = ?', key)?.value ?? fallback;
  const userLimit = () => setting('user_limit', defaultLimit), appLimit = () => setting('app_limit', totalLimit);
  const limitOf = v => { if (v === null) return -1; if (!Number.isInteger(v) || v < 0 || v > MAXLIMIT) throw bad(400, `Das Limit muss zwischen 0 und ${MAXLIMIT} liegen oder unbegrenzt sein.`); return v; };
  const inWords = n => n < 0 ? 'unbegrenzt' : n;

  const noAdmin = () => !db.get("SELECT 1 FROM users WHERE role = 'admin'");
  // Der Code liegt als Datei im Datenordner: Unter Plesk laufen mehrere Prozesse, und alle müssen denselben kennen.
  const codeFile = join(dataDir, 'einrichtungscode.txt');
  function setup() {
    if (!noAdmin()) return null;
    try { writeFileSync(codeFile, token().slice(0, 20), { flag: 'wx', mode: 0o600 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    return readFileSync(codeFile, 'utf8').trim() || null;
  }
  if (setup()) log(`\nErste Einrichtung: Öffne ${origin}/login?neu und registriere dich mit diesem Einrichtungscode: ${setup()}\nEr steht auch in ${codeFile}\n`);

  function tidy() { db.run('DELETE FROM sessions WHERE seen < ? OR created < ?', now() - IDLE, now() - MAXAGE); db.run('DELETE FROM links WHERE expires < ?', now()); db.run('DELETE FROM logins WHERE expires < ?', now()); db.run('DELETE FROM log WHERE at < ?', now() - 90 * DAY); db.run('DELETE FROM usage WHERE day < ?', new Date(now() - 90 * DAY).toISOString().slice(0, 10)); }
  tidy(); const timer = setInterval(tidy, 36e5); timer.unref();

  /* ---------- Sitzung ---------- */
  const cookie = (v, age) => `${COOKIE}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const sid = req => (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  function who(req) {
    const s = sid(req); if (!s) return null; const h = sha(s);
    const u = db.get(`SELECT u.id, u.email, u.name, u.role, u.ai_limit, u.totp_on, s.seen FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND u.status = 'active' AND s.seen > ? AND s.created > ?`, h, now() - IDLE, now() - MAXAGE);
    if (u && now() - u.seen > 6e4) db.run('UPDATE sessions SET seen = ? WHERE hash = ?', now(), h);
    return u ? { ...u, session: h } : null;
  }
  function signIn(req, res, id) {
    const old = sid(req), s = token(); if (old) db.run('DELETE FROM sessions WHERE hash = ?', sha(old));
    db.run('INSERT INTO sessions (hash, user_id, created, seen) VALUES (?, ?, ?, ?)', sha(s), id, now(), now()); db.run('UPDATE users SET last_login = ? WHERE id = ?', now(), id);
    res.setHeader('Set-Cookie', cookie(s, MAXAGE / 1000));
  }

  /* ---------- Zweiter Faktor ---------- */
  // Pflicht: 0 niemand, 1 Admins, 2 alle. Wer ihn dann nicht hat, kommt nur bis zur Einrichtung.
  const must = u => !u.totp_on && (n => n === 2 || n === 1 && u.role === 'admin')(setting('twofa', 0));
  // Passwort war richtig: ohne zweiten Faktor anmelden, sonst ein kurzlebiger Schein für die Code-Abfrage.
  function enter(req, res, id) {
    const u = db.get('SELECT role, totp_on FROM users WHERE id = ?', id); if (!u.totp_on) { signIn(req, res, id); return { ok: true, setup: must(u) }; }
    const t = token(); db.run('INSERT INTO logins (hash, user_id, expires) VALUES (?, ?, ?)', sha(t), id, now() + TICKET); return { ticket: t };
  }
  // Prüft einen Code aus der App oder einen Ersatzcode. Jeder gilt nur einmal.
  function secondFactor(id, input) {
    rate.hit('2fa:' + id, 6, 15); rate.hit('2fa-tag:' + id, 40, 1440);
    const u = db.get('SELECT email, totp FROM users WHERE id = ?', id), code = cleanCode(input); let ok = false;
    if (/^\d{6}$/.test(code)) { const s = u?.totp ? matchStep(u.totp, code, now()) : null; ok = s !== null && db.run('UPDATE users SET totp_last = ? WHERE id = ? AND totp = ? AND totp_last < ?', s, id, u.totp, s).changes > 0; }
    else if (code.length === 12 && db.run('DELETE FROM backup WHERE user_id = ? AND hash = ?', id, sha(code)).changes) { ok = true; note(u.email, 'Ersatzcode benutzt'); }
    if (!ok) throw bad(403, 'Der Code stimmt nicht oder wurde schon benutzt. Warte auf den nächsten und prüfe, ob die Uhr deines Handys richtig geht.');
    rate.clear('2fa:' + id); rate.clear('2fa-tag:' + id);
  }
  function newBackup(id) { const l = backupCodes(); db.run('DELETE FROM backup WHERE user_id = ?', id); for (const c of l) db.run('INSERT INTO backup (user_id, hash) VALUES (?, ?)', id, sha(cleanCode(c))); return l; }
  const ip = req => (trustProxy && (req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;

  /* ---------- Eingaben ---------- */
  async function body(req, max) {
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw bad(415, 'Falsches Format.');
    if (+req.headers['content-length'] > max) throw bad(413, 'Das ist zu groß.');
    const parts = []; let n = 0; for await (const c of req) { if ((n += c.length) > max) throw bad(413, 'Das ist zu groß.'); parts.push(c); }
    try { const v = JSON.parse(Buffer.concat(parts).toString('utf8')); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch {}
    throw bad(400, 'Die Anfrage war nicht lesbar.');
  }
  const mail = v => { v = typeof v === 'string' ? v.trim().toLowerCase() : ''; if (v.length > 200 || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(v)) throw bad(400, 'Diese E-Mail-Adresse stimmt nicht.'); return v; };
  const nameOf = v => { v = typeof v === 'string' ? v.replace(/[\p{C}]/gu, '').trim() : ''; if (!v || v.length > 100) throw bad(400, 'Gib einen Namen ein.'); return v; };
  const goodPw = (pw, email) => { const p = passwordProblem(pw, email); if (p) throw bad(400, p); return pw; };
  const addUser = (email, name, hash, role, status) => { const id = randomUUID(); db.run('INSERT INTO users (id, email, name, hash, role, status, ai_limit, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, email, name, hash, role, status, role === 'admin' ? -1 : userLimit(), now()); return id; };
  const kick = (id, keep = '') => { db.run('DELETE FROM logins WHERE user_id = ?', id); return db.run('DELETE FROM sessions WHERE user_id = ? AND hash <> ?', id, keep); };
  function newLink(id) { const t = token(); db.run('INSERT OR REPLACE INTO links (hash, user_id, expires) VALUES (?, ?, ?)', sha(t), id, now() + LINK); return `${origin}/login#code=${t}`; }
  async function confirm(me, pw) { rate.hit('pw:' + me.id, 8, 15); if (!await checkPassword(String(pw ?? '').slice(0, 200), db.get('SELECT hash FROM users WHERE id = ?', me.id)?.hash)) throw bad(403, 'Das aktuelle Passwort stimmt nicht.'); rate.clear('pw:' + me.id); }

  function saveDoc(me, id, data) {
    const json = JSON.stringify(data), s = db.get('SELECT count(*) n, coalesce(sum(length(json)), 0) size FROM docs WHERE user_id = ? AND id <> ?', me.id, id);
    if (s.n >= 2000 || s.size + json.length > 60 * MB) throw bad(413, 'Dein Speicher ist voll. Lösche alte Bewerbungen.');
    if (!db.get("SELECT 1 FROM users WHERE id = ? AND status = 'active'", me.id)) throw bad(401, 'Dieses Konto ist nicht mehr freigeschaltet.');
    db.run('INSERT INTO docs (user_id, id, json, updated) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, id) DO UPDATE SET json = excluded.json, updated = excluded.updated', me.id, id, json, now());
  }

  /* ---------- Claude-Anfragen ---------- */
  const used = id => db.get('SELECT calls FROM usage WHERE user_id = ? AND day = ?', id, today())?.calls ?? 0;
  // Wie viele Anfragen heute noch gehen, null = unbegrenzt. Das Tageslimit der App teilen sich nur die Konten mit eigenem Limit.
  function free(me) {
    if (me.ai_limit < 0) return null; const own = me.ai_limit - used(me.id), all = appLimit();
    return Math.max(0, all < 0 ? own : Math.min(own, all - db.get('SELECT coalesce(sum(g.calls), 0) n FROM usage g JOIN users u ON u.id = g.user_id WHERE g.day = ? AND u.ai_limit >= 0', today()).n));
  }
  // Prüft, ob noch `need` Anfragen frei sind, und zählt jede, die `work` stellt.
  async function aiFor(req, res, me, need, work) {
    if ((running.get(me.id) ?? 0) >= 5) throw bad(429, 'Es laufen schon Anfragen. Warte, bis sie fertig sind.');
    const left = free(me); if (left !== null && left < need) throw bad(429, used(me.id) + need > me.ai_limit ? 'Dein Tageslimit ist erreicht. Morgen geht es weiter.' : 'Das Tageslimit der App ist erreicht. Morgen geht es weiter.');
    const counted = (...a) => { db.run('INSERT INTO usage (user_id, day, calls) VALUES (?, ?, 1) ON CONFLICT (user_id, day) DO UPDATE SET calls = calls + 1', me.id, today()); return ai(...a); };
    running.set(me.id, (running.get(me.id) ?? 0) + 1);
    const stop = new AbortController(); res.on('close', () => stop.abort());
    // Leerzeichen halten die Verbindung offen; davor stehendes Leerzeichen ist gültiges JSON.
    res.writeHead(200, { 'Content-Type': 'application/json', 'X-Accel-Buffering': 'no' }); res.write(' '); const beat = setInterval(() => res.write(' '), 10000);
    try { res.end(JSON.stringify(await work(counted, stop.signal))); }
    catch (e) { if (!e.shown && !stop.signal.aborted) console.error(e); stop.abort(); if (!res.destroyed) res.end(JSON.stringify({ error: e.shown ? e.message : 'Das hat nicht geklappt. Versuch es noch einmal.', ...(e.status === 429 ? { code: 'limit' } : {}) })); }
    finally { clearInterval(beat); const n = running.get(me.id) - 1; n > 0 ? running.set(me.id, n) : running.delete(me.id); }
  }

  /* ---------- Offene Wege ---------- */
  const open = {
    'GET /api/setup': () => ({ setup: noAdmin() }),
    async 'POST /api/register'(req, res) {
      rate.hit('reg:' + ip(req), 6, 60); const b = await body(req, 4096), email = mail(b.email), name = nameOf(b.name); goodPw(b.password, email);
      const code = typeof b.setup === 'string' ? b.setup.trim() : '', want = setup();
      if (noAdmin()) { if (!want || sha(code) !== sha(want)) throw bad(403, 'Der Einrichtungscode stimmt nicht. Er steht in der Ausgabe des Servers.'); }
      else if (db.get("SELECT count(*) n FROM users WHERE status = 'pending'").n >= 200) throw bad(503, 'Gerade sind keine neuen Anmeldungen möglich.');
      const hash = await hashPassword(b.password);
      const first = db.tx(() => { // Einrichtungscode gilt genau einmal
        if (want) { if (!noAdmin()) throw bad(403, 'Die Einrichtung ist schon abgeschlossen.'); return addUser(email, name, hash, 'admin', 'active'); }
        if (!db.get('SELECT 1 FROM users WHERE email = ?', email)) addUser(email, name, hash, 'user', 'pending'); return null;
      });
      if (first) { rmSync(codeFile, { force: true }); note(email, 'Admin-Konto eingerichtet'); signIn(req, res, first); return { ok: true }; }
      return { waiting: true }; // gleiche Antwort, auch wenn es das Konto schon gibt
    },
    async 'POST /api/login'(req, res) {
      const b = await body(req, 4096), email = typeof b.email === 'string' ? b.email.trim().toLowerCase().slice(0, 200) : '', a = ip(req), pw = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
      rate.hit('in:' + a, 40, 15); rate.hit(`in:${a}:${email}`, 6, 15); rate.hit('mail:' + email, 60, 60);
      const u = db.get('SELECT id, hash, status FROM users WHERE email = ?', email), ok = await checkPassword(pw, u?.hash);
      if (!ok) throw bad(401, 'E-Mail oder Passwort stimmt nicht.');
      const s = db.get('SELECT status, hash FROM users WHERE id = ?', u.id); if (s?.hash !== u.hash) throw bad(401, 'E-Mail oder Passwort stimmt nicht.');
      if (s.status === 'pending') throw bad(403, 'Dein Konto wartet noch auf die Freischaltung.');
      if (s.status === 'blocked') throw bad(403, 'Dieses Konto ist gesperrt.');
      rate.clear(`in:${a}:${email}`); return enter(req, res, u.id);
    },
    async 'POST /api/login-code'(req, res) {
      rate.hit('code:' + ip(req), 40, 15); const b = await body(req, 4096), h = sha(String(b.ticket ?? '')), l = db.get("SELECT l.user_id AS id FROM logins l JOIN users u ON u.id = l.user_id WHERE l.hash = ? AND l.expires > ? AND u.status = 'active'", h, now());
      if (!l) throw Object.assign(bad(410, 'Das hat zu lange gedauert. Melde dich noch einmal an.'), { code: 'again' });
      secondFactor(l.id, b.code); db.run('DELETE FROM logins WHERE hash = ?', h); signIn(req, res, l.id); return { ok: true };
    },
    async 'POST /api/password-link'(req, res) {
      rate.hit('link:' + ip(req), 15, 15); const b = await body(req, 4096), h = sha(String(b.code ?? '')), find = () => db.get(`SELECT u.id, u.email, u.status FROM links l JOIN users u ON u.id = l.user_id WHERE l.hash = ? AND l.expires > ?`, h, now());
      const gone = bad(410, 'Dieser Link ist abgelaufen oder schon benutzt. Lass dir einen neuen geben.'), u = find(); if (!u) throw gone; if (u.status !== 'active') throw bad(403, 'Dieses Konto ist nicht freigeschaltet.');
      goodPw(b.password, u.email); const hash = await hashPassword(b.password);
      db.tx(() => { if (find()?.status !== 'active' || !db.run('DELETE FROM links WHERE hash = ?', h).changes) throw gone; db.run('UPDATE users SET hash = ? WHERE id = ?', hash, u.id); kick(u.id); });
      note(u.email, 'Passwort über Link gesetzt'); return enter(req, res, u.id);
    }
  };

  /* ---------- Angemeldet ---------- */
  const user = {
    'GET /api/me': (req, res, me) => ({ id: me.id, email: me.email, name: me.name, admin: me.role === 'admin', used: used(me.id), limit: shown(me.ai_limit), left: free(me), twofa: !!me.totp_on, required: must({ ...me, totp_on: 0 }), codes: db.get('SELECT count(*) n FROM backup WHERE user_id = ?', me.id).n }),
    'POST /api/logout'(req, res, me) { db.run('DELETE FROM sessions WHERE hash = ?', me.session); res.setHeader('Set-Cookie', cookie('', 0)); res.setHeader('Clear-Site-Data', '"cache", "storage"'); return { ok: true }; },
    'POST /api/logout-others'(req, res, me) { return { ended: Number(kick(me.id, me.session).changes) }; },
    async 'POST /api/password'(req, res, me) { const b = await body(req, 4096); await confirm(me, b.old); goodPw(b.password, me.email); const h = await hashPassword(b.password); db.run('UPDATE users SET hash = ? WHERE id = ?', h, me.id); db.run('DELETE FROM links WHERE user_id = ?', me.id); kick(me.id); signIn(req, res, me.id); note(me.email, 'Passwort geändert'); return { ok: true }; },
    async 'POST /api/delete-account'(req, res, me) {
      const b = await body(req, 4096); await confirm(me, b.old);
      if (me.role === 'admin' && db.get("SELECT count(*) n FROM users WHERE role = 'admin' AND status = 'active'").n < 2) throw bad(409, 'Du bist die einzige Admin-Person. Ernenne zuerst eine zweite.');
      db.run('DELETE FROM users WHERE id = ?', me.id); note('–', 'Ein Konto wurde von seiner Person gelöscht'); res.setHeader('Set-Cookie', cookie('', 0)); res.setHeader('Clear-Site-Data', '"cache", "storage"'); return { ok: true };
    },
    'GET /api/docs': (req, res, me) => ({ docs: db.all('SELECT id, json FROM docs WHERE user_id = ?', me.id).map(d => ({ id: d.id, data: JSON.parse(d.json) })) }),
    async 'PUT /api/docs/:id'(req, res, me, id) {
      const data = await body(req, 3 * MB); if (!who(req)) throw bad(401, 'Bitte melde dich neu an.');
      saveDoc(me, id, data); return { ok: true };
    },
    'DELETE /api/docs/:id'(req, res, me, id) { db.run('DELETE FROM docs WHERE user_id = ? AND id = ?', me.id, id); return { ok: true }; },
    async 'POST /api/ai'(req, res, me) {
      const b = await body(req, 14 * MB), images = b.images ?? [];
      if (typeof b.prompt !== 'string' || !b.prompt || b.prompt.length > 120000) throw bad(400, 'Der Text ist zu lang. Kürze ihn und versuch es erneut.');
      if (!Array.isArray(images) || images.length > 5 || images.some(i => !['image/jpeg', 'image/png', 'image/webp'].includes(i?.type) || typeof i.data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(i.data))) throw bad(400, 'Das Bild konnte nicht gelesen werden. Nimm eine andere Datei.');
      return aiFor(req, res, me, 1, async (ai, signal) => ({ data: await ai({ prompt: b.prompt, images, web: b.web === true }, signal) }));
    },
    async 'POST /api/2fa/start'(req, res, me) {
      const b = await body(req, 4096); await confirm(me, b.old); const secret = newSecret();
      if (!db.run('UPDATE users SET totp = ?, totp_last = 0 WHERE id = ? AND totp_on = 0', secret, me.id).changes) throw bad(409, 'Die 2FA ist schon eingeschaltet.');
      return { secret, qr: qr(secret, me.email) };
    },
    async 'POST /api/2fa/on'(req, res, me) {
      const b = await body(req, 4096); if (me.totp_on) throw bad(409, 'Die 2FA ist schon eingeschaltet.'); if (cleanCode(b.code).length !== 6) throw bad(400, 'Der Code hat sechs Ziffern.'); secondFactor(me.id, b.code);
      const codes = db.tx(() => { db.run('UPDATE users SET totp_on = 1 WHERE id = ?', me.id); kick(me.id, me.session); return newBackup(me.id); }); note(me.email, '2FA eingeschaltet'); return { codes };
    },
    async 'POST /api/2fa/off'(req, res, me) {
      const b = await body(req, 4096); if (!me.totp_on) throw bad(409, 'Die 2FA ist nicht eingeschaltet.'); if (must({ ...me, totp_on: 0 })) throw bad(409, 'Die Verwaltung schreibt 2FA vor. Du kannst sie nicht ausschalten.');
      await confirm(me, b.old); secondFactor(me.id, b.code); db.off2fa(me.id); note(me.email, '2FA ausgeschaltet'); return { ok: true };
    },
    async 'POST /api/2fa/codes'(req, res, me) {
      const b = await body(req, 4096); if (!me.totp_on) throw bad(409, 'Die 2FA ist nicht eingeschaltet.'); await confirm(me, b.old); secondFactor(me.id, b.code);
      const codes = db.tx(() => newBackup(me.id)); note(me.email, 'Neue Ersatzcodes erstellt'); return { codes };
    },
    'GET /api/keys': (req, res, me) => ({ keys: db.all('SELECT id, name, start, created, used FROM keys WHERE user_id = ? ORDER BY created DESC', me.id) }),
    async 'POST /api/keys'(req, res, me) {
      const b = await body(req, 4096), name = nameOf(b.name); await confirm(me, b.old);
      if (db.get('SELECT count(*) n FROM keys WHERE user_id = ?', me.id).n >= 10) throw bad(409, 'Mehr als zehn Schlüssel gehen nicht. Lösche zuerst einen.');
      const key = 'bw_' + token(), id = randomUUID(); db.run('INSERT INTO keys (id, user_id, name, hash, start, created) VALUES (?, ?, ?, ?, ?, ?)', id, me.id, name, sha(key), key.slice(0, 7), now());
      note(me.email, 'API-Schlüssel erstellt'); return { id, key };
    },
    'DELETE /api/keys/:id'(req, res, me, id) { if (!db.run('DELETE FROM keys WHERE user_id = ? AND id = ?', me.id, id).changes) throw bad(404, 'Diesen Schlüssel gibt es nicht mehr.'); note(me.email, 'API-Schlüssel gelöscht'); return { ok: true }; }
  };

  /* ---------- Schnittstelle /api/v1: nur mit Schlüssel, nie mit Cookie ---------- */
  const v1 = makeApi({ db, now, bad, body, saveDoc, aiFor });
  function keyUser(req) {
    const k = (req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i)?.[1] ?? req.headers['x-api-key'] ?? '';
    const u = k.startsWith('bw_') && db.get("SELECT u.id, u.email, u.name, u.role, u.ai_limit, k.id AS key, k.used FROM keys k JOIN users u ON u.id = k.user_id WHERE k.hash = ? AND u.status = 'active'", sha(k));
    if (!u) { rate.hit('key:' + ip(req), 60, 15); throw bad(401, 'Der API-Schlüssel fehlt oder ist ungültig.'); }
    rate.hit('api:' + u.key, 120, 1); if (now() - (u.used ?? 0) > 6e4) db.run('UPDATE keys SET used = ? WHERE id = ?', now(), u.key);
    return { ...u, used: () => used(u.id) };
  }

  /* ---------- Verwaltung ---------- */
  const target = (me, id) => { if (id === me.id) throw bad(409, 'Dein eigenes Konto änderst du über „Konto“.'); const u = db.get('SELECT id, email, role, status FROM users WHERE id = ?', id); if (!u) throw bad(404, 'Dieses Konto gibt es nicht mehr.'); return u; };
  const admin = {
    'GET /api/admin/users': (req, res, me) => ({ me: me.id, limits: { user: shown(userLimit()), app: shown(appLimit()) }, require: setting('twofa', 0), users: db.all(`SELECT u.id, u.email, u.name, u.role, u.status, u.ai_limit AS "limit", u.created, u.last_login AS login, u.hash <> '' AS ready, u.totp_on AS twofa, (SELECT count(*) FROM docs d WHERE d.user_id = u.id AND d.id NOT IN ('profile', 'settings', 'batch') AND d.id NOT LIKE 'profile-%') AS apps, coalesce((SELECT calls FROM usage g WHERE g.user_id = u.id AND g.day = ?), 0) AS used FROM users u ORDER BY u.status = 'pending' DESC, u.name COLLATE NOCASE`, today()).map(u => ({ ...u, limit: shown(u.limit) })) }),
    'GET /api/admin/log': () => ({ log: db.all('SELECT at, who, what FROM log ORDER BY id DESC LIMIT 60') }),
    async 'PATCH /api/admin/limits'(req, res, me) {
      const b = await body(req, 4096), put = (key, v, name) => { db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, v); note(me.email, `${name}: ${inWords(v)}`); };
      const user = 'user' in b ? limitOf(b.user) : null, app = 'app' in b ? limitOf(b.app) : null;
      db.tx(() => { if (user !== null) put('user_limit', user, 'Tageslimit für neue Konten'); if (app !== null) put('app_limit', app, 'Tageslimit der App'); }); return { ok: true };
    },
    async 'PATCH /api/admin/twofa'(req, res, me) {
      const b = await body(req, 4096); if (![0, 1, 2].includes(b.require)) throw bad(400, 'Ungültiger Wert.'); if (b.require && !me.totp_on) throw bad(409, 'Schalte 2FA zuerst für dein eigenes Konto ein.');
      db.run("INSERT INTO settings (key, value) VALUES ('twofa', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", b.require); note(me.email, '2FA-Pflicht: ' + ['niemand', 'Admins', 'alle'][b.require]); return { ok: true };
    },
    async 'POST /api/admin/users/:id/2fa-reset'(req, res, me, id) { const u = target(me, id); db.reset2fa(id); note(me.email, `2FA zurückgesetzt: ${u.email}`); return { ok: true }; },
    async 'POST /api/admin/users'(req, res, me) { const b = await body(req, 4096), email = mail(b.email), name = nameOf(b.name); if (db.get('SELECT 1 FROM users WHERE email = ?', email)) throw bad(409, 'Für diese Adresse gibt es schon ein Konto.'); const id = addUser(email, name, '', 'user', 'active'); note(me.email, `Konto angelegt: ${email}`); return { id, link: newLink(id) }; },
    async 'PATCH /api/admin/users/:id'(req, res, me, id) {
      const b = await body(req, 4096), own = id === me.id && Object.keys(b).join() === 'limit', u = own ? me : target(me, id); // beim eigenen Konto nur das Limit
      if ('status' in b) { if (!['active', 'blocked'].includes(b.status)) throw bad(400, 'Ungültiger Wert.'); db.run('UPDATE users SET status = ? WHERE id = ?', b.status, id); if (b.status !== 'active') { kick(id); db.run('DELETE FROM links WHERE user_id = ?', id); } note(me.email, `${b.status === 'active' ? (u.status === 'pending' ? 'Freigeschaltet' : 'Entsperrt') : 'Gesperrt'}: ${u.email}`); }
      if ('role' in b) { if (!['user', 'admin'].includes(b.role)) throw bad(400, 'Ungültiger Wert.'); if (b.role !== u.role) db.run('UPDATE users SET role = ?, ai_limit = ? WHERE id = ?', b.role, b.role === 'admin' ? -1 : userLimit(), id); kick(id); note(me.email, `${b.role === 'admin' ? 'Zum Admin ernannt' : 'Adminrechte entzogen'}: ${u.email}`); }
      if ('limit' in b) { const n = limitOf(b.limit); db.run('UPDATE users SET ai_limit = ? WHERE id = ?', n, id); note(me.email, `Tageslimit ${inWords(n)}: ${u.email}`); }
      return { ok: true };
    },
    'POST /api/admin/users/:id/link'(req, res, me, id) { const u = target(me, id); if (u.status !== 'active') throw bad(409, 'Schalte das Konto zuerst frei.'); note(me.email, `Passwort-Link erstellt: ${u.email}`); return { link: newLink(id) }; },
    'DELETE /api/admin/users/:id'(req, res, me, id) { target(me, id); db.run('DELETE FROM users WHERE id = ?', id); note(me.email, 'Ein Konto mit allen Daten gelöscht'); return { ok: true }; }
  };

  /* ---------- Verteiler ---------- */
  const HEAD = {
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(secure ? { 'Strict-Transport-Security': 'max-age=31536000' } : {})
  };
  const send = (res, status, type, data) => { res.writeHead(status, { 'Content-Type': type }); res.end(data); };
  const go = (res, to) => { res.writeHead(303, { Location: to }); res.end(); };
  async function handle(req, res) {
    for (const [k, v] of Object.entries(HEAD)) res.setHeader(k, v); res.setHeader('Cache-Control', 'no-store');
    const path = req.url.split('?')[0], get = req.method === 'GET' || req.method === 'HEAD';
    if (path === '/health') return send(res, 200, 'text/plain', 'ok');
    if (!path.startsWith('/api/')) {
      if (!get) throw bad(405, 'Nicht erlaubt.');
      const f = files.get(path);
      if (f) { res.setHeader('Cache-Control', 'no-cache'); res.setHeader('ETag', f.etag); if (req.headers['if-none-match'] === f.etag) { res.writeHead(304); return res.end(); } return send(res, 200, f.type, f.body); }
      const me = who(req);
      if (path === '/') return me ? must(me) ? go(res, '/login?2fa') : send(res, 200, TYPES['.html'], html.app) : go(res, '/login');
      if (path === '/login') return send(res, 200, TYPES['.html'], html.login);
      if (path === '/admin') return me && must(me) ? go(res, '/login?2fa') : me?.role === 'admin' ? send(res, 200, TYPES['.html'], html.admin) : go(res, me ? '/' : '/login');
      return send(res, 404, 'text/plain; charset=utf-8', 'Diese Seite gibt es nicht.');
    }
    if (path.startsWith('/api/v1/')) {
      const me = keyUser(req), m = path.match(/^(\/api\/v1\/(?:profiles|applications)\/)([\w-]{1,64})$/), key = `${req.method} ${m ? m[1] + ':id' : path}`;
      if (!Object.hasOwn(v1, key)) throw bad(404, 'Das gibt es nicht.');
      const r = await v1[key](req, res, me, m?.[2]); if (!res.headersSent) send(res, res.statusCode, 'application/json', JSON.stringify(r)); return;
    }
    // Fremde Seiten dürfen nichts auslösen: Herkunft muss die eigene sein.
    if (!get && req.headers.origin !== origin) throw bad(403, `Diese Adresse passt nicht. Öffne die App über ${origin}.`);
    let id, key = `${req.method} ${path}`; const m = path.match(/^(\/api\/(?:docs|keys|admin\/users)\/)([\w-]{1,64})(\/link|\/2fa-reset)?$/); if (m) { id = m[2]; key = `${req.method} ${m[1]}:id${m[3] ?? ''}`; }
    let r; if (Object.hasOwn(open, key)) r = await open[key](req, res);
    else {
      const me = who(req); if (!me) throw bad(401, 'Bitte melde dich neu an.');
      const f = Object.hasOwn(user, key) ? user[key] : Object.hasOwn(admin, key) ? admin[key] : null; if (!f) throw bad(404, 'Das gibt es nicht.');
      if (must(me) && !['GET /api/me', 'POST /api/logout', 'POST /api/2fa/start', 'POST /api/2fa/on'].includes(key)) throw Object.assign(bad(403, 'Richte zuerst die Anmeldung in zwei Schritten ein.'), { code: '2fa' });
      if (Object.hasOwn(admin, key) && me.role !== 'admin') throw bad(403, 'Dafür brauchst du Adminrechte.');
      r = await f(req, res, me, id);
    }
    if (!res.headersSent) send(res, 200, 'application/json', JSON.stringify(r));
  }
  const server = http.createServer({ requestTimeout: 60000, headersTimeout: 15000 }, (req, res) => handle(req, res).catch(e => {
    if (!e.status) console.error(e); if (res.headersSent) return res.destroy();
    if (e.retry) res.setHeader('Retry-After', e.retry); if (!req.complete) res.setHeader('Connection', 'close');
    send(res, e.status || 500, 'application/json', JSON.stringify({ error: e.status ? e.message : 'Da ist etwas schiefgegangen. Versuch es noch einmal.', ...(e.status === 429 ? { code: 'limit' } : e.status && typeof e.code === 'string' ? { code: e.code } : {}) }));
  }));
  return { server, db, setupCode: setup, close: () => new Promise(r => { clearInterval(timer); rate.stop(); server.closeAllConnections(); server.close(() => { db.close(); r(); }); }) };
}

/* ---------- Start ---------- */
export function start({ passenger = false } = {}) {
  const e = process.env; if (passenger && !e.PUBLIC_URL) { console.error('PUBLIC_URL fehlt. Trag die https-Adresse der App in Plesk bei den Umgebungsvariablen ein.'); process.exit(1); }
  const port = +(e.PORT || 3000), publicUrl = e.PUBLIC_URL || `http://localhost:${port}`, u = new URL(publicUrl), local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !local) { console.error('PUBLIC_URL muss mit https:// beginnen. Ohne Verschlüsselung wären Passwörter mitlesbar.'); process.exit(1); }
  const num = (v, d) => v === undefined || v === '' ? d : +v;
  if (!e.ANTHROPIC_API_KEY) console.warn('ANTHROPIC_API_KEY fehlt: Anmelden und Bearbeiten gehen, automatisches Schreiben nicht.');
  let ai; const app = createApp({ dataDir: e.DATA_DIR || join(ROOT, 'data'), publicUrl, trustProxy: passenger ? e.TRUST_PROXY !== '0' : e.TRUST_PROXY === '1', defaultLimit: num(e.AI_LIMIT_USER, 40), totalLimit: num(e.AI_LIMIT_TOTAL, 500),
    ai: (...a) => { if (!e.ANTHROPIC_API_KEY) throw bad(503, 'Das automatische Schreiben ist noch nicht eingerichtet. Sag der Verwaltung Bescheid.'); return (ai ??= makeAi({ model: e.CLAUDE_MODEL || undefined }))(...a); } });
  app.server.listen(port, e.HOST || (e.PUBLIC_URL && !local ? '0.0.0.0' : '127.0.0.1'), () => console.log(`Läuft auf ${publicUrl}`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => app.close().then(() => process.exit(0)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) start();
