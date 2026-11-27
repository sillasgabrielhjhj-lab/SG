import "server-only";
import { db } from "@/server/db";

/** Métricas do dashboard para um período (dias). Valores em centavos. */
export async function dashboardMetrics(days: number) {
  const since = new Date(Date.now() - days * 86400000);
  const paidStatuses = ["PROCESSING", "CONFIRMED", "PARTIALLY_CONFIRMED", "REFUNDED", "CANCELLED", "FAILED"] as const;
  const [revenue, ordersByStatus, paymentsByStatus, refunds, customers, newCustomers, byVertical, topDestinations, searches, daily, pendingItems, openTickets] = await Promise.all([
    db.order.aggregate({ where: { paidAt: { gte: since }, isDemo: false }, _sum: { totalCents: true }, _count: true }),
    db.order.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: true }),
    db.payment.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: true, _sum: { amountCents: true } }),
    db.refund.aggregate({ where: { createdAt: { gte: since }, status: "SUCCEEDED" }, _sum: { amountCents: true }, _count: true }),
    db.user.count({ where: { role: "CUSTOMER" } }),
    db.user.count({ where: { role: "CUSTOMER", createdAt: { gte: since } } }),
    db.orderItem.groupBy({ by: ["vertical"], where: { order: { paidAt: { gte: since } }, status: { in: ["CONFIRMED", "ON_REQUEST"] } }, _count: true, _sum: { priceCents: true } }),
    db.searchLog.groupBy({ by: ["destination"], where: { createdAt: { gte: since } }, _count: true, orderBy: { _count: { destination: "desc" } }, take: 8 }),
    db.searchLog.count({ where: { createdAt: { gte: since } } }),
    db.$queryRaw<{ day: Date; cents: bigint; orders: bigint }[]>`
      SELECT date_trunc('day', "paidAt") AS day, COALESCE(SUM("totalCents"),0) AS cents, COUNT(*) AS orders
      FROM "Order" WHERE "paidAt" >= ${since} GROUP BY 1 ORDER BY 1`,
    db.orderItem.count({ where: { status: "ON_REQUEST" } }),
    db.supportTicket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] } } }),
  ]);
  const count = (status: string) => ordersByStatus.find((o) => o.status === status)?._count ?? 0;
  const paidOrders = paidStatuses.reduce((s, st) => s + count(st), 0);
  return {
    revenueCents: revenue._sum.totalCents ?? 0,
    paidOrders: revenue._count,
    avgTicketCents: revenue._count ? Math.round((revenue._sum.totalCents ?? 0) / revenue._count) : 0,
    totalOrders: ordersByStatus.reduce((s, o) => s + o._count, 0),
    pending: count("PENDING_PAYMENT"),
    cancelled: count("CANCELLED"),
    ordersByStatus,
    paymentsApproved: paymentsByStatus.filter((p) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(p.status)).reduce((s, p) => s + p._count, 0),
    paymentsDeclined: paymentsByStatus.find((p) => p.status === "FAILED")?._count ?? 0,
    refundsCents: refunds._sum.amountCents ?? 0,
    refundsCount: refunds._count,
    customers,
    newCustomers,
    byVertical,
    topDestinations,
    searches,
    conversion: searches ? paidOrders / searches : 0,
    daily: daily.map((d) => ({ day: d.day.toISOString().slice(0, 10), cents: Number(d.cents), orders: Number(d.orders) })),
    pendingItems,
    openTickets,
  };
}
