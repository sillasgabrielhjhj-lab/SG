import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable } from "@/components/admin/ui";
import { ActionButton } from "@/components/forms/action-form";
import { retryJobAction } from "@/features/admin/actions";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Fila de processamento" };

export default async function AdminJobs() {
  await requirePermissionPage("admin:bookings.manage", "/admin/fila");
  const [counts, rows] = await Promise.all([db.job.groupBy({ by: ["status"], _count: true }), db.job.findMany({ where: { status: { in: ["FAILED", "PENDING", "RUNNING"] } }, orderBy: [{ status: "asc" }, { runAt: "asc" }], take: 100 })]);
  return (
    <>
      <AdminTitle title="Fila de processamento" description={counts.map((c) => `${c.status}: ${c._count}`).join(" · ") || "Vazia"} />
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Tipo", cell: (r) => <code className="text-xs">{r.type}</code> },
        { header: "Status", cell: (r) => r.status },
        { header: "Tentativas", cell: (r) => `${r.attempts}/${r.maxAttempts}` },
        { header: "Próxima execução", cell: (r) => <span className="text-xs">{formatDateTime(r.runAt)}</span> },
        { header: "Erro", cell: (r) => <span className="text-xs text-danger-700">{r.lastError?.slice(0, 120)}</span> },
        { header: "", cell: (r) => (r.status === "FAILED" ? <ActionButton action={retryJobAction} payload={{ id: r.id }}>Reprocessar</ActionButton> : null) },
      ]} empty="Nenhuma tarefa pendente ou com falha." />
    </>
  );
}
