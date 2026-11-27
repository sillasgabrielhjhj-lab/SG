import "server-only";
import { db } from "@/server/db";
import { forbidden, notFound } from "@/server/errors";
import { generateTicketNumber } from "@/features/orders/numbers";
import { notify } from "@/features/notifications/service";
import type { TicketCategory, TicketStatus } from "@/generated/prisma/enums";

export const TICKET_CATEGORY_LABELS: Record<TicketCategory, string> = {
  BOOKING_CHANGE: "Alteração de reserva",
  CANCELLATION: "Cancelamento",
  REFUND: "Reembolso",
  PAYMENT: "Pagamento",
  COMPLAINT: "Reclamação",
  GENERAL: "Dúvida geral",
  CONTACT: "Contato",
};

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  OPEN: "Aberto",
  IN_PROGRESS: "Em atendimento",
  WAITING_CUSTOMER: "Aguardando você",
  RESOLVED: "Resolvido",
  CLOSED: "Encerrado",
};

export async function openTicket(input: { userId: string | null; category: TicketCategory; subject: string; message: string; contactName: string; contactEmail: string; orderNumber?: string | null; orderItemId?: string | null }) {
  let orderId: string | null = null;
  if (input.orderNumber) {
    const order = await db.order.findUnique({ where: { number: input.orderNumber }, select: { id: true, userId: true } });
    if (!order || order.userId !== input.userId) throw notFound("Reserva não encontrada na sua conta.");
    orderId = order.id;
  }
  return db.supportTicket.create({
    data: {
      number: generateTicketNumber(),
      userId: input.userId,
      orderId,
      orderItemId: input.orderItemId ?? null,
      category: input.category,
      subject: input.subject,
      contactName: input.contactName,
      contactEmail: input.contactEmail,
      messages: { create: { author: input.userId ? "CUSTOMER" : "CUSTOMER", authorId: input.userId, body: input.message } },
    },
  });
}

export async function addCustomerMessage(userId: string, ticketId: string, body: string) {
  const t = await db.supportTicket.findUnique({ where: { id: ticketId } });
  if (!t) throw notFound();
  if (t.userId !== userId) throw forbidden();
  await db.$transaction([
    db.ticketMessage.create({ data: { ticketId, author: "CUSTOMER", authorId: userId, body } }),
    db.supportTicket.update({ where: { id: ticketId }, data: { status: t.status === "RESOLVED" || t.status === "CLOSED" || t.status === "WAITING_CUSTOMER" ? "OPEN" : t.status } }),
  ]);
}

export async function addAgentMessage(agentId: string, ticketId: string, body: string, opts: { internal: boolean; status?: TicketStatus }) {
  const t = await db.supportTicket.findUnique({ where: { id: ticketId } });
  if (!t) throw notFound();
  const status = opts.status ?? (opts.internal ? t.status : "WAITING_CUSTOMER");
  await db.$transaction([
    db.ticketMessage.create({ data: { ticketId, author: "AGENT", authorId: agentId, body, internal: opts.internal } }),
    db.supportTicket.update({ where: { id: ticketId }, data: { status, assigneeId: t.assigneeId ?? agentId, resolvedAt: status === "RESOLVED" ? new Date() : t.resolvedAt } }),
  ]);
  if (!opts.internal && t.userId) {
    await notify({ userId: t.userId, type: "support.reply", title: `Resposta no chamado ${t.number}`, body: body.slice(0, 200), link: `/atendimento/chamados/${t.number}`, email: { template: "support.reply", to: t.contactEmail, vars: { name: t.contactName, ticket: t.number, message: body.slice(0, 2000), link: `/atendimento/chamados/${t.number}` } } });
  }
}
