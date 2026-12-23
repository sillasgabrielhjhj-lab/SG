import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";
import { z } from "zod";
import { formatBRL } from "@/lib/money";
import { logger } from "@/server/observability/logger";
import { ProviderConfigurationError, ProviderError, isProviderError } from "@/server/providers/errors";
import { providerRequest } from "@/server/providers/http";
import type {
  CreatePaymentInput,
  CreatePaymentResult,
  GatewayPaymentStatus,
  PaymentGateway,
  PaymentMethodCode,
  RefundResult,
  WebhookVerification,
} from "@/server/providers/payments/types";

/**
 * SYNCPAY — API de parceiro (docs.syncpayments.com.br). Valores em REAIS na API;
 * internamente tudo é centavos inteiros.
 *
 *  - Autenticação: POST /auth-token (client_id + client_secret) gera um bearer de 1 h,
 *    guardado em memória e renovado 1 minuto antes de expirar. Um 401 renova uma vez
 *    (a requisição recusada por autenticação não foi processada).
 *  - PIX: POST /cash-in devolve o código copia e cola (`pix_code`) e o `identifier`
 *    (= reference_id da transação). O QR é gerado aqui. A rota NÃO é idempotente:
 *    nunca é repetida automaticamente. Falha de rede ou 5xx = falha da tentativa,
 *    sem código exibido ao comprador, então não há cobrança que o comprador possa pagar.
 *  - Cartão: o iFrame de pagamento gera um token de uso único (`card_token.` ou
 *    `apple_pay_token.`); o servidor cobra em POST /credit-card. Um 200 quer dizer
 *    "submetida", não "paga": o resultado vem pelo webhook. Timeout, 5xx ou
 *    `transaction_id` ausente = resultado DESCONHECIDO: a tentativa fica pendente
 *    (providerPaymentId nulo) e o pedido NÃO pode ser cobrado de novo até o webhook
 *    confirmar. Recusas definitivas (403, 409, 422) viram falha da tentativa.
 *  - Reembolso: POST /transaction/{reference_id}/refund devolve a venda INTEIRA.
 *    Não há reembolso parcial. A solicitação nasce `requested`; o resultado final
 *    chega por webhook de reembolso, que não é assinado.
 *  - Webhook (evento `transaction`): cabeçalho X-SyncPay-Signature = "t=<unix>,v1=<hex>",
 *    HMAC-SHA256 de "<t>.<corpo bruto>" com o token do webhook (SYNCPAY_WEBHOOK_SECRET),
 *    tolerância de 5 minutos. O status vem do corpo assinado: consultar a API
 *    gastaria o limite de 5 consultas por venda em 30 dias.
 *  - Referência: a descrição enviada leva "[ref:<id do pagamento>]". Se a resposta da
 *    criação se perder, o webhook ainda encontra o pagamento por essa referência.
 *  - Parcelamento: somente à vista (1x). A SyncPay aplica juros por cima do valor base
 *    a partir de 2x e a tabela não foi confirmada.
 *  - Sem sandbox: a SyncPay não documenta ambiente de teste. isSandbox é sempre false.
 *  - Dados pessoais: CPF, e-mail e dados do pagador não entram em logs nem no resumo
 *    do webhook guardado.
 */

export const SYNCPAY_PROVIDER = "syncpayments";
export const SYNCPAY_API_HOST = "https://api.syncpayments.com.br";
/** Origem do iFrame de pagamento (formulário de cartão e Apple Pay). */
export const SYNCPAY_IFRAME_ORIGIN = "https://app.syncpayments.com.br";
export const SYNCPAY_SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

const TOKEN_REFRESH_MARGIN_MS = 60_000;
const REQUEST_TIMEOUT_MS = 20_000;
/** Menor cobrança aceita pela SyncPay (R$ 1,00). */
const MIN_CHARGE_CENTS = 100;
const UNAVAILABLE_MESSAGE = "Não foi possível falar com o processador de pagamentos. Tente novamente em instantes.";
const PIX_FAILED_MESSAGE = "Não foi possível gerar o PIX agora. Tente novamente em instantes.";
const CARD_FAILED_MESSAGE = "Não foi possível concluir a compra com este cartão. Tente outro cartão ou pague com PIX.";
const REFUND_FAILED_MESSAGE = "Não foi possível solicitar o reembolso à SyncPay. Tente novamente.";
const CARD_REFUSAL_MESSAGES: Record<number, string> = {
  403: "Esta compra não pôde ser autorizada com cartão. Tente outro cartão ou pague com PIX.",
  409: "Este cartão já foi usado nesta compra. Informe os dados do cartão novamente.",
  422: "O cartão foi recusado pelo emissor ou os dados não foram aceitos. Tente outro cartão ou pague com PIX.",
};

const CARD_TOKEN = /^(card_token|apple_pay_token)\.\S{8,500}$/;
const REFERENCE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REFERENCE_TAG = /\[ref:([A-Za-z0-9_-]{6,64})\]/;

// ---------------------------------------------------------------------------
// Funções puras (exportadas para testes)
// ---------------------------------------------------------------------------

/** Centavos inteiros para reais com 2 casas, sem ponto flutuante na montagem. */
export function reaisFromCents(cents: number): number {
  if (!Number.isSafeInteger(cents)) throw new RangeError("valor em centavos inválido");
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return Number(`${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`);
}

/** Reais recebidos da SyncPay para centavos inteiros. */
export function centsFromReais(value: number): number {
  return Math.round(value * 100);
}

export function parseSyncpaySignature(header: string): { timestamp: number; signatures: string[] } | null {
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.trim().split("=", 2);
    if (key === "t" && value && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (key === "v1" && value && /^[0-9a-f]{64}$/i.test(value)) signatures.push(value.toLowerCase());
  }
  return timestamp !== null && signatures.length ? { timestamp, signatures } : null;
}

/** HMAC-SHA256 de "<t>.<corpo bruto>", comparação em tempo constante e janela anti-replay. */
export function verifySyncpaySignature(input: { payload: string; header: string | null; secret: string; nowSeconds?: number; toleranceSeconds?: number }): boolean {
  if (!input.header) return false;
  const parsed = parseSyncpaySignature(input.header);
  if (!parsed) return false;
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - parsed.timestamp) > (input.toleranceSeconds ?? SYNCPAY_SIGNATURE_TOLERANCE_SECONDS)) return false;
  const expected = createHmac("sha256", input.secret).update(`${parsed.timestamp}.${input.payload}`, "utf8").digest();
  return parsed.signatures.some((signature) => {
    const received = Buffer.from(signature, "hex");
    return received.length === expected.length && timingSafeEqual(received, expected);
  });
}

/**
 * Status da transação -> status interno. Desconhecido => PENDING (nunca confirma
 * pagamento por engano). `refunding` e `med` não mudam uma venda já paga.
 */
export function mapSyncpayStatus(status: string): GatewayPaymentStatus {
  switch (status) {
    case "completed":
      return "PAID";
    case "pending":
      return "PENDING";
    case "failed":
    case "refused":
    case "three_ds_failed":
      return "FAILED";
    case "refunded":
    case "chargeback":
      return "REFUNDED";
    case "refunding":
    case "med":
      return "PAID";
    default:
      logger.warn("payments.syncpay.unknown_status", { status });
      return "PENDING";
  }
}

/** Status da solicitação de reembolso -> status interno. */
export function mapSyncpayRefundStatus(status: string): RefundResult["status"] {
  if (status === "completed") return "SUCCEEDED";
  if (status === "rejected" || status === "cancelled") return "FAILED";
  return "PENDING";
}

/** Descrição da cobrança com a referência interna do pagamento (ver cabeçalho). */
export function describePayment(description: string, paymentId: string): string {
  const text = description.replace(/\s+/g, " ").trim().slice(0, 120);
  return `${text} [ref:${paymentId}]`;
}

/** Referência interna do pagamento a partir da descrição devolvida pelo webhook. */
export function referenceFromDescription(description: string | null | undefined): string | null {
  return description?.match(REFERENCE_TAG)?.[1] ?? null;
}

/** Motivo do reembolso enviado à análise (a SyncPay exige 20 a 1000 caracteres). */
export function buildRefundDetails(reason: string | undefined): string {
  const text = (reason ?? "").replace(/\s+/g, " ").trim().slice(0, 900);
  return `Reembolso solicitado pelo lojista via Mercatto${text ? `: ${text}` : "."}`;
}

// ---------------------------------------------------------------------------
// Respostas da API (somente os campos usados)
// ---------------------------------------------------------------------------

const authSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().int().positive() });
const cashInSchema = z.object({ pix_code: z.string().min(1), identifier: z.string().min(1) });
const cardSchema = z.object({ data: z.object({ transaction_id: z.string().min(1).nullish() }) });
const transactionSchema = z.object({ data: z.object({ transaction: z.object({ status: z.string().min(1) }) }) });
const refundSchema = z.object({ data: z.object({ code: z.string().min(1), status: z.string().min(1) }) });

const eventSchema = z.object({
  event: z.string(),
  event_id: z.string().min(1),
  occurred_at: z.string().nullish(),
  transaction: z
    .object({
      reference_id: z.string().min(1),
      status: z.string().min(1),
      previous_status: z.string().nullish(),
      payment_method: z.string().nullish(),
      amount: z.number().nonnegative(),
      description: z.string().nullish(),
    })
    .nullish(),
});

function rejected(userMessage: string, cause?: unknown): ProviderError {
  return new ProviderError({ provider: SYNCPAY_PROVIDER, kind: "rejected", code: "PAYMENT_FAILED", userMessage, retryable: false, cause });
}

function invalidResponse(detail: string): ProviderError {
  logger.error("payments.syncpay.invalid_response", { detail });
  return new ProviderError({ provider: SYNCPAY_PROVIDER, kind: "invalid_response", code: "PAYMENT_FAILED", userMessage: UNAVAILABLE_MESSAGE });
}

function assertReferenceId(id: string): void {
  if (!REFERENCE_ID.test(id)) {
    throw new ProviderError({ provider: SYNCPAY_PROVIDER, kind: "rejected", code: "NOT_FOUND", userMessage: "Pagamento não encontrado na SyncPay.", retryable: false });
  }
}

export type SyncpayConfig = {
  clientId: string;
  clientSecret: string;
  /** Chave pública `pk_live_...` usada pelo iFrame de cartão. */
  publicKey?: string | null;
  /** Token do webhook (exibido uma única vez ao criar o webhook na SyncPay). */
  webhookSecret?: string | null;
  /** Host da API (substituível em testes). */
  apiHost?: string;
};

export class SyncpayGateway implements PaymentGateway {
  readonly name = SYNCPAY_PROVIDER;
  readonly isSandbox = false;
  readonly supportsMethods: PaymentMethodCode[];
  readonly minAmountCents = MIN_CHARGE_CENTS;
  /** Somente à vista até a tabela de juros do parcelamento ser confirmada. */
  readonly maxInstallments = 1;
  /** Consultar o status consome um limite de 5 consultas por venda em 30 dias. */
  readonly statusQueryLimited = true;
  /** A SyncPay reembolsa a venda inteira. */
  readonly supportsPartialRefund = false;
  readonly publicKey: string | null;

  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly webhookSecret: string | null;
  private readonly apiHost: string;
  private token: { value: string; expiresAt: number } | null = null;
  private pendingToken: Promise<string> | null = null;

  constructor(config: SyncpayConfig) {
    const clientId = config.clientId.trim();
    const clientSecret = config.clientSecret.trim();
    if (!clientId || !clientSecret) {
      throw new ProviderConfigurationError(
        SYNCPAY_PROVIDER,
        "PAYMENT_PROVIDER=syncpayments requer SYNCPAY_CLIENT_ID e SYNCPAY_CLIENT_SECRET — painel da SyncPay > Developer > API > Chaves API.",
      );
    }
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.webhookSecret = config.webhookSecret?.trim() || null;
    this.apiHost = config.apiHost ?? SYNCPAY_API_HOST;

    const publicKey = config.publicKey?.trim() || null;
    this.publicKey = publicKey?.startsWith("pk_live_") ? publicKey : null;
    if (!this.publicKey) {
      logger.error("payments.syncpay.card_disabled", { reason: publicKey ? "SYNCPAY_PUBLIC_KEY com formato inesperado" : "SYNCPAY_PUBLIC_KEY ausente" });
    }
    this.supportsMethods = this.publicKey ? ["PIX", "CREDIT_CARD"] : ["PIX"];
  }

  private url(version: "v1" | "v2", path: string): string {
    return `${this.apiHost}/api/partner/${version}${path}`;
  }

  private async accessToken(refresh: boolean): Promise<string> {
    if (!refresh && this.token && this.token.expiresAt > Date.now()) return this.token.value;
    this.pendingToken ??= this.fetchToken().finally(() => {
      this.pendingToken = null;
    });
    return this.pendingToken;
  }

  private async fetchToken(): Promise<string> {
    const { data } = await providerRequest<unknown>({
      provider: SYNCPAY_PROVIDER,
      url: this.url("v1", "/auth-token"),
      method: "POST",
      json: { client_id: this.clientId, client_secret: this.clientSecret },
      timeoutMs: REQUEST_TIMEOUT_MS,
      userMessage: UNAVAILABLE_MESSAGE,
      errorCode: "PAYMENT_FAILED",
    });
    const parsed = authSchema.safeParse(data);
    if (!parsed.success) throw invalidResponse("auth-token schema mismatch");
    this.token = { value: parsed.data.access_token, expiresAt: Date.now() + parsed.data.expires_in * 1000 - TOKEN_REFRESH_MARGIN_MS };
    return parsed.data.access_token;
  }

  /** Chamada autenticada. Um 401 (token expirado/revogado) renova o token e repete uma vez. */
  private async api(
    version: "v1" | "v2",
    path: string,
    options: { method: "GET" | "POST"; json?: unknown; acceptStatuses?: number[]; userMessage: string },
  ): Promise<{ status: number; data: unknown }> {
    const send = async (refresh: boolean) => {
      const token = await this.accessToken(refresh);
      return providerRequest<unknown>({
        provider: SYNCPAY_PROVIDER,
        url: this.url(version, path),
        method: options.method,
        headers: { Authorization: `Bearer ${token}` },
        json: options.json,
        timeoutMs: REQUEST_TIMEOUT_MS,
        userMessage: options.userMessage,
        errorCode: "PAYMENT_FAILED",
        acceptStatuses: options.acceptStatuses,
      });
    };
    try {
      return await send(false);
    } catch (error) {
      if (isProviderError(error) && error.httpStatus === 401) return send(true);
      throw error;
    }
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) throw rejected("Valor do pagamento inválido.");
    if (input.amountCents < MIN_CHARGE_CENTS) throw rejected(`O valor mínimo para pagamento é ${formatBRL(MIN_CHARGE_CENTS)}.`);
    if (!this.supportsMethods.includes(input.method)) throw rejected("Forma de pagamento indisponível.");
    if (input.installments > this.maxInstallments) throw rejected("Parcelamento indisponível neste meio de pagamento. Escolha pagar à vista.");

    const cpf = input.payer.cpf.replace(/\D/g, "");
    if (cpf.length !== 11) throw rejected("CPF inválido. Revise seus dados e tente novamente.");
    const amount = reaisFromCents(input.amountCents);
    const description = describePayment(input.description, input.paymentId);
    const name = input.payer.name.trim().slice(0, 120);
    const email = input.payer.email.trim();

    if (input.method === "PIX") {
      return this.createPix(input, { amount, description, client: { name, email, document: cpf } });
    }
    return this.createCard(input, { amount, description, client: { name, email }, cpf });
  }

  private async createPix(
    input: CreatePaymentInput,
    body: { amount: number; description: string; client: { name: string; email: string; document: string } },
  ): Promise<CreatePaymentResult> {
    // Sem repetição automática: a rota não é idempotente. Falha aqui = nenhum código foi exibido ao comprador.
    const { data } = await this.api("v1", "/cash-in", { method: "POST", json: body, userMessage: PIX_FAILED_MESSAGE });
    const parsed = cashInSchema.safeParse(data);
    if (!parsed.success) throw invalidResponse("cash-in schema mismatch");
    const qrCode = parsed.data.pix_code;
    logger.info("payments.syncpay.created", { paymentId: input.paymentId, method: "PIX" });
    return {
      providerPaymentId: parsed.data.identifier,
      status: "PENDING",
      pix: {
        qrCode,
        qrCodeImageDataUrl: await QRCode.toDataURL(qrCode, { errorCorrectionLevel: "M", margin: 1, width: 320 }),
        expiresAt: input.expiresAt,
      },
      isSandbox: false,
    };
  }

  private async createCard(
    input: CreatePaymentInput,
    base: { amount: number; description: string; client: { name: string; email: string }; cpf: string },
  ): Promise<CreatePaymentResult> {
    const token = input.cardToken?.trim() ?? "";
    if (!CARD_TOKEN.test(token)) throw rejected("Dados do cartão ausentes. Preencha o cartão novamente.");
    const device = input.device;
    if (!device?.ip || device.ip === "unknown") throw rejected("Não foi possível identificar o dispositivo. Recarregue a página e tente novamente.");
    if (!/^https:\/\//.test(device.pageUrl) || device.pageUrl.length > 2048) {
      logger.error("payments.syncpay.card_requires_https", { pageUrl: device.pageUrl.slice(0, 40) });
      throw rejected("Pagamento com cartão indisponível: o site precisa de endereço HTTPS.");
    }

    const body = {
      amount: base.amount,
      description: base.description,
      installments: 1,
      card: { token },
      client: { name: base.client.name, email: base.client.email, document: { type: "cpf", number: base.cpf } },
      device: { ip: device.ip, user_agent: device.userAgent?.slice(0, 300) || "desconhecido", page_url: device.pageUrl, metadata: { pedido: input.paymentId } },
    };

    let response: { status: number; data: unknown };
    try {
      response = await this.api("v1", "/credit-card", { method: "POST", json: body, acceptStatuses: [403, 409, 422], userMessage: CARD_FAILED_MESSAGE });
    } catch (error) {
      // Resposta 2xx ilegível também conta: a cobrança pode ter sido aceita.
      if (isProviderError(error) && (error.kind === "timeout" || error.kind === "network" || error.kind === "unavailable" || error.kind === "invalid_response")) {
        // Resultado desconhecido: a cobrança pode ter sido feita. Não recusa e não repete.
        logger.error("payments.syncpay.card_in_doubt", { paymentId: input.paymentId, kind: error.kind, httpStatus: error.httpStatus });
        return { providerPaymentId: null, status: "PENDING", isSandbox: false };
      }
      throw error;
    }

    if (response.status === 403 || response.status === 409 || response.status === 422) {
      logger.warn("payments.syncpay.card_refused", { paymentId: input.paymentId, httpStatus: response.status });
      throw rejected(CARD_REFUSAL_MESSAGES[response.status] ?? CARD_FAILED_MESSAGE);
    }

    const parsed = cardSchema.safeParse(response.data);
    const transactionId = parsed.success ? (parsed.data.data.transaction_id ?? null) : null;
    if (!transactionId) {
      // Cobrança submetida sem referência: aguarda o webhook (encontrado pela descrição).
      logger.error("payments.syncpay.card_without_reference", { paymentId: input.paymentId });
      return { providerPaymentId: null, status: "PENDING", isSandbox: false };
    }
    logger.info("payments.syncpay.created", { paymentId: input.paymentId, method: "CREDIT_CARD" });
    return { providerPaymentId: transactionId, status: "PENDING", isSandbox: false };
  }

  async getPaymentStatus(providerPaymentId: string): Promise<GatewayPaymentStatus> {
    assertReferenceId(providerPaymentId);
    const { data } = await this.api("v2", `/transactions/${providerPaymentId}`, { method: "GET", userMessage: UNAVAILABLE_MESSAGE });
    const parsed = transactionSchema.safeParse(data);
    if (!parsed.success) throw invalidResponse("transactions schema mismatch");
    return mapSyncpayStatus(parsed.data.data.transaction.status);
  }

  /** A API de parceiro não cancela cobranças: o Pix pendente expira no banco e o cartão é cobrado na hora. */
  async cancelPayment(providerPaymentId: string): Promise<void> {
    logger.info("payments.syncpay.cancel_not_supported", { providerPaymentId });
  }

  /** Reembolso da venda inteira. A SyncPay não aceita o `amount` parcial: o serviço só chama com o total. */
  async refund(providerPaymentId: string, amountCents: number, _idempotencyKey: string, context?: { reason?: string }): Promise<RefundResult> {
    assertReferenceId(providerPaymentId);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw rejected("Valor de reembolso inválido.");
    // Sem chave de idempotência nesta rota: a própria SyncPay recusa (409) uma segunda solicitação em andamento.
    const { data } = await this.api("v1", `/transaction/${providerPaymentId}/refund`, {
      method: "POST",
      json: { reason: "other", reason_details: buildRefundDetails(context?.reason) },
      userMessage: REFUND_FAILED_MESSAGE,
    });
    const parsed = refundSchema.safeParse(data);
    if (!parsed.success) throw invalidResponse("refund schema mismatch");
    const status = mapSyncpayRefundStatus(parsed.data.data.status);
    logger.info("payments.syncpay.refund", { providerPaymentId, amountCents, providerStatus: parsed.data.data.status });
    return { providerRefundId: parsed.data.data.code, status };
  }

  /**
   * Valida a assinatura e lê o evento de transação. Assinatura inválida => { ok: false }.
   * Evento autêntico que não é de transação (inclui o teste automático) => ignorável.
   */
  async verifyWebhook(request: { headers: Headers; rawBody: string; url: string }): Promise<WebhookVerification> {
    if (!this.webhookSecret) {
      throw new ProviderConfigurationError(SYNCPAY_PROVIDER, "SYNCPAY_WEBHOOK_SECRET não configurado (SyncPay > Developer > API > Webhooks: token mostrado ao criar o webhook).");
    }
    if (!verifySyncpaySignature({ payload: request.rawBody, header: request.headers.get("x-syncpay-signature"), secret: this.webhookSecret })) {
      return { ok: false, reason: "Assinatura inválida." };
    }

    let json: unknown;
    try {
      json = JSON.parse(request.rawBody);
    } catch {
      return { ok: false, reason: "Corpo do webhook não é JSON válido." };
    }
    const parsed = eventSchema.safeParse(json);
    if (!parsed.success) return { ok: false, ignorable: true, reason: "Evento com formato não reconhecido." };
    const event = parsed.data;
    if (event.event !== "transaction.created" && event.event !== "transaction.updated") {
      return { ok: false, ignorable: true, reason: `Evento ignorado (${event.event}).` };
    }
    const tx = event.transaction;
    if (!tx) return { ok: false, ignorable: true, reason: "Evento de transação sem dados." };

    const status = mapSyncpayStatus(tx.status);
    const amountCents = centsFromReais(tx.amount);
    return {
      ok: true,
      eventId: event.event_id,
      type: event.event,
      providerPaymentId: tx.reference_id,
      status,
      ...(status === "PAID" ? { paidAmountCents: amountCents } : {}),
      externalReference: referenceFromDescription(tx.description),
      // Resumo sem dados pessoais (CPF, e-mail, conta do pagador).
      raw: {
        event: event.event,
        eventId: event.event_id,
        occurredAt: event.occurred_at ?? null,
        status: tx.status,
        previousStatus: tx.previous_status ?? null,
        paymentMethod: tx.payment_method ?? null,
        amountCents,
      },
    };
  }
}
