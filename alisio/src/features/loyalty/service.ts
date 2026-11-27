import "server-only";
import { db } from "@/server/db";
import { conflict } from "@/server/errors";
import { randomBytes } from "node:crypto";
import { getSiteSettings } from "@/features/settings/queries";
import type { LoyaltyTier } from "@/generated/prisma/enums";

/**
 * Programa de fidelidade. Desligado por padrão (Admin → Configurações): não
 * há pontos nem resgates sem regras comerciais ativas. Pontos só são
 * creditados em reservas CONFIRMADAS e estornados em reembolsos integrais.
 */
export const DEFAULT_TIER_THRESHOLDS: Record<LoyaltyTier, number> = { BRONZE: 0, SILVER: 5000, GOLD: 15000, PLATINUM: 40000 };

export function tierFor(lifetime: number, thresholds: Record<LoyaltyTier, number> = DEFAULT_TIER_THRESHOLDS): LoyaltyTier {
  const order: LoyaltyTier[] = ["PLATINUM", "GOLD", "SILVER", "BRONZE"];
  return order.find((t) => lifetime >= thresholds[t]) ?? "BRONZE";
}

export function pointsFor(totalCents: number, pointsPerBRL: number) {
  return Math.max(0, Math.floor(totalCents / 100) * pointsPerBRL);
}

export async function awardOrderPoints(orderId: string) {
  const settings = await getSiteSettings();
  if (!settings.loyaltyEnabled) return 0;
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { id: true, userId: true, number: true, totalCents: true, isDemo: true, items: { select: { status: true, priceCents: true } } } });
  if (order.isDemo) return 0;
  const confirmedShare = order.items.filter((i) => i.status === "CONFIRMED").reduce((s, i) => s + i.priceCents, 0);
  const allShare = order.items.reduce((s, i) => s + i.priceCents, 0) || 1;
  const points = pointsFor(Math.floor((order.totalCents * confirmedShare) / allShare), settings.pointsPerBRL);
  if (points <= 0) return 0;
  const thresholds = (settings.tierThresholds as Record<LoyaltyTier, number> | null) ?? DEFAULT_TIER_THRESHOLDS;
  return db.$transaction(async (tx) => {
    const exists = await tx.loyaltyTransaction.findUnique({ where: { orderId_type: { orderId, type: "EARN" } } });
    if (exists) return 0;
    const expiresAt = new Date(Date.now() + settings.pointsExpiryMonths * 30 * 86400000);
    await tx.loyaltyTransaction.create({ data: { userId: order.userId, orderId, type: "EARN", points, description: `Reserva ${order.number}`, expiresAt } });
    const user = await tx.user.update({ where: { id: order.userId }, data: { loyaltyPoints: { increment: points }, loyaltyLifetime: { increment: points } } });
    await tx.user.update({ where: { id: order.userId }, data: { loyaltyTier: tierFor(user.loyaltyLifetime, thresholds) } });
    await tx.order.update({ where: { id: orderId }, data: { pointsAwarded: points } });
    return points;
  });
}

/** Resgata uma recompensa: debita pontos e gera um cupom de uso único para o cliente. */
export async function redeemReward(userId: string, rewardId: string) {
  const settings = await getSiteSettings();
  if (!settings.loyaltyEnabled) throw conflict("O programa de fidelidade não está ativo.");
  return db.$transaction(async (tx) => {
    const reward = await tx.loyaltyReward.findFirst({ where: { id: rewardId, active: true } });
    if (!reward) throw conflict("Recompensa indisponível.");
    const order: LoyaltyTier[] = ["BRONZE", "SILVER", "GOLD", "PLATINUM"];
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { loyaltyTier: true } });
    if (order.indexOf(user.loyaltyTier) < order.indexOf(reward.minTier)) throw conflict("Recompensa disponível para uma categoria superior.");
    const debited = await tx.user.updateMany({ where: { id: userId, loyaltyPoints: { gte: reward.pointsCost } }, data: { loyaltyPoints: { decrement: reward.pointsCost } } });
    if (debited.count !== 1) throw conflict("Pontos insuficientes.");
    const code = `PTS${randomBytes(4).toString("hex").toUpperCase()}`;
    const coupon = await tx.coupon.create({
      data: { code, description: `Resgate: ${reward.name}`, type: reward.discountType, value: reward.discountValue, maxDiscountCents: reward.maxDiscountCents, minOrderCents: reward.minOrderCents, usageLimit: 1, perUserLimit: 1, userId, endsAt: new Date(Date.now() + reward.validityDays * 86400000) },
    });
    await tx.loyaltyTransaction.create({ data: { userId, type: "REDEEM", points: -reward.pointsCost, description: `Resgate: ${reward.name} (cupom ${code})` } });
    return coupon;
  });
}
