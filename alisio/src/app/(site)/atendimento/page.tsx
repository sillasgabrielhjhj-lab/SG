import type { Metadata } from "next";
import Link from "next/link";
import { Clock, Mail, MessageCircle, Phone } from "lucide-react";
import { getCurrentUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { ActionForm, inputClass, labelClass } from "@/components/forms/action-form";
import { Badge } from "@/components/ui/badge";
import { openTicketAction } from "@/features/support/actions";
import { TICKET_CATEGORY_LABELS, TICKET_STATUS_LABELS } from "@/features/support/service";
import { getSiteSettings } from "@/features/settings/queries";
import { formatDateTime } from "@/lib/format";
import { onlyDigits } from "@/lib/format";

export const metadata: Metadata = { title: "Atendimento", description: "Fale com a Alísio: chamados, contato e acompanhamento das suas solicitações.", alternates: { canonical: "/atendimento" } };

export default async function SupportPage() {
  const [user, s] = await Promise.all([getCurrentUser(), getSiteSettings()]);
  const tickets = user ? await db.supportTicket.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" }, take: 30 }) : [];
  const orders = user ? await db.order.findMany({ where: { userId: user.id }, select: { number: true }, orderBy: { createdAt: "desc" }, take: 20 }) : [];
  return (
    <div className="container-page grid gap-6 py-8 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-4xl font-semibold text-brand-950">Atendimento</h1>
          <p className="mt-2 text-fg-muted">Antes de abrir um chamado, veja se a resposta está na <Link href="/ajuda" className="font-semibold text-brand-700 underline">Central de ajuda</Link>.</p>
        </div>
        {user ? (
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Meus chamados</h2>
            {tickets.length ? tickets.map((t) => (
              <Link key={t.id} href={`/atendimento/chamados/${t.number}`} className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-line bg-surface p-4 hover-lift">
                <span><span className="block text-xs text-fg-muted">{t.number} · {TICKET_CATEGORY_LABELS[t.category]}</span><span className="font-semibold">{t.subject}</span></span>
                <span className="text-right"><Badge tone={t.status === "WAITING_CUSTOMER" ? "warning" : t.status === "RESOLVED" || t.status === "CLOSED" ? "success" : "info"} size="xs">{TICKET_STATUS_LABELS[t.status]}</Badge><span className="block text-xs text-fg-subtle">{formatDateTime(t.updatedAt)}</span></span>
              </Link>
            )) : <p className="text-sm text-fg-muted">Você não tem chamados.</p>}
          </section>
        ) : null}
        <ActionForm action={openTicketAction} resetOnSuccess submitLabel="Enviar" className="rounded-panel border border-line bg-surface p-5">
          <h2 className="text-lg font-semibold">{user ? "Abrir novo chamado" : "Fale conosco"}</h2>
          <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
          {!user ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Nome<input name="name" required className={inputClass} autoComplete="name" /></label>
              <label className={labelClass}>E-mail<input type="email" name="email" required className={inputClass} autoComplete="email" /></label>
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>Assunto<select name="category" className={inputClass} defaultValue={user ? "GENERAL" : "CONTACT"}>{Object.entries(TICKET_CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            {user && orders.length ? <label className={labelClass}>Reserva (opcional)<select name="orderNumber" className={inputClass} defaultValue=""><option value="">Nenhuma</option>{orders.map((o) => <option key={o.number} value={o.number}>{o.number}</option>)}</select></label> : null}
          </div>
          <label className={labelClass}>Título<input name="subject" required className={inputClass} /></label>
          <label className={labelClass}>Mensagem<textarea name="message" required rows={5} className={`${inputClass} h-auto py-2`} /></label>
          {!user ? <p className="text-xs text-fg-muted">Para acompanhar o chamado pelo site, <Link href="/entrar?redirect=/atendimento" className="underline">entre na sua conta</Link>.</p> : null}
        </ActionForm>
      </div>
      <aside className="space-y-3 text-sm">
        <div className="space-y-3 rounded-panel border border-line bg-surface p-5">
          <p className="flex items-center gap-2"><Clock className="size-4 text-brand-600" aria-hidden /> {s.supportHours}</p>
          <p className="flex items-center gap-2"><Mail className="size-4 text-brand-600" aria-hidden /> <a href={`mailto:${s.contactEmail}`} className="underline">{s.contactEmail}</a></p>
          {s.contactPhone ? <p className="flex items-center gap-2"><Phone className="size-4 text-brand-600" aria-hidden /> {s.contactPhone}</p> : null}
          {s.whatsapp ? <a href={`https://wa.me/${onlyDigits(s.whatsapp)}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 font-semibold text-success-700"><MessageCircle className="size-4" aria-hidden /> Conversar no WhatsApp</a> : null}
        </div>
      </aside>
    </div>
  );
}
