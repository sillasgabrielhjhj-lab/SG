import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { db } from "@/server/db";
import { ProviderConfigurationError } from "@/server/providers/errors";
import type { EmailMessage, EmailProvider } from "@/server/providers/email/types";

/** Envio por SMTP (SMTP_URL, ex.: smtps://usuario:senha@smtp.provedor.com:465). */
export class SmtpEmailProvider implements EmailProvider {
  readonly name = "smtp";
  private transporter: Transporter;

  constructor(url: string, private readonly from: string) {
    if (!url) throw new ProviderConfigurationError("smtp", "SMTP_URL não configurada.");
    this.transporter = nodemailer.createTransport(url, { connectionTimeout: 10_000, socketTimeout: 15_000 });
  }

  async send(message: EmailMessage) {
    try {
      const info = await this.transporter.sendMail({ from: this.from, to: message.to, subject: message.subject, html: message.html, text: message.text, headers: { "X-Template": message.template } });
      await db.emailLog.create({ data: { to: message.to, subject: message.subject, template: message.template, provider: this.name, status: "sent" } }).catch(() => undefined);
      return { id: info.messageId ?? null };
    } catch (error) {
      await db.emailLog.create({ data: { to: message.to, subject: message.subject, template: message.template, provider: this.name, status: "failed", error: error instanceof Error ? error.message.slice(0, 300) : "erro" } }).catch(() => undefined);
      throw error;
    }
  }
}
