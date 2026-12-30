import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NerixGateway,
  mapNerixEventType,
  mapNerixLinkStatus,
  nerixExpiresInHours,
  nerixPaymentMethods,
  signNerixPayload,
  verifyNerixSignature,
} from "@/server/providers/payments/nerix";
import type { CreatePaymentInput } from "@/server/providers/payments/types";

const SECRET = "whsec_teste_local_0123456789";
const NOW_S = 1_793_330_333;
const API = "https://api.teste.local/api/v1";
const sign = (ts: string, body: string) => createHmac("sha256", SECRET).update(`${ts}.${body}`).digest("hex");

describe("Nerix — assinatura do webhook", () => {
  const body = JSON.stringify({ id: "evt_1", type: "payment_link.paid" });
  const ts = String(NOW_S);
  const base = { secret: SECRET, timestamp: ts, signatureHeader: `v1=${sign(ts, body)}`, rawBody: body, nowSeconds: NOW_S };

  it("aceita assinatura válida dentro da janela de 5 minutos", () => {
    expect(verifyNerixSignature(base)).toBe(true);
    expect(verifyNerixSignature({ ...base, nowSeconds: NOW_S + 299 })).toBe(true);
  });

  it("recusa corpo adulterado, segredo errado, carimbo antigo e cabeçalhos ausentes", () => {
    expect(verifyNerixSignature({ ...base, rawBody: body.replace("evt_1", "evt_2") })).toBe(false);
    expect(verifyNerixSignature({ ...base, secret: "outro_segredo_qualquer" })).toBe(false);
    expect(verifyNerixSignature({ ...base, nowSeconds: NOW_S + 301 })).toBe(false); // repetição antiga
    expect(verifyNerixSignature({ ...base, timestamp: null })).toBe(false);
    expect(verifyNerixSignature({ ...base, signatureHeader: null })).toBe(false);
    expect(verifyNerixSignature({ ...base, signatureHeader: "v1=abc" })).toBe(false);
  });

  it("a assinatura é o HMAC de {timestamp}.{corpo}", () => {
    expect(signNerixPayload(SECRET, ts, body)).toBe(sign(ts, body));
  });
});

describe("Nerix — mapeamentos", () => {
  it("status do link", () => {
    expect(mapNerixLinkStatus("active")).toBe("PENDING");
    expect(mapNerixLinkStatus("paid")).toBe("PAID");
    expect(mapNerixLinkStatus("expired")).toBe("EXPIRED");
    expect(mapNerixLinkStatus("cancelled")).toBe("CANCELLED");
    expect(mapNerixLinkStatus("algo_novo")).toBe("PENDING"); // nunca confirma por engano
  });

  it("eventos tratados e eventos ignorados", () => {
    expect(mapNerixEventType("payment_link.paid")).toBe("PAID");
    expect(mapNerixEventType("payment_link.refunded")).toBe("REFUNDED");
    expect(mapNerixEventType("order.approved")).toBeNull();
  });

  it("a forma escolhida no checkout vira a única forma aceita no link", () => {
    expect(nerixPaymentMethods("PIX")).toEqual(["pix"]);
    expect(nerixPaymentMethods("CREDIT_CARD")).toEqual(["card"]);
  });

  it("validade do link: arredonda para cima e fica entre 1 e 720 horas", () => {
    const now = Date.parse("2026-10-30T12:00:00.000Z");
    expect(nerixExpiresInHours(new Date(now + 30 * 60_000), now)).toBe(1);
    expect(nerixExpiresInHours(new Date(now + 90 * 60_000), now)).toBe(2);
    expect(nerixExpiresInHours(new Date(now - 60_000), now)).toBe(1);
    expect(nerixExpiresInHours(new Date(now + 1000 * 3_600_000), now)).toBe(720);
    expect(nerixExpiresInHours(new Date(Number.NaN), now)).toBe(1);
  });
});

describe("Nerix — configuração", () => {
  it("exige a chave da loja (nerix_...), nunca a de integrador", () => {
    expect(() => new NerixGateway({ apiKey: "" })).toThrow(/NERIX_API_KEY/);
    expect(() => new NerixGateway({ apiKey: "nerix_builder_abc" })).toThrow(/integrador/);
    expect(() => new NerixGateway({ apiKey: "sk_live_outra" })).toThrow(/nerix_/);
    expect(() => new NerixGateway({ apiKey: "nerix_loja_abc" })).not.toThrow();
  });

  it("declara página hospedada, sem sandbox, com limites de valor e as duas formas", () => {
    const gateway = new NerixGateway({ apiKey: "nerix_loja_abc" });
    expect(gateway.hostedCheckout).toBe(true);
    expect(gateway.isSandbox).toBe(false);
    expect(gateway.minAmountCents).toBe(100);
    expect(gateway.maxAmountCents).toBe(1_000_000);
    expect(gateway.supportsMethods).toEqual(["PIX", "CREDIT_CARD"]);
  });
});

describe("Nerix — criação do link", () => {
  const gateway = new NerixGateway({ apiKey: "nerix_loja_abc", webhookSecret: SECRET, apiBase: API });
  const now = Date.parse("2026-10-30T12:00:00.000Z");
  const input: CreatePaymentInput = {
    idempotencyKey: "a".repeat(64),
    paymentId: "pay_123",
    amountCents: 12_345,
    method: "PIX",
    installments: 1,
    description: "Mercatto — pedido MRC-1".padEnd(150, "x"),
    payer: { name: "Maria da Silva", email: "maria@exemplo.com", cpf: "52998224725", phone: null },
    expiresAt: new Date("2026-10-30T13:00:00.000Z"),
    notificationUrl: "https://loja.exemplo.com/api/webhooks/payments/nerix",
    returnUrl: "https://loja.exemplo.com/checkout/pagamento/chk_1",
  };

  it("envia valor em centavos, validade, referência do pagamento e a forma escolhida", () => {
    const body = gateway.buildCreateLinkBody(input, now);
    expect(body).toMatchObject({ amount: 12_345, type: "single", expiresInHours: 1, externalId: "pay_123", paymentMethods: ["pix"], successUrl: input.returnUrl });
    expect(String(body.description).length).toBeLessThanOrEqual(120);
  });

  it("não envia CPF nem telefone do comprador", () => {
    const serialized = JSON.stringify(gateway.buildCreateLinkBody(input, now));
    expect(serialized).not.toContain("52998224725");
    expect(serialized).not.toContain("cpf");
  });

  it("só envia successUrl em https (o Nerix não aceita retorno em localhost)", () => {
    const body = gateway.buildCreateLinkBody({ ...input, returnUrl: "http://localhost:3000/checkout/pagamento/chk_1" }, now);
    expect(body).not.toHaveProperty("successUrl");
  });

  it("cartão: o link aceita somente cartão", () => {
    expect(gateway.buildCreateLinkBody({ ...input, method: "CREDIT_CARD" }, now).paymentMethods).toEqual(["card"]);
  });
});

describe("Nerix — webhook confirma o pagamento pela API", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const gateway = new NerixGateway({ apiKey: "nerix_loja_abc", webhookSecret: SECRET, apiBase: API });
  const jsonResponse = (payload: unknown) => new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
  const signedEvent = (payload: unknown) => {
    const rawBody = JSON.stringify(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    return {
      rawBody,
      url: "https://loja.exemplo.com/api/webhooks/payments/nerix",
      headers: new Headers({ "x-nerix-timestamp": timestamp, "x-nerix-signature": `v1=${sign(timestamp, rawBody)}` }),
    };
  };

  it("payment_link.paid confirmado na API vira PAID, consultando o link pelo id", async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request) => jsonResponse({ id: "lnk_1", status: "paid", externalId: "pay_123" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await gateway.verifyWebhook(signedEvent({ id: "evt_9", type: "payment_link.paid", data: { payment_link: { id: "lnk_1", externalId: "pay_123" } } }));
    expect(result).toMatchObject({ ok: true, eventId: "evt_9", providerPaymentId: "lnk_1", status: "PAID" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${API}/payment-links/lnk_1`);
  });

  it("assinatura inválida é recusada sem consultar a API", async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request) => jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);
    const event = signedEvent({ id: "evt_10", type: "payment_link.paid", data: { payment_link: { id: "lnk_1" } } });
    event.headers.set("x-nerix-signature", `v1=${"0".repeat(64)}`);
    const result = await gateway.verifyWebhook(event);
    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("evento autêntico sem tratamento (order.approved) é ignorável", async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request) => jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);
    const result = await gateway.verifyWebhook(signedEvent({ id: "evt_11", type: "order.approved", data: { payment_link: { id: "lnk_1" } } }));
    expect(result).toMatchObject({ ok: false, ignorable: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("estorno (payment_link.refunded) vira REFUNDED a partir do evento assinado", async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request) => jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);
    const result = await gateway.verifyWebhook(signedEvent({ id: "evt_12", type: "payment_link.refunded", data: { payment_link: { id: "lnk_1" } } }));
    expect(result).toMatchObject({ ok: true, status: "REFUNDED", providerPaymentId: "lnk_1" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("se a API ainda mostra o link ativo, o status não é promovido a pago", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request) => jsonResponse({ id: "lnk_1", status: "active" })));
    const result = await gateway.verifyWebhook(signedEvent({ id: "evt_13", type: "payment_link.paid", data: { payment_link: { id: "lnk_1" } } }));
    expect(result).toMatchObject({ ok: true, status: "PENDING" });
  });

  it("o registro guardado do evento não contém dados do comprador", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request) => jsonResponse({ id: "lnk_1", status: "paid", url: "https://pay.nerix.com.br/lnk_1", externalId: "pay_123" })));
    const result = await gateway.verifyWebhook(
      signedEvent({ id: "evt_14", type: "payment_link.paid", data: { payment_link: { id: "lnk_1" }, payment: { customer: { name: "Maria Silva", email: "maria@exemplo.com" } } } }),
    );
    expect(JSON.stringify(result)).not.toContain("maria@exemplo.com");
    expect(JSON.stringify(result)).not.toContain("Maria Silva");
  });
});
