import { db } from "@/server/db";
import { apiRoute, json } from "@/server/http";
import { requireUser } from "@/server/auth/guards";
import { notFound } from "@/server/errors";

/** Status da reserva para acompanhamento em tempo real na página de pagamento. */
export const GET = apiRoute<{ params: Promise<{ number: string }> }>(async (_request, { params }) => {
  const user = await requireUser();
  const { number } = await params;
  const order = await db.order.findFirst({
    where: { number, userId: user.id },
    select: { status: true, payments: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, failureReason: true } }, items: { select: { status: true } } },
  });
  if (!order) throw notFound();
  return json({ status: order.status, payment: order.payments[0] ?? null, items: order.items.map((i) => i.status) }, { headers: { "Cache-Control": "no-store" } });
});
