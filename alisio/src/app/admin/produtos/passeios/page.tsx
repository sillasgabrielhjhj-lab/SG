import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable } from "@/components/admin/ui";
import { ActionButton } from "@/components/forms/action-form";
import { toggleActiveAction } from "@/features/admin/actions";
import { ACTIVITY_CATEGORY_LABELS } from "@/features/travel/labels";
import { formatBRL } from "@/lib/money";

export const metadata = { title: "Passeios e ingressos" };

export default async function AdminActivities() {
  await requirePermissionPage("admin:catalog", "/admin/produtos/passeios");
  const rows = await db.activity.findMany({ include: { destination: { select: { name: true } }, _count: { select: { sessions: { where: { startsAt: { gt: new Date() } } } } } }, orderBy: { title: "asc" } });
  return (
    <>
      <AdminTitle title="Passeios e ingressos" action={<Link href="/admin/produtos/passeios/novo" className="rounded-field bg-brand-700 px-4 py-2 text-sm font-semibold text-white">Novo passeio</Link>} />
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Passeio", cell: (r) => <Link href={`/admin/produtos/passeios/${r.id}`} className="font-semibold text-brand-700 underline">{r.title}</Link> },
        { header: "Categoria", cell: (r) => ACTIVITY_CATEGORY_LABELS[r.category] },
        { header: "Destino", cell: (r) => r.destination.name },
        { header: "Adulto", cell: (r) => formatBRL(r.adultPriceCents) },
        { header: "Horários futuros", cell: (r) => r._count.sessions },
        { header: "Status", cell: (r) => <span className="flex items-center gap-2">{r.isDemo ? <span className="text-xs text-sun-700">DEMO</span> : null}<ActionButton action={toggleActiveAction} payload={{ entity: "activity", id: r.id, active: !r.active }}>{r.active ? "Desativar" : "Ativar"}</ActionButton></span> },
      ]} />
    </>
  );
}
