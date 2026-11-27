import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable, FilterBar, Pager, pageOf } from "@/components/admin/ui";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Auditoria" };
const PER = 50;

export default async function AdminAudit({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string }> }) {
  await requirePermissionPage("admin:audit", "/admin/auditoria");
  const sp = await searchParams;
  const page = pageOf(sp.pagina);
  const where = sp.q ? { OR: [{ action: { contains: sp.q } }, { entityType: { contains: sp.q } }, { entityId: sp.q }] } : {};
  const [rows, total] = await Promise.all([db.auditLog.findMany({ where, include: { actor: { select: { email: true } } }, orderBy: { createdAt: "desc" }, skip: (page - 1) * PER, take: PER }), db.auditLog.count({ where })]);
  return (
    <>
      <AdminTitle title="Auditoria" description="Registro imutável das ações administrativas e críticas." />
      <FilterBar action="/admin/auditoria" q={sp.q} />
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Data", cell: (r) => <span className="text-xs">{formatDateTime(r.createdAt)}</span> },
        { header: "Usuário", cell: (r) => <span className="text-xs">{r.actor?.email ?? "sistema"}</span> },
        { header: "Ação", cell: (r) => <code className="text-xs">{r.action}</code> },
        { header: "Entidade", cell: (r) => <span className="text-xs">{r.entityType} {r.entityId?.slice(0, 14)}</span> },
        { header: "Detalhes", cell: (r) => <code className="block max-w-md text-2xs break-all text-fg-muted">{r.after ? JSON.stringify(r.after).slice(0, 200) : ""}</code> },
        { header: "IP", cell: (r) => <span className="text-xs">{r.ipAddress ?? ""}</span> },
      ]} />
      <Pager page={page} total={total} perPage={PER} href={(p) => `/admin/auditoria?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), pagina: String(p) })}`} />
    </>
  );
}
