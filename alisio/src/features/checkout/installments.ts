import "server-only";
import { installmentOptions, type InstallmentConfig, type InstallmentOption } from "@/lib/money";
import { installmentInterestPolicy } from "@/server/providers/payments";
import type { SiteSettingsData } from "@/features/settings/queries";

/** Parcelamento efetivo conforme configuração da agência e política do gateway ativo. */
export function installmentConfig(settings: SiteSettingsData): InstallmentConfig {
  const base: InstallmentConfig = {
    maxInstallments: settings.maxInstallments,
    interestFreeInstallments: settings.interestFreeInstallments,
    monthlyInterestBps: settings.monthlyInterestBps,
    minInstallmentCents: settings.minInstallmentCents,
  };
  return installmentInterestPolicy() === "none" ? { ...base, interestFreeInstallments: base.maxInstallments } : base;
}

export function installmentsFor(totalCents: number, settings: SiteSettingsData): InstallmentOption[] {
  return installmentOptions(totalCents, installmentConfig(settings));
}

/** Valor efetivamente cobrado no gateway para N parcelas. */
export function chargeAmountFor(totalCents: number, installments: number, settings: SiteSettingsData): number {
  if (installments <= 1 || installmentInterestPolicy() !== "app") return totalCents;
  const opt = installmentsFor(totalCents, settings).find((o) => o.count === installments);
  return opt?.totalCents ?? totalCents;
}
