/**
 * Contrato de gateway de pagamento. A aplicação NUNCA depende de um gateway
 * específico: checkout/pedidos falam apenas com esta interface.
 *
 * Implementações:
 *  - "dev": gateway de DESENVOLVIMENTO. Não movimenta dinheiro. Gera PIX de
 *    demonstração (inválido para pagamento) e permite simular aprovação/recusa
 *    disparando o MESMO fluxo de webhook assinado usado em produção.
 *  - "mercadopago": integração real via API REST (requer credenciais).
 *  - "stripe": integração real via API REST (PaymentIntents: PIX e cartão).
 *  - "syncpayments": integração real via API de parceiro (PIX e cartão por
 *    iFrame; somente à vista por enquanto).
 */
export type PaymentMethodCode = "PIX" | "CREDIT_CARD";

/** Dados do navegador do comprador, exigidos por alguns processadores na cobrança com cartão. */
export type BuyerDevice = {
  /** IP do comprador (cabeçalho repassado pela hospedagem). */
  ip: string;
  userAgent: string | null;
  /** Página HTTPS em que a compra foi feita. */
  pageUrl: string;
};

export type CreatePaymentInput = {
  /** Chave idempotente (mesma chave => mesmo pagamento no gateway). */
  idempotencyKey: string;
  /** Id interno do pagamento (referência externa no gateway). */
  paymentId: string;
  amountCents: number;
  method: PaymentMethodCode;
  installments: number;
  description: string;
  payer: { name: string; email: string; cpf: string; phone?: string | null };
  /** Somente para cartão: token gerado no navegador pelo SDK do gateway. Nunca o PAN. */
  cardToken?: string | null;
  /** Bandeira/últimos dígitos informados pelo SDK (opcional, apenas exibição). */
  cardBrand?: string | null;
  cardLast4?: string | null;
  /**
   * Somente cartão: identificadores devolvidos pelo SDK do gateway no navegador
   * (Mercado Pago: `payment_method_id`, ex. "visa"/"master", e `issuer_id`).
   */
  paymentMethodId?: string | null;
  issuerId?: string | null;
  /** Dados do navegador do comprador (cartão, quando o processador exige). */
  device?: BuyerDevice | null;
  expiresAt: Date;
  notificationUrl: string;
};

export type GatewayPaymentStatus = "PENDING" | "AUTHORIZED" | "PAID" | "FAILED" | "CANCELLED" | "EXPIRED" | "REFUNDED" | "PARTIALLY_REFUNDED";

export type CreatePaymentResult = {
  /**
   * Id no provedor. `null` = resultado desconhecido: a cobrança pode ter sido feita
   * sem o provedor devolver a referência. A tentativa fica pendente até o webhook
   * confirmar, e não pode ser repetida enquanto isso.
   */
  providerPaymentId: string | null;
  status: GatewayPaymentStatus;
  pix?: { qrCode: string; qrCodeImageDataUrl: string; expiresAt: Date };
  card?: { brand: string | null; last4: string | null };
  failureReason?: string | null;
  isSandbox: boolean;
};

export type WebhookVerification =
  | {
      ok: true;
      /** Id único do evento no provedor (idempotência). */
      eventId: string;
      type: string;
      providerPaymentId: string;
      /** Status consultado/confirmado no provedor (não confiar só no corpo). */
      status: GatewayPaymentStatus;
      paidAmountCents?: number;
      /** Referência externa registrada no gateway (= id interno do Payment), quando disponível. */
      externalReference?: string | null;
      raw: unknown;
    }
  | {
      ok: false;
      reason: string;
      /**
       * true quando o evento é autêntico mas irrelevante (ex.: tipo de evento não
       * tratado): responda 2xx para o provedor não reenviar, sem processar nada.
       */
      ignorable?: boolean;
    };

export type RefundResult = { providerRefundId: string; status: "PENDING" | "SUCCEEDED" | "FAILED" };

/**
 * Ação que o navegador do comprador precisa executar para concluir um
 * pagamento pendente (ex.: autenticação 3D Secure do banco na Stripe).
 */
export type ClientPaymentAction =
  | { type: "stripe_sdk"; clientSecret: string }
  /** Somente em modo de teste: página do gateway que simula o pagamento do PIX. */
  | { type: "pix_test_page"; url: string };

export interface PaymentGateway {
  readonly name: string;
  /** true quando nenhuma cobrança real é realizada. */
  readonly isSandbox: boolean;
  readonly supportsMethods: PaymentMethodCode[];
  /** Menor valor que o processador aceita cobrar (centavos); abaixo disso o checkout avisa antes de criar o pedido. */
  readonly minAmountCents?: number;
  /** Maior número de parcelas aceito pelo gateway (ausente = sem limite próprio). */
  readonly maxInstallments?: number;
  /** Consultar o status tem limite de uso no provedor: a conciliação só consulta quando forçada. */
  readonly statusQueryLimited?: boolean;
  /** false = o reembolso só pode ser da cobrança inteira (ausente = reembolso parcial permitido). */
  readonly supportsPartialRefund?: boolean;
  /** Chave pública usada pelo formulário de cartão no navegador (quando aplicável). */
  readonly publicKey?: string | null;
  /** Ação pendente no navegador para um pagamento (somente gateways que exigem). */
  getClientAction?(providerPaymentId: string): Promise<ClientPaymentAction | null>;
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  /** Consulta status atual no provedor (fonte da verdade). */
  getPaymentStatus(providerPaymentId: string): Promise<GatewayPaymentStatus>;
  cancelPayment(providerPaymentId: string): Promise<void>;
  /** `context.reason`: motivo informado pelo lojista, para provedores que exigem justificativa. */
  refund(providerPaymentId: string, amountCents: number, idempotencyKey: string, context?: { reason?: string }): Promise<RefundResult>;
  /** Valida assinatura e extrai o evento. Corpo bruto é necessário para HMAC. */
  verifyWebhook(request: { headers: Headers; rawBody: string; url: string }): Promise<WebhookVerification>;
}
