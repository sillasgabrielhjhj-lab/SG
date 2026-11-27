import "server-only";
import { db } from "@/server/db";
import { purgeExpiredCache } from "@/server/cache";
import { purgeExpiredSessions } from "@/server/auth/session";
import { purgeExpiredRateLimits } from "@/server/security/rate-limit";
import { enqueue, processJobs } from "@/server/jobs/queue";
import { JOB_HANDLERS } from "@/server/jobs/handlers";
import { reconcilePendingPayments } from "@/features/payments/service";
import { scheduleDueAlerts } from "@/features/alerts/service";
import { notify } from "@/features/notifications/service";

/** Lembretes de viagem (3 dias antes do primeiro serviço confirmado). */
async function scheduleTripReminders() {
  const from = new Date(Date.now() + 2 * 86400000);
  const to = new Date(Date.now() + 3 * 86400000);
  const items = await db.orderItem.findMany({ where: { status: "CONFIRMED", startDate: { gte: from, lt: to } }, include: { order: true }, take: 200 });
  for (const item of items) {
    const exists = await db.notification.findFirst({ where: { userId: item.order.userId, type: "trip.reminder", link: `/minhas-viagens/${item.order.number}` } });
    if (exists) continue;
    const date = item.startDate!.toISOString().slice(0, 10).split("-").reverse().join("/");
    await notify({ userId: item.order.userId, type: "trip.reminder", title: "Sua viagem está chegando", body: `${item.title} em ${date}.`, link: `/minhas-viagens/${item.order.number}`, email: { template: "trip.reminder", to: item.order.contactEmail, vars: { name: item.order.contactName, orderNumber: item.order.number, item: item.title, date, link: `/minhas-viagens/${item.order.number}` } } });
  }
}

/** Rotina periódica (cron): fila, expirações, conciliação, alertas e limpeza. */
export async function runMaintenance() {
  const expired = await db.order.findMany({ where: { status: "PENDING_PAYMENT", expiresAt: { lt: new Date() } }, select: { id: true }, take: 200 });
  for (const o of expired) await enqueue("order.expire", { orderId: o.id }, { dedupeKey: `expire:${o.id}` });
  const [reconciled, alerts] = await Promise.all([reconcilePendingPayments(), scheduleDueAlerts()]);
  await scheduleTripReminders();
  const jobs = await processJobs(JOB_HANDLERS, { limit: 50 });
  await Promise.all([purgeExpiredCache(), purgeExpiredSessions(), purgeExpiredRateLimits()]);
  return { expired: expired.length, reconciled, alerts, jobs };
}
