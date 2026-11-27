import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { dashboardMetrics } from "@/features/admin/metrics";
import { AdminTitle, Panel } from "@/components/admin/ui";
import { StatCard } from "@/components/ui/stat-card";
import { ORDER_STATUS_LABELS } from "@/features/travel/labels";
import { VERTICAL_LABELS } from "@/features/travel/types";
import { formatBRL } from "@/lib/money";
import { cn } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  await requirePermissionPage("admin:dashboard", "/admin");
  const days = [7, 30, 90].includes(Number((await searchParams).dias)) ? Number((await searchParams).dias) : 30;
  const m = await dashboardMetrics(days);
  const maxDay = Math.max(1, ...m.daily.map((d) => d.cents));
  return (
    <>
      <AdminTitle title="Dashboard" description="Valores de reservas pagas (exclui dados de demonstração no faturamento)." action={<nav className="flex gap-1">{[7, 30, 90].map((d) => <Link key={d} href={`/admin?dias=${d}`} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold", d === days ? "bg-brand-800 text-white" : "border border-line-strong bg-surface")}>{d} dias</Link>)}</nav>} />
      {m.pendingItems || m.openTickets ? <p className="rounded-panel bg-warning-50 p-3 text-sm text-warning-700">{m.pendingItems ? <Link href="/admin/reservas?item=ON_REQUEST" className="font-semibold underline">{m.pendingItems} serviço(s) sob consulta aguardando operações</Link> : null}{m.pendingItems && m.openTickets ? " · " : ""}{m.openTickets ? <Link href="/admin/atendimento" className="font-semibold underline">{m.openTickets} chamado(s) abertos</Link> : null}</p> : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Faturamento" value={formatBRL(m.revenueCents)} hint={`${m.paidOrders} reservas pagas`} />
        <StatCard label="Ticket médio" value={formatBRL(m.avgTicketCents)} />
        <StatCard label="Conversão (pagas / buscas)" value={`${(m.conversion * 100).toFixed(2).replace(".", ",")}%`} hint={`${m.searches} buscas`} />
        <StatCard label="Clientes" value={m.customers} hint={`+${m.newCustomers} no período`} />
        <StatCard label="Pedidos pendentes" value={m.pending} />
        <StatCard label="Pagamentos aprovados / recusados" value={`${m.paymentsApproved} / ${m.paymentsDeclined}`} />
        <StatCard label="Cancelamentos" value={m.cancelled} />
        <StatCard label="Reembolsos" value={formatBRL(m.refundsCents)} hint={`${m.refundsCount} processados`} />
      </div>
      <Panel title="Faturamento diário">
        {m.daily.length ? (
          <div className="flex h-48 items-end gap-1" role="img" aria-label="Gráfico de faturamento diário">
            {m.daily.map((d) => <div key={d.day} className="group relative flex-1 rounded-t bg-brand-500 hover:bg-coral-600" style={{ height: `${Math.max(2, (d.cents / maxDay) * 100)}%` }} title={`${d.day.split("-").reverse().join("/")}: ${formatBRL(d.cents)} (${d.orders})`} />)}
          </div>
        ) : <p className="text-sm text-fg-muted">Sem vendas no período.</p>}
      </Panel>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Produtos mais vendidos">
          <ul className="space-y-2 text-sm">{m.byVertical.sort((a, b) => (b._sum.priceCents ?? 0) - (a._sum.priceCents ?? 0)).map((v) => <li key={v.vertical} className="flex justify-between"><span>{VERTICAL_LABELS[v.vertical]} ({v._count})</span><span className="tabular">{formatBRL(v._sum.priceCents ?? 0)}</span></li>)}{!m.byVertical.length ? <li className="text-fg-muted">—</li> : null}</ul>
        </Panel>
        <Panel title="Destinos mais procurados">
          <ol className="space-y-2 text-sm">{m.topDestinations.map((d) => <li key={d.destination} className="flex justify-between"><span>{d.destination}</span><span className="tabular text-fg-muted">{d._count}</span></li>)}{!m.topDestinations.length ? <li className="text-fg-muted">—</li> : null}</ol>
        </Panel>
        <Panel title="Reservas por status">
          <ul className="space-y-2 text-sm">{m.ordersByStatus.map((o) => <li key={o.status} className="flex justify-between"><Link href={`/admin/reservas?status=${o.status}`} className="hover:underline">{ORDER_STATUS_LABELS[o.status]?.label}</Link><span className="tabular">{o._count}</span></li>)}</ul>
        </Panel>
      </div>
    </>
  );
}
