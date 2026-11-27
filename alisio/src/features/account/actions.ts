"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAction, ok, runAction } from "@/server/action";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { conflict, notFound } from "@/server/errors";
import { encrypt, last4 } from "@/server/crypto";
import { audit } from "@/server/observability/audit";
import { cpfSchema, phoneSchema } from "@/lib/validators/br";
import { checkbox, optionalField } from "@/lib/validators/common";
import { onlyDigits } from "@/lib/format";
import { travelerInputSchema } from "@/features/checkout/schemas";
import { redeemReward } from "@/features/loyalty/service";
import { cancelOrderItem } from "@/features/bookings/fulfillment";
import { openTicket } from "@/features/support/service";

export const toggleFavoriteAction = createAction(z.object({ targetType: z.enum(["HOTEL", "ACTIVITY", "DESTINATION", "DEAL"]), targetId: z.string().min(1).max(40) }), async ({ targetType, targetId }) => {
  const user = await requireUser();
  const key = { userId_targetType_targetId: { userId: user.id, targetType, targetId } };
  const existing = await db.favorite.findUnique({ where: key });
  if (existing) await db.favorite.delete({ where: key });
  else await db.favorite.create({ data: { userId: user.id, targetType, targetId } });
  revalidatePath("/minha-conta/favoritos");
  return ok({ favorite: !existing }, existing ? "Removido dos favoritos." : "Salvo nos favoritos.");
});

export const updateProfileAction = createAction(
  z.object({ name: z.string().trim().min(3).max(120), phone: optionalField(phoneSchema), cpf: optionalField(cpfSchema), birthDate: optionalField(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)), homeAirport: optionalField(z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Código IATA inválido")), marketingOptIn: checkbox.optional(), whatsappOptIn: checkbox.optional() }),
  async (input) => {
    const user = await requireUser();
    const current = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { preferences: true } });
    await db.user.update({
      where: { id: user.id },
      data: { name: input.name, phone: input.phone ?? null, cpf: input.cpf ?? null, birthDate: input.birthDate ? new Date(`${input.birthDate}T00:00:00Z`) : null, homeAirport: input.homeAirport ?? null, marketingOptIn: Boolean(input.marketingOptIn), preferences: { ...((current.preferences as object) ?? {}), whatsapp: Boolean(input.whatsappOptIn) } },
    });
    revalidatePath("/minha-conta", "layout");
    return ok(undefined, "Dados atualizados.");
  },
);

export const saveTravelerAction = createAction(travelerInputSchema.and(z.object({ id: z.string().optional() })), async (t) => {
  const user = await requireUser();
  const data = {
    firstName: t.firstName,
    lastName: t.lastName,
    birthDate: new Date(`${t.birthDate}T00:00:00Z`),
    gender: t.gender,
    nationality: t.nationality,
    documentType: t.documentType,
    documentNumberEnc: encrypt(t.documentType === "CPF" ? onlyDigits(t.documentNumber) : t.documentNumber.toUpperCase()),
    documentLast4: last4(t.documentNumber),
    documentExpiry: t.documentExpiry ? new Date(`${t.documentExpiry}T00:00:00Z`) : null,
  };
  if (t.id) {
    const r = await db.traveler.updateMany({ where: { id: t.id, userId: user.id }, data });
    if (!r.count) throw notFound("Viajante não encontrado.");
  } else {
    if ((await db.traveler.count({ where: { userId: user.id } })) >= 20) throw conflict("Limite de 20 viajantes salvos.");
    await db.traveler.create({ data: { ...data, userId: user.id } });
  }
  revalidatePath("/minha-conta/viajantes");
  return ok(undefined, "Viajante salvo.");
});

export const deleteTravelerAction = createAction(z.object({ id: z.string().min(1) }), async ({ id }) => {
  const user = await requireUser();
  await db.traveler.deleteMany({ where: { id, userId: user.id } });
  revalidatePath("/minha-conta/viajantes");
  return ok(undefined, "Viajante removido.");
});

export async function markNotificationsReadAction() {
  return runAction(async () => {
    const user = await requireUser();
    await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
    revalidatePath("/minha-conta/notificacoes");
    return ok(undefined);
  });
}

export const dataRequestAction = createAction(z.object({ type: z.enum(["ACCESS", "DELETION", "CORRECTION"]), details: z.string().trim().max(1000).optional() }), async ({ type, details }) => {
  const user = await requireUser();
  const open = await db.dataRequest.count({ where: { userId: user.id, type, status: "OPEN" } });
  if (open) throw conflict("Já existe uma solicitação deste tipo em andamento.");
  await db.dataRequest.create({ data: { userId: user.id, type, details: details ?? null } });
  await audit({ actorId: user.id, action: "privacy.request_created", entityType: "User", entityId: user.id, after: { type } });
  revalidatePath("/minha-conta/privacidade");
  return ok(undefined, "Solicitação registrada. Responderemos em até 15 dias, conforme a LGPD.");
});

export const redeemRewardAction = createAction(z.object({ rewardId: z.string().min(1) }), async ({ rewardId }) => {
  const user = await requireUser();
  const coupon = await redeemReward(user.id, rewardId);
  revalidatePath("/minha-conta/fidelidade");
  return ok({ code: coupon.code }, `Resgate concluído! Seu cupom: ${coupon.code}`);
});

export const cancelItemAction = createAction(z.object({ itemId: z.string().min(1), reason: z.string().trim().min(3, "Informe o motivo").max(300) }), async ({ itemId, reason }) => {
  const user = await requireUser();
  const r = await cancelOrderItem({ itemId, userId: user.id, reason });
  revalidatePath("/minhas-viagens", "layout");
  return ok(r, r.status === "REQUESTED" ? "Cancelamento solicitado ao fornecedor." : "Cancelamento concluído.");
});

export const requestChangeAction = createAction(
  z.object({ orderNumber: z.string().min(5).max(40), itemId: z.string().optional(), category: z.enum(["BOOKING_CHANGE", "CANCELLATION", "REFUND", "COMPLAINT", "GENERAL"]), message: z.string().trim().min(10, "Descreva sua solicitação").max(3000) }),
  async (input) => {
    const user = await requireUser();
    const ticket = await openTicket({ userId: user.id, category: input.category, subject: `Reserva ${input.orderNumber}`, message: input.message, contactName: user.name, contactEmail: user.email, orderNumber: input.orderNumber, orderItemId: input.itemId ?? null });
    revalidatePath("/atendimento");
    return ok({ number: ticket.number }, `Chamado ${ticket.number} aberto. Acompanhe em Atendimento.`);
  },
);
