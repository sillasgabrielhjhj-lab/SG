import "server-only";
import { db } from "@/server/db";
import { decrypt } from "@/server/crypto";
import { conflict, forbidden, notFound } from "@/server/errors";
import { logger } from "@/server/observability/logger";
import { audit } from "@/server/observability/audit";
import { isProviderError } from "@/server/providers/errors";
import { getActiveProvider, tracked } from "@/server/suppliers/registry";
import type { BookingTraveler } from "@/server/suppliers/types";
import { travelersForItem } from "@/features/orders/travelers";
import { createRefund, itemNetShare } from "@/features/payments/service";
import { notify } from "@/features/notifications/service";
import { awardOrderPoints } from "@/features/loyalty/service";
import type { Offer } from "@/features/travel/types";
import { formatBRL } from "@/lib/money";

function decryptTraveler(t: { type: "ADULT" | "CHILD" | "INFANT"; firstName: string; lastName: string; birthDate: Date; gender: "MALE" | "FEMALE" | "OTHER"; nationality: string; documentType: "CPF" | "RG" | "PASSPORT" | "OTHER"; documentNumberEnc: string }): BookingTraveler {
  const doc = JSON.parse(decrypt(t.documentNumberEnc)) as { number: string; expiry: string | null };
  return { type: t.type, firstName: t.firstName, lastName: t.lastName, birthDate: t.birthDate.toISOString().slice(0, 10), gender: t.gender, nationality: t.nationality, documentType: t.documentType, documentNumber: doc.number, documentExpiry: doc.expiry };
}

/**
 * Emite cada item da reserva no fornecedor (job "booking.fulfill").
 * - Só roda com o pagamento confirmado (status PROCESSING).
 * - Falha de comunicação durante a emissão NÃO é repetida automaticamente
 *   (risco de reserva duplicada): o item vai para "sob consulta" e a equipe
 *   de operações verifica no fornecedor.
 * - Itens recusados são reembolsados automaticamente.
 */
export async function fulfillOrder(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { items: true, travelers: true } });
  if (!order || order.status !== "PROCESSING") return;
  const travelers = order.travelers.map(decryptTraveler);

  for (const item of order.items.filter((i) => i.status === "PENDING")) {
    const claimed = await db.orderItem.updateMany({ where: { id: item.id, status: "PENDING" }, data: { status: "BOOKING" } });
    if (claimed.count !== 1) continue;
    const offer = item.snapshot as unknown as Offer;
    const active = await getActiveProvider(item.providerCode);
    if (!active) {
      await db.orderItem.update({ where: { id: item.id }, data: { status: "FAILED", failureReason: "Fornecedor indisponível no momento da emissão." } });
      continue;
    }
    try {
      const result = await tracked(active.ctx, "book", () =>
        active.provider.book(
          {
            orderNumber: order.number,
            itemId: item.id,
            offer,
            acceptedCost: { amount: offer.price.originalAmount, currency: offer.price.originalCurrency },
            travelers: travelersForItem(offer, travelers),
            contact: { name: order.contactName, email: order.contactEmail, phone: order.contactPhone },
          },
          active.ctx,
        ),
      );
      await db.orderItem.update({
        where: { id: item.id },
        data: {
          supplierId: active.ctx.supplierId,
          status: result.status === "CONFIRMED" ? "CONFIRMED" : result.status === "ON_REQUEST" ? "ON_REQUEST" : "FAILED",
          supplierReference: result.supplierReference ?? null,
          supplierOrderId: result.supplierOrderId ?? null,
          voucherCode: result.voucherCode ?? null,
          failureReason: result.status === "CONFIRMED" ? null : (result.message ?? null),
          confirmedAt: result.status === "CONFIRMED" ? new Date() : null,
        },
      });
      await db.orderEvent.create({ data: { orderId, type: `item.${result.status.toLowerCase()}`, message: `${item.title}: ${result.status === "CONFIRMED" ? `confirmado (localizador ${result.supplierReference ?? "—"})` : result.status === "ON_REQUEST" ? "sob consulta no fornecedor" : `não emitido — ${result.message ?? "recusado"}`}`.slice(0, 500) } });
    } catch (error) {
      const uncertain = isProviderError(error) && (error.kind === "timeout" || error.kind === "network");
      logger.error("booking.item_failed", { orderId, itemId: item.id, uncertain, error });
      await db.orderItem.update({
        where: { id: item.id },
        data: uncertain
          ? { supplierId: active.ctx.supplierId, status: "ON_REQUEST", failureReason: "Falha de comunicação durante a emissão — operações verificará no fornecedor antes de qualquer nova tentativa." }
          : { supplierId: active.ctx.supplierId, status: "FAILED", failureReason: isProviderError(error) ? error.message : "Erro na emissão." },
      });
    }
  }
  await settleOrder(orderId);
}

/** Consolida o status da reserva a partir dos itens; reembolsa itens que falharam. */
export async function settleOrder(orderId: string) {
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, refunds: true } });
  if (order.status !== "PROCESSING") return;
  const statuses = order.items.map((i) => i.status);
  if (statuses.some((s) => s === "PENDING" || s === "BOOKING" || s === "ON_REQUEST")) return;

  const failed = order.items.filter((i) => i.status === "FAILED");
  const confirmed = order.items.filter((i) => i.status === "CONFIRMED");
  const alreadyRefunded = new Set(order.refunds.filter((r) => r.status === "SUCCEEDED" || r.status === "PROCESSING").map((r) => r.orderItemId));
  const link = `/minhas-viagens/${order.number}`;

  if (confirmed.length === 0) {
    await db.order.update({ where: { id: orderId }, data: { status: "FAILED" } });
    await db.orderEvent.create({ data: { orderId, type: "order.failed", message: "Nenhum serviço pôde ser emitido. Reembolso integral iniciado." } });
    if (order.totalCents > 0) await createRefund({ orderId, amountCents: order.totalCents, reason: "Reserva não confirmada pelos fornecedores" }).catch((e: unknown) => logger.error("booking.refund_failed", { orderId, e }));
    await notify({ userId: order.userId, type: "booking.failed", title: "Não foi possível confirmar sua reserva", body: `Os fornecedores não confirmaram a reserva ${order.number}. O valor pago será reembolsado integralmente.`, link, email: { template: "booking.failed", to: order.contactEmail, vars: { name: order.contactName, orderNumber: order.number, link } } });
    return;
  }

  for (const item of failed.filter((i) => i.paymentModel === "PREPAID" && !alreadyRefunded.has(i.id))) {
    const amount = itemNetShare(order, item.priceCents);
    if (amount > 0) await createRefund({ orderId, amountCents: amount, reason: `Serviço não emitido: ${item.title}`, orderItemId: item.id }).catch((e: unknown) => logger.error("booking.refund_failed", { orderId, itemId: item.id, e }));
  }
  const status = failed.length ? "PARTIALLY_CONFIRMED" : "CONFIRMED";
  await db.order.update({ where: { id: orderId }, data: { status, confirmedAt: new Date() } });
  await db.orderEvent.create({ data: { orderId, type: `order.${status.toLowerCase()}`, message: failed.length ? `${confirmed.length} serviço(s) confirmado(s); ${failed.length} não emitido(s) e reembolsado(s).` : "Todos os serviços foram confirmados pelos fornecedores." } });
  await awardOrderPoints(orderId).catch((e: unknown) => logger.error("loyalty.award_failed", { orderId, e }));
  await notify({
    userId: order.userId,
    type: "booking.confirmed",
    title: failed.length ? "Reserva confirmada parcialmente" : "Reserva confirmada!",
    body: failed.length ? `Parte dos serviços da reserva ${order.number} foi confirmada; os demais foram reembolsados.` : `Sua reserva ${order.number} está confirmada. Os vouchers estão em Minhas viagens.`,
    link,
    email: { template: "booking.confirmed", to: order.contactEmail, vars: { name: order.contactName, orderNumber: order.number, items: confirmed.map((i) => `• ${i.title}${i.supplierReference ? ` — localizador ${i.supplierReference}` : ""}`).join("\n"), link } },
  });
}

/** Operações confirma/recusa manualmente um item "sob consulta" após verificar no fornecedor. */
export async function resolveOnRequestItem(itemId: string, actorId: string, decision: { confirmed: boolean; supplierReference?: string; note: string }) {
  const item = await db.orderItem.findUnique({ where: { id: itemId } });
  if (!item) throw notFound("Item não encontrado.");
  if (item.status !== "ON_REQUEST") throw conflict("O item não está sob consulta.");
  await db.orderItem.update({
    where: { id: itemId },
    data: decision.confirmed
      ? { status: "CONFIRMED", supplierReference: decision.supplierReference || item.supplierReference, voucherCode: decision.supplierReference || item.voucherCode || item.supplierReference, confirmedAt: new Date(), failureReason: null }
      : { status: "FAILED", failureReason: decision.note.slice(0, 300) },
  });
  await db.orderEvent.create({ data: { orderId: item.orderId, type: decision.confirmed ? "item.confirmed" : "item.failed", message: `${item.title}: ${decision.confirmed ? "confirmado pela equipe de operações" : "recusado pelo fornecedor"} — ${decision.note}`.slice(0, 500), actorId } });
  await audit({ actorId, action: "booking.item_resolved", entityType: "OrderItem", entityId: itemId, before: { status: item.status }, after: { status: decision.confirmed ? "CONFIRMED" : "FAILED", note: decision.note } });
  await settleOrder(item.orderId);
}

/**
 * Cancelamento de um item confirmado, respeitando a política do fornecedor.
 * O reembolso é proporcional ao valor devolvido pelo fornecedor.
 */
export async function cancelOrderItem(input: { itemId: string; userId?: string; actorId?: string; reason: string }) {
  const item = await db.orderItem.findUnique({ where: { id: input.itemId }, include: { order: true } });
  if (!item) throw notFound("Serviço não encontrado.");
  if (input.userId && item.order.userId !== input.userId) throw forbidden();
  if (item.status !== "CONFIRMED" && item.status !== "ON_REQUEST") throw conflict("Este serviço não pode ser cancelado no status atual.");
  const offer = item.snapshot as unknown as Offer;
  if (item.startDate && item.startDate.getTime() < Date.now() - 86400000) throw conflict("Serviços já utilizados não podem ser cancelados online.");

  const active = await getActiveProvider(item.providerCode);
  if (!active) throw conflict("Fornecedor indisponível. Abra um chamado para cancelamento assistido.");
  const result = await tracked(active.ctx, "cancel", () => active.provider.cancel({ supplierReference: item.supplierReference, supplierOrderId: item.supplierOrderId, offer, orderNumber: item.order.number }, active.ctx));
  const actor = input.actorId ?? input.userId ?? null;

  if (result.status === "NOT_ALLOWED" || result.status === "FAILED") {
    await db.orderEvent.create({ data: { orderId: item.orderId, type: "item.cancel_rejected", message: `${item.title}: ${result.message}`.slice(0, 500), actorId: actor } });
    throw conflict(result.message);
  }
  if (result.status === "REQUESTED") {
    await db.orderItem.update({ where: { id: item.id }, data: { status: "CANCEL_REQUESTED" } });
    await db.orderEvent.create({ data: { orderId: item.orderId, type: "item.cancel_requested", message: `${item.title}: cancelamento solicitado ao fornecedor.`, actorId: actor } });
    return { status: "REQUESTED" as const, refundCents: 0, message: result.message };
  }

  const original = Number(offer.price.originalAmount);
  const back = result.refundCost ? Number(result.refundCost.amount) : 0;
  const ratio = original > 0 && result.refundCost?.currency.toUpperCase() === offer.price.originalCurrency.toUpperCase() ? Math.min(1, Math.max(0, back / original)) : 0;
  const refundCents = item.paymentModel === "PREPAID" ? Math.floor(itemNetShare(item.order, item.priceCents) * ratio) : 0;
  await db.orderItem.update({ where: { id: item.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
  await db.orderEvent.create({ data: { orderId: item.orderId, type: "item.cancelled", message: `${item.title}: cancelado. ${result.message}${refundCents ? ` Reembolso de ${formatBRL(refundCents)}.` : " Sem reembolso conforme a política tarifária."}`.slice(0, 500), actorId: actor } });
  await audit({ actorId: actor, action: "booking.item_cancelled", entityType: "OrderItem", entityId: item.id, after: { refundCents, reason: input.reason } });
  if (refundCents > 0) await createRefund({ orderId: item.orderId, amountCents: refundCents, reason: `Cancelamento: ${item.title}`, orderItemId: item.id, actorId: actor });
  const remaining = await db.orderItem.count({ where: { orderId: item.orderId, status: { in: ["CONFIRMED", "ON_REQUEST", "PENDING", "BOOKING", "CANCEL_REQUESTED"] } } });
  if (remaining === 0) await db.order.updateMany({ where: { id: item.orderId, status: { notIn: ["REFUNDED"] } }, data: { status: "CANCELLED", cancelledAt: new Date() } });
  await notify({ userId: item.order.userId, type: "booking.cancelled", title: "Cancelamento realizado", body: `${item.title} foi cancelado.${refundCents ? ` Reembolso de ${formatBRL(refundCents)}.` : ""}`, link: `/minhas-viagens/${item.order.number}`, email: { template: "booking.cancelled", to: item.order.contactEmail, vars: { name: item.order.contactName, orderNumber: item.order.number, item: item.title, refund: refundCents ? formatBRL(refundCents) : "sem reembolso", link: `/minhas-viagens/${item.order.number}` } } });
  return { status: "CANCELLED" as const, refundCents, message: result.message };
}

/** Expira reservas não pagas no prazo, cancela cobranças pendentes e devolve o cupom. */
export async function expireOrder(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { payments: true, redemption: true } });
  if (!order || order.status !== "PENDING_PAYMENT" || order.expiresAt.getTime() > Date.now()) return;
  const { cancelPendingPayment } = await import("@/features/checkout/service");
  for (const p of order.payments.filter((x) => x.status === "PENDING" || x.status === "AUTHORIZED")) await cancelPendingPayment(p.id);
  await db.$transaction(async (tx) => {
    const updated = await tx.order.updateMany({ where: { id: orderId, status: "PENDING_PAYMENT" }, data: { status: "EXPIRED" } });
    if (updated.count !== 1) return;
    if (order.redemption) {
      await tx.couponRedemption.delete({ where: { id: order.redemption.id } });
      await tx.coupon.update({ where: { id: order.redemption.couponId }, data: { usageCount: { decrement: 1 } } });
    }
    await tx.orderEvent.create({ data: { orderId, type: "order.expired", message: "Prazo de pagamento encerrado. Nenhuma reserva foi emitida." } });
  });
}
