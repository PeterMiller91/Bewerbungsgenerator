// Datenbank: eine SQLite-Datei. Alle Abfragen mit Platzhaltern.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

export function openDb(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'app.db'), db = new DatabaseSync(file); chmodSync(file, 0o600);
  db.exec(`
    PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, hash TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL CHECK (role IN ('user','admin')), status TEXT NOT NULL CHECK (status IN ('pending','active','blocked')),
      ai_limit INTEGER NOT NULL, created INTEGER NOT NULL, last_login INTEGER) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INTEGER NOT NULL, seen INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS links (
      hash TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS logins (
      hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS backup (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, PRIMARY KEY (user_id, hash)) STRICT;
    CREATE TABLE IF NOT EXISTS docs (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL, json TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user_id, id)) STRICT;
    CREATE TABLE IF NOT EXISTS keys (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, start TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER) STRICT;
    CREATE INDEX IF NOT EXISTS keys_user ON keys(user_id);
    CREATE TABLE IF NOT EXISTS tries (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS usage (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, calls INTEGER NOT NULL, PRIMARY KEY (user_id, day)) STRICT;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL) STRICT;
  `);
  const cache = new Map(), q = sql => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql);
  const tx = f => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  // Einmalige Umstellung: Admins haben kein Tageslimit mehr (-1). In einer Transaktion, weil unter Plesk mehrere Prozesse starten.
  tx(() => { if (db.prepare('PRAGMA user_version').get().user_version < 1) { db.exec("UPDATE users SET ai_limit = -1 WHERE role = 'admin'"); db.exec('PRAGMA user_version = 1'); }
    // Zweiter Faktor: Geheimnis, ob er bestätigt ist, und der zuletzt benutzte Zeitschritt (jeder Code gilt nur einmal).
    if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'totp')) db.exec("ALTER TABLE users ADD COLUMN totp TEXT NOT NULL DEFAULT ''; ALTER TABLE users ADD COLUMN totp_on INTEGER NOT NULL DEFAULT 0; ALTER TABLE users ADD COLUMN totp_last INTEGER NOT NULL DEFAULT 0"); });
  const off = id => { db.prepare("UPDATE users SET totp = '', totp_on = 0, totp_last = 0 WHERE id = ?").run(id); db.prepare('DELETE FROM backup WHERE user_id = ?').run(id); };
  const reset2fa = id => tx(() => { off(id); for (const t of ['sessions', 'logins', 'links']) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(id); });
  return {
    off2fa: id => tx(() => off(id)), reset2fa,
    get: (sql, ...a) => q(sql).get(...a), all: (sql, ...a) => q(sql).all(...a), run: (sql, ...a) => q(sql).run(...a),
    tx,
    close: () => db.close()
  };
}
