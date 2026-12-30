// Zweiter Faktor: Einmalcodes nach RFC 6238 (TOTP), wie sie jede Authenticator-App erzeugt, und Ersatzcodes.
import { createHmac, randomBytes } from 'node:crypto';
import qrcode from 'qrcode-generator';

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', STEP = 30000;
export const base32 = buf => { let bits = 0, v = 0, out = ''; for (const b of buf) { v = v << 8 | b; bits += 8; while (bits >= 5) { out += A[v >>> bits - 5 & 31]; bits -= 5; } v &= (1 << bits) - 1; } return bits ? out + A[v << 5 - bits & 31] : out; };
function unbase32(s) { let bits = 0, v = 0; const out = []; for (const c of s) { v = v << 5 | A.indexOf(c); bits += 5; if (bits >= 8) { out.push(v >>> bits - 8 & 255); bits -= 8; } v &= (1 << bits) - 1; } return Buffer.from(out); }

export const newSecret = () => base32(randomBytes(20));
export function codeAt(secret, step) {
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(step)); const h = createHmac('sha1', unbase32(secret)).update(n).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// Liefert den Zeitschritt des passenden Codes oder null. Eine halbe Minute Abweichung der Uhr ist erlaubt.
export function matchStep(secret, code, time) { const s = Math.floor(time / STEP); return [s, s - 1, s + 1].find(x => codeAt(secret, x) === code) ?? null; }

export const backupCodes = () => Array.from({ length: 10 }, () => base32(randomBytes(8)).slice(0, 12).match(/.{4}/g).join('-'));
export const cleanCode = v => typeof v === 'string' ? v.slice(0, 40).replace(/[^a-z0-9]/gi, '').toUpperCase() : '';

export function qr(secret, email) {
  const q = qrcode(0, 'M'); q.addData(`otpauth://totp/${encodeURIComponent('Bewerbungsapp:' + email)}?secret=${secret}&issuer=Bewerbungsapp`); q.make();
  return 'data:image/svg+xml;base64,' + Buffer.from(q.createSvgTag({ cellSize: 4, margin: 16, scalable: true })).toString('base64');
}
