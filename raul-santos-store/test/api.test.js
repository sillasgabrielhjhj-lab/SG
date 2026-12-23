import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import pg from 'pg';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loadConfig, bootstrapAdmin } from '../server/config.js';
import { brcode, pixKey } from '../server/providers.js';

// Doubles de teste dos serviços externos (provedor Pix e emissor). Só existem aqui, nunca no produto.
const PIXKEY = '11111111-2222-4333-8444-555555555555'; let pixMode = 'ok'; // pixMode: ok | wrongkey | wrongamount | badcrc | nocode
const crc16 = (x) => { let c = 0xffff; for (const ch of Buffer.from(x)) { c ^= ch << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c.toString(16).toUpperCase().padStart(4, '0'); };
const tl = (id, v) => id + String(v.length).padStart(2, '0') + v;
const br = (key, amount) => { const q = tl('00', '01') + tl('26', tl('00', 'br.gov.bcb.pix') + tl('01', key)) + tl('52', '0000') + tl('53', '986') + tl('54', amount.toFixed(2)) + tl('58', 'BR') + tl('59', 'RAUL SANTOS STORE') + tl('60', 'SAO PAULO') + tl('62', tl('05', '***')) + '6304'; return q + crc16(q); };
const pixCode = (amount) => { if (pixMode === 'nocode') return undefined; const c = br(pixMode === 'wrongkey' ? 'aaaaaaaa-0000-4000-8000-000000000000' : PIXKEY, pixMode === 'wrongamount' ? amount + 1 : amount); return pixMode === 'badcrc' ? c.slice(0, -1) + (c.endsWith('0') ? '1' : '0') : c; };
const payments = new Map(), idem = new Map(), cardReqs = []; let nextId = 1000, issued = 0, issuerMode = 'ok'; // issuerMode: ok | refuse (422) | down (503)
const listen = (h) => new Promise((r) => { const s = http.createServer(h); s.listen(0, () => r(s)); });
const jsonBody = async (req) => { let b = ''; for await (const c of req) b += c; return b ? JSON.parse(b) : {}; };
const ext = await listen(async (req, res) => {
  const out = (o, st = 200) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.method === 'POST' && req.url === '/v1/payments') { const b = await jsonBody(req); const id = nextId++; payments.set(String(id), { id, status: 'pending', transaction_amount: b.transaction_amount, external_reference: b.external_reference });
    return out({ ...payments.get(String(id)), date_of_expiration: null, point_of_interaction: { transaction_data: { qr_code: pixCode(b.transaction_amount), qr_code_base64: 'AAAA' } } }, 201); }
  const m = req.url.match(/^\/v1\/payments\/(\d+)$/); if (m && payments.has(m[1])) return out(payments.get(m[1]));
  if (req.method === 'POST' && req.url === '/cards') {
    cardReqs.push(await jsonBody(req));
    if (issuerMode === 'refuse') return out({ error: 'recusado' }, 422);
    if (issuerMode === 'down') return out({ error: 'indisponível' }, 503);
    const k = req.headers['idempotency-key']; // emissor idempotente: mesma chave => mesmo cartão
    if (!idem.has(k)) { issued++; idem.set(k, { id: 'card_' + issued, last4: String(1000 + issued), brand: 'visa', exp_month: 12, exp_year: 2030 }); }
    return out(idem.get(k), 201);
  }
  if (req.method === 'PATCH' && req.url.startsWith('/cards/')) return out({ ok: true });
  out({}, 404);
});
const base = `http://127.0.0.1:${ext.address().port}`;
const SECRET = 'whsec';
// Por padrão roda em Postgres embutido (PGlite). TEST_DATABASE_URL=postgres://... roda num Postgres real (APAGA o schema public!).
const TEST_URL = process.env.TEST_DATABASE_URL || '';
if (TEST_URL) { const c = new pg.Client({ connectionString: TEST_URL }); await c.connect(); await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public'); await c.end(); }
const cfg = { ...loadConfig({ DATABASE_URL: TEST_URL, DB_PATH: 'memory://', ADMIN_EMAIL: 'admin@t.com', ADMIN_PASSWORD: 'senha-admin-123', MP_ACCESS_TOKEN: 'tok', MP_WEBHOOK_SECRET: SECRET, PIX_KEY: PIXKEY, MP_API_BASE: base, CARD_ISSUER_URL: base, CARD_ISSUER_KEY: 'k', REGISTER_LIMIT_PER_HOUR: '1000' }) };
const db = await openDb(cfg); await bootstrapAdmin(db, cfg);
const srv = await listen(createApp({ db, config: cfg })); const API = `http://127.0.0.1:${srv.address().port}/api`;
after(async () => { srv.close(); ext.close(); await db.close(); });

class Client {
  cookie = ''; base = API;
  async call(method, path, body, headers = {}) {
    const r = await fetch(this.base + path, { method, headers: { 'Content-Type': 'application/json', ...(this.cookie && { cookie: this.cookie }), ...headers }, body: body && JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    return { status: r.status, data: await r.json() };
  }
}
const pw = 'senha-longa-123';
const mk = async (email, ref) => { const c = new Client(); const r = await c.call('POST', '/auth/register', { name: 'User ' + email, email, password: pw, ref }); assert.equal(r.status, 200); return c; };
const admin = new Client(); const bal = async (c) => (await c.call('GET', '/me')).data.balance_cents;
const webhook = (id, good = true) => fetch(`${API}/webhooks/mercadopago?data.id=${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-request-id': 'r1', 'x-signature': `ts=1,v1=${good ? crypto.createHmac('sha256', SECRET).update(`id:${id};request-id:r1;ts:1;`).digest('hex') : 'bad'}` }, body: '{}' });
async function fund(c, cents) {
  const d = (await c.call('POST', '/deposits', { amount_cents: cents }, { 'Idempotency-Key': crypto.randomUUID() })).data;
  payments.get(d.provider_ref).status = 'approved'; assert.equal((await webhook(d.provider_ref)).status, 200); return d;
}

const kyc = async (email) => { const id = (await admin.call('GET', '/admin/users')).data.find((x) => x.email === email).id; await admin.call('PATCH', '/admin/users/' + id, { kyc_status: 'approved' }); };
const card = (o = {}) => ({ kind: 'mix', name: 'Visa Platinum Virtual', price_cents: 5000, brand: 'Visa', category: 'Platinum', card_type: 'virtual', issuer_product: 'visa-plat-v', ...o });
const K = () => ({ 'Idempotency-Key': crypto.randomUUID() });
const buy = (c, pid, key = crypto.randomUUID()) => c.call('POST', '/mix/orders', { product_id: pid }, { 'Idempotency-Key': key });
const stock = async (pid) => (await db.get('SELECT stock FROM products WHERE id=?', [pid])).stock;

before(async () => {
  assert.equal((await admin.call('POST', '/auth/login', { email: 'admin@t.com', password: 'senha-admin-123' })).status, 200);
  await admin.call('POST', '/admin/products', { kind: 'unit', name: 'Unidade A', price_cents: 1000, stock: 5 });
  await admin.call('POST', '/admin/products', card({ name: 'MIX 1' }));
});

test('auth: senha curta, e-mail duplicado, login errado, rotas protegidas', async () => {
  const c = new Client();
  assert.equal((await c.call('POST', '/auth/register', { name: 'A B', email: 'a@a.com', password: 'curta' })).status, 400);
  await mk('dup@t.com'); assert.equal((await c.call('POST', '/auth/register', { name: 'A B', email: 'dup@t.com', password: pw })).status, 409);
  assert.equal((await c.call('POST', '/auth/login', { email: 'dup@t.com', password: 'errada-errada' })).status, 401);
  assert.equal((await c.call('GET', '/me')).status, 401);
  const u = await mk('plain@t.com'); assert.equal((await u.call('GET', '/admin/users')).status, 403);
});
test('saldo começa em zero e compra sem saldo é recusada', async () => {
  const u = await mk('zero@t.com'); assert.equal(await bal(u), 0);
  assert.equal((await u.call('POST', '/orders', { product_id: 1, qty: 1 }, K())).status, 402);
});
test('recarga: webhook inválido não credita; válido credita uma única vez (inclusive concorrente)', async () => {
  const u = await mk('rec@t.com');
  const d = (await u.call('POST', '/deposits', { amount_cents: 2500 }, { 'Idempotency-Key': 'same-key-123' })).data;
  const d2 = (await u.call('POST', '/deposits', { amount_cents: 2500 }, { 'Idempotency-Key': 'same-key-123' })).data;
  assert.equal(d.id, d2.id, 'mesma chave => mesmo depósito'); assert.equal(payments.size >= 1, true);
  assert.equal((await webhook(d.provider_ref, false)).status, 401); assert.equal(await bal(u), 0);
  assert.equal((await webhook(d.provider_ref)).status, 200); assert.equal(await bal(u), 0, 'pagamento ainda pendente no provedor');
  payments.get(d.provider_ref).status = 'approved';
  await Promise.all([1, 2, 3, 4, 5].map(() => webhook(d.provider_ref)));
  assert.equal(await bal(u), 2500); assert.equal((await u.call('GET', '/deposits/' + d.id)).data.status, 'confirmed');
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM ledger WHERE type='deposit' AND user_id=?", [d.user_id])).n, 1);
});
test('valor divergente do provedor vai para análise e não credita', async () => {
  const u = await mk('div@t.com'); const d = (await u.call('POST', '/deposits', { amount_cents: 1000 }, { 'Idempotency-Key': 'k-div-12345' })).data;
  Object.assign(payments.get(d.provider_ref), { status: 'approved', transaction_amount: 99 }); await webhook(d.provider_ref);
  assert.equal(await bal(u), 0); assert.equal((await u.call('GET', '/deposits/' + d.id)).data.status, 'review');
});
test('IDOR: usuário não lê depósito de outro', async () => {
  const a = await mk('ida@t.com'), b = await mk('idb@t.com'); const d = (await a.call('POST', '/deposits', { amount_cents: 1000 }, { 'Idempotency-Key': 'k-idor-1234' })).data;
  assert.equal((await b.call('GET', '/deposits/' + d.id)).status, 404);
});
test('compra de unidade: debita, baixa estoque, registra histórico e dashboard real', async () => {
  const u = await mk('buy@t.com'); await fund(u, 5000);
  const o = (await u.call('POST', '/orders', { product_id: 1, qty: 2 }, K())).data; assert.equal(o.total_cents, 2000);
  assert.equal(await bal(u), 3000); assert.equal((await db.get('SELECT stock FROM products WHERE id=1')).stock, 3);
  const d = (await u.call('GET', '/dashboard')).data; assert.equal(d.units_bought, 2); assert.equal(d.recent_purchases.length, 1);
  assert.equal((await u.call('POST', '/orders', { product_id: 1, qty: 4 }, K())).status, 409, 'estoque insuficiente');
});
test('MIX/admin: cadastro de cartão valida os campos, recusa número de cartão, edita e remove', async () => {
  for (const b of [card({ brand: 'Foo' }), card({ category: '' }), card({ card_type: 'x' }), card({ issuer_product: '' }), card({ price_cents: 0 }), card({ description: 'cartão 4242 4242 4242 4242 val 12/30' })])
    assert.equal((await admin.call('POST', '/admin/products', b)).status, 400);
  const id = (await admin.call('POST', '/admin/products', card({ name: 'Mastercard Black Pré-pago', brand: 'Mastercard', category: 'Black', card_type: 'prepaid', stock: 3 }))).data.id;
  const u = await mk('cat@t.com'), list = async () => (await u.call('GET', '/products?kind=mix')).data;
  const p = (await list()).find((x) => x.id === id);
  assert.deepEqual([p.brand, p.category, p.card_type, p.price_cents, p.stock, p.available], ['Mastercard', 'Black', 'prepaid', 5000, 3, true]); assert.equal('issuer_product' in p, false);
  assert.equal((await admin.call('PUT', '/admin/products/' + id, card({ name: 'MC Black', brand: 'Mastercard', category: 'Black', card_type: 'prepaid', price_cents: 6000, stock: 0 }))).status, 200);
  const q = (await list()).find((x) => x.id === id); assert.deepEqual([q.price_cents, q.available], [6000, false], 'estoque zerado = indisponível');
  assert.equal((await admin.call('PUT', '/admin/products/' + id, { kind: 'unit', name: 'Unidade X', price_cents: 100 })).status, 200, 'cartão antigo vira produto de entrega manual'); assert.equal((await list()).some((x) => x.id === id), false, 'sai da lista de cartões');
  assert.equal((await admin.call('DELETE', '/admin/products/' + id)).status, 200);
  assert.equal((await list()).some((x) => x.id === id), false); assert.equal((await admin.call('GET', '/admin/products')).data.some((x) => x.id === id), false);
  assert.equal((await u.call('POST', '/admin/products', card())).status, 403);
});
test('MIX/compra: exige emissor, KYC e saldo; debita, emite no emissor, vincula o cartão e atualiza o histórico', async () => {
  const pid = (await admin.call('POST', '/admin/products', card({ stock: 2 }))).data.id, pid2 = (await admin.call('POST', '/admin/products', card({ name: 'Outro' }))).data.id;
  const u = await mk('cc1@t.com'), n0 = issued;
  assert.equal((await buy(u, pid)).status, 403, 'sem KYC'); await kyc('cc1@t.com');
  assert.equal((await buy(u, pid)).status, 402, 'sem saldo'); assert.equal((await buy(u, 999999)).status, 404); assert.equal(issued, n0, 'nada é emitido sem pagamento');
  await fund(u, 12000);
  const r = await buy(u, pid); assert.equal(r.status, 200);
  assert.deepEqual([r.data.status, r.data.brand, r.data.total_cents], ['completed', 'visa', 5000]); assert.match(r.data.last4, /^\d{4}$/);
  assert.deepEqual([await bal(u), await stock(pid)], [7000, 1]);
  const rq = cardReqs.at(-1); assert.deepEqual([rq.product, rq.type, rq.holder_name], ['visa-plat-v', 'virtual', 'User cc1@t.com']);
  const h = (await u.call('GET', '/orders?kind=mix')).data; assert.deepEqual([h.length, h[0].status, h[0].last4], [1, 'completed', r.data.last4]);
  const cs = (await u.call('GET', '/cards')).data.cards; assert.equal(cs.length, 1); assert.equal(Object.keys(cs[0]).some((k) => /pan|cvv|number/i.test(k)), false);
  assert.equal((await u.call('POST', '/cards', {}, { 'Idempotency-Key': 'card-key-1234' })).status, 409, 'sem emissão avulsa');
  assert.equal((await u.call('POST', '/orders', { product_id: pid, qty: 1 }, K())).status, 404, 'cartão não passa pela compra de unidade');
  await admin.call('DELETE', '/admin/products/' + pid); assert.equal((await u.call('GET', '/orders?kind=mix')).data[0].product_name, 'Visa Platinum Virtual', 'histórico preservado');
  const off = await listen(createApp({ db, config: { ...cfg, issuer: { url: '', key: '' } } }));
  const x = await fetch(`http://127.0.0.1:${off.address().port}/api/mix/orders`, { method: 'POST', headers: { cookie: u.cookie, 'Content-Type': 'application/json', 'Idempotency-Key': 'k-off-12345' }, body: JSON.stringify({ product_id: pid2 }) });
  assert.equal(x.status, 503); assert.equal(await bal(u), 7000, 'sem emissor nada é cobrado'); off.close();
});
test('MIX/emissor: recusa estorna e devolve o estoque; indisponibilidade segue em andamento e conclui sem duplicar', async () => {
  const pid = (await admin.call('POST', '/admin/products', card({ stock: 5 }))).data.id;
  const u = await mk('cc2@t.com'); await kyc('cc2@t.com'); await fund(u, 10000);
  issuerMode = 'refuse'; let r = await buy(u, pid);
  assert.deepEqual([r.data.status, await bal(u), await stock(pid)], ['cancelled', 10000, 5], 'recusa definitiva: estorno + estoque de volta');
  issuerMode = 'down'; r = await buy(u, pid);
  assert.deepEqual([r.data.status, await bal(u)], ['processing', 5000], 'emissor fora do ar: valor retido e pedido em andamento');
  issuerMode = 'ok'; const n = issued;
  assert.equal((await admin.call('POST', `/admin/orders/${r.data.id}/retry`)).status, 200);
  assert.deepEqual([(await u.call('GET', '/orders?kind=mix')).data.find((x) => x.id === r.data.id).status, issued], ['completed', n + 1]);
  assert.equal((await admin.call('POST', `/admin/orders/${r.data.id}/retry`)).status, 409, 'já concluído'); assert.equal(issued, n + 1);
  issuerMode = 'down'; const r2 = await buy(u, pid); assert.equal(r2.data.status, 'processing'); issuerMode = 'ok';
  assert.equal((await admin.call('PATCH', '/admin/orders/' + r2.data.id, { status: 'completed' })).status, 409, 'admin não conclui cartão sem emissão');
  const st = async () => (await u.call('GET', '/orders?kind=mix')).data.find((x) => x.id === r2.data.id).status;
  assert.equal(await st(), 'processing', 'ainda dentro da janela de 15s');
  await db.run("UPDATE orders SET updated_at=now()-interval '1 minute' WHERE id=?", [r2.data.id]);
  assert.equal(await st(), 'completed', 'reprocessado automaticamente ao abrir o histórico');
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM cards WHERE user_id=(SELECT id FROM users WHERE email='cc2@t.com')")).n, 2);
  await fund(u, 5000); issuerMode = 'down'; const r3 = await buy(u, pid); issuerMode = 'ok'; const s0 = await stock(pid);
  assert.equal((await admin.call('PATCH', '/admin/orders/' + r3.data.id, { status: 'cancelled' })).status, 200);
  assert.deepEqual([await bal(u), await stock(pid)], [5000, s0 + 1], 'cancelamento do admin estorna e repõe o estoque');
});
test('MIX/compra repetida (mesma Idempotency-Key) ou simultânea cobra uma vez; corrida por estoque', async () => {
  const pid = (await admin.call('POST', '/admin/products', card({ stock: 1 }))).data.id;
  const u = await mk('cc3@t.com'); await kyc('cc3@t.com'); await fund(u, 20000);
  const key = crypto.randomUUID(), n = issued, rs = await Promise.all([1, 2, 3].map(() => buy(u, pid, key)));
  assert.deepEqual(rs.map((r) => r.status), [200, 200, 200]); assert.equal(new Set(rs.map((r) => r.data.id)).size, 1);
  assert.deepEqual([await bal(u), issued], [15000, n + 1]);
  assert.equal((await buy(u, pid)).status, 409, 'estoque esgotado'); assert.equal(await bal(u), 15000);
  const p2 = (await admin.call('POST', '/admin/products', card({ stock: 1 }))).data.id, bs = [];
  for (let i = 0; i < 4; i++) { const b = await mk(`cc4${i}@t.com`); await kyc(`cc4${i}@t.com`); await fund(b, 6000); bs.push(b); }
  const out = await Promise.all(bs.map((b) => buy(b, p2)));
  assert.deepEqual(out.map((r) => r.status).sort(), [200, 409, 409, 409]);
  assert.equal((await Promise.all(bs.map(bal))).reduce((a, b) => a + b, 0), 4 * 6000 - 5000, 'só um comprador foi cobrado');
});
test('sem provedor de pagamentos a recarga responde 503', async () => {
  const u = await mk('nopay@t.com'), off = await listen(createApp({ db, config: { ...cfg, mp: { ...cfg.mp, token: '' } } }));
  const r = await fetch(`http://127.0.0.1:${off.address().port}/api/deposits`, { method: 'POST', headers: { cookie: u.cookie, 'Content-Type': 'application/json' }, body: '{"amount_cents":1000}' });
  assert.equal(r.status, 503); off.close();
});
test('afiliados: indicação, comissão, saque e pagamento', async () => {
  const a = await mk('aff@t.com'); const code = (await a.call('POST', '/affiliate', { pix_key: 'aff@pix' })).data.code;
  const r = await mk('ref@t.com', code); await kyc('ref@t.com'); await fund(r, 20000);
  const ro = (await r.call('POST', '/orders', { product_id: 1, qty: 1 }, K())).data; // 1000 => 100, mas só depois que o administrador entregar
  let af = (await a.call('GET', '/affiliate')).data; assert.equal(af.referrals.length, 1); assert.equal(af.available_cents, 0, 'sem comissão antes da entrega');
  assert.equal((await admin.call('PATCH', '/admin/orders/' + ro.id, { status: 'completed', note: 'entregue' })).status, 200);
  af = (await a.call('GET', '/affiliate')).data; assert.equal(af.available_cents, 100);
  assert.equal((await buy(r, 2)).data.status, 'completed'); // cartão de 5000 => comissão de 500 no momento da emissão
  af = (await a.call('GET', '/affiliate')).data; assert.equal(af.available_cents, 600);
  assert.equal((await a.call('POST', '/affiliate/payouts')).status, 409, 'abaixo do mínimo');
  await admin.call('PUT', '/admin/settings', { commission_percent: 10, min_payout_cents: 500 });
  const p = (await a.call('POST', '/affiliate/payouts')).data; assert.equal(p.amount_cents, 600);
  await admin.call('PATCH', '/admin/payouts/' + p.id, { status: 'paid' });
  af = (await a.call('GET', '/affiliate')).data; assert.equal(af.payouts[0].status, 'paid'); assert.equal(af.available_cents, 0);
});
test('usuário bloqueado não opera; logs registram operações', async () => {
  const u = await mk('blk@t.com'); const id = (await admin.call('GET', '/admin/users')).data.find((x) => x.email === 'blk@t.com').id;
  await admin.call('PATCH', '/admin/users/' + id, { status: 'blocked' }); assert.equal((await u.call('GET', '/me')).status, 401);
  const logs = (await admin.call('GET', '/admin/logs')).data.map((l) => l.action); for (const a of ['user.register', 'deposit.confirmed', 'order.created', 'card_order.completed', 'card_order.refused', 'admin.product_create', 'admin.product_delete']) assert.ok(logs.includes(a), a);
});
test('CSRF: origem diferente é rejeitada', async () => {
  const r = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.com' }, body: '{}' });
  assert.equal(r.status, 403);
});

test('concorrência: gasto duplo, corrida por estoque e saque duplicado', async () => {
  const pid = (await admin.call('POST', '/admin/products', { kind: 'unit', name: 'Race', price_cents: 1000, stock: 10 })).data.id;
  const u = await mk('race@t.com'); await fund(u, 1000);
  const rs = await Promise.all([1, 2, 3, 4, 5].map(() => u.call('POST', '/orders', { product_id: pid, qty: 1 }, K())));
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 402, 402, 402, 402], 'saldo de 1 compra => 1 pedido'); assert.equal(await bal(u), 0);

  const last = (await admin.call('POST', '/admin/products', { kind: 'unit', name: 'Ultima', price_cents: 100, stock: 1 })).data.id;
  const buyers = []; for (let i = 0; i < 5; i++) { const b = await mk(`stk${i}@t.com`); await fund(b, 1000); buyers.push(b); }
  const sr = await Promise.all(buyers.map((b) => b.call('POST', '/orders', { product_id: last, qty: 1 }, K())));
  assert.deepEqual(sr.map((r) => r.status).sort(), [200, 409, 409, 409, 409]); assert.equal((await db.get('SELECT stock FROM products WHERE id=?', [last])).stock, 0);
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM orders WHERE product_id=? AND status<>'cancelled'", [last])).n, 1);

  const aff = await mk('aff2@t.com'); const code = (await aff.call('POST', '/affiliate', { pix_key: 'p@x' })).data.code;
  const ref = await mk('ref2@t.com', code); await fund(ref, 2000); await ref.call('POST', '/orders', { product_id: pid, qty: 1 }, K()).catch(() => {});
  await ref.call('POST', '/orders', { product_id: (await admin.call('POST', '/admin/products', { kind: 'unit', name: 'Comissao', price_cents: 2000, stock: null })).data.id, qty: 1 }, K());
  for (const o of (await ref.call('GET', '/orders?kind=unit')).data) await admin.call('PATCH', '/admin/orders/' + o.id, { status: 'completed', note: 'entregue' }); // comissão só na entrega
  await admin.call('PUT', '/admin/settings', { commission_percent: 10, min_payout_cents: 100 });
  const pr = await Promise.all([aff.call('POST', '/affiliate/payouts'), aff.call('POST', '/affiliate/payouts'), aff.call('POST', '/affiliate/payouts')]);
  assert.deepEqual(pr.map((r) => r.status).sort(), [200, 409, 409], 'cliques simultâneos => 1 saque');
  assert.equal((await db.get('SELECT COUNT(*)::int AS n FROM payouts WHERE affiliate_id=(SELECT id FROM users WHERE email=?)', ['aff2@t.com'])).n, 1);
});

test('pedidos com entrega manual: compra, duplicidade, entrega, notificação, privacidade e reembolso', async () => {
  const pid = (await admin.call('POST', '/admin/products', { kind: 'unit', name: 'Licença Pro', price_cents: 1500, stock: 3 })).data.id;
  const a = await mk('ped-a@t.com'), b = await mk('ped-b@t.com'); await fund(a, 10000);
  const stock = async () => (await db.get('SELECT stock FROM products WHERE id=?', [pid])).stock;
  const P = (id, status, note) => admin.call('PATCH', '/admin/orders/' + id, { status, note }), num = (id) => 'PD-' + String(id).padStart(6, '0');
  // chave de idempotência obrigatória; sem saldo não cria pedido nem baixa estoque
  assert.equal((await a.call('POST', '/orders', { product_id: pid, qty: 1 })).status, 400);
  assert.equal((await b.call('POST', '/orders', { product_id: pid, qty: 1 }, K())).status, 402); assert.equal(await stock(), 3);
  // compra: debita, baixa estoque e cria o pedido aguardando entrega; cliques repetidos/simultâneos com a mesma chave => 1 pedido e 1 cobrança
  const key = K(), rs = await Promise.all([1, 2, 3, 4].map(() => a.call('POST', '/orders', { product_id: pid, qty: 1 }, key)));
  assert.ok(rs.every((r) => r.status === 200 && r.data.id === rs[0].data.id)); const o1 = rs[0].data;
  assert.equal(o1.status, 'pending'); assert.equal(o1.total_cents, 1500); assert.equal(await bal(a), 8500); assert.equal(await stock(), 2);
  assert.equal((await a.call('POST', '/orders', { product_id: pid, qty: 2 }, key)).status, 409, 'mesma chave, outra compra');
  // privacidade: outro cliente não vê o pedido; a gestão é só do administrador
  assert.equal((await b.call('GET', '/orders?kind=unit')).data.length, 0);
  assert.equal((await a.call('GET', '/orders?kind=unit')).data[0].admin_note, null);
  for (const c of [a, b]) for (const [m, p, body] of [['GET', '/admin/orders'], ['GET', '/admin/orders/' + o1.id], ['PATCH', '/admin/orders/' + o1.id, { status: 'completed', note: 'x' }], ['GET', '/admin/order-stats']]) assert.equal((await c.call(m, p, body)).status, 403, m + ' ' + p);
  // admin: filtros, contadores e detalhe com a identificação do cliente
  assert.ok((await admin.call('GET', '/admin/order-stats')).data.pending >= 1);
  const row = (await admin.call('GET', '/admin/orders?kind=unit&status=pending')).data.find((r) => r.id === o1.id);
  assert.equal(row.email, 'ped-a@t.com'); assert.equal(row.name, 'User ped-a@t.com'); assert.equal(row.total_cents, 1500);
  assert.equal((await admin.call('GET', '/admin/orders?kind=unit&status=completed')).data.some((r) => r.id === o1.id), false);
  let det = (await admin.call('GET', '/admin/orders/' + o1.id)).data; assert.equal(det.email, 'ped-a@t.com'); assert.deepEqual(det.events.map((e) => e.to_status), ['pending']);
  assert.equal((await admin.call('GET', '/admin/orders/99999999')).status, 404);
  // entrega: conteúdo obrigatório e nunca número de cartão; transições inválidas são recusadas
  assert.equal((await P(o1.id, 'completed', '')).status, 400);
  assert.equal((await P(o1.id, 'completed', 'cartão 4111 1111 1111 1111')).status, 400);
  assert.equal((await P(o1.id, 'foo', 'x')).status, 409);
  assert.equal((await P(o1.id, 'processing')).status, 200);
  assert.equal((await P(o1.id, 'completed', 'LICENÇA: ABCD-EFGH-IJKL\nbaixe em https://exemplo.com/x')).status, 200);
  assert.equal((await P(o1.id, 'cancelled', 'tarde')).status, 409, 'entregue não cancela');
  assert.equal((await P(o1.id, 'completed', 'outra')).status, 409, 'entrega única');
  // o cliente vê o conteúdo e recebe os avisos (sem o conteúdo); só o dono os lê, uma vez
  const mine = (await a.call('GET', '/orders?kind=unit')).data[0];
  assert.equal(mine.status, 'completed'); assert.match(mine.admin_note, /ABCD-EFGH/); assert.ok(mine.delivered_at);
  const ns = (await a.call('GET', '/notifications')).data;
  assert.deepEqual(ns.map((n) => n.title), [`Pedido ${num(o1.id)} em processamento`, `Pedido ${num(o1.id)} entregue`]);
  assert.ok(ns.every((n) => !n.body.includes('ABCD')));
  assert.equal((await b.call('GET', '/notifications')).data.length, 0);
  await b.call('POST', '/notifications/read', { upto: ns[1].id }); assert.equal((await a.call('GET', '/notifications')).data.length, 2, 'outro cliente não marca como lida');
  await a.call('POST', '/notifications/read', { upto: ns[1].id }); assert.equal((await a.call('GET', '/notifications')).data.length, 0);
  // histórico de status e auditoria (sem o conteúdo da entrega)
  det = (await admin.call('GET', '/admin/orders/' + o1.id)).data; assert.deepEqual(det.events.map((e) => e.to_status), ['pending', 'processing', 'completed']);
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM audit_logs WHERE action='admin.order_status' AND details LIKE '%ABCD%'")).n, 0);
  assert.ok((await db.get("SELECT COUNT(*)::int AS n FROM audit_logs WHERE action='admin.order_status'")).n >= 2);
  // cancelamento: reembolsa uma única vez, devolve o estoque e avisa o cliente
  const before = await bal(a), o2 = (await a.call('POST', '/orders', { product_id: pid, qty: 2 }, K())).data;
  assert.equal(await bal(a), before - 3000); assert.equal(await stock(), 0);
  assert.equal((await P(o2.id, 'cancelled', 'Sem disponibilidade')).status, 200);
  assert.equal((await P(o2.id, 'cancelled', 'de novo')).status, 409); assert.equal((await P(o2.id, 'completed', 'x')).status, 409);
  assert.equal(await bal(a), before); assert.equal(await stock(), 2);
  const c2 = (await a.call('GET', '/orders?kind=unit')).data.find((r) => r.id === o2.id); assert.equal(c2.status, 'cancelled'); assert.equal(c2.admin_note, 'Sem disponibilidade');
  assert.match((await a.call('GET', '/notifications')).data[0].body, /reembolsados/);
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM ledger WHERE type='refund' AND ref_type='order' AND ref_id=?", [o2.id])).n, 1);
  await assert.rejects(db.run("INSERT INTO ledger(user_id,type,amount_cents,balance_after,ref_type,ref_id) VALUES(?,'refund',1,1,'order',?)", [det.user_id, o2.id]), 'o banco recusa um 2º reembolso');
});

test('formato Vercel: api/index.js com req.body já parseado (só com Postgres real)', { skip: !TEST_URL }, async () => {
  Object.assign(process.env, { DATABASE_URL: TEST_URL, ADMIN_EMAIL: 'admin@t.com', ADMIN_PASSWORD: 'senha-admin-123', VERCEL: '1' });
  const { default: vercelHandler } = await import('../api/index.js');
  const s = await listen(async (req, res) => { // emula os helpers da Vercel: o corpo é lido antes e entregue em req.body
    let b = ''; for await (const ch of req) b += ch; if (b) req.body = JSON.parse(b); await vercelHandler(req, res);
  });
  const url = `http://127.0.0.1:${s.address().port}/api`;
  const lg = await fetch(url + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '9.9.9.9' }, body: JSON.stringify({ email: 'admin@t.com', password: 'senha-admin-123' }) });
  assert.equal(lg.status, 200); assert.match(lg.headers.get('set-cookie'), /HttpOnly.*Secure|Secure.*HttpOnly/);
  const me = await fetch(url + '/me', { headers: { cookie: lg.headers.get('set-cookie').split(';')[0] } });
  assert.equal((await me.json()).role, 'admin');
  assert.equal((await fetch(url + '/inexistente')).status, 404);
  s.close();
});

test('Pix: o código devolvido é conferido (CRC, valor e chave de recebimento) antes de ser exibido', async () => {
  const { brcode } = await import('../server/providers.js');
  // exemplo oficial do Manual do Pix (BACEN): CRC 1D3D
  assert.deepEqual(brcode('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D'), { crcOk: true, key: '123e4567-e12b-12d1-a456-426655440000', amountCents: null });
  assert.equal(brcode('lixo'), null);
  const u = await mk('chave@t.com'); let n = 0;
  for (const [mode, why] of [['wrongkey', 'chave_divergente'], ['wrongamount', 'valor_divergente'], ['badcrc', 'codigo_invalido'], ['nocode', 'codigo_invalido']]) {
    pixMode = mode; const r = await u.call('POST', '/deposits', { amount_cents: 1500 }, { 'Idempotency-Key': 'k-bad-' + mode });
    assert.equal(r.status, 502, mode); assert.equal(JSON.stringify(r.data).includes(PIXKEY), false, 'não vaza a chave');
    const lg = (await admin.call('GET', '/admin/logs')).data.find((l) => l.action === 'deposit.invalid_code' && String(l.meta ?? l.details ?? '').includes(why)); assert.ok(lg, 'log ' + why); n++;
  }
  pixMode = 'ok';
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM deposits WHERE user_id=(SELECT id FROM users WHERE email='chave@t.com') AND status='failed'")).n, n);
  assert.equal((await u.call('GET', '/deposits')).data.filter((x) => x.status === 'pending').length, 0, 'nada pendente, nada exibido');
  assert.equal((await u.call('POST', '/deposits', { amount_cents: 1500 }, { 'Idempotency-Key': 'k-ok-chave' })).status, 200);
});
test('Pix ponta a ponta: QR + copia e cola, histórico, aprovação única, cancelada, estorno e painel admin', async () => {
  const s0 = (await admin.call('GET', '/admin/deposit-stats')).data, u = await mk('e2e@t.com');
  const a = (await u.call('POST', '/deposits', { amount_cents: 4000 }, { 'Idempotency-Key': 'k-e2e-0001' })).data;
  assert.equal(a.status, 'pending'); assert.ok(a.qr_code.startsWith('000201')); assert.ok(a.qr_code_base64); assert.equal(a.amount_cents, 4000); assert.ok(a.id);
  assert.equal(await bal(u), 0, 'abrir o QR não credita');
  assert.equal((await u.call('GET', '/deposits/' + a.id)).data.status, 'pending'); assert.equal(await bal(u), 0, 'consultar não credita');
  let h = (await u.call('GET', '/deposits')).data; assert.deepEqual(Object.keys(h[0]).sort(), ['amount_cents', 'confirmed_at', 'created_at', 'id', 'provider', 'provider_ref', 'status']);
  const s1 = (await admin.call('GET', '/admin/deposit-stats')).data; assert.equal(s1.pending, s0.pending + 1);
  // aprovado no provedor: o webhook autenticado credita; a conferência ao abrir o histórico também, sem duplicar
  payments.get(a.provider_ref).status = 'approved';
  await Promise.all([webhook(a.provider_ref), u.call('GET', '/deposits'), u.call('GET', '/deposits/' + a.id), webhook(a.provider_ref)]);
  assert.equal(await bal(u), 4000); assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM ledger WHERE type='deposit' AND ref_id=?", [a.id])).n, 1);
  await assert.rejects(db.run("INSERT INTO ledger(user_id,type,amount_cents,balance_after,ref_type,ref_id) VALUES(?,'deposit',4000,8000,'deposit',?)", [a.user_id, a.id]), 'o banco recusa crédito duplicado');
  assert.equal((await db.get('SELECT balance_cents FROM users WHERE id=?', [a.user_id])).balance_cents, 4000);
  // cancelada/expirada no provedor
  const b = (await u.call('POST', '/deposits', { amount_cents: 600 }, { 'Idempotency-Key': 'k-e2e-0002' })).data; payments.get(b.provider_ref).status = 'cancelled'; await webhook(b.provider_ref);
  assert.equal((await u.call('GET', '/deposits/' + b.id)).data.status, 'failed'); assert.equal(await bal(u), 4000);
  // estorno depois de aprovado: alerta para o admin, saldo não muda sozinho
  payments.get(a.provider_ref).status = 'refunded'; await webhook(a.provider_ref); assert.equal(await bal(u), 4000);
  const acts = (await admin.call('GET', '/admin/logs')).data.map((l) => l.action); for (const x of ['deposit.created', 'deposit.confirmed', 'deposit.failed', 'deposit.refund_alert']) assert.ok(acts.includes(x), x);
  const s2 = (await admin.call('GET', '/admin/deposit-stats')).data;
  assert.equal(Number(s2.received), Number(s0.received) + 4000); assert.equal(s2.approved, s0.approved + 1); assert.equal(s2.cancelled, s0.cancelled + 1); assert.equal(s2.pending, s0.pending);
  const all = (await admin.call('GET', '/admin/deposits')).data; const row = all.find((x) => x.id === a.id);
  assert.equal(row.email, 'e2e@t.com'); assert.equal(row.provider, 'mercadopago'); assert.equal(row.status, 'confirmed'); assert.ok(row.confirmed_at);
  assert.equal((await u.call('GET', '/admin/deposit-stats')).status, 403, 'cliente não vê o painel');
});

test('Pix direto (sem provedor): código com a chave do dono, aviso "já paguei", só o admin credita e uma única vez', async () => {
  // mesma base, app sem Mercado Pago: o modo "Pix direto" liga quando o admin cadastra a chave
  const off = await listen(createApp({ db, config: { ...cfg, mp: { ...cfg.mp, token: '' } } })), B = `http://127.0.0.1:${off.address().port}/api`;
  const as = (c) => Object.assign(new Client(), { cookie: c.cookie, base: B });
  const adm = as(admin), u = as(await mk('direto@t.com')), v = as(await mk('direto2@t.com'));
  const set = (b) => adm.call('PUT', '/admin/settings', { commission_percent: 10, min_payout_cents: 100, ...b });
  // normalização da chave
  assert.equal(pixKey('123E4567-E12B-12D1-A456-426655440000'), '123e4567-e12b-12d1-a456-426655440000'); assert.equal(pixKey('A@B.com'), 'a@b.com');
  assert.equal(pixKey('+5511999998888'), '+5511999998888'); assert.equal(pixKey('123.456.789-09'), '12345678909'); assert.equal(pixKey('abc'), null); assert.equal(pixKey('11999998888x'), null);
  // sem chave cadastrada: recarga desligada
  assert.equal((await u.call('POST', '/deposits', { amount_cents: 5000 }, K())).status, 503); assert.equal((await u.call('GET', '/me')).data.pix_mode, null);
  assert.equal((await u.call('GET', '/admin/settings')).status, 403, 'cliente não vê as configurações');
  assert.equal((await set({ pix_key: 'chave errada' })).status, 400);
  assert.equal((await set({ pix_key: PIXKEY, pix_name: 'Raul Santos Store ação', pix_city: 'São Paulo' })).status, 200);
  assert.equal((await set({})).status, 200); // salvar só comissão/saque não apaga a chave
  const cf = (await adm.call('GET', '/admin/settings')).data; assert.deepEqual([cf.pix_key, cf.pix_name, cf.pix_city], [PIXKEY, 'RAUL SANTOS STORE ACAO', 'SAO PAULO']);
  const me = (await u.call('GET', '/me')).data; assert.equal(me.pix_mode, 'manual'); assert.equal(me.payments_enabled, true);
  // gera o código com a chave, o valor, o nome e a cidade configurados; repetir a chave de idempotência não cria outro
  const r1 = await u.call('POST', '/deposits', { amount_cents: 5000 }, { 'Idempotency-Key': 'k-direto-0001' }), d = r1.data;
  assert.equal(r1.status, 200); assert.equal(d.provider, 'pix_direto'); assert.equal(d.status, 'pending'); assert.equal(d.provider_ref, null);
  assert.deepEqual(brcode(d.qr_code), { crcOk: true, key: PIXKEY, amountCents: 5000 });
  for (const x of ['5922RAUL SANTOS STORE ACAO', '6009SAO PAULO', 'RS' + d.id]) assert.ok(d.qr_code.includes(x), x);
  assert.equal((await u.call('POST', '/deposits', { amount_cents: 5000 }, { 'Idempotency-Key': 'k-direto-0001' })).data.id, d.id);
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM deposits WHERE client_key='k-direto-0001'")).n, 1);
  assert.equal(await bal(u), 0, 'gerar o código não credita');
  assert.equal((await v.call('GET', '/deposits/' + d.id)).status, 404, 'outro cliente não lê o depósito');
  // "Já paguei": só avisa o admin (vai para análise); é do dono, pode repetir e nunca credita
  assert.equal((await v.call('POST', `/deposits/${d.id}/paid`)).status, 404, 'outro cliente não mexe no depósito');
  const pr = await u.call('POST', `/deposits/${d.id}/paid`); assert.equal(pr.status, 200); assert.equal(pr.data.status, 'review');
  assert.equal((await u.call('POST', `/deposits/${d.id}/paid`)).data.status, 'review', 'repetir o aviso não dá erro');
  assert.equal(await bal(u), 0, 'dizer que pagou não credita');
  const dv = (await v.call('POST', '/deposits', { amount_cents: 700 }, K())).data; assert.equal(dv.status, 'pending');
  // só o admin confirma; concorrência credita uma única vez
  assert.equal((await u.call('PATCH', '/admin/deposits/' + d.id, { status: 'confirmed' })).status, 403);
  assert.equal((await adm.call('PATCH', '/admin/deposits/' + d.id, { status: 'paid' })).status, 400);
  const mpDep = (await (await mk('mp-dir@t.com')).call('POST', '/deposits', { amount_cents: 1000 }, K())).data;
  assert.equal((await adm.call('PATCH', '/admin/deposits/' + mpDep.id, { status: 'confirmed' })).status, 409, 'depósito do provedor não é confirmado à mão');
  const rs = await Promise.all([1, 2, 3].map(() => adm.call('PATCH', '/admin/deposits/' + d.id, { status: 'confirmed' })));
  assert.deepEqual(rs.map((x) => x.status).sort(), [200, 409, 409]); assert.equal(await bal(u), 5000);
  assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM ledger WHERE type='deposit' AND ref_id=?", [d.id])).n, 1);
  assert.equal((await adm.call('PATCH', '/admin/deposits/' + d.id, { status: 'failed' })).status, 409, 'confirmada não volta atrás');
  const nt = (await u.call('GET', '/notifications')).data; assert.ok(nt.some((n) => /aprovada/.test(n.title) && /R\$\s?50,00/.test(n.body)));
  // confirmar direto de "aguardando" (sem comprovante) e recusar
  const d2 = (await u.call('POST', '/deposits', { amount_cents: 2500 }, K())).data;
  assert.equal((await adm.call('PATCH', '/admin/deposits/' + d2.id, { status: 'confirmed' })).status, 200); assert.equal(await bal(u), 7500);
  assert.equal((await adm.call('PATCH', '/admin/deposits/' + dv.id, { status: 'failed' })).status, 200); assert.equal(await bal(v), 0);
  assert.equal((await adm.call('PATCH', '/admin/deposits/' + dv.id, { status: 'confirmed' })).status, 409, 'recusada não credita depois');
  assert.ok((await v.call('GET', '/notifications')).data.some((n) => /não confirmada/.test(n.title)));
  const rows = (await adm.call('GET', '/admin/deposits')).data; assert.equal(rows.find((x) => x.id === d.id).name, 'User direto@t.com');
  const acts = (await adm.call('GET', '/admin/logs')).data.map((l) => l.action); for (const a of ['deposit.paid_claim', 'admin.deposit_confirm', 'admin.deposit_reject']) assert.ok(acts.includes(a), a);
  // desligar: chave vazia
  assert.equal((await set({ pix_key: '' })).status, 200);
  assert.equal((await u.call('POST', '/deposits', { amount_cents: 5000 }, K())).status, 503); assert.equal((await u.call('GET', '/me')).data.pix_mode, null);
  off.close();
});

test('Pacote MIX digital: aparece sem emissor, compra com saldo, entrega manual pelo admin; cartão não é vendido na mão', async () => {
  const off = await listen(createApp({ db, config: { ...cfg, issuer: { url: '', key: '' } } })), B = `http://127.0.0.1:${off.address().port}/api`;
  const stock = async (id) => (await db.get('SELECT stock FROM products WHERE id=?', [id])).stock;
  try {
  const as = (c) => Object.assign(new Client(), { cookie: c.cookie, base: B });
  const pk = { kind: 'mix', manual: true, name: 'Pacote Estudos Premium', description: 'Videoaulas + material em PDF', price_cents: 3000, stock: 2 };
  for (const bad of [{ name: 'Black Mastercard' }, { description: 'Cartão com limite alto' }, { details: 'Visa Platinum virtual' }, { details: 'CVV incluso' }, { description: 'cartão 4111 1111 1111 1111' }, { name: 'Pacote', brand: '' , description: 'cc gold bin 411111'}])
    assert.equal((await admin.call('POST', '/admin/products', { ...pk, ...bad })).status, 400, JSON.stringify(bad));
  const pid = (await admin.call('POST', '/admin/products', pk)).data.id, cid = (await admin.call('POST', '/admin/products', card({ name: 'Cartão do emissor', stock: 1 }))).data.id;
  const u = await mk('pack@t.com'), v = await mk('pack2@t.com'), uo = as(u); await kyc('pack@t.com');
  // sem emissor só o pacote aparece; com emissor aparecem os dois
  const offList = (await uo.call('GET', '/products?kind=mix')).data; assert.ok(offList.some((x) => x.id === pid && x.manual === true && x.available)); assert.ok(!offList.some((x) => x.id === cid));
  const onList = (await u.call('GET', '/products?kind=mix')).data; assert.ok(onList.some((x) => x.id === pid)); assert.ok(onList.some((x) => x.id === cid && x.manual === false));
  assert.ok(!JSON.stringify(onList).includes('issuer_product'), 'o código do emissor não vai para o cliente');
  // cartão não passa pela entrega manual; pacote não passa pelo emissor
  assert.equal((await u.call('POST', '/orders', { product_id: cid, qty: 1 }, K())).status, 404); assert.equal((await u.call('POST', '/mix/orders', { product_id: pid }, K())).status, 404);
  // sem saldo: 402 e nada muda
  assert.equal((await u.call('POST', '/orders', { product_id: pid }, K())).status, 402); assert.equal(await stock(pid), 2); assert.equal(await bal(u), 0);
  await fund(u, 5000);
  const key = crypto.randomUUID(), rs = await Promise.all([1, 2, 3].map(() => u.call('POST', '/orders', { product_id: pid }, { 'Idempotency-Key': key })));
  assert.deepEqual([...new Set(rs.map((x) => x.status))], [200]); assert.equal(new Set(rs.map((x) => x.data.id)).size, 1, 'mesma compra, um único pedido');
  const o = rs[0].data; assert.equal(o.status, 'pending'); assert.equal(o.total_cents, 3000); assert.equal(await bal(u), 2000, 'cobrou uma vez'); assert.equal(await stock(pid), 1);
  assert.equal((await db.get('SELECT kind FROM orders WHERE id=?', [o.id])).kind, 'unit', 'mesmo fluxo de entrega manual');
  // aparece na hora em Gerenciar pedidos (aguardando entrega) com cliente e produto; outro cliente não vê; cliente não entrega
  const row = (await admin.call('GET', '/admin/orders?kind=unit&status=pending')).data.find((x) => x.id === o.id); assert.equal(row.email, 'pack@t.com'); assert.equal(row.product_name, 'Pacote Estudos Premium');
  assert.equal((await v.call('GET', '/orders?kind=unit')).data.some((x) => x.id === o.id), false); assert.equal((await u.call('PATCH', '/admin/orders/' + o.id, { status: 'completed', note: 'x' })).status, 403);
  // entrega: precisa de conteúdo, recusa número de cartão; só então conclui, avisa o cliente e libera o conteúdo em Minhas compras
  assert.equal((await admin.call('PATCH', '/admin/orders/' + o.id, { status: 'completed', note: '' })).status, 400);
  assert.equal((await admin.call('PATCH', '/admin/orders/' + o.id, { status: 'completed', note: 'cartão 4111 1111 1111 1111' })).status, 400);
  assert.equal((await admin.call('PATCH', '/admin/orders/' + o.id, { status: 'completed', note: 'Acesse https://exemplo.com/aulas com o código ESTUDO-7788' })).status, 200);
  const mine = (await u.call('GET', '/orders?kind=unit')).data.find((x) => x.id === o.id); assert.equal(mine.status, 'completed'); assert.match(mine.admin_note, /ESTUDO-7788/); assert.equal(mine.pack, true, 'a página MIX reconhece o pacote no histórico');
  assert.ok((await u.call('GET', '/notifications')).data.some((n) => /entregue/.test(n.title))); assert.equal(await bal(u), 2000);
  // o admin move o produto entre Unidade e Pacotes MIX; cartão e entrega manual não se misturam; unidade também recusa anúncio de cartão
  const at = async (k) => (await u.call('GET', '/products?kind=' + k)).data.some((x) => x.id === pid);
  assert.equal(await at('mix'), true); assert.equal(await at('unit'), false);
  assert.equal((await admin.call('PUT', '/admin/products/' + pid, { ...pk, kind: 'unit', manual: false })).status, 200); assert.equal(await at('unit'), true); assert.equal(await at('mix'), false);
  assert.equal((await admin.call('PUT', '/admin/products/' + pid, pk)).status, 200); assert.equal(await at('mix'), true); assert.equal(await at('unit'), false);
  // vitrine única (GET /products sem kind): entrega manual com categoria e disponibilidade; cartão do emissor e removidos ficam de fora
  const mkp = async (o) => (await admin.call('POST', '/admin/products', { kind: 'unit', price_cents: 1990, ...o })).data.id;
  const ebook = await mkp({ name: 'Ebook Pro', description: 'PDF', category: 'Livros' }), off = await mkp({ name: 'Sem estoque', active: false }), gone = await mkp({ name: 'Removido' });
  await admin.call('DELETE', '/admin/products/' + gone);
  const all = (await u.call('GET', '/products')).data, by = (id) => all.find((x) => x.id === id);
  assert.equal(by(ebook).category, 'Livros'); assert.equal(by(ebook).available, true); assert.equal(by(off).available, false); assert.equal(by(gone), undefined); assert.equal(by(cid), undefined, 'cartão do emissor não entra na vitrine'); assert.ok(by(pid));
  assert.equal((await u.call('POST', '/orders', { product_id: off }, K())).status, 404, 'indisponível não se compra');
  // cartão antigo pode ser convertido em produto de entrega manual (sem anunciar cartão) e passa a aparecer na vitrine
  assert.equal((await admin.call('PUT', '/admin/products/' + cid, { ...pk, name: 'Cartão Visa Gold virtual', kind: 'unit' })).status, 400);
  assert.equal((await admin.call('PUT', '/admin/products/' + cid, { ...pk, name: 'Curso Completo', kind: 'unit', category: 'Cursos' })).status, 200);
  const cv = await db.get('SELECT kind,issuer_product,brand,category FROM products WHERE id=?', [cid]); assert.deepEqual([cv.kind, cv.issuer_product, cv.brand, cv.category], ['unit', '', '', 'Cursos']); assert.ok((await u.call('GET', '/products')).data.some((x) => x.id === cid));
  // a chave Pix pode ser salva sozinha (sem os campos de afiliados) e o nome/cidade já salvos não voltam ao padrão
  const sv = (await admin.call('GET', '/admin/settings')).data;
  assert.equal((await admin.call('PUT', '/admin/settings', { pix_key: sv.pix_key })).status, 200); const sv2 = (await admin.call('GET', '/admin/settings')).data; assert.deepEqual([sv2.pix_key, sv2.pix_name, sv2.pix_city, sv2.commission_percent], [sv.pix_key, sv.pix_name, sv.pix_city, sv.commission_percent]);
  assert.equal((await admin.call('PUT', '/admin/products/' + pid, { ...pk, kind: 'unit', manual: false, description: 'Cartão Visa Gold com limite' })).status, 400);
  assert.equal((await admin.call('POST', '/admin/products', { kind: 'unit', name: 'Black Mastercard', price_cents: 100 })).status, 400);
  } finally { off.close(); }
});
