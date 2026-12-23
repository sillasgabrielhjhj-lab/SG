import crypto from 'node:crypto';
export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const token = (n = 32) => crypto.randomBytes(n).toString('hex');
export function hashPw(pw) { const salt = crypto.randomBytes(16).toString('hex'); return `s1$${salt}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`; }
export function checkPw(pw, stored) {
  const [, salt, h] = stored.split('$'); const a = Buffer.from(h, 'hex'); const b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export const audit = (db, userId, action, details, ip) =>
  db.prepare('INSERT INTO audit_logs(user_id,action,details,ip) VALUES(?,?,?,?)').run(userId ?? null, action, details ? JSON.stringify(details) : null, ip ?? null);
export function str(v, min, max, label) {
  if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max) throw new HttpError(400, `${label} inválido(a)`);
  return v.trim();
}
export function int(v, min, max, label) {
  if (!Number.isInteger(v) || v < min || v > max) throw new HttpError(400, `${label} inválido(a)`);
  return v;
}
const hits = new Map();
export function limit(key, max, windowMs) {
  const now = Date.now(); const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) throw new HttpError(429, 'Muitas tentativas. Aguarde um pouco.');
  arr.push(now); hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
}
