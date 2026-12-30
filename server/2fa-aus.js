// Notausgang für die Person mit Zugriff auf den Server: npm run 2fa-aus -- name@example.com
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';

const dir = process.env.DATA_DIR || join(fileURLToPath(new URL('..', import.meta.url)), 'data'), email = (process.argv[2] || '').trim().toLowerCase();
const stop = m => { console.error(m); process.exit(1); };
if (!email) stop('Aufruf: npm run 2fa-aus -- name@example.com'); if (!existsSync(join(dir, 'app.db'))) stop(`In ${dir} liegt keine Datenbank. Setz DATA_DIR auf den richtigen Ordner.`);
const db = openDb(dir), u = db.get('SELECT id FROM users WHERE email = ?', email); if (!u) stop('Dieses Konto gibt es nicht.');
db.reset2fa(u.id); db.run('INSERT INTO log (at, who, what) VALUES (?, ?, ?)', Date.now(), 'Server', `2FA zurückgesetzt: ${email}`); db.close();
console.log('2FA ist für dieses Konto aus, alle Sitzungen sind beendet. Melde dich mit dem Passwort an und richte sie neu ein.');
