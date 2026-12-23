import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tx } from './db.js';
import { HttpError, sha, token, hashPw, checkPw, audit, str, int, limit } from './lib.js';
import { paymentProvider, cardIssuer } from './providers.js';

const PUB = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function createApp({ db, config }) {
  const pay = paymentProvider(config), issuer = cardIssuer(config);
  const routes = [];
  const R = (m, p, auth, h) => routes.push({ m, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), auth, h });
  const get = (k, d) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? d;
  const rate = () => Number(get('commission_percent', config.commissionPercent));

  // ---------- núcleo financeiro ----------
  function ledger(userId, delta, type, refType, refId) {
    if (delta < 0) {
      if (db.prepare('UPDATE users SET balance_cents=balance_cents+? WHERE id=? AND balance_cents>=-?').run(delta, userId, delta).changes !== 1)
        throw new HttpError(402, 'Saldo insuficiente');
    } else db.prepare('UPDATE users SET balance_cents=balance_cents+? WHERE id=?').run(delta, userId);
    const bal = db.prepare('SELECT balance_cents b FROM users WHERE id=?').get(userId).b;
    db.prepare('INSERT INTO ledger(user_id,type,amount_cents,balance_after,ref_type,ref_id) VALUES(?,?,?,?,?,?)').run(userId, type, delta, bal, refType, refId);
  }
  function accrue(order) {
    const ref = db.prepare('SELECT affiliate_id a FROM referrals WHERE referred_user_id=?').get(order.user_id);
    if (!ref) return;
    const r = rate(), amt = Math.floor(order.total_cents * r / 100);
    if (amt > 0) db.prepare('INSERT OR IGNORE INTO commissions(affiliate_id,order_id,referred_user_id,amount_cents,rate_percent) VALUES(?,?,?,?,?)').run(ref.a, order.id, order.user_id, amt, r);
  }
  function confirmDeposit(depId, pr) {
    return tx(db, () => {
      const d = db.prepare('SELECT * FROM deposits WHERE id=?').get(depId);
      if (!d || d.status !== 'pending') return d; // já processado: proteção contra duplicidade
      if (pr.status === 'approved') {
        if (pr.amountCents !== d.amount_cents) { db.prepare("UPDATE deposits SET status='review' WHERE id=?").run(d.id); audit(db, d.user_id, 'deposit.amount_mismatch', { id: d.id }); return d; }
        db.prepare("UPDATE deposits SET status='confirmed',confirmed_at=datetime('now') WHERE id=? AND status='pending'").run(d.id);
        ledger(d.user_id, d.amount_cents, 'deposit', 'deposit', d.id);
        audit(db, d.user_id, 'deposit.confirmed', { id: d.id, amount: d.amount_cents });
      } else if (['cancelled', 'rejected', 'expired'].includes(pr.status)) db.prepare("UPDATE deposits SET status='failed' WHERE id=?").run(d.id);
      return db.prepare('SELECT * FROM deposits WHERE id=?').get(depId);
    });
  }
  async function reconcile(d) {
    if (d.status !== 'pending' || !d.provider_ref || !pay.enabled) return d;
    try { return confirmDeposit(d.id, await pay.getPayment(d.provider_ref)); } catch { return d; }
  }
  const setOrder = (o, status) => tx(db, () => {
    const cur = db.prepare('SELECT * FROM orders WHERE id=?').get(o);
    const ok = { pending: ['processing', 'completed', 'cancelled'], processing: ['completed', 'cancelled'] }[cur.status] || [];
    if (!ok.includes(status)) throw new HttpError(409, 'Transição de status inválida');
    db.prepare("UPDATE orders SET status=?,updated_at=datetime('now') WHERE id=?").run(status, o);
    if (status === 'cancelled') {
      ledger(cur.user_id, cur.total_cents, 'refund', 'order', o);
      db.prepare('UPDATE products SET stock=stock+? WHERE id=? AND stock IS NOT NULL').run(cur.qty, cur.product_id);
    }
    if (status === 'completed') accrue(cur);
    return { ...cur, status };
  });

  // ---------- auth ----------
  const cookie = (v, age) => `rs_session=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${config.secureCookie ? '; Secure' : ''}`;
  function startSession(c, userId) {
    const t = token();
    db.prepare('INSERT INTO sessions(user_id,token_hash,expires_at) VALUES(?,?,?)').run(userId, sha(t), Date.now() + 7 * 864e5);
    c.headers['Set-Cookie'] = cookie(t, 7 * 86400);
  }
  const pub = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, kyc_status: u.kyc_status, balance_cents: u.balance_cents, created_at: u.created_at });

  R('POST', '/api/auth/register', false, (c) => {
    limit('reg' + c.ip, config.regLimit, 36e5);
    const name = str(c.body.name, 2, 80, 'Nome'), email = str(c.body.email, 5, 120, 'E-mail').toLowerCase();
    if (!EMAIL.test(email)) throw new HttpError(400, 'E-mail inválido');
    const pw = str(c.body.password, 10, 200, 'Senha (mín. 10 caracteres)');
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw new HttpError(409, 'E-mail já cadastrado');
    const id = tx(db, () => {
      const id = Number(db.prepare('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)').run(name, email, hashPw(pw)).lastInsertRowid);
      const aff = typeof c.body.ref === 'string' && db.prepare('SELECT user_id FROM affiliates WHERE code=?').get(c.body.ref.trim().toUpperCase());
      if (aff && aff.user_id !== id) db.prepare('INSERT INTO referrals(affiliate_id,referred_user_id) VALUES(?,?)').run(aff.user_id, id);
      audit(db, id, 'user.register', { referred: !!aff }, c.ip); return id;
    });
    startSession(c, id); return pub(db.prepare('SELECT * FROM users WHERE id=?').get(id));
  });
  R('POST', '/api/auth/login', false, (c) => {
    const email = String(c.body.email || '').toLowerCase();
    limit(`login${c.ip}${email}`, 8, 15 * 6e4);
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if (!u || !checkPw(String(c.body.password || ''), u.password_hash)) { audit(db, u?.id, 'login.failed', null, c.ip); throw new HttpError(401, 'E-mail ou senha incorretos'); }
    startSession(c, u.id); audit(db, u.id, 'login.ok', null, c.ip); return pub(u);
  });
  R('POST', '/api/auth/logout', true, (c) => { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(c.sess)); c.headers['Set-Cookie'] = cookie('', 0); return { ok: true }; });
  R('GET', '/api/me', true, (c) => ({ ...pub(c.user), payments_enabled: pay.enabled, cards_enabled: issuer.enabled }));
  R('PATCH', '/api/me', true, (c) => { db.prepare('UPDATE users SET name=? WHERE id=?').run(str(c.body.name, 2, 80, 'Nome'), c.user.id); return { ok: true }; });
  R('POST', '/api/me/password', true, (c) => {
    limit('pw' + c.user.id, 5, 36e5);
    if (!checkPw(String(c.body.current || ''), c.user.password_hash)) throw new HttpError(401, 'Senha atual incorreta');
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPw(str(c.body.password, 10, 200, 'Nova senha (mín. 10)')), c.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(c.user.id, sha(c.sess));
    audit(db, c.user.id, 'password.changed', null, c.ip); return { ok: true };
  });
  R('POST', '/api/me/kyc', true, (c) => {
    if (!['none', 'rejected'].includes(c.user.kyc_status)) throw new HttpError(409, 'Verificação já solicitada');
    db.prepare("UPDATE users SET kyc_status='pending' WHERE id=?").run(c.user.id); audit(db, c.user.id, 'kyc.requested', null, c.ip); return { ok: true };
  });

  // ---------- painel / catálogo / pedidos ----------
  R('GET', '/api/dashboard', true, (c) => {
    const u = c.user.id, one = (s) => db.prepare(s).get(u);
    return {
      balance_cents: c.user.balance_cents, status: c.user.status, kyc_status: c.user.kyc_status,
      units_bought: one("SELECT COALESCE(SUM(qty),0) n FROM orders WHERE user_id=? AND kind='unit' AND status<>'cancelled'").n,
      mix_orders: one("SELECT COUNT(*) n FROM orders WHERE user_id=? AND kind='mix'").n,
      recent_purchases: db.prepare("SELECT id,product_name,qty,total_cents,status,created_at FROM orders WHERE user_id=? AND kind='unit' ORDER BY id DESC LIMIT 8").all(u),
      recent_mix: db.prepare("SELECT id,product_name,qty,total_cents,status,created_at FROM orders WHERE user_id=? AND kind='mix' ORDER BY id DESC LIMIT 8").all(u),
    };
  });
  R('GET', '/api/products', true, (c) => {
    const kind = c.url.searchParams.get('kind');
    if (!['unit', 'mix'].includes(kind)) throw new HttpError(400, 'kind inválido');
    return db.prepare('SELECT id,kind,name,description,details,price_cents,stock FROM products WHERE active=1 AND kind=? ORDER BY id DESC').all(kind)
      .map((p) => ({ ...p, available: p.stock === null || p.stock > 0 }));
  });
  R('POST', '/api/orders', true, (c) => {
    if (c.user.status !== 'active') throw new HttpError(403, 'Conta bloqueada');
    const pid = int(c.body.product_id, 1, 1e9, 'Produto'), qty = int(c.body.qty ?? 1, 1, 100, 'Quantidade');
    return tx(db, () => {
      const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(pid);
      if (!p) throw new HttpError(404, 'Produto indisponível');
      if (p.stock !== null && db.prepare('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?').run(qty, pid, qty).changes !== 1) throw new HttpError(409, 'Estoque insuficiente');
      const total = p.price_cents * qty, status = p.kind === 'unit' ? 'completed' : 'pending';
      const id = Number(db.prepare('INSERT INTO orders(user_id,product_id,kind,product_name,qty,unit_price_cents,total_cents,status) VALUES(?,?,?,?,?,?,?,?)').run(c.user.id, pid, p.kind, p.name, qty, p.price_cents, total, status).lastInsertRowid);
      ledger(c.user.id, -total, 'purchase', 'order', id);
      const o = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
      if (status === 'completed') accrue(o);
      audit(db, c.user.id, 'order.created', { id, total }, c.ip); return o;
    });
  });
  R('GET', '/api/orders', true, (c) => {
    const k = c.url.searchParams.get('kind') === 'mix' ? 'mix' : 'unit';
    return db.prepare('SELECT id,product_name,qty,total_cents,status,created_at FROM orders WHERE user_id=? AND kind=? ORDER BY id DESC LIMIT 200').all(c.user.id, k);
  });
  R('POST', '/api/orders/:id/cancel', true, (c) => {
    const o = db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(c.params.id, c.user.id);
    if (!o || o.kind !== 'mix') throw new HttpError(404, 'Pedido não encontrado');
    if (o.status !== 'pending') throw new HttpError(409, 'Só pedidos pendentes podem ser cancelados');
    audit(db, c.user.id, 'order.cancelled', { id: o.id }, c.ip); return setOrder(o.id, 'cancelled');
  });
  R('GET', '/api/ledger', true, (c) => db.prepare('SELECT type,amount_cents,balance_after,created_at FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 100').all(c.user.id));

  // ---------- recarga ----------
  R('POST', '/api/deposits', true, async (c) => {
    if (c.user.status !== 'active') throw new HttpError(403, 'Conta bloqueada');
    if (!pay.enabled) throw new HttpError(503, 'Provedor de pagamentos não configurado');
    limit('dep' + c.user.id, 10, 36e5);
    const amount = int(c.body.amount_cents, config.minDeposit, config.maxDeposit, 'Valor'), key = str(c.headers_in['idempotency-key'] || '', 8, 80, 'Idempotency-Key');
    const ex = db.prepare('SELECT * FROM deposits WHERE user_id=? AND client_key=?').get(c.user.id, key);
    if (ex) return ex; // mesmo clique/requisição repetida: devolve o mesmo depósito
    const id = Number(db.prepare("INSERT INTO deposits(user_id,amount_cents,provider,client_key) VALUES(?,?,'mercadopago',?)").run(c.user.id, amount, key).lastInsertRowid);
    try {
      const r = await pay.createPix({ amountCents: amount, description: 'Recarga RAUL SANTOS STORE', email: c.user.email, reference: id, idempotencyKey: `dep-${id}` });
      db.prepare('UPDATE deposits SET provider_ref=?,qr_code=?,qr_code_base64=?,expires_at=? WHERE id=?').run(r.ref, r.qr ?? null, r.qrBase64 ?? null, r.expiresAt ?? null, id);
    } catch (e) { db.prepare("UPDATE deposits SET status='failed' WHERE id=?").run(id); throw e; }
    audit(db, c.user.id, 'deposit.created', { id, amount }, c.ip);
    return db.prepare('SELECT * FROM deposits WHERE id=?').get(id);
  });
  R('GET', '/api/deposits', true, (c) => db.prepare('SELECT id,amount_cents,status,created_at,confirmed_at FROM deposits WHERE user_id=? ORDER BY id DESC LIMIT 100').all(c.user.id));
  R('GET', '/api/deposits/:id', true, async (c) => {
    const d = db.prepare('SELECT * FROM deposits WHERE id=? AND user_id=?').get(c.params.id, c.user.id);
    if (!d) throw new HttpError(404, 'Depósito não encontrado');
    return reconcile(d);
  });
  R('POST', '/api/webhooks/mercadopago', false, async (c) => {
    if (!pay.enabled) throw new HttpError(503, 'Não configurado');
    const dataId = String(c.url.searchParams.get('data.id') || c.body?.data?.id || '');
    if (!pay.verifyWebhook(dataId, c.headers_in)) { audit(db, null, 'webhook.bad_signature', null, c.ip); throw new HttpError(401, 'Assinatura inválida'); }
    const pr = await pay.getPayment(dataId); // confirmação direta no provedor: nunca confiamos no corpo do webhook
    const d = db.prepare('SELECT id FROM deposits WHERE provider_ref=?').get(pr.ref);
    if (d) confirmDeposit(d.id, pr);
    return { ok: true };
  });

  // ---------- afiliados ----------
  R('GET', '/api/affiliate', true, (c) => {
    const a = db.prepare('SELECT * FROM affiliates WHERE user_id=?').get(c.user.id);
    if (!a) return { enrolled: false, commission_percent: rate() };
    const q = (s) => db.prepare(s).all(c.user.id);
    return { enrolled: true, code: a.code, pix_key: a.pix_key, commission_percent: rate(), min_payout_cents: Number(get('min_payout_cents', config.minPayout)),
      referrals: q('SELECT u.name,r.created_at FROM referrals r JOIN users u ON u.id=r.referred_user_id WHERE r.affiliate_id=? ORDER BY r.id DESC LIMIT 100'),
      commissions: q('SELECT id,order_id,amount_cents,rate_percent,status,created_at FROM commissions WHERE affiliate_id=? ORDER BY id DESC LIMIT 100'),
      payouts: q('SELECT id,amount_cents,pix_key,status,created_at,processed_at FROM payouts WHERE affiliate_id=? ORDER BY id DESC LIMIT 100'),
      available_cents: db.prepare("SELECT COALESCE(SUM(amount_cents),0) s FROM commissions WHERE affiliate_id=? AND status='available'").get(c.user.id).s };
  });
  R('POST', '/api/affiliate', true, (c) => {
    if (db.prepare('SELECT 1 FROM affiliates WHERE user_id=?').get(c.user.id)) throw new HttpError(409, 'Você já é afiliado');
    const pix = str(c.body.pix_key, 3, 120, 'Chave Pix');
    const code = token(4).toUpperCase();
    db.prepare('INSERT INTO affiliates(user_id,code,pix_key) VALUES(?,?,?)').run(c.user.id, code, pix);
    audit(db, c.user.id, 'affiliate.enrolled', null, c.ip); return { code };
  });
  R('POST', '/api/affiliate/payouts', true, (c) => tx(db, () => {
    const a = db.prepare('SELECT * FROM affiliates WHERE user_id=?').get(c.user.id);
    if (!a) throw new HttpError(403, 'Não é afiliado');
    const sum = db.prepare("SELECT COALESCE(SUM(amount_cents),0) s FROM commissions WHERE affiliate_id=? AND status='available'").get(c.user.id).s;
    if (sum < Number(get('min_payout_cents', config.minPayout))) throw new HttpError(409, 'Valor abaixo do mínimo para saque');
    const id = Number(db.prepare('INSERT INTO payouts(affiliate_id,amount_cents,pix_key) VALUES(?,?,?)').run(c.user.id, sum, a.pix_key).lastInsertRowid);
    db.prepare("UPDATE commissions SET status='requested',payout_id=? WHERE affiliate_id=? AND status='available'").run(id, c.user.id);
    audit(db, c.user.id, 'payout.requested', { id, sum }, c.ip); return { id, amount_cents: sum };
  }));

  // ---------- cartões (emissor autorizado) ----------
  R('GET', '/api/cards', true, (c) => ({ enabled: issuer.enabled, cards: db.prepare('SELECT id,brand,last4,exp_month,exp_year,status,created_at FROM cards WHERE user_id=? ORDER BY id DESC').all(c.user.id) }));
  R('POST', '/api/cards', true, async (c) => {
    if (!issuer.enabled) throw new HttpError(503, 'Emissor de cartões não configurado');
    const u = c.user;
    if (u.status !== 'active') throw new HttpError(403, 'Conta bloqueada');
    if (u.kyc_status !== 'approved') throw new HttpError(403, 'Verificação de identidade (KYC) pendente');
    limit('card' + u.id, 3, 864e5);
    if (db.prepare("SELECT COUNT(*) n FROM cards WHERE user_id=? AND status<>'cancelled'").get(u.id).n >= 3) throw new HttpError(409, 'Limite de cartões atingido');
    const r = await issuer.create({ userId: u.id, holderName: u.name, idempotencyKey: str(c.headers_in['idempotency-key'] || '', 8, 80, 'Idempotency-Key') });
    db.prepare('INSERT OR IGNORE INTO cards(user_id,issuer_ref,brand,last4,exp_month,exp_year) VALUES(?,?,?,?,?,?)').run(u.id, r.ref, r.brand, r.last4, r.expMonth, r.expYear);
    audit(db, u.id, 'card.issued', { last4: r.last4 }, c.ip); return { ok: true };
  });

  // ---------- admin ----------
  const A = (m, p, h) => R(m, p, 'admin', h);
  const list = (sql) => (c) => db.prepare(sql).all();
  A('GET', '/api/admin/summary', () => ({
    users: db.prepare('SELECT COUNT(*) n FROM users').get().n, balances: db.prepare('SELECT COALESCE(SUM(balance_cents),0) s FROM users').get().s,
    deposits: db.prepare("SELECT COALESCE(SUM(amount_cents),0) s FROM deposits WHERE status='confirmed'").get().s,
    sales: db.prepare("SELECT COALESCE(SUM(total_cents),0) s FROM orders WHERE status<>'cancelled'").get().s,
    open_mix: db.prepare("SELECT COUNT(*) n FROM orders WHERE kind='mix' AND status IN('pending','processing')").get().n,
    open_payouts: db.prepare("SELECT COUNT(*) n FROM payouts WHERE status='requested'").get().n,
    kyc_pending: db.prepare("SELECT COUNT(*) n FROM users WHERE kyc_status='pending'").get().n,
  }));
  A('GET', '/api/admin/users', list('SELECT id,name,email,role,status,kyc_status,balance_cents,created_at FROM users ORDER BY id DESC LIMIT 500'));
  A('PATCH', '/api/admin/users/:id', (c) => {
    const id = Number(c.params.id), b = c.body;
    if (b.status !== undefined) { if (!['active', 'blocked'].includes(b.status)) throw new HttpError(400, 'status inválido'); if (id === c.user.id) throw new HttpError(400, 'Não bloqueie a si mesmo'); db.prepare('UPDATE users SET status=? WHERE id=?').run(b.status, id); if (b.status === 'blocked') db.prepare('DELETE FROM sessions WHERE user_id=?').run(id); }
    if (b.kyc_status !== undefined) { if (!['none', 'pending', 'approved', 'rejected'].includes(b.kyc_status)) throw new HttpError(400, 'kyc inválido'); db.prepare('UPDATE users SET kyc_status=? WHERE id=?').run(b.kyc_status, id); }
    audit(db, c.user.id, 'admin.user_update', { id, ...b }, c.ip); return { ok: true };
  });
  const prod = (b) => [b.kind, str(b.name, 2, 120, 'Nome'), String(b.description ?? '').slice(0, 500), String(b.details ?? '').slice(0, 4000), int(b.price_cents, 1, 1e9, 'Preço'),
    b.stock === null || b.stock === undefined || b.stock === '' ? null : int(b.stock, 0, 1e9, 'Estoque'), b.active === false ? 0 : 1];
  A('GET', '/api/admin/products', list('SELECT * FROM products ORDER BY id DESC'));
  A('POST', '/api/admin/products', (c) => {
    if (!['unit', 'mix'].includes(c.body.kind)) throw new HttpError(400, 'kind inválido');
    const id = Number(db.prepare('INSERT INTO products(kind,name,description,details,price_cents,stock,active) VALUES(?,?,?,?,?,?,?)').run(...prod(c.body)).lastInsertRowid);
    audit(db, c.user.id, 'admin.product_create', { id }, c.ip); return { id };
  });
  A('PUT', '/api/admin/products/:id', (c) => {
    if (!['unit', 'mix'].includes(c.body.kind)) throw new HttpError(400, 'kind inválido');
    db.prepare('UPDATE products SET kind=?,name=?,description=?,details=?,price_cents=?,stock=?,active=? WHERE id=?').run(...prod(c.body), c.params.id);
    audit(db, c.user.id, 'admin.product_update', { id: c.params.id }, c.ip); return { ok: true };
  });
  A('GET', '/api/admin/orders', list('SELECT o.*,u.email FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT 300'));
  A('PATCH', '/api/admin/orders/:id', (c) => { const r = setOrder(Number(c.params.id), String(c.body.status)); audit(db, c.user.id, 'admin.order_status', { id: c.params.id, status: c.body.status }, c.ip); return r; });
  A('GET', '/api/admin/deposits', list('SELECT d.id,d.user_id,d.amount_cents,d.status,d.provider_ref,d.created_at,d.confirmed_at,u.email FROM deposits d JOIN users u ON u.id=d.user_id ORDER BY d.id DESC LIMIT 300'));
  A('GET', '/api/admin/payouts', list('SELECT p.*,u.email FROM payouts p JOIN users u ON u.id=p.affiliate_id ORDER BY p.id DESC LIMIT 300'));
  A('PATCH', '/api/admin/payouts/:id', (c) => tx(db, () => {
    const p = db.prepare('SELECT * FROM payouts WHERE id=?').get(c.params.id);
    if (!p || p.status !== 'requested') throw new HttpError(409, 'Saque não pendente');
    if (c.body.status === 'paid') db.prepare("UPDATE commissions SET status='paid' WHERE payout_id=?").run(p.id);
    else if (c.body.status === 'rejected') db.prepare("UPDATE commissions SET status='available',payout_id=NULL WHERE payout_id=?").run(p.id);
    else throw new HttpError(400, 'status inválido');
    db.prepare("UPDATE payouts SET status=?,processed_at=datetime('now') WHERE id=?").run(c.body.status, p.id);
    audit(db, c.user.id, 'admin.payout', { id: p.id, status: c.body.status }, c.ip); return { ok: true };
  }));
  A('GET', '/api/admin/cards', list('SELECT c.id,c.brand,c.last4,c.status,c.created_at,u.email FROM cards c JOIN users u ON u.id=c.user_id ORDER BY c.id DESC LIMIT 300'));
  A('PATCH', '/api/admin/cards/:id', async (c) => {
    const k = db.prepare('SELECT * FROM cards WHERE id=?').get(c.params.id);
    if (!k || !['active', 'frozen', 'cancelled'].includes(c.body.status)) throw new HttpError(400, 'Requisição inválida');
    await issuer.setStatus(k.issuer_ref, c.body.status); // bloqueio é feito no emissor primeiro
    db.prepare('UPDATE cards SET status=? WHERE id=?').run(c.body.status, k.id); audit(db, c.user.id, 'admin.card_status', { id: k.id, status: c.body.status }, c.ip); return { ok: true };
  });
  A('GET', '/api/admin/logs', list('SELECT a.id,a.action,a.details,a.ip,a.created_at,u.email FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 300'));
  A('GET', '/api/admin/settings', () => ({ commission_percent: rate(), min_payout_cents: Number(get('min_payout_cents', config.minPayout)) }));
  A('PUT', '/api/admin/settings', (c) => {
    const pc = Number(c.body.commission_percent), mp = Number(c.body.min_payout_cents);
    if (!(pc >= 0 && pc <= 50) || !Number.isInteger(mp) || mp < 0) throw new HttpError(400, 'Valores inválidos');
    const s = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    s.run('commission_percent', String(pc)); s.run('min_payout_cents', String(mp)); audit(db, c.user.id, 'admin.settings', c.body, c.ip); return { ok: true };
  });

  // ---------- HTTP ----------
  const SEC = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; style-src-attr 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
  function send(res, status, body, headers = {}) {
    const isObj = typeof body !== 'string' && !Buffer.isBuffer(body);
    res.writeHead(status, { ...SEC, ...(isObj && { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }), ...headers });
    res.end(isObj ? JSON.stringify(body) : body);
  }
  async function readBody(req) {
    const chunks = []; let n = 0;
    for await (const ch of req) { n += ch.length; if (n > 1e5) throw new HttpError(413, 'Corpo muito grande'); chunks.push(ch); }
    if (!n) return {};
    try { const b = JSON.parse(Buffer.concat(chunks)); return b && typeof b === 'object' ? b : {}; } catch { throw new HttpError(400, 'JSON inválido'); }
  }
  return async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Método não permitido');
        let f = normalize(join(PUB, url.pathname === '/' ? 'index.html' : url.pathname));
        if (!f.startsWith(PUB) || !existsSync(f) || !statSync(f).isFile()) f = join(PUB, 'index.html');
        return send(res, 200, readFileSync(f), { 'Content-Type': MIME[extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      }
      const ip = req.socket.remoteAddress;
      const c = { req, url, ip, headers: {}, headers_in: req.headers, params: {}, body: {} };
      const rt = routes.find((r) => r.m === req.method && r.re.test(url.pathname));
      if (!rt) throw new HttpError(404, 'Rota não encontrada');
      c.params = { ...url.pathname.match(rt.re).groups };
      if (req.method !== 'GET') {
        const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) throw new HttpError(403, 'Origem não permitida');
        if (!/application\/json/.test(req.headers['content-type'] || '') && Number(req.headers['content-length'] || 0) > 0) throw new HttpError(415, 'Use application/json');
        c.body = await readBody(req);
      }
      if (rt.auth) {
        c.sess = /(?:^|;\s*)rs_session=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];
        const row = c.sess && db.prepare('SELECT u.*,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(sha(c.sess));
        if (!row || row.expires_at < Date.now()) throw new HttpError(401, 'Não autenticado');
        c.user = row;
        if (rt.auth === 'admin' && row.role !== 'admin') throw new HttpError(403, 'Acesso negado');
        if (req.method !== 'GET' && row.status !== 'active' && !rt.path?.includes('logout') && !url.pathname.endsWith('/logout')) throw new HttpError(403, 'Conta bloqueada');
      }
      const out = await rt.h(c);
      send(res, 200, out ?? { ok: true }, c.headers);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'Erro interno' });
    }
  };
}
