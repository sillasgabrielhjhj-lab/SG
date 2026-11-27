import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUserPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { ActionForm, inputClass } from "@/components/forms/action-form";
import { AutoRefresh } from "@/components/providers/auto-refresh";
import { replyTicketAction } from "@/features/support/actions";
import { TICKET_CATEGORY_LABELS, TICKET_STATUS_LABELS } from "@/features/support/service";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Chamado", robots: { index: false } };

export default async function TicketPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const user = await requireUserPage(`/atendimento/chamados/${number}`);
  const t = await db.supportTicket.findFirst({ where: { number, userId: user.id }, include: { messages: { where: { internal: false }, orderBy: { createdAt: "asc" } }, order: { select: { number: true } } } });
  if (!t) notFound();
  return (
    <div className="container-page max-w-3xl space-y-4 py-8">
      <AutoRefresh seconds={15} />
      <div>
        <p className="text-xs text-fg-muted">{t.number} · {TICKET_CATEGORY_LABELS[t.category]}{t.order ? ` · reserva ${t.order.number}` : ""} · {TICKET_STATUS_LABELS[t.status]}</p>
        <h1 className="font-display text-3xl font-semibold text-brand-950">{t.subject}</h1>
      </div>
      <ol className="space-y-3" aria-live="polite">
        {t.messages.map((m) => (
          <li key={m.id} className={cn("max-w-[85%] rounded-panel p-4 text-sm", m.author === "CUSTOMER" ? "ml-auto bg-brand-700 text-white" : "border border-line bg-surface")}>
            <p className="whitespace-pre-line">{m.body}</p>
            <p className={cn("mt-1 text-2xs", m.author === "CUSTOMER" ? "text-white/70" : "text-fg-subtle")}>{m.author === "CUSTOMER" ? "Você" : m.author === "AGENT" ? "Atendimento Alísio" : "Sistema"} · {formatDateTime(m.createdAt)}</p>
          </li>
        ))}
      </ol>
      {t.status !== "CLOSED" ? (
        <ActionForm action={replyTicketAction} resetOnSuccess submitLabel="Enviar mensagem">
          <input type="hidden" name="ticketId" value={t.id} />
          <label className="sr-only" htmlFor="reply">Mensagem</label>
          <textarea id="reply" name="body" required rows={3} placeholder="Escreva sua mensagem…" className={`${inputClass} h-auto py-2`} />
        </ActionForm>
      ) : <p className="text-sm text-fg-muted">Chamado encerrado. Abra um novo se precisar.</p>}
    </div>
  );
}
