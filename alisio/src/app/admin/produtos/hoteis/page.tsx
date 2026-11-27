import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable } from "@/components/admin/ui";
import { ActionButton } from "@/components/forms/action-form";
import { toggleActiveAction } from "@/features/admin/actions";
import { PROPERTY_TYPE_LABELS } from "@/features/search/filters";

export const metadata = { title: "Hotéis" };

export default async function AdminHotels() {
  await requirePermissionPage("admin:catalog", "/admin/produtos/hoteis");
  const rows = await db.hotel.findMany({ include: { destination: { select: { name: true } }, _count: { select: { rooms: true } } }, orderBy: { name: "asc" } });
  return (
    <>
      <AdminTitle title="Hotéis (inventário próprio)" description="Estabelecimentos com contrato direto: quartos, tarifas e disponibilidade por noite." action={<Link href="/admin/produtos/hoteis/novo" className="rounded-field bg-brand-700 px-4 py-2 text-sm font-semibold text-white">Novo hotel</Link>} />
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Hotel", cell: (r) => <Link href={`/admin/produtos/hoteis/${r.id}`} className="font-semibold text-brand-700 underline">{r.name}</Link> },
        { header: "Tipo", cell: (r) => `${PROPERTY_TYPE_LABELS[r.type]} · ${r.stars}★` },
        { header: "Destino", cell: (r) => r.destination.name },
        { header: "Quartos", cell: (r) => r._count.rooms },
        { header: "Confirmação", cell: (r) => (r.instantConfirmation ? "Imediata" : "Sob consulta") },
        { header: "Status", cell: (r) => <span className="flex items-center gap-2">{r.isDemo ? <span className="text-xs text-sun-700">DEMO</span> : null}<ActionButton action={toggleActiveAction} payload={{ entity: "hotel", id: r.id, active: !r.active }}>{r.active ? "Desativar" : "Ativar"}</ActionButton></span> },
      ]} />
    </>
  );
}
