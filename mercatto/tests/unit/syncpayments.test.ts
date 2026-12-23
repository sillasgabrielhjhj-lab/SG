import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderConfigurationError, ProviderError } from "@/server/providers/errors";
import {
  SyncpayGateway,
  buildRefundDetails,
  centsFromReais,
  describePayment,
  mapSyncpayRefundStatus,
  mapSyncpayStatus,
  reaisFromCents,
  referenceFromDescription,
  verifySyncpaySignature,
} from "@/server/providers/payments/syncpayments";
import type { CreatePaymentInput } from "@/server/providers/payments/types";

const WEBHOOK_SECRET = "segredo_de_teste_syncpay";
const TX_ID = "9b2d6f1e-3c4a-4b8e-9d7f-1a2b3c4d5e6f";
const API = "https://api.syncpayments.com.br/api/partner/v1";
const API_V2 = "https://api.syncpayments.com.br/api/partner/v2";

const sign = (payload: string, t: number, secret = WEBHOOK_SECRET) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
type Reply = { status?: number; body?: unknown };

/** Requisição de índice conhecido do roteiro (falha o teste se ela não foi feita). */
function nth(calls: Call[], index: number): Call {
  const call = calls[index];
  if (!call) throw new Error(`requisição ${index} não foi feita`);
  return call;
}

/** Respostas em sequência, uma por requisição. Uma chamada além do roteiro derruba o teste. */
function mockFetch(replies: Reply[]): Call[] {
  const calls: Call[] = [];
  const queue = [...replies];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({
        url,
        method: String(init.method),
        headers: (init.headers ?? {}) as Record<string, string>,
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      });
      const next = queue.shift();
      if (!next) throw new Error(`requisição inesperada: ${url}`);
      return new Response(JSON.stringify(next.body ?? {}), { status: next.status ?? 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

const AUTH: Reply = { body: { access_token: "tok_1", token_type: "Bearer", expires_in: 3600 } };

function gateway(overrides: Partial<ConstructorParameters<typeof SyncpayGateway>[0]> = {}) {
  return new SyncpayGateway({ clientId: "cliente_teste", clientSecret: "segredo_teste", publicKey: "pk_live_teste123", webhookSecret: WEBHOOK_SECRET, ...overrides });
}

function paymentInput(overrides: Partial<CreatePaymentInput> = {}): CreatePaymentInput {
  return {
    idempotencyKey: "idem-1",
    paymentId: "cmabc123xyz",
    amountCents: 1990,
    method: "PIX",
    installments: 1,
    description: "Mercatto — pedido 1001",
    payer: { name: "Maria da Silva", email: "maria@exemplo.com", cpf: "529.982.247-25", phone: null },
    expiresAt: new Date("2026-12-23T12:00:00Z"),
    notificationUrl: "https://loja.exemplo.com.br/api/webhooks/payments/syncpayments",
    ...overrides,
  };
}

const CARD_DEVICE = { ip: "201.10.20.30", userAgent: "Mozilla/5.0 (teste)", pageUrl: "https://loja.exemplo.com.br/checkout/pagamento/cmcheckout1" };
const cardInput = (overrides: Partial<CreatePaymentInput> = {}) => paymentInput({ method: "CREDIT_CARD", cardToken: "card_token.abcdefgh12345", device: CARD_DEVICE, ...overrides });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("conversão de valores", () => {
  it("centavos viram reais e reais viram centavos sem erro de ponto flutuante", () => {
    expect(reaisFromCents(1990)).toBe(19.9);
    expect(reaisFromCents(100)).toBe(1);
    expect(reaisFromCents(5)).toBe(0.05);
    expect(centsFromReais(0.29)).toBe(29);
    expect(centsFromReais(19.9)).toBe(1990);
  });

  it("rejeita valores que não são centavos inteiros", () => {
    expect(() => reaisFromCents(10.5)).toThrow(RangeError);
  });
});

describe("assinatura do webhook", () => {
  const payload = '{"event":"transaction.updated"}';
  const now = 1_800_000_000;

  it("aceita assinatura válida dentro da janela de 5 minutos", () => {
    expect(verifySyncpaySignature({ payload, header: sign(payload, now), secret: WEBHOOK_SECRET, nowSeconds: now + 120 })).toBe(true);
  });

  it("rejeita corpo alterado, segredo errado e cabeçalho ausente ou malformado", () => {
    const header = sign(payload, now);
    expect(verifySyncpaySignature({ payload: `${payload} `, header, secret: WEBHOOK_SECRET, nowSeconds: now })).toBe(false);
    expect(verifySyncpaySignature({ payload, header, secret: "outro_segredo", nowSeconds: now })).toBe(false);
    expect(verifySyncpaySignature({ payload, header: null, secret: WEBHOOK_SECRET, nowSeconds: now })).toBe(false);
    expect(verifySyncpaySignature({ payload, header: "t=abc,v1=zz", secret: WEBHOOK_SECRET, nowSeconds: now })).toBe(false);
  });

  it("rejeita evento fora da janela anti-replay", () => {
    expect(verifySyncpaySignature({ payload, header: sign(payload, now), secret: WEBHOOK_SECRET, nowSeconds: now + 301 })).toBe(false);
  });

  it("aceita quando uma das assinaturas do cabeçalho confere (rotação de segredo)", () => {
    const valid = sign(payload, now).split(",v1=")[1];
    const header = `t=${now},v1=${"0".repeat(64)},v1=${valid}`;
    expect(verifySyncpaySignature({ payload, header, secret: WEBHOOK_SECRET, nowSeconds: now })).toBe(true);
  });
});

describe("mapeamento de status", () => {
  it("status das transações viram status internos", () => {
    expect(mapSyncpayStatus("completed")).toBe("PAID");
    expect(mapSyncpayStatus("pending")).toBe("PENDING");
    expect(mapSyncpayStatus("failed")).toBe("FAILED");
    expect(mapSyncpayStatus("refused")).toBe("FAILED");
    expect(mapSyncpayStatus("three_ds_failed")).toBe("FAILED");
    expect(mapSyncpayStatus("refunded")).toBe("REFUNDED");
    expect(mapSyncpayStatus("chargeback")).toBe("REFUNDED");
  });

  it("estados em andamento (reembolso e disputa Pix) não desfazem uma venda paga", () => {
    expect(mapSyncpayStatus("refunding")).toBe("PAID");
    expect(mapSyncpayStatus("med")).toBe("PAID");
  });

  it("status desconhecido nunca confirma pagamento", () => {
    expect(mapSyncpayStatus("novo_status_qualquer")).toBe("PENDING");
  });

  it("status das solicitações de reembolso", () => {
    expect(mapSyncpayRefundStatus("requested")).toBe("PENDING");
    expect(mapSyncpayRefundStatus("processing")).toBe("PENDING");
    expect(mapSyncpayRefundStatus("completed")).toBe("SUCCEEDED");
    expect(mapSyncpayRefundStatus("rejected")).toBe("FAILED");
    expect(mapSyncpayRefundStatus("cancelled")).toBe("FAILED");
  });
});

describe("referência do pagamento e motivo do reembolso", () => {
  it("a descrição leva o id interno e o webhook o recupera", () => {
    const description = describePayment("Mercatto — pedido 1001", "cmabc123xyz");
    expect(description).toContain("[ref:cmabc123xyz]");
    expect(referenceFromDescription(description)).toBe("cmabc123xyz");
  });

  it("limita o texto livre a 120 caracteres e ignora descrições sem referência", () => {
    expect(describePayment("x".repeat(300), "cmabc123xyz").length).toBeLessThanOrEqual(120 + " [ref:cmabc123xyz]".length);
    expect(referenceFromDescription("pagamento avulso")).toBeNull();
    expect(referenceFromDescription(null)).toBeNull();
  });

  it("o motivo do reembolso atende ao intervalo de 20 a 1000 caracteres da SyncPay", () => {
    expect(buildRefundDetails(undefined).length).toBeGreaterThanOrEqual(20);
    expect(buildRefundDetails("x".repeat(2000)).length).toBeLessThanOrEqual(1000);
  });
});

describe("configuração do gateway", () => {
  it("exige client_id e client_secret", () => {
    expect(() => new SyncpayGateway({ clientId: "", clientSecret: "" })).toThrow(ProviderConfigurationError);
  });

  it("cartão só é habilitado com chave pública pk_live_", () => {
    expect(new SyncpayGateway({ clientId: "a", clientSecret: "b", publicKey: "pk_test_x" }).supportsMethods).toEqual(["PIX"]);
    expect(gateway().supportsMethods).toEqual(["PIX", "CREDIT_CARD"]);
    expect(gateway().publicKey).toBe("pk_live_teste123");
  });

  it("declara as limitações do provedor para o restante da aplicação", () => {
    const sync = gateway();
    expect(sync.maxInstallments).toBe(1);
    expect(sync.supportsPartialRefund).toBe(false);
    expect(sync.statusQueryLimited).toBe(true);
    expect(sync.isSandbox).toBe(false);
  });
});

describe("PIX", () => {
  it("cria a cobrança com valor em reais e CPF, sem enviar webhook_url legado", async () => {
    const calls = mockFetch([AUTH, { body: { message: "Cashin request successfully submitted", pix_code: "00020126580014br.gov.bcb.pix0136teste", identifier: TX_ID } }]);
    const result = await gateway().createPayment(paymentInput());
    expect(result.providerPaymentId).toBe(TX_ID);
    expect(result.status).toBe("PENDING");
    expect(result.pix?.qrCode).toBe("00020126580014br.gov.bcb.pix0136teste");
    expect(result.pix?.qrCodeImageDataUrl).toMatch(/^data:image\/png;base64,/);
    const cashIn = nth(calls, 1);
    expect(cashIn.url).toBe(`${API}/cash-in`);
    expect(cashIn.headers.Authorization).toBe("Bearer tok_1");
    expect(cashIn.body).toMatchObject({ amount: 19.9, client: { document: "52998224725" } });
    expect(cashIn.body).not.toHaveProperty("webhook_url");
  });

  it("falha na criação não é repetida, porque a rota não é idempotente", async () => {
    const calls = mockFetch([AUTH, { status: 500, body: { message: "erro interno" } }]);
    await expect(gateway().createPayment(paymentInput())).rejects.toBeInstanceOf(ProviderError);
    expect(calls.filter((c) => c.url.endsWith("/cash-in"))).toHaveLength(1);
  });

  it("valor abaixo de R$ 1,00 é recusado antes de qualquer chamada", async () => {
    const calls = mockFetch([]);
    await expect(gateway().createPayment(paymentInput({ amountCents: 99 }))).rejects.toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(0);
  });

  it("reutiliza o token de acesso enquanto ele é válido", async () => {
    const calls = mockFetch([AUTH, { body: { pix_code: "codigo-1", identifier: TX_ID } }, { body: { pix_code: "codigo-2", identifier: "a1b2c3d4-0000-4000-8000-000000000001" } }]);
    const sync = gateway();
    await sync.createPayment(paymentInput());
    await sync.createPayment(paymentInput({ paymentId: "cmabc123xy2" }));
    expect(calls.filter((c) => c.url.endsWith("/auth-token"))).toHaveLength(1);
  });
});

describe("cartão", () => {
  it("cobra o token do iFrame à vista, com dados do dispositivo e sem dados do cartão", async () => {
    const calls = mockFetch([AUTH, { body: { data: { message: "ok", transaction_id: TX_ID } } }]);
    const result = await gateway().createPayment(cardInput());
    expect(result).toMatchObject({ providerPaymentId: TX_ID, status: "PENDING" });
    const charge = nth(calls, 1);
    expect(charge.url).toBe(`${API}/credit-card`);
    expect(charge.body).toMatchObject({
      amount: 19.9,
      installments: 1,
      card: { token: "card_token.abcdefgh12345" },
      client: { document: { type: "cpf", number: "52998224725" } },
      device: { ip: "201.10.20.30", page_url: CARD_DEVICE.pageUrl, metadata: { pedido: "cmabc123xyz" } },
    });
    expect(Object.keys((charge.body as { card: Record<string, unknown> }).card)).toEqual(["token"]);
  });

  it("resposta sem referência vira pendência: não falha e não repete a cobrança", async () => {
    const calls = mockFetch([AUTH, { body: { data: { message: "ok", transaction_id: null } } }]);
    const result = await gateway().createPayment(cardInput());
    expect(result).toMatchObject({ providerPaymentId: null, status: "PENDING" });
    expect(calls.filter((c) => c.url.endsWith("/credit-card"))).toHaveLength(1);
  });

  it("resultado desconhecido (erro 500) fica pendente sem referência e não é repetido", async () => {
    const calls = mockFetch([AUTH, { status: 500, body: { message: "Não cobra de novo na hora: aguarde o webhook" } }]);
    const result = await gateway().createPayment(cardInput());
    expect(result).toMatchObject({ providerPaymentId: null, status: "PENDING" });
    expect(calls.filter((c) => c.url.endsWith("/credit-card"))).toHaveLength(1);
  });

  it("recusa do emissor (422) é falha definitiva com mensagem para o comprador", async () => {
    mockFetch([AUTH, { status: 422, body: { message: "recusado" } }]);
    await expect(gateway().createPayment(cardInput())).rejects.toThrow("recusado pelo emissor");
  });

  it("limite de requisições (429) é falha definitiva, não pendência", async () => {
    mockFetch([AUTH, { status: 429, body: { message: "Too Many Requests" } }]);
    await expect(gateway().createPayment(cardInput())).rejects.toBeInstanceOf(ProviderError);
  });

  it("exige token do iFrame, dispositivo com IP real e página HTTPS", async () => {
    const calls = mockFetch([]);
    await expect(gateway().createPayment(cardInput({ cardToken: "4111111111111111" }))).rejects.toBeInstanceOf(ProviderError);
    await expect(gateway().createPayment(cardInput({ device: null }))).rejects.toBeInstanceOf(ProviderError);
    await expect(gateway().createPayment(cardInput({ device: { ...CARD_DEVICE, ip: "unknown" } }))).rejects.toBeInstanceOf(ProviderError);
    await expect(gateway().createPayment(cardInput({ device: { ...CARD_DEVICE, pageUrl: "http://localhost:3000/checkout" } }))).rejects.toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(0);
  });

  it("parcelamento acima de à vista é recusado antes da cobrança", async () => {
    const calls = mockFetch([]);
    await expect(gateway().createPayment(cardInput({ installments: 3 }))).rejects.toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(0);
  });
});

describe("token de acesso", () => {
  it("renova uma vez quando a API recusa o token (401) e repete a consulta", async () => {
    const calls = mockFetch([
      AUTH,
      { status: 401, body: { message: "Unauthorized" } },
      { body: { access_token: "tok_2", token_type: "Bearer", expires_in: 3600 } },
      { body: { data: { transaction: { status: "completed" } } } },
    ]);
    expect(await gateway().getPaymentStatus(TX_ID)).toBe("PAID");
    expect(calls.filter((c) => c.url.endsWith("/auth-token"))).toHaveLength(2);
    expect(calls.at(-1)?.headers.Authorization).toBe("Bearer tok_2");
  });
});

describe("consulta de status", () => {
  it("consulta a transação na versão 2 e mapeia o status", async () => {
    const calls = mockFetch([AUTH, { body: { data: { transaction: { status: "pending" } } } }]);
    expect(await gateway().getPaymentStatus(TX_ID)).toBe("PENDING");
    expect(nth(calls, 1).url).toBe(`${API_V2}/transactions/${TX_ID}`);
  });

  it("recusa referência que não é um id de transação, sem chamar a API", async () => {
    const calls = mockFetch([]);
    await expect(gateway().getPaymentStatus("../../admin")).rejects.toBeInstanceOf(ProviderError);
    expect(calls).toHaveLength(0);
  });
});

describe("reembolso", () => {
  it("solicita o reembolso da venda inteira com motivo e devolve o código da solicitação", async () => {
    const calls = mockFetch([AUTH, { status: 201, body: { data: { code: "rfd_abc1234567", status: "requested", amount: "19.90" } } }]);
    const result = await gateway().refund(TX_ID, 1990, "refund:teste", { reason: "Produto não recebido" });
    expect(result).toEqual({ providerRefundId: "rfd_abc1234567", status: "PENDING" });
    const request = nth(calls, 1);
    expect(request.url).toBe(`${API}/transaction/${TX_ID}/refund`);
    expect(request.body).toMatchObject({ reason: "other" });
    expect((request.body as { reason_details: string }).reason_details.length).toBeGreaterThanOrEqual(20);
  });
});

describe("webhook", () => {
  const now = Math.floor(Date.now() / 1000);
  const URL_WEBHOOK = "https://loja.exemplo.com.br/api/webhooks/payments/syncpayments";
  const transactionEvent = (status: string) =>
    JSON.stringify({
      event: "transaction.updated",
      event_id: "evt_1",
      occurred_at: "2026-12-23T10:00:00Z",
      api_version: "v1",
      transaction: {
        reference_id: TX_ID,
        status,
        previous_status: "pending",
        payment_method: "pix",
        amount: 19.9,
        description: "Mercatto — pedido 1001 [ref:cmabc123xyz]",
        customer: { name: "Maria da Silva", document: "52998224725", email: "maria@exemplo.com" },
        debtor_account: { holder: "Maria da Silva" },
      },
    });
  const deliver = (rawBody: string, header = sign(rawBody, now), sync = gateway()) => sync.verifyWebhook({ headers: new Headers({ "x-syncpay-signature": header }), rawBody, url: URL_WEBHOOK });

  it("transação concluída vira PAID, com valor em centavos e referência interna", async () => {
    expect(await deliver(transactionEvent("completed"))).toMatchObject({
      ok: true,
      eventId: "evt_1",
      type: "transaction.updated",
      providerPaymentId: TX_ID,
      status: "PAID",
      paidAmountCents: 1990,
      externalReference: "cmabc123xyz",
    });
  });

  it("o resumo guardado não contém dados pessoais do pagador", async () => {
    const result = await deliver(transactionEvent("completed"));
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("52998224725");
    expect(serialized).not.toContain("maria@exemplo.com");
    expect(serialized).not.toContain("Maria da Silva");
  });

  it("recusa no webhook vira FAILED", async () => {
    expect(await deliver(transactionEvent("refused"))).toMatchObject({ ok: true, status: "FAILED" });
  });

  it("teste automático e eventos de outro tipo são ignoráveis (2xx, sem processar)", async () => {
    const raw = JSON.stringify({ event: "webhook.test", event_id: "test_1", test: true });
    expect(await deliver(raw)).toMatchObject({ ok: false, ignorable: true });
  });

  it("assinatura inválida é rejeitada", async () => {
    const raw = transactionEvent("completed");
    expect(await deliver(raw, sign(raw, now, "outro_segredo"))).toMatchObject({ ok: false, reason: "Assinatura inválida." });
  });

  it("sem o segredo do webhook a verificação falha alto, nunca aceita às cegas", async () => {
    await expect(gateway({ webhookSecret: null }).verifyWebhook({ headers: new Headers(), rawBody: "{}", url: URL_WEBHOOK })).rejects.toBeInstanceOf(ProviderConfigurationError);
  });
});
