"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAction, ok } from "@/server/action";
import { getCurrentUser, requireUser } from "@/server/auth/guards";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/request";
import { emailSchema } from "@/lib/validators/common";
import { addCustomerMessage, openTicket } from "@/features/support/service";

export const openTicketAction = createAction(
  z.object({
    category: z.enum(["BOOKING_CHANGE", "CANCELLATION", "REFUND", "PAYMENT", "COMPLAINT", "GENERAL", "CONTACT"]),
    subject: z.string().trim().min(4, "Informe o assunto").max(140),
    message: z.string().trim().min(10, "Descreva sua solicitação").max(4000),
    orderNumber: z.string().trim().max(40).optional().transform((v) => v || undefined),
    name: z.string().trim().max(120).optional(),
    email: emailSchema.optional().or(z.literal("").transform(() => undefined)),
    website: z.string().max(0, "Spam detectado").optional(),
  }),
  async (input) => {
    await enforceRateLimit(`ticket:${await getClientIp()}`, 8, 3600);
    const user = await getCurrentUser();
    if (!user && (!input.name || !input.email)) return { ok: false, error: "Informe nome e e-mail para contato.", code: "VALIDATION" };
    const t = await openTicket({ userId: user?.id ?? null, category: input.category, subject: input.subject, message: input.message, contactName: user?.name ?? input.name!, contactEmail: user?.email ?? input.email!, orderNumber: user ? input.orderNumber : null });
    revalidatePath("/atendimento");
    return ok({ number: t.number }, `Recebemos sua mensagem. Protocolo ${t.number}.`);
  },
  "support.open",
);

export const replyTicketAction = createAction(z.object({ ticketId: z.string().min(1), body: z.string().trim().min(1).max(4000) }), async ({ ticketId, body }) => {
  const user = await requireUser();
  await enforceRateLimit(`ticket-reply:${user.id}`, 30, 600);
  await addCustomerMessage(user.id, ticketId, body);
  revalidatePath("/atendimento", "layout");
  return ok(undefined);
});
