/**
 * Templates padrão de comunicação ({{variavel}}). A equipe pode sobrescrever
 * assunto e corpo no painel (NotificationTemplate); o layout é comum.
 */
export const DEFAULT_TEMPLATES: Record<string, { subject: string; body: string; cta?: string }> = {
  "account.welcome": { subject: "Boas-vindas à {{brand}}", body: "Olá, {{name}}!\n\nSua conta foi criada. Agora você pode reservar voos, hospedagens e experiências e acompanhar tudo em Minhas viagens.", cta: "Explorar destinos" },
  "account.verify_email": { subject: "Confirme seu e-mail", body: "Olá, {{name}}!\n\nConfirme seu e-mail para proteger sua conta e receber os vouchers das suas viagens. O link vale por 24 horas.", cta: "Confirmar e-mail" },
  "account.password_reset": { subject: "Redefinição de senha", body: "Olá, {{name}}!\n\nRecebemos um pedido para redefinir sua senha. O link vale por 1 hora. Se não foi você, ignore este e-mail — sua senha continua a mesma.", cta: "Redefinir senha" },
  "payment.approved": { subject: "Pagamento aprovado — reserva {{orderNumber}}", body: "Olá, {{name}}!\n\nRecebemos o pagamento de {{total}} da reserva {{orderNumber}}. Estamos confirmando cada serviço com os fornecedores e avisaremos assim que tudo estiver emitido.", cta: "Acompanhar reserva" },
  "payment.declined": { subject: "Pagamento não aprovado — reserva {{orderNumber}}", body: "Olá, {{name}}!\n\nO pagamento da reserva {{orderNumber}} não foi aprovado. Você pode tentar novamente com outra forma de pagamento enquanto a reserva estiver dentro do prazo.", cta: "Tentar novamente" },
  "booking.confirmed": { subject: "Reserva {{orderNumber}} confirmada", body: "Olá, {{name}}!\n\nSua viagem está confirmada:\n{{items}}\n\nVouchers, localizadores e regras de cada serviço estão em Minhas viagens.", cta: "Ver minha viagem" },
  "booking.failed": { subject: "Reserva {{orderNumber}} não confirmada", body: "Olá, {{name}}!\n\nInfelizmente os fornecedores não confirmaram a reserva {{orderNumber}}. O valor pago será reembolsado integralmente pelo mesmo meio de pagamento.", cta: "Ver detalhes" },
  "booking.cancelled": { subject: "Cancelamento — reserva {{orderNumber}}", body: "Olá, {{name}}!\n\nO serviço {{item}} da reserva {{orderNumber}} foi cancelado. Reembolso: {{refund}}.", cta: "Ver reserva" },
  "booking.changed": { subject: "Alteração na reserva {{orderNumber}}", body: "Olá, {{name}}!\n\nHouve uma alteração na reserva {{orderNumber}}: {{message}}", cta: "Ver reserva" },
  "refund.processed": { subject: "Reembolso processado — reserva {{orderNumber}}", body: "Olá, {{name}}!\n\nProcessamos o reembolso de {{amount}} da reserva {{orderNumber}}. O prazo de crédito depende do seu banco ou operadora do cartão.", cta: "Ver reserva" },
  "trip.reminder": { subject: "Sua viagem está chegando — {{orderNumber}}", body: "Olá, {{name}}!\n\nFaltam poucos dias para {{item}} ({{date}}). Confira documentos, horários e vouchers em Minhas viagens.", cta: "Ver viagem" },
  "price_alert.drop": { subject: "O preço baixou: {{route}}", body: "Olá, {{name}}!\n\nO menor preço que encontramos para {{route}} ({{date}}) agora é {{price}} (antes {{previous}}). Preços mudam a todo momento e só são garantidos após a reserva.", cta: "Ver ofertas" },
  "newsletter.confirm": { subject: "Confirme sua inscrição", body: "Olá!\n\nConfirme sua inscrição para receber ofertas e inspirações de viagem. Você pode cancelar quando quiser.", cta: "Confirmar inscrição" },
  "support.reply": { subject: "Atualização do chamado {{ticket}}", body: "Olá, {{name}}!\n\nHá uma nova resposta no seu chamado {{ticket}}:\n\n{{message}}", cta: "Ver chamado" },
  campaign: { subject: "{{subject}}", body: "{{body}}", cta: "Ver ofertas" },
};

export type TemplateKey = keyof typeof DEFAULT_TEMPLATES;

export function interpolate(text: string, vars: Record<string, string>) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? "");
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Layout de e-mail transacional (HTML com estilos inline + texto puro). */
export function renderEmail(opts: { brand: string; appUrl: string; subject: string; body: string; cta?: string; link?: string; footer?: string }) {
  const url = opts.link ? (opts.link.startsWith("http") ? opts.link : `${opts.appUrl}${opts.link}`) : null;
  const paragraphs = escapeHtml(opts.body)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px;line-height:1.6">${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
  const button = url && opts.cta ? `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:#f26b3a;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600;display:inline-block">${escapeHtml(opts.cta)}</a></p>` : "";
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f3f5f9;font-family:Segoe UI,Roboto,Arial,sans-serif;color:#14213d"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden"><tr><td style="background:#0f2d52;padding:20px 28px;color:#fff;font-size:20px;font-weight:700;letter-spacing:.3px">${escapeHtml(opts.brand)}</td></tr><tr><td style="padding:28px">${paragraphs}${button}</td></tr><tr><td style="padding:16px 28px;background:#f8fafc;color:#64748b;font-size:12px;line-height:1.5">${escapeHtml(opts.footer ?? "Você recebeu este e-mail porque tem uma conta ou reserva conosco.")}</td></tr></table></td></tr></table></body></html>`;
  const text = `${opts.body}${url ? `\n\n${opts.cta ?? "Acesse"}: ${url}` : ""}\n\n— ${opts.brand}`;
  return { html, text };
}
