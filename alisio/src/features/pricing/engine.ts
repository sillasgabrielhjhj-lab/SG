/**
 * Motor de preços do carrinho (puro, testável). Toda conta é refeita no
 * servidor a partir dos preços cotados pelos fornecedores — nunca do cliente.
 */
import { bpsOf } from "@/lib/money";
import type { DiscountType, Vertical } from "@/generated/prisma/enums";

export type PricedItem = { vertical: Vertical; priceCents: number; paymentModel: "PREPAID" | "PAY_AT_DESTINATION" };
export type CouponRule = { code: string; type: DiscountType; value: number; maxDiscountCents: number | null; minOrderCents: number; verticals: Vertical[] };
export type BundleRuleLike = { name: string; requiredVerticals: Vertical[]; discountBps: number; maxDiscountCents: number | null };
export type FeeConfig = { serviceFeeBps: number; serviceFeeFixedCents: number };

export type Totals = {
  /** Soma dos itens pagos online. */
  subtotalCents: number;
  /** Itens pagos diretamente no destino (não cobrados agora). */
  payLaterCents: number;
  bundleDiscountCents: number;
  bundleName: string | null;
  couponDiscountCents: number;
  couponError: string | null;
  feesCents: number;
  /** Valor cobrado agora. */
  totalCents: number;
};

export function bestBundle(items: PricedItem[], rules: BundleRuleLike[], prepaidSubtotal: number) {
  const verticals = new Set(items.filter((i) => i.paymentModel === "PREPAID").map((i) => i.vertical));
  let best: { name: string; cents: number } | null = null;
  for (const r of rules) {
    if (r.requiredVerticals.length === 0 || !r.requiredVerticals.every((v) => verticals.has(v))) continue;
    let cents = bpsOf(prepaidSubtotal, r.discountBps);
    if (r.maxDiscountCents != null) cents = Math.min(cents, r.maxDiscountCents);
    if (!best || cents > best.cents) best = { name: r.name, cents };
  }
  return best;
}

export function couponDiscount(items: PricedItem[], coupon: CouponRule, subtotalAfterBundle: number): { cents: number; error: string | null } {
  if (subtotalAfterBundle < coupon.minOrderCents) return { cents: 0, error: `Cupom válido para compras a partir de R$ ${(coupon.minOrderCents / 100).toFixed(2).replace(".", ",")}.` };
  const prepaid = items.filter((i) => i.paymentModel === "PREPAID");
  const eligible = coupon.verticals.length ? prepaid.filter((i) => coupon.verticals.includes(i.vertical)) : prepaid;
  const base = Math.min(subtotalAfterBundle, eligible.reduce((s, i) => s + i.priceCents, 0));
  if (base <= 0) return { cents: 0, error: "Nenhum item do carrinho é elegível para este cupom." };
  let cents = coupon.type === "PERCENT" ? Math.floor((base * coupon.value) / 100) : Math.min(coupon.value, base);
  if (coupon.maxDiscountCents != null) cents = Math.min(cents, coupon.maxDiscountCents);
  return { cents: Math.max(0, cents), error: null };
}

export function computeTotals(input: { items: PricedItem[]; coupon?: CouponRule | null; couponError?: string | null; bundleRules?: BundleRuleLike[]; fees: FeeConfig }): Totals {
  const prepaid = input.items.filter((i) => i.paymentModel === "PREPAID");
  const subtotalCents = prepaid.reduce((s, i) => s + i.priceCents, 0);
  const payLaterCents = input.items.filter((i) => i.paymentModel === "PAY_AT_DESTINATION").reduce((s, i) => s + i.priceCents, 0);
  const bundle = bestBundle(input.items, input.bundleRules ?? [], subtotalCents);
  const bundleDiscountCents = Math.min(bundle?.cents ?? 0, subtotalCents);
  let couponDiscountCents = 0;
  let couponError = input.couponError ?? null;
  if (input.coupon && !couponError) {
    const r = couponDiscount(input.items, input.coupon, subtotalCents - bundleDiscountCents);
    couponDiscountCents = r.cents;
    couponError = r.error;
  }
  const net = Math.max(0, subtotalCents - bundleDiscountCents - couponDiscountCents);
  const feesCents = net > 0 ? bpsOf(net, input.fees.serviceFeeBps) + input.fees.serviceFeeFixedCents : 0;
  return {
    subtotalCents,
    payLaterCents,
    bundleDiscountCents,
    bundleName: bundleDiscountCents > 0 ? (bundle?.name ?? null) : null,
    couponDiscountCents,
    couponError,
    feesCents,
    totalCents: net + feesCents,
  };
}
