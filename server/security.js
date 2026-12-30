import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt), N = 2 ** 16, OPT = { N, r: 8, p: 2, maxmem: 160 * 1024 * 1024 };
export const token = () => randomBytes(32).toString('base64url');
export const sha = s => createHash('sha256').update(s).digest('hex');

// Je Prüfung rund 64 MB: höchstens zwei gleichzeitig, höchstens 30 in der Warteschlange.
let busy = 0; const queue = [];
async function limited(f) {
  if (busy >= 2) { if (queue.length >= 30) throw Object.assign(Error('Gerade sind zu viele Anmeldungen unterwegs. Versuch es gleich noch einmal.'), { status: 503 }); await new Promise(r => queue.push(r)); } else busy++;
  try { return await f(); } finally { const n = queue.shift(); n ? n() : busy--; }
}
export const hashPassword = pw => limited(async () => { const salt = randomBytes(16); return `scrypt$${salt.toString('base64url')}$${(await derive(pw.normalize('NFKC'), salt, 32, OPT)).toString('base64url')}`; });
const DUMMY = `scrypt$${randomBytes(16).toString('base64url')}$${randomBytes(32).toString('base64url')}`;
// Rechnet auch ohne Konto, damit die Antwortzeit nichts über vorhandene Adressen verrät.
export const checkPassword = (pw, stored) => limited(async () => {
  const [, salt, want] = (stored || DUMMY).split('$'), a = await derive(pw.normalize('NFKC'), Buffer.from(salt, 'base64url'), 32, OPT);
  return timingSafeEqual(a, Buffer.from(want, 'base64url')) && !!stored;
});

const COMMON = ['passwort', 'password', '123456', 'qwertz', 'qwerty', 'hallo', 'bewerbung', 'iloveyou', 'abc123', 'admin'];
export function passwordProblem(pw, email = '') {
  if (typeof pw !== 'string' || pw.length < 12) return 'Das Passwort braucht mindestens 12 Zeichen.';
  if (pw.length > 200) return 'Das Passwort darf höchstens 200 Zeichen haben.';
  let rest = pw.toLowerCase(); for (const w of [...COMMON, email.split('@')[0].toLowerCase()]) if (w.length > 2) rest = rest.replaceAll(w, '');
  if (new Set(pw).size < 6 || rest.replace(/[\d\W_]/g, '').length < 3 && rest.length < 8) return 'Das Passwort ist zu leicht zu erraten. Nimm zum Beispiel vier zufällige Wörter.';
}

// Zählt Versuche je Schlüssel in einem Zeitfenster. In der Datenbank, damit es über mehrere Prozesse und Neustarts gilt.
export function limiter(db) {
  const t = setInterval(() => db.run('DELETE FROM tries WHERE until < ?', Date.now()), 60000); t.unref();
  return {
    hit(key, max, minutes) {
      const n = Date.now(), r = db.get('INSERT INTO tries (key, n, until) VALUES (?1, 1, ?2) ON CONFLICT (key) DO UPDATE SET n = iif(until < ?3, 1, n + 1), until = iif(until < ?3, ?2, until) RETURNING n, until', sha(key), n + minutes * 60000, n);
      if (r.n > max) throw Object.assign(Error('Zu viele Versuche. Warte ein paar Minuten.'), { status: 429, retry: Math.ceil((r.until - n) / 1000) });
    },
    clear: key => db.run('DELETE FROM tries WHERE key = ?', sha(key)), stop: () => clearInterval(t)
  };
}
