import "server-only";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { logger } from "@/server/observability/logger";
import { enqueue } from "@/server/jobs/queue";
import { generateToken, hashToken } from "@/server/auth/tokens";
import { getEmailProvider } from "@/server/providers/email";
import { renderEmail } from "@/features/notifications/templates";
import { getSiteSettings } from "@/features/settings/queries";
import { sendTemplateEmail } from "@/features/notifications/service";

const BATCH = 100;

/** Inscrição com dupla confirmação (LGPD: consentimento explícito e registrado). */
export async function subscribeNewsletter(email: string, source: string) {
  const token = generateToken();
  const existing = await db.newsletterSubscriber.findUnique({ where: { email } });
  if (existing?.status === "CONFIRMED") return;
  await db.newsletterSubscriber.upsert({
    where: { email },
    create: { email, tokenHash: hashToken(token), source, status: "PENDING" },
    update: { tokenHash: hashToken(token), status: "PENDING", consentAt: new Date(), source },
  });
  await sendTemplateEmail("newsletter.confirm", email, {}, `/newsletter/confirmar?token=${token}`);
}

export async function confirmNewsletter(token: string) {
  const sub = await db.newsletterSubscriber.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!sub) return false;
  await db.newsletterSubscriber.update({ where: { id: sub.id }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
  return true;
}

export async function unsubscribeNewsletter(token: string) {
  const sub = await db.newsletterSubscriber.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!sub) return false;
  await db.newsletterSubscriber.update({ where: { id: sub.id }, data: { status: "UNSUBSCRIBED", unsubscribedAt: new Date() } });
  return true;
}

/** Envia a campanha em lotes (job encadeado) somente para inscritos confirmados. */
export async function sendCampaignBatch(campaignId: string) {
  const campaign = await db.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign || campaign.status !== "SENDING") return;
  const settings = await getSiteSettings();
  const subs = await db.newsletterSubscriber.findMany({ where: { status: "CONFIRMED" }, orderBy: { id: "asc" }, skip: campaign.sentCount, take: BATCH });
  const provider = getEmailProvider();
  for (const s of subs) {
    // Token novo por envio permite o descadastro em 1 clique sem login.
    const token = generateToken();
    await db.newsletterSubscriber.update({ where: { id: s.id }, data: { tokenHash: hashToken(token) } });
    const { html, text } = renderEmail({
      brand: settings.brandName,
      appUrl: env.APP_URL,
      subject: campaign.subject,
      body: campaign.body,
      cta: campaign.ctaUrl ? "Ver ofertas" : undefined,
      link: campaign.ctaUrl ?? undefined,
      footer: `Você recebe este e-mail porque se inscreveu na newsletter. Descadastrar: ${env.APP_URL}/newsletter/sair?token=${token}`,
    });
    await provider.send({ to: s.email, subject: campaign.subject, html, text, template: `campaign:${campaign.id}` }).catch((error: unknown) => logger.warn("campaign.send_failed", { campaignId, error }));
  }
  const sentCount = campaign.sentCount + subs.length;
  const done = subs.length < BATCH;
  await db.campaign.update({ where: { id: campaignId }, data: { sentCount, ...(done ? { status: "SENT", sentAt: new Date() } : {}) } });
  if (!done) await enqueue("campaign.send", { campaignId }, { dedupeKey: `campaign:${campaignId}:${sentCount}` });
}
