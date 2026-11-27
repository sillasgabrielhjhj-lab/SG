import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { ROLE_LABELS } from "@/server/auth/rbac";
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { AdminTitle, DataTable, FilterBar, Pager, pageOf } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";

export const metadata = { title: "Clientes" };
const PER = 40;

export default async function AdminCustomers({ searchParams }: { searchParams: Promise<{ q?: string; papel?: string; pagina?: string }> }) {
  await requirePermissionPage("admin:customers", "/admin/clientes");
  const sp = await searchParams;
  const page = pageOf(sp.pagina);
  const where: Prisma.UserWhereInput = { ...(sp.papel ? { role: sp.papel as never } : {}), ...(sp.q ? { OR: [{ email: { contains: sp.q.toLowerCase() } }, { name: { contains: sp.q, mode: "insensitive" } }, { cpf: { contains: sp.q.replace(/\D/g, "") || "—" } }] } : {}) };
  const [rows, total] = await Promise.all([db.user.findMany({ where, include: { _count: { select: { orders: true } } }, orderBy: { createdAt: "desc" }, skip: (page - 1) * PER, take: PER }), db.user.count({ where })]);
  return (
    <>
      <AdminTitle title="Clientes e usuários" />
      <FilterBar action="/admin/clientes" q={sp.q} selects={[{ name: "papel", value: sp.papel, options: Object.entries(ROLE_LABELS) }]} />
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Nome", cell: (r) => <Link href={`/admin/clientes/${r.id}`} className="font-semibold text-brand-700 underline">{r.name}</Link> },
        { header: "E-mail", cell: (r) => r.email },
        { header: "Papel", cell: (r) => ROLE_LABELS[r.role] },
        { header: "Reservas", cell: (r) => r._count.orders },
        { header: "Status", cell: (r) => <Badge tone={r.status === "ACTIVE" ? "success" : "danger"} size="xs">{r.status === "ACTIVE" ? "Ativo" : "Bloqueado"}</Badge> },
        { header: "Desde", cell: (r) => formatDate(r.createdAt) },
      ]} />
      <Pager page={page} total={total} perPage={PER} href={(p) => `/admin/clientes?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.papel ? { papel: sp.papel } : {}), pagina: String(p) })}`} />
    </>
  );
}
