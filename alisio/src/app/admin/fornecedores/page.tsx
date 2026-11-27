import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { getActiveProvider, hasConnector } from "@/server/suppliers/registry";
import { VERTICAL_LABELS } from "@/features/travel/types";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Fornecedores" };

export default async function AdminSuppliers() {
  await requirePermissionPage("admin:suppliers", "/admin/fornecedores");
  const rows = await db.supplier.findMany({ orderBy: [{ status: "asc" }, { name: "asc" }] });
  const live = Object.fromEntries(await Promise.all(rows.map(async (r) => [r.code, Boolean(await getActiveProvider(r.code))] as const)));
  return (
    <>
      <AdminTitle title="Fornecedores e integrações" description="Ative integrações, defina comissão e markup e guarde credenciais criptografadas." />
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Fornecedor", cell: (r) => <Link href={`/admin/fornecedores/${r.code}`} className="font-semibold text-brand-700 underline">{r.name}</Link> },
        { header: "Serviços", cell: (r) => <span className="text-xs">{r.verticals.map((v) => VERTICAL_LABELS[v]).join(", ")}</span> },
        { header: "Integração", cell: (r) => (hasConnector(r.code) ? (live[r.code] ? <Badge tone="success" size="xs">Operando</Badge> : <Badge tone="warning" size="xs">{r.status === "ACTIVE" ? "Credenciais pendentes" : "Inativo"}</Badge>) : <Badge tone="neutral" size="xs">Requer contrato</Badge>) },
        { header: "Ambiente", cell: (r) => r.environment },
        { header: "Markup / comissão", cell: (r) => `${r.markupBps / 100}% / ${r.commissionBps / 100}%` },
        { header: "Última sincronização", cell: (r) => <span className="text-xs">{r.lastSyncAt ? formatDateTime(r.lastSyncAt) : "—"}{r.lastError ? <span className="block text-danger-700">{r.lastError.slice(0, 60)}</span> : null}</span> },
      ]} />
    </>
  );
}
