import "server-only";
import { db } from "@/server/db";
import { logger } from "@/server/observability/logger";
import { enqueue } from "@/server/jobs/queue";
import { runSearch } from "@/features/search/service";
import { flightSearchSchema, hotelSearchSchema, todayISO } from "@/features/travel/search-params";
import { notify } from "@/features/notifications/service";
import { formatBRL } from "@/lib/money";
import type { PriceAlert } from "@/generated/prisma/client";

const CHECK_INTERVAL_HOURS = 6;
const RELEVANT_DROP = 0.05;

async function lowestPrice(alert: PriceAlert): Promise<{ cents: number | null; provider: string | null }> {
  const depart = alert.departDate.toISOString().slice(0, 10);
  const back = alert.returnDate?.toISOString().slice(0, 10);
  if (alert.vertical === "FLIGHT" && alert.origin) {
    const parsed = flightSearchSchema.safeParse({
      tripType: back ? "roundtrip" : "oneway",
      slices: back ? [{ origin: alert.origin, destination: alert.destination, date: depart }, { origin: alert.destination, destination: alert.origin, date: back }] : [{ origin: alert.origin, destination: alert.destination, date: depart }],
      adults: alert.adults,
      children: 0,
      infants: 0,
      cabin: "economy",
    });
    if (!parsed.success) return { cents: null, provider: null };
    const r = await runSearch("FLIGHT", parsed.data);
    const best = r.offers[0];
    return { cents: best?.price.totalCents ?? null, provider: best?.provider ?? null };
  }
  if (alert.vertical === "HOTEL" && back) {
    const parsed = hotelSearchSchema.safeParse({ destination: alert.destination, checkIn: depart, checkOut: back, rooms: 1, adults: alert.adults, childAges: [] });
    if (!parsed.success) return { cents: null, provider: null };
    const r = await runSearch("HOTEL", parsed.data);
    const best = r.offers[0];
    return { cents: best?.price.totalCents ?? null, provider: best?.provider ?? null };
  }
  return { cents: null, provider: null };
}

/** Verifica um alerta e notifica quando houver queda relevante (≥5%) ou alvo atingido. */
export async function checkPriceAlert(alertId: string) {
  const alert = await db.priceAlert.findUnique({ where: { id: alertId }, include: { user: { select: { name: true, email: true } } } });
  if (!alert || !alert.active) return;
  if (alert.departDate.toISOString().slice(0, 10) < todayISO()) {
    await db.priceAlert.update({ where: { id: alertId }, data: { active: false } });
    return;
  }
  const { cents, provider } = await lowestPrice(alert);
  await db.priceAlertCheck.create({ data: { alertId, priceCents: cents, provider } });
  const previous = alert.lastPriceCents;
  const dropped = cents != null && previous != null && cents <= previous * (1 - RELEVANT_DROP);
  const hitTarget = cents != null && alert.targetPriceCents != null && cents <= alert.targetPriceCents && (previous == null || previous > alert.targetPriceCents);
  const recentlyNotified = alert.lastNotifiedAt && Date.now() - alert.lastNotifiedAt.getTime() < 24 * 3600000;
  await db.priceAlert.update({
    where: { id: alertId },
    data: { lastPriceCents: cents ?? alert.lastPriceCents, lowestPriceCents: cents != null ? Math.min(cents, alert.lowestPriceCents ?? cents) : alert.lowestPriceCents, lastCheckedAt: new Date(), ...((dropped || hitTarget) && !recentlyNotified ? { lastNotifiedAt: new Date() } : {}) },
  });
  if ((dropped || hitTarget) && !recentlyNotified && cents != null) {
    const route = alert.origin ? `${alert.origin} → ${alert.destination}` : alert.destination;
    const date = alert.departDate.toISOString().slice(0, 10).split("-").reverse().join("/");
    const link = alert.vertical === "FLIGHT" ? `/passagens/resultados?tipo=${alert.returnDate ? "ida-volta" : "ida"}&origem=${alert.origin}&destino=${alert.destination}&ida=${alert.departDate.toISOString().slice(0, 10)}${alert.returnDate ? `&volta=${alert.returnDate.toISOString().slice(0, 10)}` : ""}&adultos=${alert.adults}` : `/hospedagens/resultados?destino=${encodeURIComponent(alert.destination)}&entrada=${alert.departDate.toISOString().slice(0, 10)}&saida=${alert.returnDate?.toISOString().slice(0, 10)}&adultos=${alert.adults}`;
    await notify({ userId: alert.userId, type: "price_alert.drop", title: `O preço baixou: ${route}`, body: `Agora a partir de ${formatBRL(cents)}${previous ? ` (antes ${formatBRL(previous)})` : ""}.`, link, email: { template: "price_alert.drop", to: alert.user.email, vars: { name: alert.user.name, route, date, price: formatBRL(cents), previous: previous ? formatBRL(previous) : "—", link } } });
  }
}

/** Agenda verificações dos alertas vencidos (cron). */
export async function scheduleDueAlerts(limit = 100) {
  const due = await db.priceAlert.findMany({
    where: { active: true, OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(Date.now() - CHECK_INTERVAL_HOURS * 3600000) } }] },
    select: { id: true },
    take: limit,
  });
  const slot = Math.floor(Date.now() / (CHECK_INTERVAL_HOURS * 3600000));
  for (const a of due) await enqueue("price_alert.check", { alertId: a.id }, { dedupeKey: `alert:${a.id}:${slot}`, maxAttempts: 2 }).catch((e: unknown) => logger.warn("alerts.enqueue_failed", { e }));
  return due.length;
}
