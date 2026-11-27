import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { AdminTitle, DataTable, FilterBar, Pager, pageOf } from "@/components/admin/ui";
import { ItemBadge, OrderBadge } from "@/features/orders/components/order-badge";
import { ITEM_STATUS_LABELS, ORDER_STATUS_LABELS } from "@/features/travel/labels";
import { formatBRL } from "@/lib/money";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Reservas" };
const PER = 30;

export default async function AdminOrders({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; item?: string; pagina?: string }> }) {
  await requirePermissionPage("admin:bookings", "/admin/reservas");
  const sp = await searchParams;
  const page = pageOf(sp.pagina);
  const where: Prisma.OrderWhereInput = {
    ...(sp.status ? { status: sp.status as never } : {}),
    ...(sp.item ? { items: { some: { status: sp.item as never } } } : {}),
    ...(sp.q ? { OR: [{ number: { contains: sp.q.toUpperCase() } }, { contactEmail: { contains: sp.q.toLowerCase() } }, { contactName: { contains: sp.q, mode: "insensitive" } }, { items: { some: { supplierReference: { contains: sp.q.toUpperCase() } } } }] } : {}),
  };
  const [rows, total] = await Promise.all([db.order.findMany({ where, include: { items: { select: { status: true, vertical: true } } }, orderBy: { createdAt: "desc" }, skip: (page - 1) * PER, take: PER }), db.order.count({ where })]);
  const qs = (p: number) => `/admin/reservas?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}), ...(sp.item ? { item: sp.item } : {}), pagina: String(p) })}`;
  return (
    <>
      <AdminTitle title="Reservas" description="Busque por número, e-mail, nome ou localizador do fornecedor." />
      <FilterBar action="/admin/reservas" q={sp.q} selects={[{ name: "status", value: sp.status, options: Object.entries(ORDER_STATUS_LABELS).map(([v, l]) => [v, l.label]) }, { name: "item", value: sp.item, options: Object.entries(ITEM_STATUS_LABELS).map(([v, l]) => [v, `Item: ${l.label}`]) }]} />
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Reserva", cell: (r) => <Link href={`/admin/reservas/${r.number}`} className="font-semibold text-brand-700 underline">{r.number}</Link> },
        { header: "Cliente", cell: (r) => <><p>{r.contactName}</p><p className="text-xs text-fg-muted">{r.contactEmail}</p></> },
        { header: "Itens", cell: (r) => <div className="flex flex-wrap gap-1">{r.items.map((i, k) => <ItemBadge key={k} status={i.status} />)}</div> },
        { header: "Status", cell: (r) => <OrderBadge status={r.status} /> },
        { header: "Total", cell: (r) => <span className="tabular">{formatBRL(r.totalCents)}</span>, className: "text-right" },
        { header: "Criada", cell: (r) => <span className="text-xs">{formatDateTime(r.createdAt)}{r.isDemo ? " · DEMO" : ""}</span> },
      ]} />
      <Pager page={page} total={total} perPage={PER} href={qs} />
    </>
  );
}
