import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, sha, token, hashPw, checkPw, audit, str, int, limit, cardLike } from './lib.js';
import { paymentProvider, cardIssuer, brcode, pixCode, pixKey, pixText } from './providers.js';

const PUB = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function createApp({ db, config }) {
  const pay = paymentProvider(config), issuer = cardIssuer(config);
  const routes = [];
  const R = (m, p, auth, h) => routes.push({ m, re: new RegExp('^' + p.replace(/:id/g, '(?<id>\\d{1,12})').replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), auth, h });
  // Dentro de transação, SEMPRE use o handle `d` da transação (nunca abrir 2ª conexão do pool enquanto segura uma).
  const setting = async (d, k, def) => (await d.get('SELECT value FROM settings WHERE key=?', [k]))?.value ?? def;
  const MAX_CARDS = 10; // teto de cartões ativos + em emissão por cliente (antifraude)
  const rate = async (d = db) => Number(await setting(d, 'commission_percent', config.commissionPercent));
  const minPayout = async (d = db) => Number(await setting(d, 'min_payout_cents', config.minPayout));
  // Pix direto (sem provedor): chave, nome e cidade do recebedor ficam no banco e são editados no painel admin (Config).
  const pixCfg = async (d = db) => {
    const m = Object.fromEntries((await d.all("SELECT key,value FROM settings WHERE key IN ('pix_key','pix_name','pix_city')")).map((r) => [r.key, r.value]));
    return { key: m.pix_key || '', name: m.pix_name || 'RAUL SANTOS STORE', city: m.pix_city || 'BRASIL' };
  };

  // ---------- núcleo financeiro (todas as escritas atômicas, em transação, com travas de linha) ----------
  async function ledger(d, userId, delta, type, refType, refId) {
    const r = delta < 0
      ? await d.get('UPDATE users SET balance_cents=balance_cents+? WHERE id=? AND balance_cents>=? RETURNING balance_cents', [delta, userId, -delta])
      : await d.get('UPDATE users SET balance_cents=balance_cents+? WHERE id=? RETURNING balance_cents', [delta, userId]);
    if (!r) throw new HttpError(delta < 0 ? 402 : 404, delta < 0 ? 'Saldo insuficiente' : 'Usuário não encontrado');
    await d.run('INSERT INTO ledger(user_id,type,amount_cents,balance_after,ref_type,ref_id) VALUES(?,?,?,?,?,?)', [userId, type, delta, r.balance_cents, refType, refId]);
  }
  async function accrue(d, order) {
    const ref = await d.get('SELECT affiliate_id FROM referrals WHERE referred_user_id=?', [order.user_id]);
    if (!ref) return;
    const r = await rate(d), amt = Math.floor(order.total_cents * r / 100);
    if (amt > 0) await d.run('INSERT INTO commissions(affiliate_id,order_id,referred_user_id,amount_cents,rate_percent) VALUES(?,?,?,?,?) ON CONFLICT(order_id) DO NOTHING', [ref.affiliate_id, order.id, order.user_id, amt, r]);
  }
  const confirmDeposit = (depId, pr) => db.tx(async (t) => {
    const d = await t.get('SELECT * FROM deposits WHERE id=? FOR UPDATE', [depId]); // serializa webhooks/polls concorrentes do mesmo depósito
    if (!d || d.status !== 'pending') return d; // já processado: proteção contra duplicidade
    if (pr.status === 'approved') {
      if (pr.amountCents !== d.amount_cents) { await t.run("UPDATE deposits SET status='review' WHERE id=?", [d.id]); await audit(t, d.user_id, 'deposit.amount_mismatch', { id: d.id }); }
      else {
        await t.run("UPDATE deposits SET status='confirmed',confirmed_at=now() WHERE id=? AND status='pending'", [d.id]);
        await ledger(t, d.user_id, d.amount_cents, 'deposit', 'deposit', d.id);
        await audit(t, d.user_id, 'deposit.confirmed', { id: d.id, amount: d.amount_cents });
      }
    } else if (['cancelled', 'rejected', 'expired'].includes(pr.status)) { await t.run("UPDATE deposits SET status='failed' WHERE id=?", [d.id]); await audit(t, d.user_id, 'deposit.failed', { id: d.id, provider_status: pr.status }); }
    return t.get('SELECT * FROM deposits WHERE id=?', [depId]);
  });
  async function reconcile(d) {
    if (d.status !== 'pending' || d.provider !== 'mercadopago' || !d.provider_ref || !pay.enabled) return d;
    try { return await confirmDeposit(d.id, await pay.getPayment(d.provider_ref)); } catch { return d; }
  }
  const rid = (id) => 'PD-' + String(id).padStart(6, '0');
  const money = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const notify = (t, uid, title, body, ref) => t.run('INSERT INTO notifications(user_id,title,body,ref_id) VALUES(?,?,?,?)', [uid, title, body, ref]);
  const pubOrder = (o) => ({ id: o.id, product_name: o.product_name, qty: o.qty, unit_price_cents: o.unit_price_cents, total_cents: o.total_cents, status: o.status, admin_note: o.admin_note, delivered_at: o.delivered_at, created_at: o.created_at, updated_at: o.updated_at });
  // Pedido de unidade: pending (aguardando entrega) -> processing (em processamento) -> completed (entregue pelo admin) | cancelled (reembolsado). Toda mudança fica em order_events.
  const setOrder = (id, status, actor = null, note = null) => db.tx(async (t) => {
    const cur = await t.get('SELECT * FROM orders WHERE id=? FOR UPDATE', [id]);
    if (!cur) throw new HttpError(404, 'Pedido não encontrado');
    const ok = { pending: ['processing', 'completed', 'cancelled'], processing: ['completed', 'cancelled'] }[cur.status] || [];
    if (!ok.includes(status)) throw new HttpError(409, 'Transição de status inválida');
    if (status === 'completed' && cur.kind === 'mix') throw new HttpError(409, 'Pedido de cartão só conclui pela emissão no emissor');
    if (status === 'completed') { // entrega manual: o conteúdo é obrigatório e nunca pode ser número de cartão
      if (!String(note ?? '').trim()) throw new HttpError(400, 'Informe o conteúdo da entrega antes de confirmar');
      note = str(note, 1, 4000, 'Conteúdo da entrega');
      if (cardLike(note)) throw new HttpError(400, 'A entrega não aceita números de cartão');
    } else note = status === 'cancelled' && note ? str(note, 1, 500, 'Motivo') : null;
    await t.run(`UPDATE orders SET status=?,updated_at=now(),admin_note=COALESCE(?,admin_note)${status === 'completed' ? ',delivered_at=now()' : ''} WHERE id=?`, [status, note, id]);
    await t.run('INSERT INTO order_events(order_id,actor_id,from_status,to_status) VALUES(?,?,?,?)', [id, actor, cur.status, status]);
    if (status === 'cancelled') {
      await ledger(t, cur.user_id, cur.total_cents, 'refund', 'order', id);
      await t.run('UPDATE products SET stock=stock+? WHERE id=? AND stock IS NOT NULL', [cur.qty, cur.product_id]);
    }
    if (status === 'completed') await accrue(t, cur);
    if (cur.kind === 'unit') { // aviso automático ao cliente (sem o conteúdo da entrega, que só aparece em Minhas compras)
      const m = { processing: ['em processamento', 'O administrador começou a preparar a sua entrega.'], completed: ['entregue', 'A entrega já está disponível em Minhas compras.'], cancelled: ['cancelado', `${money(cur.total_cents)} reembolsados ao seu saldo.`] }[status];
      await notify(t, cur.user_id, `Pedido ${rid(id)} ${m[0]}`, `${cur.product_name}: ${m[1]}`, id);
    }
    return { ...cur, status };
  });

  // ---------- emissão de cartões (pedidos MIX) ----------
  // O pedido nasce "em andamento" (saldo já debitado, de forma atômica); a emissão é feita SOMENTE pela API do emissor, com chave de
  // idempotência por pedido. Recusa definitiva (4xx) => estorno + estoque de volta; falha transitória => segue em andamento e é reprocessado.
  const lease = (id, secs) => db.get("UPDATE orders SET updated_at=now() WHERE id=? AND kind='mix' AND status='processing' AND updated_at <= now() - make_interval(secs => ?::float8) RETURNING id", [id, secs]);
  async function fulfil(id) {
    const o = await db.get("SELECT o.*,p.issuer_product,p.card_type,u.name AS holder FROM orders o JOIN products p ON p.id=o.product_id JOIN users u ON u.id=o.user_id WHERE o.id=? AND o.kind='mix' AND o.status='processing'", [id]);
    if (!o) return;
    let r;
    try { r = await issuer.create({ userId: o.user_id, holderName: o.holder, product: o.issuer_product, type: o.card_type, idempotencyKey: 'order-' + id }); }
    catch (e) {
      if (e.definitive) { await setOrder(id, 'cancelled').catch(() => {}); await audit(db, o.user_id, 'card_order.refused', { id }); }
      return;
    }
    await db.tx(async (t) => {
      const cur = await t.get('SELECT * FROM orders WHERE id=? FOR UPDATE', [id]);
      if (cur.status !== 'processing') return audit(t, o.user_id, 'card_order.orphan_card', { id, ref: r.ref }); // cancelado durante a emissão: conferir no emissor
      await t.run('INSERT INTO cards(user_id,issuer_ref,brand,last4,exp_month,exp_year,order_id) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING', [o.user_id, r.ref, r.brand, r.last4, r.expMonth, r.expYear, id]);
      if (!(await t.get('SELECT 1 AS x FROM cards WHERE order_id=?', [id]))) throw new HttpError(409, 'Cartão do emissor já vinculado a outro pedido');
      await t.run("UPDATE orders SET status='completed',updated_at=now() WHERE id=?", [id]);
      await accrue(t, cur); await audit(t, o.user_id, 'card_order.completed', { id, last4: r.last4 });
    });
  }
  const safeFulfil = (id) => fulfil(id).catch((e) => console.error('card_order', id, e.message));
  const reconcileCards = async (userId) => { // chamado ao listar pedidos: retoma emissões que ficaram em andamento
    const rows = await db.all("SELECT id FROM orders WHERE user_id=? AND kind='mix' AND status='processing' AND updated_at <= now() - interval '15 seconds' ORDER BY id LIMIT 3", [userId]);
    await Promise.all(rows.map(async (x) => (await lease(x.id, 15)) && safeFulfil(x.id)));
  };
  const cardOrder = (id) => db.get('SELECT o.id,o.product_name,o.total_cents,o.status,o.created_at,k.brand,k.last4,k.exp_month,k.exp_year FROM orders o LEFT JOIN cards k ON k.order_id=o.id WHERE o.id=?', [id]);

  // ---------- auth ----------
  const cookie = (v, age) => `rs_session=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${config.secureCookie ? '; Secure' : ''}`;
  async function startSession(c, userId) {
    const t = token();
    await db.run('INSERT INTO sessions(user_id,token_hash,expires_at) VALUES(?,?,?)', [userId, sha(t), Date.now() + 7 * 864e5]);
    c.headers['Set-Cookie'] = cookie(t, 7 * 86400);
    if (Math.random() < 0.02) await db.run('DELETE FROM sessions WHERE expires_at<?', [Date.now()]);
  }
  const pub = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, kyc_status: u.kyc_status, balance_cents: u.balance_cents, created_at: u.created_at });

  R('POST', '/api/auth/register', false, async (c) => {
    await limit(db, 'reg' + c.ip, config.regLimit, 36e5);
    const name = str(c.body.name, 2, 80, 'Nome'), email = str(c.body.email, 5, 120, 'E-mail').toLowerCase();
    if (!EMAIL.test(email)) throw new HttpError(400, 'E-mail inválido');
    const pw = str(c.body.password, 10, 200, 'Senha (mín. 10 caracteres)'), hash = await hashPw(pw);
    const u = await db.tx(async (t) => {
      const row = await t.get('INSERT INTO users(name,email,password_hash) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING RETURNING *', [name, email, hash]);
      if (!row) throw new HttpError(409, 'E-mail já cadastrado');
      const aff = typeof c.body.ref === 'string' && await t.get('SELECT user_id FROM affiliates WHERE code=?', [c.body.ref.trim().toUpperCase()]);
      if (aff && aff.user_id !== row.id) await t.run('INSERT INTO referrals(affiliate_id,referred_user_id) VALUES(?,?)', [aff.user_id, row.id]);
      await audit(t, row.id, 'user.register', { referred: !!aff }, c.ip); return row;
    });
    await startSession(c, u.id); return pub(u);
  });
  R('POST', '/api/auth/login', false, async (c) => {
    const email = String(c.body.email || '').toLowerCase();
    await limit(db, `login${c.ip}${email}`, 8, 15 * 6e4);
    const u = await db.get('SELECT * FROM users WHERE email=?', [email]);
    if (!u || !(await checkPw(String(c.body.password || ''), u.password_hash))) { await audit(db, u?.id, 'login.failed', null, c.ip); throw new HttpError(401, 'E-mail ou senha incorretos'); }
    await startSession(c, u.id); await audit(db, u.id, 'login.ok', null, c.ip); return pub(u);
  });
  R('POST', '/api/auth/logout', true, async (c) => { await db.run('DELETE FROM sessions WHERE token_hash=?', [sha(c.sess)]); c.headers['Set-Cookie'] = cookie('', 0); return { ok: true }; });
  R('GET', '/api/me', true, async (c) => { // pix_mode: auto = provedor confirma sozinho; manual = Pix direto na chave do dono (admin confirma); null = recarga desligada
    const px = pay.enabled ? '' : (await pixCfg()).key;
    return { ...pub(c.user), payments_enabled: pay.enabled || !!px, pix_mode: pay.enabled ? 'auto' : px ? 'manual' : null, cards_enabled: issuer.enabled };
  });
  R('PATCH', '/api/me', true, async (c) => { await db.run('UPDATE users SET name=? WHERE id=?', [str(c.body.name, 2, 80, 'Nome'), c.user.id]); return { ok: true }; });
  R('POST', '/api/me/password', true, async (c) => {
    await limit(db, 'pw' + c.user.id, 5, 36e5);
    if (!(await checkPw(String(c.body.current || ''), c.user.password_hash))) throw new HttpError(401, 'Senha atual incorreta');
    const hash = await hashPw(str(c.body.password, 10, 200, 'Nova senha (mín. 10)'));
    await db.run('UPDATE users SET password_hash=? WHERE id=?', [hash, c.user.id]);
    await db.run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', [c.user.id, sha(c.sess)]);
    await audit(db, c.user.id, 'password.changed', null, c.ip); return { ok: true };
  });
  R('POST', '/api/me/kyc', true, async (c) => {
    if (!['none', 'rejected'].includes(c.user.kyc_status)) throw new HttpError(409, 'Verificação já solicitada');
    await db.run("UPDATE users SET kyc_status='pending' WHERE id=?", [c.user.id]); await audit(db, c.user.id, 'kyc.requested', null, c.ip); return { ok: true };
  });

  // ---------- painel / catálogo / pedidos ----------
  R('GET', '/api/dashboard', true, async (c) => {
    const u = [c.user.id];
    const [units, mix, rp, rm] = await Promise.all([
      db.get("SELECT COALESCE(SUM(qty),0)::int AS n FROM orders WHERE user_id=? AND kind='unit' AND status<>'cancelled'", u),
      db.get("SELECT COUNT(*)::int AS n FROM orders WHERE user_id=? AND kind='mix'", u),
      db.all("SELECT id,product_name,qty,total_cents,status,created_at FROM orders WHERE user_id=? AND kind='unit' ORDER BY id DESC LIMIT 8", u),
      db.all("SELECT id,product_name,qty,total_cents,status,created_at FROM orders WHERE user_id=? AND kind='mix' ORDER BY id DESC LIMIT 8", u),
    ]);
    return { balance_cents: c.user.balance_cents, status: c.user.status, kyc_status: c.user.kyc_status, units_bought: units.n, mix_orders: mix.n, recent_purchases: rp, recent_mix: rm };
  });
  R('GET', '/api/products', true, async (c) => {
    const kind = c.url.searchParams.get('kind');
    if (!kind) return (await db.all("SELECT id,name,description,details,price_cents,category,stock,active FROM products WHERE deleted=0 AND issuer_product='' ORDER BY category,id DESC"))
      .map(({ active, ...p }) => ({ ...p, available: Number(active) === 1 && (p.stock === null || p.stock > 0) }));
    if (!['unit', 'mix'].includes(kind)) throw new HttpError(400, 'kind inválido');
    return (await db.all("SELECT id,kind,name,description,details,price_cents,stock,brand,category,card_type,(issuer_product='') AS manual FROM products WHERE active=1 AND deleted=0 AND kind=? ORDER BY id DESC", [kind]))
      .filter((p) => kind !== 'mix' || p.manual || issuer.enabled) // cartão só aparece quando o emissor autorizado está ligado; pacote digital sempre
      .map((p) => ({ ...p, available: p.stock === null || p.stock > 0 }));
  });
  R('POST', '/api/orders', true, async (c) => { // compra de unidade: debita, baixa estoque e cria o pedido "aguardando entrega" (entrega manual pelo administrador)
    if (c.user.status !== 'active') throw new HttpError(403, 'Conta bloqueada');
    const pid = int(c.body.product_id, 1, 1e9, 'Produto'), qty = int(c.body.qty ?? 1, 1, 100, 'Quantidade'), key = str(c.headers_in['idempotency-key'] || '', 8, 80, 'Idempotency-Key');
    return db.tx(async (t) => {
      await t.run('SELECT 1 FROM users WHERE id=? FOR UPDATE', [c.user.id]); // serializa as compras do mesmo usuário
      const dup = await t.get('SELECT * FROM orders WHERE user_id=? AND client_key=?', [c.user.id, key]);
      if (dup) { if (dup.product_id !== pid || dup.qty !== qty) throw new HttpError(409, 'Chave de idempotência já usada em outra compra'); return pubOrder(dup); } // repetição da mesma compra: não cobra de novo
      const p = await t.get("SELECT * FROM products WHERE id=? AND active=1 AND deleted=0 AND (kind='unit' OR (kind='mix' AND issuer_product=''))", [pid]);
      if (!p) throw new HttpError(404, 'Produto indisponível');
      if (p.stock !== null && (await t.run('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?', [qty, pid, qty])).changes !== 1) throw new HttpError(409, 'Estoque insuficiente');
      const total = p.price_cents * qty;
      const o = await t.get("INSERT INTO orders(user_id,product_id,kind,product_name,qty,unit_price_cents,total_cents,status,client_key) VALUES(?,?,?,?,?,?,?,'pending',?) RETURNING *", [c.user.id, pid, 'unit', p.name, qty, p.price_cents, total, key]);
      await ledger(t, c.user.id, -total, 'purchase', 'order', o.id); // lança erro 402 e desfaz tudo se o saldo não cobrir
      await t.run('INSERT INTO order_events(order_id,actor_id,from_status,to_status) VALUES(?,?,NULL,?)', [o.id, c.user.id, 'pending']);
      await audit(t, c.user.id, 'order.created', { id: o.id, total }, c.ip); return pubOrder(o);
    });
  });
  R('GET', '/api/orders', true, async (c) => {
    if (c.url.searchParams.get('kind') !== 'mix') return db.all("SELECT o.id,o.product_name,o.qty,o.unit_price_cents,o.total_cents,o.status,o.admin_note,o.delivered_at,o.created_at,o.updated_at,(p.kind='mix') AS pack FROM orders o JOIN products p ON p.id=o.product_id WHERE o.user_id=? AND o.kind='unit' ORDER BY o.id DESC LIMIT 200", [c.user.id]); // pack = comprado na página Pacotes MIX
    await reconcileCards(c.user.id);
    return db.all("SELECT o.id,o.product_name,o.total_cents,o.status,o.created_at,k.brand,k.last4,k.exp_month,k.exp_year FROM orders o LEFT JOIN cards k ON k.order_id=o.id WHERE o.user_id=? AND o.kind='mix' ORDER BY o.id DESC LIMIT 200", [c.user.id]);
  });
  R('GET', '/api/notifications', true, (c) => db.all('SELECT id,title,body,ref_id,created_at FROM notifications WHERE user_id=? AND read_at IS NULL ORDER BY id LIMIT 20', [c.user.id]));
  R('POST', '/api/notifications/read', true, async (c) => { await db.run('UPDATE notifications SET read_at=now() WHERE user_id=? AND read_at IS NULL AND id<=?', [c.user.id, int(c.body.upto, 1, 9e15, 'Notificação')]); return { ok: true }; });
  // Compra de cartão com saldo: exige conta ativa + KYC aprovado + emissor configurado (checado ANTES de cobrar). Idempotente por Idempotency-Key.
  R('POST', '/api/mix/orders', true, async (c) => {
    const u = c.user, pid = int(c.body.product_id, 1, 1e9, 'Produto'), key = str(c.headers_in['idempotency-key'] || '', 8, 80, 'Idempotency-Key');
    if (!issuer.enabled) throw new HttpError(503, 'Emissão de cartões indisponível no momento');
    if (u.kyc_status !== 'approved') throw new HttpError(403, 'Verificação de identidade (KYC) pendente');
    await limit(db, 'card' + u.id, 10, 36e5);
    const { o, fresh } = await db.tx(async (t) => {
      await t.run('SELECT 1 FROM users WHERE id=? FOR UPDATE', [u.id]); // serializa as compras do mesmo usuário
      const p = await t.get("SELECT * FROM products WHERE id=? AND kind='mix' AND issuer_product<>'' AND active=1 AND deleted=0", [pid]);
      if (!p) throw new HttpError(404, 'Cartão indisponível');
      const o = await t.get("INSERT INTO orders(user_id,product_id,kind,product_name,qty,unit_price_cents,total_cents,status,client_key) VALUES(?,?,'mix',?,1,?,?,'processing',?) ON CONFLICT(user_id,client_key) DO NOTHING RETURNING *", [u.id, pid, p.name, p.price_cents, p.price_cents, key]);
      if (!o) return { o: await t.get('SELECT * FROM orders WHERE user_id=? AND client_key=?', [u.id, key]) }; // repetição da mesma compra: não cobra de novo
      const open = (await t.get("SELECT (SELECT COUNT(*) FROM cards WHERE user_id=? AND status<>'cancelled')::int + (SELECT COUNT(*) FROM orders WHERE user_id=? AND kind='mix' AND status='processing' AND id<>?)::int AS n", [u.id, u.id, o.id])).n;
      if (open >= MAX_CARDS) throw new HttpError(409, 'Limite de cartões atingido');
      if (p.stock !== null && (await t.run('UPDATE products SET stock=stock-1 WHERE id=? AND stock>=1', [pid])).changes !== 1) throw new HttpError(409, 'Cartão esgotado');
      await ledger(t, u.id, -p.price_cents, 'purchase', 'order', o.id); // 402 e desfaz tudo se o saldo não cobrir
      await audit(t, u.id, 'order.created', { id: o.id, total: p.price_cents, kind: 'mix' }, c.ip);
      return { o, fresh: true };
    });
    if (fresh) await safeFulfil(o.id); // confirmação automática: emite no emissor logo após o débito
    return cardOrder(o.id);
  });
  R('GET', '/api/ledger', true, (c) => db.all('SELECT type,amount_cents,balance_after,created_at FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 100', [c.user.id]));

  // ---------- recarga ----------
  R('POST', '/api/deposits', true, async (c) => {
    if (c.user.status !== 'active') throw new HttpError(403, 'Conta bloqueada');
    const px = pay.enabled ? null : await pixCfg();
    if (!pay.enabled && !px.key) throw new HttpError(503, 'Provedor de pagamentos não configurado');
    await limit(db, 'dep' + c.user.id, 10, 36e5);
    const amount = int(c.body.amount_cents, config.minDeposit, config.maxDeposit, 'Valor'), key = str(c.headers_in['idempotency-key'] || '', 8, 80, 'Idempotency-Key');
    const ins = await db.get('INSERT INTO deposits(user_id,amount_cents,provider,client_key) VALUES(?,?,?,?) ON CONFLICT(user_id,client_key) DO NOTHING RETURNING id', [c.user.id, amount, px ? 'pix_direto' : 'mercadopago', key]);
    if (!ins) { // mesma chave de idempotência: devolve o depósito já criado, sem gerar outro Pix
      const ex = await db.get('SELECT * FROM deposits WHERE user_id=? AND client_key=?', [c.user.id, key]);
      if (ex.status === 'pending' && !ex.qr_code) throw new HttpError(409, 'Pagamento em processamento. Tente novamente em instantes.');
      return ex;
    }
    if (px) { // Pix direto: o código é gerado aqui com a chave do dono. Abrir o QR ou dizer que pagou NÃO credita: só o admin, ao conferir o recebimento no banco.
      await db.run('UPDATE deposits SET qr_code=? WHERE id=?', [pixCode({ ...px, cents: amount, txid: 'RS' + ins.id }), ins.id]);
      await audit(db, c.user.id, 'deposit.created', { id: ins.id, amount, mode: 'direto' }, c.ip);
      return db.get('SELECT * FROM deposits WHERE id=?', [ins.id]);
    }
    try {
      const r = await pay.createPix({ amountCents: amount, description: 'Recarga RAUL SANTOS STORE', email: c.user.email, reference: ins.id, idempotencyKey: `dep-${ins.id}` });
      const bc = brcode(r.qr); // nunca mostramos um código que não seja íntegro, do valor pedido e da chave de recebimento configurada
      const bad = !bc || !bc.crcOk ? 'codigo_invalido' : bc.amountCents !== null && bc.amountCents !== amount ? 'valor_divergente'
        : config.pixKey && bc.key && bc.key.toLowerCase() !== config.pixKey.toLowerCase() ? 'chave_divergente' : null;
      if (bad) { await db.run("UPDATE deposits SET status='failed',provider_ref=? WHERE id=?", [r.ref, ins.id]); await audit(db, c.user.id, 'deposit.invalid_code', { id: ins.id, reason: bad, key_in_code: bc?.key ?? null }, c.ip); throw new HttpError(502, 'Não foi possível gerar o Pix agora. Tente novamente mais tarde.'); }
      await db.run('UPDATE deposits SET provider_ref=?,qr_code=?,qr_code_base64=?,expires_at=? WHERE id=?', [r.ref, r.qr, r.qrBase64 ?? null, r.expiresAt ?? null, ins.id]);
    } catch (e) { await db.run("UPDATE deposits SET status='failed' WHERE id=? AND status='pending'", [ins.id]); throw e; }
    await audit(db, c.user.id, 'deposit.created', { id: ins.id, amount }, c.ip);
    return db.get('SELECT * FROM deposits WHERE id=?', [ins.id]);
  });
  R('GET', '/api/deposits', true, async (c) => { // ao abrir o histórico, confere no provedor até 3 recargas pendentes (cobre webhook atrasado)
    for (const p of await db.all("SELECT * FROM deposits WHERE user_id=? AND status='pending' AND provider='mercadopago' AND provider_ref IS NOT NULL ORDER BY id DESC LIMIT 3", [c.user.id])) await reconcile(p);
    return db.all('SELECT id,amount_cents,provider,provider_ref,status,created_at,confirmed_at FROM deposits WHERE user_id=? ORDER BY id DESC LIMIT 100', [c.user.id]);
  });
  R('GET', '/api/deposits/:id', true, async (c) => {
    const d = await db.get('SELECT * FROM deposits WHERE id=? AND user_id=?', [c.params.id, c.user.id]);
    if (!d) throw new HttpError(404, 'Depósito não encontrado');
    return reconcile(d);
  });
  // Pix direto: "Já paguei" só avisa o admin (a recarga vai para análise). NUNCA credita: quem credita é o admin, depois de conferir o Pix no banco.
  R('POST', '/api/deposits/:id/paid', true, (c) => db.tx(async (t) => {
    const d = await t.get('SELECT * FROM deposits WHERE id=? AND user_id=? FOR UPDATE', [Number(c.params.id), c.user.id]);
    if (!d) throw new HttpError(404, 'Depósito não encontrado');
    if (d.provider !== 'pix_direto' || !['pending', 'review'].includes(d.status)) throw new HttpError(409, 'Esta recarga não aceita aviso de pagamento');
    if (d.status === 'pending') { await t.run("UPDATE deposits SET status='review' WHERE id=?", [d.id]); await audit(t, c.user.id, 'deposit.paid_claim', { id: d.id }, c.ip); }
    return t.get('SELECT * FROM deposits WHERE id=?', [d.id]);
  }));
  R('POST', '/api/webhooks/mercadopago', false, async (c) => {
    if (!pay.enabled) throw new HttpError(503, 'Não configurado');
    const topic = c.url.searchParams.get('type') || c.url.searchParams.get('topic') || c.body?.type;
    if (topic && topic !== 'payment') return { ok: true, ignored: true };
    const dataId = String(c.url.searchParams.get('data.id') || c.body?.data?.id || '');
    if (!pay.verifyWebhook(dataId, c.headers_in)) { await audit(db, null, 'webhook.bad_signature', null, c.ip); throw new HttpError(401, 'Assinatura inválida'); }
    const pr = await pay.getPayment(dataId); // confirmação direta no provedor: nunca confiamos no corpo do webhook
    const d = await db.get('SELECT id,user_id FROM deposits WHERE provider_ref=?', [pr.ref]);
    if (d && ['refunded', 'charged_back'].includes(pr.status)) await audit(db, d.user_id, 'deposit.refund_alert', { id: d.id, provider_status: pr.status }); // saldo não é revertido sozinho: o admin decide
    else if (d) await confirmDeposit(d.id, pr);
    return { ok: true };
  });

  // ---------- afiliados ----------
  R('GET', '/api/affiliate', true, async (c) => {
    const a = await db.get('SELECT * FROM affiliates WHERE user_id=?', [c.user.id]);
    if (!a) return { enrolled: false, commission_percent: await rate() };
    const u = [c.user.id];
    const [referrals, commissions, payouts, avail, pc, mp] = await Promise.all([
      db.all('SELECT u.name,r.created_at FROM referrals r JOIN users u ON u.id=r.referred_user_id WHERE r.affiliate_id=? ORDER BY r.id DESC LIMIT 100', u),
      db.all('SELECT id,order_id,amount_cents,rate_percent,status,created_at FROM commissions WHERE affiliate_id=? ORDER BY id DESC LIMIT 100', u),
      db.all('SELECT id,amount_cents,pix_key,status,created_at,processed_at FROM payouts WHERE affiliate_id=? ORDER BY id DESC LIMIT 100', u),
      db.get("SELECT COALESCE(SUM(amount_cents),0)::bigint AS s FROM commissions WHERE affiliate_id=? AND status='available'", u),
      rate(), minPayout()]);
    return { enrolled: true, code: a.code, pix_key: a.pix_key, commission_percent: pc, min_payout_cents: mp, referrals, commissions, payouts, available_cents: avail.s };
  });
  R('POST', '/api/affiliate', true, async (c) => {
    const pix = str(c.body.pix_key, 3, 120, 'Chave Pix'), code = token(4).toUpperCase();
    const r = await db.get('INSERT INTO affiliates(user_id,code,pix_key) VALUES(?,?,?) ON CONFLICT(user_id) DO NOTHING RETURNING code', [c.user.id, code, pix]);
    if (!r) throw new HttpError(409, 'Você já é afiliado');
    await audit(db, c.user.id, 'affiliate.enrolled', null, c.ip); return { code };
  });
  R('POST', '/api/affiliate/payouts', true, (c) => db.tx(async (t) => {
    const a = await t.get('SELECT * FROM affiliates WHERE user_id=? FOR UPDATE', [c.user.id]); // serializa cliques duplicados do mesmo afiliado
    if (!a) throw new HttpError(403, 'Não é afiliado');
    const { s } = await t.get("SELECT COALESCE(SUM(amount_cents),0)::bigint AS s FROM commissions WHERE affiliate_id=? AND status='available'", [c.user.id]);
    if (s <= 0 || s < await minPayout(t)) throw new HttpError(409, 'Valor abaixo do mínimo para saque');
    const p = await t.get('INSERT INTO payouts(affiliate_id,amount_cents,pix_key) VALUES(?,?,?) RETURNING id', [c.user.id, s, a.pix_key]);
    await t.run("UPDATE commissions SET status='requested',payout_id=? WHERE affiliate_id=? AND status='available'", [p.id, c.user.id]);
    await audit(t, c.user.id, 'payout.requested', { id: p.id, sum: s }, c.ip); return { id: p.id, amount_cents: s };
  }));

  // ---------- cartões (emissor autorizado) ----------
  R('GET', '/api/cards', true, async (c) => ({ enabled: issuer.enabled, cards: await db.all('SELECT id,brand,last4,exp_month,exp_year,status,created_at FROM cards WHERE user_id=? ORDER BY id DESC', [c.user.id]) }));
  R('POST', '/api/cards', true, () => { throw new HttpError(409, 'Cartões são adquiridos na aba Pacotes MIX'); }); // sem emissão avulsa: todo cartão nasce de um pedido pago

  // ---------- admin ----------
  const A = (m, p, h) => R(m, p, 'admin', h);
  const list = (sql) => () => db.all(sql);
  const count = async (sql) => (await db.get(sql)).n;
  A('GET', '/api/admin/summary', async () => ({
    users: await count('SELECT COUNT(*)::int AS n FROM users'), balances: await count('SELECT COALESCE(SUM(balance_cents),0)::bigint AS n FROM users'),
    deposits: await count("SELECT COALESCE(SUM(amount_cents),0)::bigint AS n FROM deposits WHERE status='confirmed'"),
    sales: await count("SELECT COALESCE(SUM(total_cents),0)::bigint AS n FROM orders WHERE status<>'cancelled'"),
    open_mix: await count("SELECT COUNT(*)::int AS n FROM orders WHERE kind='mix' AND status IN('pending','processing')"),
    open_payouts: await count("SELECT COUNT(*)::int AS n FROM payouts WHERE status='requested'"),
    kyc_pending: await count("SELECT COUNT(*)::int AS n FROM users WHERE kyc_status='pending'"),
  }));
  A('GET', '/api/admin/users', list('SELECT id,name,email,role,status,kyc_status,balance_cents,created_at FROM users ORDER BY id DESC LIMIT 500'));
  A('PATCH', '/api/admin/users/:id', async (c) => {
    const id = Number(c.params.id), b = c.body;
    if (b.status !== undefined) {
      if (!['active', 'blocked'].includes(b.status)) throw new HttpError(400, 'status inválido');
      if (id === c.user.id) throw new HttpError(400, 'Não bloqueie a si mesmo');
      await db.run('UPDATE users SET status=? WHERE id=?', [b.status, id]);
      if (b.status === 'blocked') await db.run('DELETE FROM sessions WHERE user_id=?', [id]);
    }
    if (b.kyc_status !== undefined) {
      if (!['none', 'pending', 'approved', 'rejected'].includes(b.kyc_status)) throw new HttpError(400, 'kyc inválido');
      await db.run('UPDATE users SET kyc_status=? WHERE id=?', [b.kyc_status, id]);
    }
    await audit(db, c.user.id, 'admin.user_update', { id, ...b }, c.ip); return { ok: true };
  });
  const BRANDS = ['Visa', 'Mastercard', 'Elo', 'American Express', 'Hipercard'];
  // Produto de entrega manual (Unidade e Pacote MIX digital) é só para produto digital: anúncio de cartão bancário, limite ou credencial financeira é recusado. Cartão só pelo emissor autorizado.
  const CARD_AD = /mastercard|master card|amex|american express|hipercard|diners|\b(?:visa|elo)\s+(?:classic|gold|platinum|black|infinite|signature|nacional|internacional|virtual|pr[eé]-?pago)|cart[aã]o[^.]{0,40}limite|limite[^.]{0,40}cart[aã]o|\b(?:cvv2?|cvc|bin)\b/i;
  const prod = (b) => {
    if (!['unit', 'mix'].includes(b.kind)) throw new HttpError(400, 'kind inválido');
    const pack = b.kind === 'mix' && b.manual === true, card = b.kind === 'mix' && !pack; // pack = pacote digital (sem código de emissor): compra com saldo e entrega manual
    const name = str(b.name, 2, 120, 'Nome'), desc = String(b.description ?? '').slice(0, 500), det = String(b.details ?? '').slice(0, 4000);
    const cat = card ? str(b.category, 2, 40, 'Categoria') : String(b.category ?? '').trim().slice(0, 40);
    if (cardLike(`${name} ${desc} ${det} ${cat}`)) throw new HttpError(400, 'O catálogo não aceita números de cartão');
    if (!card && CARD_AD.test(`${name} ${desc} ${det} ${cat}`)) throw new HttpError(400, 'Produto de entrega manual não pode anunciar cartão bancário, limite ou credencial financeira. Cartões só pelo emissor autorizado.');
    if (card && !BRANDS.includes(b.brand)) throw new HttpError(400, 'Bandeira inválida');
    if (card && !['virtual', 'prepaid'].includes(b.card_type)) throw new HttpError(400, 'Tipo de cartão inválido');
    return [b.kind, name, desc, det, int(b.price_cents, 1, 1e9, 'Preço'), b.stock === null || b.stock === undefined || b.stock === '' ? null : int(b.stock, 0, 1e9, 'Estoque'), b.active === false ? 0 : 1,
      card ? b.brand : '', cat, card ? b.card_type : '', card ? str(b.issuer_product, 1, 80, 'Código no emissor') : ''];
  };
  A('GET', '/api/admin/products', list('SELECT * FROM products WHERE deleted=0 ORDER BY id DESC'));
  A('POST', '/api/admin/products', async (c) => {
    const r = await db.get('INSERT INTO products(kind,name,description,details,price_cents,stock,active,brand,category,card_type,issuer_product) VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING id', prod(c.body));
    await audit(db, c.user.id, 'admin.product_create', { id: r.id }, c.ip); return { id: r.id };
  });
  A('PUT', '/api/admin/products/:id', async (c) => { // um cartão antigo também pode virar produto de entrega manual (o texto não pode anunciar cartão)
    const r = await db.run('UPDATE products SET kind=?,name=?,description=?,details=?,price_cents=?,stock=?,active=?,brand=?,category=?,card_type=?,issuer_product=? WHERE id=? AND deleted=0', [...prod(c.body), c.params.id]);
    if (r.changes !== 1) throw new HttpError(404, 'Produto não encontrado');
    await audit(db, c.user.id, 'admin.product_update', { id: c.params.id }, c.ip); return { ok: true };
  });
  A('DELETE', '/api/admin/products/:id', async (c) => { // remoção lógica: sai do catálogo e o histórico de pedidos é preservado
    if ((await db.run('UPDATE products SET deleted=1,active=0 WHERE id=? AND deleted=0', [c.params.id])).changes !== 1) throw new HttpError(404, 'Produto não encontrado');
    await audit(db, c.user.id, 'admin.product_delete', { id: c.params.id }, c.ip); return { ok: true };
  });
  A('GET', '/api/admin/orders', async (c) => { // filtros opcionais: kind (unit|mix) e status
    const w = [], a = [];
    for (const k of ['kind', 'status']) { const v = c.url.searchParams.get(k); if (v) { w.push(`o.${k}=?`); a.push(v); } }
    return db.all(`SELECT o.id,o.kind,o.product_name,o.qty,o.total_cents,o.status,o.created_at,o.updated_at,o.user_id,u.name,u.email FROM orders o JOIN users u ON u.id=o.user_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY o.id DESC LIMIT 300`, a);
  });
  A('GET', '/api/admin/order-stats', () => db.get("SELECT COUNT(*) FILTER (WHERE status='pending')::int AS pending,COUNT(*) FILTER (WHERE status='processing')::int AS processing,COUNT(*) FILTER (WHERE status='completed')::int AS completed,COUNT(*) FILTER (WHERE status='cancelled')::int AS cancelled FROM orders WHERE kind='unit'"));
  A('GET', '/api/admin/orders/:id', async (c) => { // detalhe do pedido: compra + identificação do cliente + histórico de status
    const o = await db.get('SELECT o.id,o.kind,o.product_name,o.qty,o.unit_price_cents,o.total_cents,o.status,o.admin_note,o.delivered_at,o.created_at,o.updated_at,o.user_id,u.name,u.email,u.status AS user_status,u.created_at AS user_since FROM orders o JOIN users u ON u.id=o.user_id WHERE o.id=?', [Number(c.params.id)]);
    if (!o) throw new HttpError(404, 'Pedido não encontrado');
    o.events = await db.all('SELECT e.from_status,e.to_status,e.created_at,a.email AS actor FROM order_events e LEFT JOIN users a ON a.id=e.actor_id WHERE e.order_id=? ORDER BY e.id', [o.id]);
    return o;
  });
  A('PATCH', '/api/admin/orders/:id', async (c) => { // entrega (note = conteúdo), processamento ou cancelamento com reembolso (note = motivo); o conteúdo nunca vai para o log
    const id = Number(c.params.id), r = await setOrder(id, String(c.body.status), c.user.id, c.body.note == null ? null : String(c.body.note));
    await audit(db, c.user.id, 'admin.order_status', { id, status: r.status }, c.ip); return { id, status: r.status };
  });
  A('POST', '/api/admin/orders/:id/retry', async (c) => { // retoma a emissão (idempotente no emissor)
    const id = Number(c.params.id);
    if (!(await lease(id, 0))) throw new HttpError(409, 'Pedido não está em andamento');
    await safeFulfil(id); await audit(db, c.user.id, 'admin.order_retry', { id }, c.ip); return cardOrder(id);
  });
  A('GET', '/api/admin/deposits', list('SELECT d.id,d.user_id,d.amount_cents,d.provider,d.status,d.provider_ref,d.created_at,d.confirmed_at,u.email,u.name FROM deposits d JOIN users u ON u.id=d.user_id ORDER BY d.id DESC LIMIT 300'));
  // Pix direto: o admin confere o recebimento no app do banco e confirma (credita uma única vez, via ledger) ou recusa.
  A('PATCH', '/api/admin/deposits/:id', (c) => db.tx(async (t) => {
    const st = c.body.status; if (!['confirmed', 'failed'].includes(st)) throw new HttpError(400, 'Status inválido');
    const d = await t.get('SELECT * FROM deposits WHERE id=? FOR UPDATE', [Number(c.params.id)]);
    if (!d) throw new HttpError(404, 'Recarga não encontrada');
    if (d.provider !== 'pix_direto' || !['pending', 'review'].includes(d.status)) throw new HttpError(409, 'Recarga não está aguardando conferência');
    const n = 'RS-' + String(d.id).padStart(6, '0');
    if (st === 'confirmed') {
      await t.run("UPDATE deposits SET status='confirmed',confirmed_at=now() WHERE id=?", [d.id]);
      await ledger(t, d.user_id, d.amount_cents, 'deposit', 'deposit', d.id);
      await notify(t, d.user_id, `Recarga ${n} aprovada`, `${money(d.amount_cents)} adicionados ao seu saldo.`, null);
    } else {
      await t.run("UPDATE deposits SET status='failed' WHERE id=?", [d.id]);
      await notify(t, d.user_id, `Recarga ${n} não confirmada`, 'Não localizamos o pagamento. Se você pagou, fale com o suporte.', null);
    }
    await audit(t, c.user.id, st === 'confirmed' ? 'admin.deposit_confirm' : 'admin.deposit_reject', { id: d.id, amount: d.amount_cents }, c.ip);
    return t.get('SELECT id,status,confirmed_at FROM deposits WHERE id=?', [d.id]);
  }));
  A('GET', '/api/admin/deposit-stats', () => db.get(`SELECT COALESCE(SUM(amount_cents) FILTER (WHERE status='confirmed'),0)::bigint AS received, COUNT(*) FILTER (WHERE status='confirmed')::int AS approved,
    COUNT(*) FILTER (WHERE status='pending')::int AS pending, COALESCE(SUM(amount_cents) FILTER (WHERE status='pending'),0)::bigint AS pending_cents, COUNT(*) FILTER (WHERE status='failed')::int AS cancelled, COUNT(*) FILTER (WHERE status='review')::int AS review FROM deposits`));
  A('GET', '/api/admin/payouts', list('SELECT p.*,u.email FROM payouts p JOIN users u ON u.id=p.affiliate_id ORDER BY p.id DESC LIMIT 300'));
  A('PATCH', '/api/admin/payouts/:id', (c) => db.tx(async (t) => {
    const p = await t.get('SELECT * FROM payouts WHERE id=? FOR UPDATE', [c.params.id]);
    if (!p || p.status !== 'requested') throw new HttpError(409, 'Saque não pendente');
    if (c.body.status === 'paid') await t.run("UPDATE commissions SET status='paid' WHERE payout_id=?", [p.id]);
    else if (c.body.status === 'rejected') await t.run("UPDATE commissions SET status='available',payout_id=NULL WHERE payout_id=?", [p.id]);
    else throw new HttpError(400, 'status inválido');
    await t.run('UPDATE payouts SET status=?,processed_at=now() WHERE id=?', [c.body.status, p.id]);
    await audit(t, c.user.id, 'admin.payout', { id: p.id, status: c.body.status }, c.ip); return { ok: true };
  }));
  A('GET', '/api/admin/cards', list('SELECT c.id,c.brand,c.last4,c.status,c.created_at,u.email FROM cards c JOIN users u ON u.id=c.user_id ORDER BY c.id DESC LIMIT 300'));
  A('PATCH', '/api/admin/cards/:id', async (c) => {
    const k = await db.get('SELECT * FROM cards WHERE id=?', [c.params.id]);
    if (!k || !['active', 'frozen', 'cancelled'].includes(c.body.status)) throw new HttpError(400, 'Requisição inválida');
    await issuer.setStatus(k.issuer_ref, c.body.status); // bloqueio é feito no emissor primeiro
    await db.run('UPDATE cards SET status=? WHERE id=?', [c.body.status, k.id]); await audit(db, c.user.id, 'admin.card_status', { id: k.id, status: c.body.status }, c.ip); return { ok: true };
  });
  A('GET', '/api/admin/logs', list('SELECT a.id,a.action,a.details,a.ip,a.created_at,u.email FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 300'));
  A('GET', '/api/admin/settings', async () => { const px = await pixCfg(); return { commission_percent: await rate(), min_payout_cents: await minPayout(), pix_key: px.key, pix_name: px.name, pix_city: px.city }; });
  A('PUT', '/api/admin/settings', async (c) => {
    const pc = c.body.commission_percent === undefined ? undefined : Number(c.body.commission_percent), mp = c.body.min_payout_cents === undefined ? undefined : Number(c.body.min_payout_cents);
    if ((pc !== undefined && !(pc >= 0 && pc <= 50)) || (mp !== undefined && (!Number.isInteger(mp) || mp < 0))) throw new HttpError(400, 'Valores inválidos');
    const pk = c.body.pix_key === undefined ? undefined : String(c.body.pix_key).trim(), key = pk ? pixKey(pk) : ''; // pix_key ausente = não mexe; vazio = desliga o Pix direto
    if (pk && !key) throw new HttpError(400, 'Chave Pix inválida (use aleatória, e-mail, +55 celular, CPF ou CNPJ)');
    const sql = 'INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value';
    if (pc !== undefined) await db.run(sql, ['commission_percent', String(pc)]);
    if (mp !== undefined) await db.run(sql, ['min_payout_cents', String(mp)]);
    if (pk !== undefined) { // nome e cidade só mudam se vierem; sem eles valem os padrões
      await db.run(sql, ['pix_key', key]);
      if (c.body.pix_name !== undefined) await db.run(sql, ['pix_name', pixText(c.body.pix_name, 25, 'RAUL SANTOS STORE')]);
      if (c.body.pix_city !== undefined) await db.run(sql, ['pix_city', pixText(c.body.pix_city, 15, 'BRASIL')]);
    }
    await audit(db, c.user.id, 'admin.settings', c.body, c.ip); return { ok: true };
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
    let raw = req.body; // na Vercel o corpo já vem lido/parseado em req.body
    if (raw === undefined || raw === null) {
      const chunks = []; let n = 0;
      for await (const ch of req) { n += ch.length; if (n > 1e5) throw new HttpError(413, 'Corpo muito grande'); chunks.push(ch); }
      if (!n) return {};
      raw = Buffer.concat(chunks);
    }
    if (Buffer.isBuffer(raw) || typeof raw === 'string') { if (!raw.length) return {}; try { raw = JSON.parse(raw); } catch { throw new HttpError(400, 'JSON inválido'); } }
    return raw && typeof raw === 'object' ? raw : {};
  }
  const PGERR = { 23505: [409, 'Registro duplicado'], '22P02': [400, 'Parâmetro inválido'], 22003: [400, 'Valor fora do limite'], 23514: [409, 'Operação não permitida'], 23503: [409, 'Referência inválida'] };
  return async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Método não permitido');
        let f = normalize(join(PUB, url.pathname === '/' ? 'index.html' : url.pathname));
        if (!f.startsWith(PUB) || !existsSync(f) || !statSync(f).isFile()) f = join(PUB, 'index.html');
        return send(res, 200, readFileSync(f), { 'Content-Type': MIME[extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      }
      const h = req.headers;
      const ip = (config.trustProxy && (h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0].trim())) || req.socket.remoteAddress;
      const c = { req, url, ip, headers: {}, headers_in: h, params: {}, body: {} };
      const rt = routes.find((r) => r.m === req.method && r.re.test(url.pathname));
      if (!rt) throw new HttpError(404, 'Rota não encontrada');
      c.params = { ...url.pathname.match(rt.re).groups };
      if (req.method !== 'GET') {
        const o = h.origin, host = (config.trustProxy && h['x-forwarded-host']) || h.host;
        if (o && new URL(o).host !== host) throw new HttpError(403, 'Origem não permitida');
        if (!/application\/json/.test(h['content-type'] || '') && Number(h['content-length'] || 0) > 0) throw new HttpError(415, 'Use application/json');
        c.body = await readBody(req);
      }
      if (rt.auth) {
        c.sess = /(?:^|;\s*)rs_session=([a-f0-9]+)/.exec(h.cookie || '')?.[1];
        const row = c.sess && await db.get('SELECT u.*,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?', [sha(c.sess)]);
        if (!row || row.expires_at < Date.now()) throw new HttpError(401, 'Não autenticado');
        c.user = row;
        if (rt.auth === 'admin' && row.role !== 'admin') throw new HttpError(403, 'Acesso negado');
        if (req.method !== 'GET' && row.status !== 'active' && !url.pathname.endsWith('/logout')) throw new HttpError(403, 'Conta bloqueada');
      }
      const out = await rt.h(c);
      send(res, 200, out ?? { ok: true }, c.headers);
    } catch (e) {
      const mapped = !(e instanceof HttpError) && PGERR[e.code];
      if (!(e instanceof HttpError) && !mapped) console.error(e);
      send(res, e.status || mapped?.[0] || 500, { error: e instanceof HttpError ? e.message : mapped?.[1] || 'Erro interno' });
    }
  };
}
