import "server-only";
import { env } from "@/server/env";
import { providerRequest } from "@/server/providers/http";

/**
 * WhatsApp Business Platform (Cloud API). Mensagens iniciadas pela empresa
 * exigem TEMPLATES aprovados pela Meta; o mapeamento evento → template fica em
 * WHATSAPP_TEMPLATES (JSON, ex.: {"booking.confirmed":"reserva_confirmada"}).
 */
export function isWhatsAppConfigured() {
  return Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
}

export function whatsAppTemplateFor(event: string): string | null {
  try {
    const map = JSON.parse(process.env.WHATSAPP_TEMPLATES ?? "{}") as Record<string, string>;
    return map[event] ?? null;
  } catch {
    return null;
  }
}

export async function sendWhatsAppTemplate(toE164Digits: string, template: string, params: string[], language = "pt_BR") {
  if (!isWhatsAppConfigured()) return null;
  const res = await providerRequest<{ messages?: { id: string }[] }>({
    provider: "whatsapp",
    url: `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    headers: { Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}` },
    json: {
      messaging_product: "whatsapp",
      to: toE164Digits,
      type: "template",
      template: { name: template, language: { code: language }, components: params.length ? [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] : [] },
    },
    timeoutMs: 8000,
    userMessage: "Falha ao enviar mensagem no WhatsApp.",
  });
  return res.data.messages?.[0]?.id ?? null;
}
