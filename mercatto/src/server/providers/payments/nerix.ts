import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { logger } from "@/server/observability/logger";
import { ProviderConfigurationError, ProviderError, isProviderError } from "@/server/providers/errors";
import { providerRequest } from "@/server/providers/http";
import type {
  ClientPaymentAction,
  CreatePaymentInput,
  CreatePaymentResult,
  GatewayPaymentStatus,
  PaymentGateway,
  PaymentMethodCode,
  RefundResult,
  WebhookVerification,
} from "@/server/providers/payments/types";

/**
 * NERIX — pagamento por LINK hospedado (Pix e cartão na página segura do Nerix).
 *
 * Fluxo:
 *  1. O checkout cria um link por tentativa: POST /payment-links (valor em
 *     centavos, externalId = id do Payment, Idempotency-Key, validade até o fim
 *     da reserva e somente a forma escolhida: pix ou card).
 *  2. O comprador vai para a página do link (`url`) e paga lá.
 *  3. Confirmação: webhook `payment_link.paid` com HMAC-SHA256 em
 *     X-Nerix-Signature (`v1=`, sobre `{timestamp}.{corpo}`). Depois de validar a
 *     assinatura, o status é consultado em GET /payment-links/{id}. Estorno:
 *     `payment_link.refunded`.
 *  4. Conciliação: o checkout consulta GET /payment-links/{id} quando o webhook
 *     não chega (reconcilePayment).
 *
 * Autenticação: `Authorization: Bearer nerix_...` (chave da LOJA). Chaves de
 * integrador (`nerix_builder_...`) recebem 403 e são recusadas na inicialização.
 *
 * Limitações conhecidas:
 *  - A API de links não tem reembolso: o estorno é feito no painel do Nerix e o
 *    aviso `payment_link.refunded` atualiza o pagamento.
 *  - O valor pago não é comparado ao valor do pedido: o cartão parcelado na
 *    página do Nerix pode trazer juros conforme a configuração da conta.
 *  - O endpoint de desativação (POST /payment-links/{id}/disable) segue a
 *    documentação "Links de Pagamento" e deve ser validado com um link real.
 *
 * Segurança:
 *  - Nenhum dado do comprador além de nome e e-mail (prefill) é enviado; CPF e
 *    telefone não saem do Mercatto.
 *  - O status NUNCA vem só do corpo do webhook: confirma-se na API.
 *  - Nenhum dado pessoal vai para o log nem para `raw` do webhook.
 */

export const NERIX_PROVIDER = "nerix";
const API_BASE = "https://api.nerix.com.br/api/v1";
const REQUEST_TIMEOUT_MS = 15_000;
/** Janela aceita para o carimbo X-Nerix-Timestamp (anti-replay). */
const WEBHOOK_TOLERANCE_SECONDS = 300;
const MIN_AMOUNT_CENTS = 100; // R$ 1,00
const MAX_AMOUNT_CENTS = 1_000_000; // R$ 10.000,00 por link
const MAX_EXPIRES_HOURS = 720;
const DESCRIPTION_MAX = 120;
const UNAVAILABLE_MESSAGE = "Não foi possível falar com o Nerix agora. Tente novamente em instantes.";
const REJECTED_MESSAGE = "Não foi possível gerar o pagamento. Tente novamente em instantes ou escolha outra forma de pagamento.";

// ---------------------------------------------------------------------------
// Mapeamentos e utilidades puras (exportados para testes)
// ---------------------------------------------------------------------------

/** Status do link -> status interno. Desconhecido => PENDING (nunca confirma pagamento por engano). */
export function mapNerixLinkStatus(status: string): GatewayPaymentStatus {
  switch (status) {
    case "active":
      return "PENDING";
    case "paid":
      return "PAID";
    case "expired":
      return "EXPIRED";
    case "cancelled":
      return "CANCELLED";
    default:
      logger.warn("payments.nerix.unknown_link_status", { status });
      return "PENDING";
  }
}

/** Tipo de evento do webhook -> status interno. Eventos sem tratamento => null (ignorados). */
export function mapNerixEventType(type: string): GatewayPaymentStatus | null {
  if (type === "payment_link.paid") return "PAID";
  if (type === "payment_link.refunded") return "REFUNDED";
  return null;
}

/** Forma escolhida no checkout => formas aceitas no link (o comprador não troca de forma na página). */
export function nerixPaymentMethods(method: PaymentMethodCode): string[] {
  return method === "PIX" ? ["pix"] : ["card"];
}

/** Horas de validade do link (1 a 720), arredondadas para cima para cobrir a reserva. */
export function nerixExpiresInHours(expiresAt: Date, nowMs: number = Date.now()): number {
  const hours = Math.ceil((expiresAt.getTime() - nowMs) / 3_600_000);
  if (!Number.isFinite(hours)) return 1;
  return Math.min(MAX_EXPIRES_HOURS, Math.max(1, hours));
}

/** HMAC-SHA256 de `{timestamp}.{corpo bruto}` com o segredo whsec_... (documentação do Nerix). */
export function signNerixPayload(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
}

/** Valida X-Nerix-Signature (`v1=<hex>`) e a janela do carimbo, em tempo constante. */
export function verifyNerixSignature(input: {
  secret: string;
  timestamp: string | null;
  signatureHeader: string | null;
  rawBody: string;
  nowSeconds: number;
}): boolean {
  if (!input.timestamp || !input.signatureHeader) return false;
  if (!/^\d{1,12}$/.test(input.timestamp)) return false;
  if (Math.abs(input.nowSeconds - Number(input.timestamp)) > WEBHOOK_TOLERANCE_SECONDS) return false;
  const received = /^v1=([0-9a-f]{64})$/i.exec(input.signatureHeader.trim())?.[1];
  if (!received) return false;
  const expected = Buffer.from(signNerixPayload(input.secret, input.timestamp, input.rawBody), "hex");
  const provided = Buffer.from(received.toLowerCase(), "hex");
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

// ---------------------------------------------------------------------------
// Respostas da API (somente os campos usados; o restante é descartado)
// ---------------------------------------------------------------------------

const paymentLinkSchema = z.object({
  id: z.string().min(1).max(200),
  status: z.string(),
  url: z.string().max(500).nullish(),
  externalId: z.string().max(200).nullish(),
});
type NerixPaymentLink = z.infer<typeof paymentLinkSchema>;

const webhookSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(100),
  data: z
    .object({
      payment_link: z.object({ id: z.string().min(1).max(200), externalId: z.string().max(200).nullish() }).nullish(),
    })
    .nullish(),
});

function assertLinkId(id: string) {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) {
    throw new ProviderError({
      provider: NERIX_PROVIDER,
      kind: "http",
      code: "NOT_FOUND",
      httpStatus: 404,
      userMessage: "Pagamento não encontrado no Nerix.",
      retryable: false,
    });
  }
}

function invalidResponse(detail: string): ProviderError {
  logger.error("payments.nerix.invalid_response", { detail });
  return new ProviderError({
    provider: NERIX_PROVIDER,
    kind: "invalid_response",
    code: "PAYMENT_FAILED",
    userMessage: UNAVAILABLE_MESSAGE,
  });
}

export type NerixConfig = {
  apiKey: string;
  webhookSecret?: string | null;
  /** Base da API (substituível em testes). */
  apiBase?: string;
};

export class NerixGateway implements PaymentGateway {
  readonly name = NERIX_PROVIDER;
  readonly isSandbox = false;
  readonly supportsMethods: PaymentMethodCode[] = ["PIX", "CREDIT_CARD"];
  readonly minAmountCents = MIN_AMOUNT_CENTS;
  readonly maxAmountCents = MAX_AMOUNT_CENTS;
  readonly hostedCheckout = true;
  readonly publicKey = null;

  private readonly apiKey: string;
  private readonly webhookSecret: string | null;
  private readonly apiBase: string;

  constructor(config: NerixConfig) {
    if (!config.apiKey) {
      throw new ProviderConfigurationError(NERIX_PROVIDER, "PAYMENT_PROVIDER=nerix requer NERIX_API_KEY (Nerix > Configurações > Integrações > API key).");
    }
    if (config.apiKey.startsWith("nerix_builder_")) {
      throw new ProviderConfigurationError(NERIX_PROVIDER, "NERIX_API_KEY deve ser a chave da loja (nerix_...), não a chave de integrador (nerix_builder_...).");
    }
    if (!config.apiKey.startsWith("nerix_")) {
      throw new ProviderConfigurationError(NERIX_PROVIDER, "NERIX_API_KEY inválida: a chave da loja começa com nerix_.");
    }
    this.apiKey = config.apiKey;
    this.webhookSecret = config.webhookSecret || null;
    this.apiBase = config.apiBase ?? API_BASE;
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return { Authorization: `Bearer ${this.apiKey}`, ...extra };
  }

  private async fetchLink(providerPaymentId: string): Promise<NerixPaymentLink> {
    assertLinkId(providerPaymentId);
    const { data } = await providerRequest<unknown>({
      provider: NERIX_PROVIDER,
      url: `${this.apiBase}/payment-links/${providerPaymentId}`,
      method: "GET",
      headers: this.authHeaders(),
      timeoutMs: REQUEST_TIMEOUT_MS,
      userMessage: UNAVAILABLE_MESSAGE,
      errorCode: "PAYMENT_FAILED",
    });
    const parsed = paymentLinkSchema.safeParse(data);
    if (!parsed.success) throw invalidResponse("payment link schema mismatch");
    return parsed.data;
  }

  /** Corpo de POST /payment-links. Não inclui CPF nem telefone. */
  buildCreateLinkBody(input: CreatePaymentInput, nowMs: number = Date.now()): Record<string, unknown> {
    return {
      amount: input.amountCents,
      description: input.description.slice(0, DESCRIPTION_MAX),
      type: "single",
      expiresInHours: nerixExpiresInHours(input.expiresAt, nowMs),
      externalId: input.paymentId,
      paymentMethods: nerixPaymentMethods(input.method),
      customer: { name: input.payer.name.slice(0, 120), email: input.payer.email.slice(0, 200) },
      ...(input.returnUrl?.startsWith("https://") ? { successUrl: input.returnUrl } : {}),
    };
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents < MIN_AMOUNT_CENTS || input.amountCents > MAX_AMOUNT_CENTS) {
      throw new ProviderError({
        provider: NERIX_PROVIDER,
        kind: "rejected",
        code: "PAYMENT_FAILED",
        userMessage: "O valor está fora do limite aceito pelo meio de pagamento (R$ 1,00 a R$ 10.000,00).",
        retryable: false,
      });
    }

    let data: unknown;
    try {
      ({ data } = await providerRequest<unknown>({
        provider: NERIX_PROVIDER,
        url: `${this.apiBase}/payment-links`,
        method: "POST",
        headers: this.authHeaders({ "Idempotency-Key": input.idempotencyKey }),
        json: this.buildCreateLinkBody(input),
        timeoutMs: REQUEST_TIMEOUT_MS,
        userMessage: UNAVAILABLE_MESSAGE,
        errorCode: "PAYMENT_FAILED",
      }));
    } catch (error) {
      // 4xx: forma não habilitada na loja, pedido inválido ou chave recusada. Repetir sem mudar nada não resolve.
      if (isProviderError(error) && error.kind === "http") {
        throw new ProviderError({
          provider: NERIX_PROVIDER,
          kind: "rejected",
          code: "PAYMENT_FAILED",
          httpStatus: error.httpStatus,
          userMessage: REJECTED_MESSAGE,
          retryable: false,
          cause: error,
        });
      }
      throw error;
    }

    const parsed = paymentLinkSchema.safeParse(data);
    if (!parsed.success || !parsed.data.url?.startsWith("https://")) throw invalidResponse("create link schema mismatch");
    const link = parsed.data;
    const status = mapNerixLinkStatus(link.status);
    logger.info("payments.nerix.created", { paymentId: input.paymentId, providerPaymentId: link.id, method: input.method, status });
    return { providerPaymentId: link.id, status, isSandbox: false };
  }

  /** Página do link onde o comprador paga (Pix ou cartão). Link que não está ativo não tem ação. */
  async getClientAction(providerPaymentId: string): Promise<ClientPaymentAction | null> {
    const link = await this.fetchLink(providerPaymentId);
    const url = link.url;
    if (link.status !== "active" || !url || !url.startsWith("https://")) return null;
    return { type: "redirect", url };
  }

  async getPaymentStatus(providerPaymentId: string): Promise<GatewayPaymentStatus> {
    const link = await this.fetchLink(providerPaymentId);
    return mapNerixLinkStatus(link.status);
  }

  /** Desativa o link: o comprador não consegue mais pagar por ele. */
  async cancelPayment(providerPaymentId: string): Promise<void> {
    assertLinkId(providerPaymentId);
    await providerRequest({
      provider: NERIX_PROVIDER,
      url: `${this.apiBase}/payment-links/${providerPaymentId}/disable`,
      method: "POST",
      headers: this.authHeaders(),
      timeoutMs: REQUEST_TIMEOUT_MS,
      userMessage: "Não foi possível desativar o link de pagamento no Nerix.",
      errorCode: "PAYMENT_FAILED",
    });
    logger.info("payments.nerix.disabled", { providerPaymentId });
  }

  /** A API de links não tem reembolso: o estorno é feito no painel do Nerix e o aviso `payment_link.refunded` atualiza o pagamento. */
  async refund(): Promise<RefundResult> {
    throw new ProviderError({
      provider: NERIX_PROVIDER,
      kind: "rejected",
      code: "PAYMENT_FAILED",
      userMessage: "Reembolsos do Nerix são feitos no painel do Nerix, não pelo sistema da loja.",
      retryable: false,
    });
  }

  /**
   * Valida a assinatura e confirma o status na API.
   * - Assinatura ausente, inválida ou fora da janela de 5 minutos => { ok: false }.
   * - Evento autêntico sem tratamento (ex.: order.approved) => { ok: false, ignorable: true }.
   * - Falha ao consultar a API => LANÇA (a rota responde 5xx e o Nerix reenvia).
   */
  async verifyWebhook(request: { headers: Headers; rawBody: string; url: string }): Promise<WebhookVerification> {
    if (!this.webhookSecret) {
      throw new ProviderConfigurationError(NERIX_PROVIDER, "NERIX_WEBHOOK_SECRET não configurado (Nerix > Integrações > Webhooks > segredo whsec_...).");
    }

    const valid = verifyNerixSignature({
      secret: this.webhookSecret,
      timestamp: request.headers.get("x-nerix-timestamp"),
      signatureHeader: request.headers.get("x-nerix-signature"),
      rawBody: request.rawBody,
      nowSeconds: Math.floor(Date.now() / 1000),
    });
    if (!valid) return { ok: false, reason: "Assinatura inválida ou evento fora da janela de tempo." };

    let json: unknown;
    try {
      json = JSON.parse(request.rawBody);
    } catch {
      return { ok: false, reason: "Corpo do webhook não é JSON válido." };
    }
    const parsed = webhookSchema.safeParse(json);
    if (!parsed.success) return { ok: false, reason: "Evento com formato inválido." };
    const event = parsed.data;

    const eventStatus = mapNerixEventType(event.type);
    if (!eventStatus) return { ok: false, ignorable: true, reason: `Evento ignorado (${event.type}).` };

    const link = event.data?.payment_link;
    if (!link) return { ok: false, reason: "Evento sem payment_link." };

    // Pagamento: a confirmação vem da API (o link precisa estar "paid" lá).
    // Estorno: o link pode continuar "paid" depois do reembolso, então vale o evento assinado.
    const status = eventStatus === "PAID" ? mapNerixLinkStatus((await this.fetchLink(link.id)).status) : eventStatus;

    logger.info("payments.nerix.webhook", { eventId: event.id, type: event.type, status });
    return {
      ok: true,
      eventId: event.id,
      type: event.type,
      providerPaymentId: link.id,
      status,
      externalReference: link.externalId ?? null,
      raw: { event: { id: event.id, type: event.type }, paymentLink: { id: link.id, status } },
    };
  }
}
