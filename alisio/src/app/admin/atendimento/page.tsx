import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { AdminTitle, DataTable, FilterBar } from "@/components/admin/ui";
import { TICKET_CATEGORY_LABELS, TICKET_STATUS_LABELS } from "@/features/support/service";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Atendimento" };

export default async function AdminTickets({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; categoria?: string }> }) {
  await requirePermissionPage("admin:support", "/admin/atendimento");
  const sp = await searchParams;
  const where: Prisma.SupportTicketWhereInput = { ...(sp.status ? { status: sp.status as never } : { status: { notIn: ["CLOSED"] } }), ...(sp.categoria ? { category: sp.categoria as never } : {}), ...(sp.q ? { OR: [{ number: { contains: sp.q.toUpperCase() } }, { contactEmail: { contains: sp.q.toLowerCase() } }, { subject: { contains: sp.q, mode: "insensitive" } }] } : {}) };
  const rows = await db.supportTicket.findMany({ where, include: { assignee: { select: { name: true } }, order: { select: { number: true } } }, orderBy: { updatedAt: "desc" }, take: 100 });
  return (
    <>
      <AdminTitle title="Atendimento" description="Chamados, conversas, reclamações e solicitações de alteração/cancelamento." />
      <FilterBar action="/admin/atendimento" q={sp.q} selects={[{ name: "status", value: sp.status, options: Object.entries(TICKET_STATUS_LABELS) }, { name: "categoria", value: sp.categoria, options: Object.entries(TICKET_CATEGORY_LABELS) }]} />
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Chamado", cell: (r) => <Link href={`/admin/atendimento/${r.number}`} className="font-semibold text-brand-700 underline">{r.number}</Link> },
        { header: "Assunto", cell: (r) => <><p>{r.subject}</p><p className="text-xs text-fg-muted">{TICKET_CATEGORY_LABELS[r.category]}{r.order ? ` · ${r.order.number}` : ""}</p></> },
        { header: "Cliente", cell: (r) => <span className="text-xs">{r.contactName}<br />{r.contactEmail}</span> },
        { header: "Status", cell: (r) => TICKET_STATUS_LABELS[r.status] },
        { header: "Responsável", cell: (r) => r.assignee?.name ?? "—" },
        { header: "Atualizado", cell: (r) => <span className="text-xs">{formatDateTime(r.updatedAt)}</span> },
      ]} />
    </>
  );
}
