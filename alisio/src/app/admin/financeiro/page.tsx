import { epochMs } from "@/lib/dates";
import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable, Panel } from "@/components/admin/ui";
import { StatCard } from "@/components/ui/stat-card";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from "@/features/travel/labels";
import { formatBRL } from "@/lib/money";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Financeiro" };

export default async function AdminFinance({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string }> }) {
  await requirePermissionPage("admin:finance", "/admin/financeiro");
  const sp = await searchParams;
  const from = sp.de ? new Date(`${sp.de}T00:00:00-03:00`) : new Date(epochMs() - 30 * 86400000);
  const to = sp.ate ? new Date(`${sp.ate}T23:59:59-03:00`) : new Date();
  const range = { gte: from, lte: to };
  const [paid, fees, refunds, payments, bySupplier, refundList] = await Promise.all([
    db.payment.aggregate({ where: { paidAt: range, status: { in: ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"] }, isSandbox: false }, _sum: { amountCents: true }, _count: true }),
    db.order.aggregate({ where: { paidAt: range, isDemo: false }, _sum: { feesCents: true, discountCents: true, bundleDiscountCents: true } }),
    db.refund.aggregate({ where: { createdAt: range, status: "SUCCEEDED" }, _sum: { amountCents: true } }),
    db.payment.findMany({ where: { createdAt: range }, include: { order: { select: { number: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.$queryRaw<{ name: string; items: bigint; sales: bigint; commission: bigint }[]>`
      SELECT s."name", COUNT(i.*) AS items, COALESCE(SUM(i."priceCents"),0) AS sales, COALESCE(SUM(i."priceCents" * s."commissionBps" / 10000),0) AS commission
      FROM "OrderItem" i JOIN "Supplier" s ON s."id" = i."supplierId" JOIN "Order" o ON o."id" = i."orderId"
      WHERE i."status" = 'CONFIRMED' AND o."paidAt" BETWEEN ${from} AND ${to} AND NOT o."isDemo"
      GROUP BY s."name" ORDER BY sales DESC`,
    db.refund.findMany({ where: { createdAt: range }, include: { order: { select: { number: true } } }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const q = new URLSearchParams({ de: from.toISOString().slice(0, 10), ate: to.toISOString().slice(0, 10) }).toString();
  return (
    <>
      <AdminTitle title="Financeiro" description="Valores reais (exclui pagamentos de teste e reservas de demonstração)." action={<form className="flex flex-wrap items-end gap-2 text-xs"><label>De<input type="date" name="de" defaultValue={from.toISOString().slice(0, 10)} className="block h-9 rounded-field border border-line-strong px-2" /></label><label>Até<input type="date" name="ate" defaultValue={to.toISOString().slice(0, 10)} className="block h-9 rounded-field border border-line-strong px-2" /></label><button className="h-9 rounded-field bg-brand-700 px-3 font-semibold text-white">Aplicar</button></form>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Recebido (gateway)" value={formatBRL(paid._sum.amountCents ?? 0)} hint={`${paid._count} pagamentos`} />
        <StatCard label="Taxas de serviço" value={formatBRL(fees._sum.feesCents ?? 0)} />
        <StatCard label="Descontos concedidos" value={formatBRL((fees._sum.discountCents ?? 0) + (fees._sum.bundleDiscountCents ?? 0))} />
        <StatCard label="Reembolsos" value={formatBRL(refunds._sum.amountCents ?? 0)} />
      </div>
      <div className="flex flex-wrap gap-2 text-sm">{[["pagamentos", "Pagamentos"], ["reembolsos", "Reembolsos"], ["vendas", "Vendas por item"]].map(([t, l]) => <Link key={t} href={`/api/admin/export/${t}?${q}`} className="rounded-field border border-line-strong px-3 py-2 font-semibold hover:border-brand-600">Exportar CSV: {l}</Link>)}</div>
      <Panel title="Vendas e comissões por fornecedor">
        <DataTable rows={bySupplier} rowKey={(r) => r.name} columns={[{ header: "Fornecedor", cell: (r) => r.name }, { header: "Itens confirmados", cell: (r) => Number(r.items) }, { header: "Vendas", cell: (r) => formatBRL(Number(r.sales)) }, { header: "Comissão estimada", cell: (r) => formatBRL(Number(r.commission)) }]} empty="Sem vendas confirmadas no período." />
      </Panel>
      <Panel title="Pagamentos (tentativas)">
        <DataTable rows={payments} rowKey={(p) => p.id} columns={[{ header: "Data", cell: (p) => <span className="text-xs">{formatDateTime(p.createdAt)}</span> }, { header: "Reserva", cell: (p) => <Link className="text-brand-700 underline" href={`/admin/reservas/${p.order.number}`}>{p.order.number}</Link> }, { header: "Forma", cell: (p) => `${PAYMENT_METHOD_LABELS[p.method]}${p.installments > 1 ? ` ${p.installments}x` : ""}` }, { header: "Status", cell: (p) => `${PAYMENT_STATUS_LABELS[p.status]}${p.isSandbox ? " (teste)" : ""}` }, { header: "Valor", cell: (p) => formatBRL(p.amountCents) }, { header: "Gateway", cell: (p) => <span className="font-mono text-xs">{p.provider} {p.providerPaymentId?.slice(0, 18)}</span> }]} />
      </Panel>
      <Panel title="Reembolsos">
        <DataTable rows={refundList} rowKey={(r) => r.id} columns={[{ header: "Data", cell: (r) => formatDateTime(r.createdAt) }, { header: "Reserva", cell: (r) => r.order.number }, { header: "Motivo", cell: (r) => r.reason }, { header: "Status", cell: (r) => r.status }, { header: "Valor", cell: (r) => formatBRL(r.amountCents) }]} />
      </Panel>
    </>
  );
}
