import "server-only";
import { db, type Tx } from "@/server/db";
import type { CouponRule } from "@/features/pricing/engine";
import type { LoyaltyTier } from "@/generated/prisma/enums";

const TIER_ORDER: LoyaltyTier[] = ["BRONZE", "SILVER", "GOLD", "PLATINUM"];

/** Valida regras de elegibilidade do cupom que dependem do banco. */
export async function loadValidCoupon(code: string, userId: string | null, tx?: Tx): Promise<{ coupon: (CouponRule & { id: string }) | null; error: string | null }> {
  const client = tx ?? db;
  const c = await client.coupon.findUnique({ where: { code: code.trim().toUpperCase() } });
  const now = new Date();
  if (!c || !c.active) return { coupon: null, error: "Cupom inválido ou inativo." };
  if (c.startsAt && c.startsAt > now) return { coupon: null, error: "Este cupom ainda não está válido." };
  if (c.endsAt && c.endsAt < now) return { coupon: null, error: "Este cupom expirou." };
  if (c.usageLimit != null && c.usageCount >= c.usageLimit) return { coupon: null, error: "Este cupom atingiu o limite de utilizações." };
  if (c.userId && c.userId !== userId) return { coupon: null, error: "Este cupom é exclusivo de outra conta." };
  if (userId) {
    const [used, paidOrders, user] = await Promise.all([
      client.couponRedemption.count({ where: { couponId: c.id, userId } }),
      c.firstPurchaseOnly ? client.order.count({ where: { userId, paidAt: { not: null } } }) : Promise.resolve(0),
      c.minTier ? client.user.findUnique({ where: { id: userId }, select: { loyaltyTier: true } }) : Promise.resolve(null),
    ]);
    if (used >= c.perUserLimit) return { coupon: null, error: "Você já utilizou este cupom." };
    if (c.firstPurchaseOnly && paidOrders > 0) return { coupon: null, error: "Cupom válido somente na primeira compra." };
    if (c.minTier && (!user || TIER_ORDER.indexOf(user.loyaltyTier) < TIER_ORDER.indexOf(c.minTier))) return { coupon: null, error: "Cupom exclusivo para uma categoria superior do programa de fidelidade." };
  } else if (c.firstPurchaseOnly || c.minTier || c.userId) {
    return { coupon: { id: c.id, code: c.code, type: c.type, value: c.value, maxDiscountCents: c.maxDiscountCents, minOrderCents: c.minOrderCents, verticals: c.verticals }, error: null };
  }
  return { coupon: { id: c.id, code: c.code, type: c.type, value: c.value, maxDiscountCents: c.maxDiscountCents, minOrderCents: c.minOrderCents, verticals: c.verticals }, error: null };
}
