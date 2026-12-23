import "server-only";
import { AppError } from "@/server/errors";
import { env } from "@/server/env";
import { logger } from "@/server/observability/logger";
import { ProviderConfigurationError } from "@/server/providers/errors";
import { DevPaymentGateway } from "@/server/providers/payments/dev";
import { MercadoPagoGateway } from "@/server/providers/payments/mercadopago";
import { StripeGateway } from "@/server/providers/payments/stripe";
import { SyncpayGateway } from "@/server/providers/payments/syncpayments";
import type { PaymentGateway } from "@/server/providers/payments/types";

export type { PaymentGateway } from "@/server/providers/payments/types";

const PROVIDERS = ["dev", "mercadopago", "stripe", "syncpayments"] as const;
export type PaymentProviderName = (typeof PROVIDERS)[number];

/** Um gateway por provedor, criado sob demanda a partir da configuração do ambiente. */
const instances = new Map<PaymentProviderName, PaymentGateway>();

function createGateway(name: PaymentProviderName): PaymentGateway {
  switch (name) {
    case "mercadopago":
      return new MercadoPagoGateway({ accessToken: env.MERCADOPAGO_ACCESS_TOKEN ?? "", webhookSecret: env.MERCADOPAGO_WEBHOOK_SECRET ?? null });
    case "stripe":
      return new StripeGateway({
        secretKey: env.STRIPE_SECRET_KEY ?? "",
        publishableKey: env.STRIPE_PUBLISHABLE_KEY ?? null,
        webhookSecret: env.STRIPE_WEBHOOK_SECRET ?? null,
        pixEnabled: env.STRIPE_PIX_ENABLED,
      });
    case "syncpayments":
      return new SyncpayGateway({
        clientId: env.SYNCPAY_CLIENT_ID ?? "",
        clientSecret: env.SYNCPAY_CLIENT_SECRET ?? "",
        publicKey: env.SYNCPAY_PUBLIC_KEY ?? null,
        webhookSecret: env.SYNCPAY_WEBHOOK_SECRET ?? null,
      });
    default:
      return new DevPaymentGateway();
  }
}

function gatewayNamed(name: PaymentProviderName): PaymentGateway {
  let instance = instances.get(name);
  if (!instance) {
    instance = createGateway(name);
    instances.set(name, instance);
  }
  return instance;
}

/** Gateway configurado (PAYMENT_PROVIDER): usado para NOVAS cobranças. */
export function getPaymentGateway(): PaymentGateway {
  return gatewayNamed(env.PAYMENT_PROVIDER);
}

/**
 * Como getPaymentGateway, mas sem derrubar a página quando a configuração do
 * gateway está incompleta/inválida (ex.: chave secreta ausente ou trocada):
 * devolve a mensagem para a página explicar o problema ao administrador.
 */
export function tryGetPaymentGateway(): { gateway: PaymentGateway; configError: null } | { gateway: null; configError: string } {
  try {
    return { gateway: getPaymentGateway(), configError: null };
  } catch (error) {
    if (!(error instanceof ProviderConfigurationError)) throw error;
    logger.error("payments.gateway_misconfigured", { provider: error.provider, message: error.message });
    return { gateway: null, configError: error.message };
  }
}

/**
 * Gateway de um provedor já associado a um pagamento (webhook, reembolso,
 * conciliação, cancelamento). Pagamentos feitos antes de uma troca de provedor
 * continuam sendo resolvidos pelo provedor original, enquanto as credenciais
 * dele estiverem no ambiente. O gateway de desenvolvimento só vale quando é o ativo.
 */
export function tryGatewayByName(name: string): PaymentGateway | null {
  if (!(PROVIDERS as readonly string[]).includes(name)) return null;
  const provider = name as PaymentProviderName;
  if (provider === "dev" && env.PAYMENT_PROVIDER !== "dev") return null;
  try {
    return gatewayNamed(provider);
  } catch (error) {
    if (!(error instanceof ProviderConfigurationError)) throw error;
    logger.error("payments.gateway_unavailable", { provider, message: error.message });
    return null;
  }
}

/** Como tryGatewayByName, mas falha com mensagem clara quando o provedor não está disponível (ex.: reembolso). */
export function paymentGatewayFor(name: string): PaymentGateway {
  const gateway = tryGatewayByName(name);
  if (!gateway) throw new AppError("UNPROCESSABLE", `O provedor de pagamento "${name}" não está configurado. Verifique as credenciais no ambiente antes de continuar.`);
  return gateway;
}

/**
 * Pagamentos em modo de teste (gateway de desenvolvimento ou credenciais de
 * teste do Mercado Pago/Stripe): a loja exibe a faixa "Ambiente de demonstração".
 * Não instancia o gateway (não falha se as credenciais estiverem incompletas).
 */
export function isSandboxPayments(): boolean {
  if (env.PAYMENT_PROVIDER === "dev") return true;
  if (env.PAYMENT_PROVIDER === "stripe") return !/^(sk|rk)_live_/.test((env.STRIPE_SECRET_KEY ?? "").trim());
  // A SyncPay não documenta ambiente de teste: toda cobrança é real.
  if (env.PAYMENT_PROVIDER === "syncpayments") return false;
  return (env.MERCADOPAGO_ACCESS_TOKEN ?? "").startsWith("TEST-");
}

/**
 * Quem calcula os juros do parcelamento no cartão:
 *  - "app":     a Mercatto aplica a Tabela Price da configuração (gateway dev);
 *  - "gateway": o gateway cobra conforme a conta (Mercado Pago e SyncPay) — envia-se o valor base;
 *  - "none":    sem juros para o comprador (parcelado lojista da Stripe) — todas
 *               as parcelas são exibidas e cobradas pelo valor base.
 */
export function installmentInterestPolicy(): "app" | "gateway" | "none" {
  if (env.PAYMENT_PROVIDER === "stripe") return "none";
  if (env.PAYMENT_PROVIDER === "mercadopago" || env.PAYMENT_PROVIDER === "syncpayments") return "gateway";
  return "app";
}
