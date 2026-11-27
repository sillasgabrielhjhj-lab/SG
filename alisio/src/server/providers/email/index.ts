import "server-only";
import { env } from "@/server/env";
import { ConsoleEmailProvider } from "@/server/providers/email/console";
import { ResendEmailProvider } from "@/server/providers/email/resend";
import { SmtpEmailProvider } from "@/server/providers/email/smtp";
import type { EmailProvider } from "@/server/providers/email/types";

let instance: EmailProvider | null = null;

export function getEmailProvider(): EmailProvider {
  instance ??= env.EMAIL_PROVIDER === "resend" ? new ResendEmailProvider(env.RESEND_API_KEY ?? "", env.EMAIL_FROM) : env.EMAIL_PROVIDER === "smtp" ? new SmtpEmailProvider(env.SMTP_URL ?? "", env.EMAIL_FROM) : new ConsoleEmailProvider();
  return instance;
}
