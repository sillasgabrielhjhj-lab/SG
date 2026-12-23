import crypto from 'node:crypto';
import { HttpError } from './lib.js';
async function call(base, key, method, path, body, extra = {}) {
  let r;
  try {
    r = await fetch(base + path, { method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...extra },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  } catch { throw new HttpError(502, 'Provedor indisponível'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new HttpError(502, 'Provedor recusou a operação'), { definitive: r.status >= 400 && r.status < 500 && ![408, 425, 429].includes(r.status) }); // 4xx = recusa; 5xx/timeout = resultado incerto
  return data;
}
// BR Code (Pix copia e cola, EMV): confere CRC16, valor (tag 54) e chave estática (tag 26/01) do código devolvido pelo provedor. null = malformado.
export function brcode(code) {
  const b = Buffer.from(String(code || ''), 'utf8');
  const tlv = (buf) => { const m = {}; for (let i = 0; i < buf.length;) { const n = +buf.toString('latin1', i + 2, i + 4); if (!/^\d{2}$/.test(buf.toString('latin1', i, i + 2)) || !Number.isInteger(n) || i + 4 + n > buf.length) return null; m[buf.toString('latin1', i, i + 2)] = buf.toString('utf8', i + 4, i + 4 + n); i += 4 + n; } return m; };
  const t = tlv(b); if (!t || b.length < 8 || b.toString('latin1', b.length - 8, b.length - 4) !== '6304') return null;
  let crc = 0xffff; for (const ch of b.subarray(0, b.length - 4)) { crc ^= ch << 8; for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  const acc = tlv(Buffer.from(t['26'] || '')) || {};
  return { crcOk: crc.toString(16).toUpperCase().padStart(4, '0') === t['63'].toUpperCase(), key: acc['01'] || null, amountCents: t['54'] ? Math.round(parseFloat(t['54']) * 100) : null };
}
// Pix direto na chave do dono (sem provedor): BR Code estático com valor fixo. Só gera o código de pagamento; quem confirma o recebimento é o admin.
const tl = (id, v) => id + String(v.length).padStart(2, '0') + v;
export function pixCode({ key, name, city, cents, txid }) {
  const p = tl('00', '01') + tl('26', tl('00', 'br.gov.bcb.pix') + tl('01', key)) + tl('52', '0000') + tl('53', '986') + tl('54', (cents / 100).toFixed(2)) + tl('58', 'BR') + tl('59', name) + tl('60', city) + tl('62', tl('05', txid)) + '6304';
  let crc = 0xffff; for (const ch of Buffer.from(p)) { crc ^= ch << 8; for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  return p + crc.toString(16).toUpperCase().padStart(4, '0');
}
// Chave Pix aceita: aleatória (UUID), e-mail, celular (+55...), CPF ou CNPJ. Devolve a chave normalizada ou null.
export function pixKey(v) {
  const s = String(v ?? '').trim(), d = s.replace(/[.\-/\s]/g, '');
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return s.toLowerCase();
  if (s.length <= 77 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return s.toLowerCase();
  if (/^\+55\d{10,11}$/.test(s)) return s;
  return /^(\d{11}|\d{14})$/.test(d) ? d : null;
}
export const pixText = (s, max, def) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().slice(0, max) || def;
// Pagamentos: Mercado Pago (Pix). Sem MP_ACCESS_TOKEN a recarga fica indisponível (nada é simulado).
export function paymentProvider(cfg) {
  const { token, webhookSecret, apiBase } = cfg.mp;
  return {
    enabled: !!token && !!webhookSecret,
    async createPix({ amountCents, description, email, reference, idempotencyKey }) {
      const p = await call(apiBase, token, 'POST', '/v1/payments', {
        transaction_amount: amountCents / 100, description, payment_method_id: 'pix', payer: { email },
        external_reference: String(reference), ...(cfg.publicUrl && { notification_url: `${cfg.publicUrl}/api/webhooks/mercadopago` }),
      }, { 'X-Idempotency-Key': idempotencyKey });
      const t = p.point_of_interaction?.transaction_data || {};
      return { ref: String(p.id), qr: t.qr_code, qrBase64: t.qr_code_base64, expiresAt: p.date_of_expiration };
    },
    async getPayment(id) {
      const p = await call(apiBase, token, 'GET', `/v1/payments/${encodeURIComponent(id)}`);
      return { ref: String(p.id), status: p.status, amountCents: Math.round(p.transaction_amount * 100), reference: p.external_reference };
    },
    verifyWebhook(dataId, headers) {
      const parts = Object.fromEntries(String(headers['x-signature'] || '').split(',').map((s) => s.trim().split('=')));
      if (!parts.ts || !parts.v1 || !dataId) return false;
      const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
      const mac = crypto.createHmac('sha256', webhookSecret).update(`id:${id};request-id:${headers['x-request-id'] || ''};ts:${parts.ts};`).digest('hex');
      const a = Buffer.from(mac), b = Buffer.from(parts.v1);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    },
  };
}
// Cartões: SOMENTE via API do emissor autorizado. Nunca geramos PAN/CVV; guardamos só referência, bandeira, final e validade.
export function cardIssuer(cfg) {
  const { url, key } = cfg.issuer;
  return {
    enabled: !!url && !!key,
    async create({ userId, holderName, product, type, idempotencyKey }) { // idempotente: a mesma chave devolve o mesmo cartão
      const c = await call(url, key, 'POST', '/cards', { external_user_id: String(userId), holder_name: holderName, product, type }, { 'Idempotency-Key': idempotencyKey });
      if (!c.id || !c.last4) throw new HttpError(502, 'Resposta inválida do emissor');
      return { ref: String(c.id), brand: c.brand || null, last4: String(c.last4), expMonth: c.exp_month || null, expYear: c.exp_year || null };
    },
    async setStatus(ref, status) { await call(url, key, 'PATCH', `/cards/${encodeURIComponent(ref)}`, { status }); },
  };
}
