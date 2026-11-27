import { describe, expect, it } from "vitest";
import { computeTotals, type PricedItem } from "@/features/pricing/engine";

const fees = { serviceFeeBps: 0, serviceFeeFixedCents: 0 };
const flight: PricedItem = { vertical: "FLIGHT", priceCents: 100_000, paymentModel: "PREPAID" };
const hotel: PricedItem = { vertical: "HOTEL", priceCents: 50_000, paymentModel: "PREPAID" };
const car: PricedItem = { vertical: "CAR", priceCents: 20_000, paymentModel: "PAY_AT_DESTINATION" };

describe("motor de preços", () => {
  it("separa pagamento agora e no destino", () => {
    const t = computeTotals({ items: [flight, car], fees });
    expect(t.subtotalCents).toBe(100_000);
    expect(t.payLaterCents).toBe(20_000);
    expect(t.totalCents).toBe(100_000);
  });

  it("aplica o maior desconto de pacote elegível com teto", () => {
    const rules = [
      { name: "Voo + hotel", requiredVerticals: ["FLIGHT", "HOTEL"] as const, discountBps: 500, maxDiscountCents: 4_000 },
      { name: "Completo", requiredVerticals: ["FLIGHT", "HOTEL", "CAR"] as const, discountBps: 1000, maxDiscountCents: null },
    ].map((r) => ({ ...r, requiredVerticals: [...r.requiredVerticals] }));
    const t = computeTotals({ items: [flight, hotel], bundleRules: rules, fees });
    expect(t.bundleName).toBe("Voo + hotel");
    expect(t.bundleDiscountCents).toBe(4_000); // 5% de 150.000 = 7.500, limitado a 4.000
    // carro pago no destino não habilita a regra "Completo"
    const t2 = computeTotals({ items: [flight, hotel, car], bundleRules: rules, fees });
    expect(t2.bundleName).toBe("Voo + hotel");
  });

  it("cupom percentual respeita verticais, mínimo e teto", () => {
    const coupon = { code: "HOTEL10", type: "PERCENT" as const, value: 10, maxDiscountCents: 3_000, minOrderCents: 0, verticals: ["HOTEL" as const] };
    const t = computeTotals({ items: [flight, hotel], coupon, fees });
    expect(t.couponDiscountCents).toBe(3_000); // 10% de 50.000 = 5.000 → teto 3.000
    const t2 = computeTotals({ items: [flight], coupon, fees });
    expect(t2.couponDiscountCents).toBe(0);
    expect(t2.couponError).toMatch(/elegível/);
    const min = computeTotals({ items: [hotel], coupon: { ...coupon, minOrderCents: 60_000 }, fees });
    expect(min.couponError).toMatch(/a partir de/);
  });

  it("cupom fixo nunca supera a base e taxa incide sobre o líquido", () => {
    const t = computeTotals({ items: [hotel], coupon: { code: "X", type: "FIXED", value: 90_000, maxDiscountCents: null, minOrderCents: 0, verticals: [] }, fees: { serviceFeeBps: 1000, serviceFeeFixedCents: 500 } });
    expect(t.couponDiscountCents).toBe(50_000);
    expect(t.feesCents).toBe(0);
    expect(t.totalCents).toBe(0);
    const t2 = computeTotals({ items: [hotel], fees: { serviceFeeBps: 1000, serviceFeeFixedCents: 500 } });
    expect(t2.feesCents).toBe(5_500);
    expect(t2.totalCents).toBe(55_500);
  });
});
