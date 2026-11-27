import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermissionPage } from "@/server/auth/guards";
import { hasPermission, ROLE_LABELS } from "@/server/auth/rbac";
import { db } from "@/server/db";
import { AdminTitle, DataTable, Panel } from "@/components/admin/ui";
import { ActionButton, ActionForm, inputClass } from "@/components/forms/action-form";
import { OrderBadge } from "@/features/orders/components/order-badge";
import { setUserRoleAction, setUserStatusAction } from "@/features/admin/actions";
import { formatBRL } from "@/lib/money";
import { formatDate, formatDateTime, maskCpf } from "@/lib/format";

export const metadata = { title: "Cliente" };

export default async function AdminCustomer({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermissionPage("admin:customers", `/admin/clientes/${id}`);
  const u = await db.user.findUnique({ where: { id }, include: { orders: { orderBy: { createdAt: "desc" }, take: 50 }, tickets: { orderBy: { createdAt: "desc" }, take: 10 } } });
  if (!u) notFound();
  const spent = u.orders.filter((o) => o.paidAt).reduce((s, o) => s + o.totalCents, 0);
  return (
    <>
      <AdminTitle title={u.name} description={`${u.email} · ${ROLE_LABELS[u.role]} · cliente desde ${formatDate(u.createdAt)}`} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Perfil" className="text-sm">
          <p>Telefone: {u.phone ?? "—"}</p><p>CPF: {u.cpf ? maskCpf(u.cpf) : "—"}</p><p>E-mail verificado: {u.emailVerifiedAt ? formatDateTime(u.emailVerifiedAt) : "não"}</p><p>Último login: {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "—"}</p><p>Total pago: {formatBRL(spent)}</p><p>Pontos: {u.loyaltyPoints} ({u.loyaltyTier})</p>
        </Panel>
        <Panel title="Acesso">
          {hasPermission(actor.role, "admin:customers.block") ? <ActionButton action={setUserStatusAction} payload={{ userId: u.id, status: u.status === "ACTIVE" ? "BLOCKED" : "ACTIVE" }} variant={u.status === "ACTIVE" ? "danger" : "primary"} confirm={u.status === "ACTIVE" ? "Bloquear esta conta?" : undefined}>{u.status === "ACTIVE" ? "Bloquear conta" : "Desbloquear conta"}</ActionButton> : <p className="text-sm text-fg-muted">Sem permissão para bloquear.</p>}
          {hasPermission(actor.role, "admin:users.roles") ? (
            <ActionForm action={setUserRoleAction} submitLabel="Alterar papel" className="mt-4">
              <input type="hidden" name="userId" value={u.id} />
              <select name="role" defaultValue={u.role} className={inputClass}>{Object.entries(ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </ActionForm>
          ) : null}
        </Panel>
        <Panel title="Chamados recentes" className="text-sm">{u.tickets.map((t) => <p key={t.id}><Link className="text-brand-700 underline" href={`/admin/atendimento/${t.number}`}>{t.number}</Link> · {t.subject}</p>)}{!u.tickets.length ? <p className="text-fg-muted">Nenhum.</p> : null}</Panel>
      </div>
      <h2 className="font-semibold">Histórico de compras</h2>
      <DataTable rows={u.orders} rowKey={(o) => o.id} columns={[{ header: "Reserva", cell: (o) => <Link href={`/admin/reservas/${o.number}`} className="text-brand-700 underline">{o.number}</Link> }, { header: "Status", cell: (o) => <OrderBadge status={o.status} /> }, { header: "Total", cell: (o) => formatBRL(o.totalCents) }, { header: "Data", cell: (o) => formatDateTime(o.createdAt) }]} />
    </>
  );
}
