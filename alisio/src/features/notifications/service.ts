import "server-only";
import { db, type Tx } from "@/server/db";
import { env } from "@/server/env";
import { logger } from "@/server/observability/logger";
import { enqueue } from "@/server/jobs/queue";
import { getEmailProvider } from "@/server/providers/email";
import { sendWhatsAppTemplate, whatsAppTemplateFor } from "@/server/providers/whatsapp";
import { DEFAULT_TEMPLATES, interpolate, renderEmail } from "@/features/notifications/templates";
import { getSiteSettings } from "@/features/settings/queries";
import { onlyDigits } from "@/lib/format";

export type NotifyInput = {
  userId: string;
  type: string;
  title: string;
  body: string;
  link?: string;
  email?: { template: string; to: string; vars: Record<string, string> };
};

/** Notificação no app + envio assíncrono por e-mail (e WhatsApp, quando configurado). */
export async function notify(input: NotifyInput, tx?: Tx) {
  const client = tx ?? db;
  try {
    await client.notification.create({ data: { userId: input.userId, type: input.type, title: input.title.slice(0, 160), body: input.body.slice(0, 1000), link: input.link } });
    if (input.email) await enqueue("notification.send", { template: input.email.template, to: input.email.to, vars: input.email.vars, link: input.link ?? input.email.vars.link ?? null, userId: input.userId }, {}, tx);
  } catch (error) {
    if (tx) throw error;
    logger.error("notify.failed", { type: input.type, error });
  }
}

/** Envia e-mail transacional fora de fila (ex.: verificação de conta). */
export async function sendTemplateEmail(template: string, to: string, vars: Record<string, string>, link?: string | null) {
  const settings = await getSiteSettings();
  const custom = await db.notificationTemplate.findUnique({ where: { key: template } });
  const base = DEFAULT_TEMPLATES[template] ?? DEFAULT_TEMPLATES.campaign!;
  const allVars = { brand: settings.brandName, ...vars };
  const subject = interpolate(custom?.active ? custom.subject : base.subject, allVars);
  const body = interpolate(custom?.active ? custom.body : base.body, allVars);
  const { html, text } = renderEmail({ brand: settings.brandName, appUrl: env.APP_URL, subject, body, cta: base.cta, link: link ?? undefined });
  await getEmailProvider().send({ to, subject, html, text, template });
}

/** Handler do job "notification.send". */
export async function deliverNotification(payload: Record<string, unknown>) {
  const template = String(payload.template);
  const to = String(payload.to);
  const vars = (payload.vars ?? {}) as Record<string, string>;
  const link = (payload.link as string | null) ?? null;
  await sendTemplateEmail(template, to, vars, link);
  const waTemplate = whatsAppTemplateFor(template);
  if (waTemplate && payload.userId) {
    const user = await db.user.findUnique({ where: { id: String(payload.userId) }, select: { phone: true, preferences: true } });
    const optIn = (user?.preferences as { whatsapp?: boolean } | null)?.whatsapp === true;
    if (user?.phone && optIn) {
      await sendWhatsAppTemplate(`55${onlyDigits(user.phone)}`, waTemplate, [vars.name ?? "", vars.orderNumber ?? ""].filter(Boolean)).catch((error: unknown) => logger.warn("whatsapp.send_failed", { template, error }));
    }
  }
}
