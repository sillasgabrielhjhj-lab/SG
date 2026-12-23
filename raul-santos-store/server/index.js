import http from 'node:http';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { hashPw, audit } from './lib.js';
export function loadConfig(e = process.env) {
  return { port: +e.PORT || 3000, dbPath: e.DB_PATH || 'data/store.db', publicUrl: (e.PUBLIC_URL || '').replace(/\/$/, ''), secureCookie: e.COOKIE_SECURE === 'true',
    adminEmail: e.ADMIN_EMAIL, adminPassword: e.ADMIN_PASSWORD, commissionPercent: Number(e.COMMISSION_PERCENT ?? 10), minPayout: Number(e.MIN_PAYOUT_CENTS ?? 2000),
    minDeposit: 500, maxDeposit: 500000, regLimit: Number(e.REGISTER_LIMIT_PER_HOUR ?? 10),
    mp: { token: e.MP_ACCESS_TOKEN, webhookSecret: e.MP_WEBHOOK_SECRET, apiBase: e.MP_API_BASE || 'https://api.mercadopago.com' },
    issuer: { url: (e.CARD_ISSUER_URL || '').replace(/\/$/, ''), key: e.CARD_ISSUER_KEY } };
}
export function bootstrapAdmin(db, cfg) {
  if (db.prepare("SELECT 1 FROM users WHERE role='admin'").get() || !cfg.adminEmail || !cfg.adminPassword) return;
  const id = db.prepare("INSERT INTO users(name,email,password_hash,role,kyc_status) VALUES('Administrador',?,?,'admin','approved')").run(cfg.adminEmail.toLowerCase(), hashPw(cfg.adminPassword)).lastInsertRowid;
  audit(db, Number(id), 'admin.bootstrap');
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const config = loadConfig(), db = openDb(config.dbPath);
  bootstrapAdmin(db, config);
  if (!db.prepare("SELECT 1 FROM users WHERE role='admin'").get()) console.warn('Sem administrador: defina ADMIN_EMAIL e ADMIN_PASSWORD.');
  http.createServer(createApp({ db, config })).listen(config.port, () => console.log(`RAUL SANTOS STORE em http://localhost:${config.port}`));
}
