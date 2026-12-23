import { hashPw } from './lib.js';
export function loadConfig(e = process.env) {
  const onVercel = !!e.VERCEL;
  const publicUrl = (e.PUBLIC_URL || (e.VERCEL_PROJECT_PRODUCTION_URL ? `https://${e.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
  return {
    port: +e.PORT || 3000, publicUrl,
    db: { databaseUrl: e.DATABASE_URL || e.POSTGRES_URL || '', localPath: e.DB_PATH || 'data/pglite' },
    secureCookie: e.COOKIE_SECURE ? e.COOKIE_SECURE === 'true' : onVercel,
    trustProxy: e.TRUST_PROXY ? e.TRUST_PROXY === 'true' : onVercel, // atrás da Vercel o IP/host vêm dos cabeçalhos da plataforma
    adminEmail: e.ADMIN_EMAIL, adminPassword: e.ADMIN_PASSWORD,
    commissionPercent: Number(e.COMMISSION_PERCENT ?? 10), minPayout: Number(e.MIN_PAYOUT_CENTS ?? 2000),
    minDeposit: 500, maxDeposit: 500000, regLimit: Number(e.REGISTER_LIMIT_PER_HOUR ?? 10),
    mp: { token: e.MP_ACCESS_TOKEN, webhookSecret: e.MP_WEBHOOK_SECRET, apiBase: e.MP_API_BASE || 'https://api.mercadopago.com' },
    pixKey: (e.PIX_KEY || '').trim(), pixKeyCheck: e.PIX_KEY_CHECK !== 'off', // chave Pix de recebimento; confere o código devolvido pelo provedor
    issuer: { url: (e.CARD_ISSUER_URL || '').replace(/\/$/, ''), key: e.CARD_ISSUER_KEY },
  };
}
export async function bootstrapAdmin(db, cfg) {
  if (!cfg.adminEmail || !cfg.adminPassword || (await db.get("SELECT 1 AS x FROM users WHERE role='admin'"))) return;
  const r = await db.get("INSERT INTO users(name,email,password_hash,role,kyc_status) VALUES('Administrador',?,?,'admin','approved') ON CONFLICT(email) DO NOTHING RETURNING id", [cfg.adminEmail.toLowerCase(), await hashPw(cfg.adminPassword)]);
  if (r) await db.run("INSERT INTO audit_logs(user_id,action) VALUES(?,'admin.bootstrap')", [r.id]);
}
