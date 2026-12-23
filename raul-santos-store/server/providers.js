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
