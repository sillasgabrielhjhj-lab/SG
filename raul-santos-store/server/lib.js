import crypto from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(crypto.scrypt);
export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const token = (n = 32) => crypto.randomBytes(n).toString('hex');
export async function hashPw(pw) { const salt = crypto.randomBytes(16).toString('hex'); return `s1$${salt}$${(await scrypt(pw, salt, 64)).toString('hex')}`; }
export async function checkPw(pw, stored) {
  const [, salt, h] = stored.split('$'); const a = Buffer.from(h, 'hex'); const b = await scrypt(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export const audit = (d, userId, action, details, ip) =>
  d.run('INSERT INTO audit_logs(user_id,action,details,ip) VALUES(?,?,?,?)', [userId ?? null, action, details ? JSON.stringify(details) : null, ip ?? null]);
export function str(v, min, max, label) {
  if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max) throw new HttpError(400, `${label} inválido(a)`);
  return v.trim();
}
export function int(v, min, max, label) {
  if (!Number.isInteger(v) || v < min || v > max) throw new HttpError(400, `${label} inválido(a)`);
  return v;
}
// Limite de tentativas persistido no banco (funciona entre instâncias serverless).
export async function limit(db, key, max, windowMs) {
  const { n } = await db.get("SELECT COUNT(*)::int AS n FROM rate_limits WHERE key=? AND at > now() - make_interval(secs => ?::float8)", [key, windowMs / 1000]);
  if (n >= max) throw new HttpError(429, 'Muitas tentativas. Aguarde um pouco.');
  await db.run('INSERT INTO rate_limits(key) VALUES(?)', [key]);
  if (Math.random() < 0.02) await db.run("DELETE FROM rate_limits WHERE at < now() - interval '1 day'");
}
