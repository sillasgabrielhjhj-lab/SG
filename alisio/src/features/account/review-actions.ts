"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAction, ok } from "@/server/action";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { conflict, notFound } from "@/server/errors";
import type { Offer } from "@/features/travel/types";

/** Avaliação de hospedagem/passeio do inventário próprio após a utilização (moderada antes de publicar). */
export const submitReviewAction = createAction(z.object({ itemId: z.string().min(1), rating: z.coerce.number().int().min(1).max(5), title: z.string().trim().max(120).optional(), body: z.string().trim().min(10, "Conte um pouco mais").max(2000) }), async (input) => {
  const user = await requireUser();
  const item = await db.orderItem.findFirst({ where: { id: input.itemId, order: { userId: user.id }, status: "CONFIRMED" }, include: { review: true } });
  if (!item) throw notFound("Serviço não encontrado.");
  if (item.review) throw conflict("Você já avaliou este serviço.");
  if ((item.endDate ?? item.startDate ?? new Date()).getTime() > Date.now()) throw conflict("A avaliação fica disponível após a utilização do serviço.");
  const offer = item.snapshot as unknown as Offer;
  const hotel = offer.vertical === "HOTEL" && offer.details.hotelSlug ? await db.hotel.findUnique({ where: { slug: offer.details.hotelSlug }, select: { id: true } }) : null;
  const activity = offer.vertical === "ACTIVITY" && offer.details.activitySlug ? await db.activity.findUnique({ where: { slug: offer.details.activitySlug }, select: { id: true } }) : null;
  if (!hotel && !activity) throw conflict("Este serviço não aceita avaliações na plataforma.");
  await db.review.create({ data: { userId: user.id, hotelId: hotel?.id, activityId: activity?.id, orderItemId: item.id, authorName: user.name.split(" ")[0]!, rating: input.rating, title: input.title || null, body: input.body } });
  revalidatePath(`/minhas-viagens`, "layout");
  return ok(undefined, "Obrigado! Sua avaliação será publicada após moderação.");
});
