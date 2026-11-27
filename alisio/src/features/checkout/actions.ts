"use server";

import { z } from "zod";
import { createAction, ok } from "@/server/action";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { notFound } from "@/server/errors";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { placeOrderSchema } from "@/features/checkout/schemas";
import { placeOrder, startPayment } from "@/features/checkout/service";

export const placeOrderAction = createAction(placeOrderSchema, async (input) => {
  const user = await requireUser();
  await enforceRateLimit(`checkout:${user.id}`, 10, 600);
  const { orderNumber } = await placeOrder(user.id, input);
  return ok({ orderNumber });
}, "checkout.place_order");

export const retryPaymentAction = createAction(
  z.object({
    orderNumber: z.string().min(5).max(40),
    method: z.enum(["PIX", "CREDIT_CARD"]),
    installments: z.coerce.number().int().min(1).max(24).default(1),
    cardToken: z.string().max(500).optional(),
    cardBrand: z.string().max(40).optional(),
    cardLast4: z.string().max(4).optional(),
    paymentMethodId: z.string().max(60).optional(),
    issuerId: z.string().max(60).optional(),
  }),
  async ({ orderNumber, method, ...rest }) => {
    const user = await requireUser();
    await enforceRateLimit(`payment-retry:${user.id}`, 10, 600);
    const order = await db.order.findFirst({ where: { number: orderNumber, userId: user.id }, select: { id: true } });
    if (!order) throw notFound("Reserva não encontrada.");
    await startPayment(order.id, user.id, { method, ...rest });
    return ok(undefined);
  },
  "checkout.retry_payment",
);
