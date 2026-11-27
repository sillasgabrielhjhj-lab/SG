import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, Panel } from "@/components/admin/ui";
import { ActionForm, inputClass, labelClass } from "@/components/forms/action-form";
import { agentReplyAction } from "@/features/admin/actions";
import { TICKET_CATEGORY_LABELS, TICKET_STATUS_LABELS } from "@/features/support/service";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Chamado" };

export default async function AdminTicket({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  await requirePermissionPage("admin:support", `/admin/atendimento/${number}`);
  const t = await db.supportTicket.findUnique({ where: { number }, include: { messages: { include: { user: { select: { name: true } } }, orderBy: { createdAt: "asc" } }, order: { select: { number: true } } } });
  if (!t) notFound();
  return (
    <>
      <AdminTitle title={`${t.number} · ${t.subject}`} description={`${TICKET_CATEGORY_LABELS[t.category]} · ${TICKET_STATUS_LABELS[t.status]} · ${t.contactName} <${t.contactEmail}>`} action={t.order ? <Link href={`/admin/reservas/${t.order.number}`} className="text-sm font-semibold text-brand-700 underline">Reserva {t.order.number}</Link> : undefined} />
      <Panel>
        <ol className="space-y-3">{t.messages.map((m) => <li key={m.id} className={cn("rounded-card p-3 text-sm", m.internal ? "border border-dashed border-warning-600/40 bg-warning-50" : m.author === "CUSTOMER" ? "bg-surface-muted" : "bg-brand-50")}><p className="whitespace-pre-line">{m.body}</p><p className="mt-1 text-2xs text-fg-subtle">{m.internal ? "Nota interna · " : ""}{m.author === "CUSTOMER" ? "Cliente" : m.user?.name ?? "Equipe"} · {formatDateTime(m.createdAt)}</p></li>)}</ol>
      </Panel>
      <ActionForm action={agentReplyAction} resetOnSuccess submitLabel="Enviar" className="rounded-panel border border-line bg-surface p-4">
        <input type="hidden" name="ticketId" value={t.id} />
        <textarea name="body" required rows={4} placeholder="Resposta ao cliente ou nota interna" className={`${inputClass} h-auto py-2`} />
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="internal" className="size-4" /> Nota interna (não visível ao cliente)</label>
          <label className={labelClass}>Novo status<select name="status" defaultValue="" className={inputClass}><option value="">Automático</option>{Object.entries(TICKET_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        </div>
      </ActionForm>
    </>
  );
}
