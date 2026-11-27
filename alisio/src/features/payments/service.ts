import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { conflict, notFound } from "@/server/errors";
import { logger } from "@/server/observability/logger";
import { audit } from "@/server/observability/audit";
import { enqueue } from "@/server/jobs/queue";
import { getPaymentGateway } from "@/server/providers/payments";
import type { GatewayPaymentStatus } from "@/server/providers/payments/types";
import { notify } from "@/features/notifications/service";
import { formatBRL } from "@/lib/money";

/**
 * Máquina de estados do pagamento. Única porta de entrada para mudanças de
 * status: webhooks assinados, resposta síncrona do gateway e conciliação.
 * A aprovação vale somente quando confirmada pelo provedor — nunca pelo frontend.
 */
export async function applyPaymentStatus(input: { provider: string; providerPaymentId: string; status: GatewayPaymentStatus; eventId: string; paidAmountCents?: number }) {
  const effects = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Payment" WHERE "providerPaymentId" = ${input.providerPaymentId} AND "provider" = ${input.provider} FOR UPDATE`;
    if (!rows[0]) throw notFound("Pagamento não encontrado.");
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: rows[0].id }, include: { order: true } });
    const order = payment.order;
    if (payment.status === input.status) return null;
    // Estados finais não regridem (ex.: webhook atrasado de PENDING após PAID).
    const rank: Record<string, number> = { PENDING: 0, AUTHORIZED: 1, FAILED: 2, CANCELLED: 2, EXPIRED: 2, PAID: 3, PARTIALLY_REFUNDED: 4, REFUNDED: 5 };
    if ((rank[input.status] ?? 0) < (rank[payment.status] ?? 0) && !(payment.status !== "PAID" && input.status === "PAID")) return null;

    await tx.paymentEvent.create({ data: { paymentId: payment.id, type: "payment.status", status: input.status, message: `evento ${input.eventId}` } });

    if (input.status === "PAID") {
      if (input.paidAmountCents !== undefined && input.paidAmountCents < payment.amountCents) {
        await tx.payment.update({ where: { id: payment.id }, data: { status: "AUTHORIZED", failureReason: "Valor pago divergente — conciliação manual." } });
        logger.error("payments.amount_mismatch", { paymentId: payment.id, expected: payment.amountCents, paid: input.paidAmountCents });
        return { kind: "mismatch" as const, order };
      }
      await tx.payment.update({ where: { id: payment.id }, data: { status: "PAID", paidAt: new Date(), failureReason: null } });
      if (order.status !== "PENDING_PAYMENT") {
        // Pagamento tardio (reserva expirada/cancelada): estorno automático integral.
        await tx.orderEvent.create({ data: { orderId: order.id, type: "payment.late", message: "Pagamento recebido após o prazo; estorno automático iniciado." } });
        return { kind: "late" as const, order, paymentId: payment.id, amount: payment.amountCents };
      }
      await tx.order.update({ where: { id: order.id }, data: { status: "PROCESSING", paidAt: new Date() } });
      await tx.orderEvent.create({ data: { orderId: order.id, type: "payment.paid", message: `Pagamento aprovado (${formatBRL(payment.amountCents)}). Emitindo reservas com os fornecedores.` } });
      await enqueue("booking.fulfill", { orderId: order.id }, { dedupeKey: `fulfill:${order.id}` }, tx);
      return { kind: "paid" as const, order };
    }

    if (input.status === "FAILED" || input.status === "CANCELLED" || input.status === "EXPIRED") {
      await tx.payment.update({ where: { id: payment.id }, data: { status: input.status, failureReason: payment.failureReason ?? (input.status === "FAILED" ? "Pagamento recusado." : null) } });
      await tx.orderEvent.create({ data: { orderId: order.id, type: `payment.${input.status.toLowerCase()}`, message: input.status === "FAILED" ? "Pagamento recusado. Você pode tentar outra forma de pagamento." : "Pagamento não concluído." } });
      return input.status === "FAILED" ? { kind: "failed" as const, order } : null;
    }

    await tx.payment.update({ where: { id: payment.id }, data: { status: input.status } });
    return null;
  });

  if (!effects) return;
  const link = `/minhas-viagens/${effects.order.number}`;
  if (effects.kind === "paid") {
    await notify({ userId: effects.order.userId, type: "payment.approved", title: "Pagamento aprovado", body: `Recebemos o pagamento da reserva ${effects.order.number}. Estamos confirmando com os fornecedores.`, link, email: { template: "payment.approved", to: effects.order.contactEmail, vars: { name: effects.order.contactName, orderNumber: effects.order.number, total: formatBRL(effects.order.totalCents), link } } });
  } else if (effects.kind === "failed") {
    await notify({ userId: effects.order.userId, type: "payment.declined", title: "Pagamento recusado", body: `O pagamento da reserva ${effects.order.number} foi recusado. Tente novamente com outra forma de pagamento.`, link: `/checkout/pagamento/${effects.order.number}`, email: { template: "payment.declined", to: effects.order.contactEmail, vars: { name: effects.order.contactName, orderNumber: effects.order.number, link: `/checkout/pagamento/${effects.order.number}` } } });
  } else if (effects.kind === "late") {
    await createRefund({ orderId: effects.order.id, amountCents: effects.amount, reason: "Pagamento recebido após o prazo da reserva", paymentId: effects.paymentId });
  }
}

/** Valor líquido pago por um item (rateio de descontos; taxa de serviço não incluída). */
export function itemNetShare(order: { subtotalCents: number; discountCents: number; bundleDiscountCents: number }, itemPriceCents: number) {
  if (order.subtotalCents <= 0) return 0;
  const net = order.subtotalCents - order.discountCents - order.bundleDiscountCents;
  return Math.max(0, Math.floor((itemPriceCents * net) / order.subtotalCents));
}

/**
 * Estorno/reembolso via gateway (idempotente). Atualiza pagamento e reserva,
 * registra auditoria e notifica o cliente.
 */
export async function createRefund(input: { orderId: string; amountCents: number; reason: string; orderItemId?: string | null; actorId?: string | null; paymentId?: string }) {
  if (input.amountCents <= 0) return null;
  const payment = await db.payment.findFirst({
    where: { orderId: input.orderId, ...(input.paymentId ? { id: input.paymentId } : {}), status: { in: ["PAID", "PARTIALLY_REFUNDED"] } },
    orderBy: { paidAt: "desc" },
    include: { order: true },
  });
  if (!payment?.providerPaymentId) throw conflict("Não há pagamento aprovado para reembolsar.");
  const available = payment.amountCents - payment.refundedCents;
  const amount = Math.min(input.amountCents, available);
  if (amount <= 0) throw conflict("O valor pago já foi totalmente reembolsado.");

  const refund = await db.refund.create({
    data: { orderId: input.orderId, paymentId: payment.id, orderItemId: input.orderItemId ?? null, amountCents: amount, reason: input.reason.slice(0, 300), status: "PROCESSING", idempotencyKey: `refund:${randomUUID()}`, requestedById: input.actorId ?? null },
  });
  try {
    const result = await getPaymentGateway().refund(payment.providerPaymentId, amount, refund.idempotencyKey);
    const succeeded = result.status !== "FAILED";
    await db.$transaction(async (tx) => {
      await tx.refund.update({ where: { id: refund.id }, data: { status: succeeded ? "SUCCEEDED" : "FAILED", providerRefundId: result.providerRefundId, processedAt: new Date(), processedById: input.actorId ?? null } });
      if (!succeeded) return;
      const refunded = payment.refundedCents + amount;
      await tx.payment.update({ where: { id: payment.id }, data: { refundedCents: refunded, status: refunded >= payment.amountCents ? "REFUNDED" : "PARTIALLY_REFUNDED", events: { create: { type: "refund.succeeded", status: "REFUNDED", message: `${formatBRL(amount)} — ${input.reason}`.slice(0, 300) } } } });
      if (refunded >= payment.amountCents) await tx.order.update({ where: { id: input.orderId }, data: { status: "REFUNDED" } });
      if (input.orderItemId) await tx.orderItem.updateMany({ where: { id: input.orderItemId, status: { in: ["CANCELLED", "FAILED"] } }, data: { status: "REFUNDED" } });
      await tx.orderEvent.create({ data: { orderId: input.orderId, type: "refund.succeeded", message: `Reembolso de ${formatBRL(amount)} processado: ${input.reason}`.slice(0, 500), actorId: input.actorId ?? null } });
    });
    await audit({ actorId: input.actorId ?? null, action: "refund.processed", entityType: "Order", entityId: input.orderId, after: { amountCents: amount, status: succeeded ? "SUCCEEDED" : "FAILED", reason: input.reason } });
    if (succeeded) {
      const o = payment.order;
      await notify({ userId: o.userId, type: "refund.processed", title: "Reembolso processado", body: `Reembolso de ${formatBRL(amount)} da reserva ${o.number}. O prazo de crédito depende do meio de pagamento.`, link: `/minhas-viagens/${o.number}`, email: { template: "refund.processed", to: o.contactEmail, vars: { name: o.contactName, orderNumber: o.number, amount: formatBRL(amount), link: `/minhas-viagens/${o.number}` } } });
    }
    return refund;
  } catch (error) {
    await db.refund.update({ where: { id: refund.id }, data: { status: "FAILED", failureReason: error instanceof Error ? error.message.slice(0, 300) : "erro" } });
    logger.error("refund.failed", { refundId: refund.id, error });
    throw error;
  }
}

/** Conciliação: consulta o gateway (fonte da verdade) para pagamentos pendentes antigos. */
export async function reconcilePendingPayments(limit = 50) {
  const gateway = getPaymentGateway();
  const pending = await db.payment.findMany({ where: { status: { in: ["PENDING", "AUTHORIZED"] }, provider: gateway.name, providerPaymentId: { not: null }, createdAt: { lt: new Date(Date.now() - 5 * 60000) } }, take: limit });
  for (const p of pending) {
    try {
      const status = await gateway.getPaymentStatus(p.providerPaymentId!);
      if (status !== p.status) await applyPaymentStatus({ provider: gateway.name, providerPaymentId: p.providerPaymentId!, status, eventId: `reconcile:${p.id}:${status}` });
    } catch (error) {
      logger.warn("payments.reconcile_failed", { paymentId: p.id, error });
    }
  }
  return pending.length;
}
