"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAction, ok } from "@/server/action";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { conflict } from "@/server/errors";
import { enqueue } from "@/server/jobs/queue";

const schema = z.object({
  vertical: z.enum(["FLIGHT", "HOTEL"]),
  origin: z.string().regex(/^[A-Z]{3}$/).optional(),
  destination: z.string().trim().min(2).max(80),
  departDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  adults: z.coerce.number().int().min(1).max(9),
  targetPriceCents: z.coerce.number().int().min(100).optional(),
});

export const createPriceAlertAction = createAction(schema, async (input) => {
  const user = await requireUser();
  const count = await db.priceAlert.count({ where: { userId: user.id, active: true } });
  if (count >= 20) throw conflict("Você atingiu o limite de 20 alertas ativos.");
  const alert = await db.priceAlert.create({
    data: { userId: user.id, vertical: input.vertical, origin: input.origin ?? null, destination: input.destination, departDate: new Date(`${input.departDate}T00:00:00Z`), returnDate: input.returnDate ? new Date(`${input.returnDate}T00:00:00Z`) : null, adults: input.adults, targetPriceCents: input.targetPriceCents ?? null },
  });
  await enqueue("price_alert.check", { alertId: alert.id }, { dedupeKey: `alert:${alert.id}:first`, maxAttempts: 2 });
  revalidatePath("/minha-conta/alertas");
  return ok(undefined, "Alerta criado! Avisaremos por e-mail quando o preço baixar.");
});

export const toggleAlertAction = createAction(z.object({ id: z.string().min(1), active: z.boolean() }), async ({ id, active }) => {
  const user = await requireUser();
  await db.priceAlert.updateMany({ where: { id, userId: user.id }, data: { active } });
  revalidatePath("/minha-conta/alertas");
  return ok(undefined, active ? "Alerta reativado." : "Alerta pausado.");
});

export const deleteAlertAction = createAction(z.object({ id: z.string().min(1) }), async ({ id }) => {
  const user = await requireUser();
  await db.priceAlert.deleteMany({ where: { id, userId: user.id } });
  revalidatePath("/minha-conta/alertas");
  return ok(undefined, "Alerta excluído.");
});
