"use server";

import { z } from "zod";
import { createAction, ok } from "@/server/action";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/request";
import { emailSchema, checkbox } from "@/lib/validators/common";
import { subscribeNewsletter } from "@/features/marketing/campaigns";

export const subscribeNewsletterAction = createAction(
  z.object({ email: emailSchema, consent: checkbox.refine((v) => v, "Confirme que deseja receber nossos e-mails") }),
  async ({ email }) => {
    await enforceRateLimit(`newsletter:${await getClientIp()}`, 5, 3600);
    await subscribeNewsletter(email, "footer");
    return ok(undefined, "Enviamos um e-mail de confirmação. Confirme para concluir a inscrição.");
  },
  "newsletter.subscribe",
);
