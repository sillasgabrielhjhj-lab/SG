import "server-only";
import type { InstallmentConfig } from "@/lib/money";
import { installmentInterestPolicy, tryGetPaymentGateway } from "@/server/providers/payments";
import { installmentConfigFrom, type StoreSettingsData } from "@/features/settings/queries";

/**
 * Parcelamento exibido e cobrado conforme o gateway ativo:
 *  - o gateway pode limitar o número de parcelas (SyncPay: somente à vista por ora);
 *  - na Stripe o comprador paga o mesmo total em qualquer número de parcelas
 *    (parcelado lojista), então todas as opções aparecem "sem juros".
 */
export function effectiveInstallmentConfig(settings: StoreSettingsData): InstallmentConfig {
  const config = installmentConfigFrom(settings);
  const limit = tryGetPaymentGateway().gateway?.maxInstallments;
  const limited: InstallmentConfig =
    limit === undefined
      ? config
      : { ...config, maxInstallments: Math.min(config.maxInstallments, limit), interestFreeInstallments: Math.min(config.interestFreeInstallments, limit) };
  return installmentInterestPolicy() === "none" ? { ...limited, interestFreeInstallments: limited.maxInstallments } : limited;
}
