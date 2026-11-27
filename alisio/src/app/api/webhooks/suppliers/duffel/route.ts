import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { logger } from "@/server/observability/logger";
import { getActiveProvider } from "@/server/suppliers/registry";
import { verifyDuffelSignature } from "@/server/suppliers/connectors/duffel";
import { notify } from "@/features/notifications/service";

/**
 * Webhooks da Duffel (alterações de voo pela companhia, cancelamentos).
 * Registra o evento na linha do tempo da reserva e avisa o cliente; a equipe
 * de operações trata a alteração conforme as regras da companhia.
 */
export async function POST(request: Request) {
  const active = await getActiveProvider("duffel");
  const secret = active?.ctx.credentials.webhookSecret;
  const rawBody = await request.text();
  if (!secret || !verifyDuffelSignature(secret, request.headers.get("x-duffel-signature"), rawBody)) return NextResponse.json({ ok: false }, { status: 401 });
  let event: { id?: string; type?: string; data?: { object?: { id?: string; order_id?: string } } };
  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (!event.id || !event.type) return NextResponse.json({ ok: true });
  const created = await db.webhookEvent.create({ data: { provider: "duffel", eventId: event.id, type: event.type } }).catch(() => null);
  if (!created) return NextResponse.json({ ok: true, duplicate: true });
  const orderId = event.data?.object?.order_id ?? event.data?.object?.id;
  const item = orderId ? await db.orderItem.findFirst({ where: { providerCode: "duffel", supplierOrderId: orderId }, include: { order: true } }) : null;
  if (item) {
    const message = event.type.includes("airline_initiated_change") ? "A companhia aérea alterou o seu voo. Nossa equipe vai contatar você com as opções disponíveis." : `Atualização do fornecedor: ${event.type}`;
    await db.orderEvent.create({ data: { orderId: item.orderId, type: `supplier.${event.type}`, message: `${item.title}: ${message}`.slice(0, 500) } });
    await notify({ userId: item.order.userId, type: "booking.changed", title: "Atualização na sua reserva", body: message, link: `/minhas-viagens/${item.order.number}`, email: { template: "booking.changed", to: item.order.contactEmail, vars: { name: item.order.contactName, orderNumber: item.order.number, message, link: `/minhas-viagens/${item.order.number}` } } });
  } else {
    logger.info("duffel.webhook_unmatched", { type: event.type });
  }
  await db.webhookEvent.update({ where: { id: created.id }, data: { processedAt: new Date() } });
  return NextResponse.json({ ok: true });
}
