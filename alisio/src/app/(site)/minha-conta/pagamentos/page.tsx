import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from "@/features/travel/labels";
import { formatBRL } from "@/lib/money";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Pagamentos e reembolsos", robots: { index: false } };
const REFUND: Record<string, string> = { REQUESTED: "Solicitado", PROCESSING: "Em processamento", SUCCEEDED: "Concluído", FAILED: "Falhou", REJECTED: "Recusado" };

export default async function PaymentsPage() {
  const user = await requireUser();
  const [payments, refunds] = await Promise.all([
    db.payment.findMany({ where: { order: { userId: user.id } }, include: { order: { select: { number: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.refund.findMany({ where: { order: { userId: user.id } }, include: { order: { select: { number: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  return (
    <>
      <PageTitle title="Pagamentos e reembolsos" description="Histórico de tentativas de pagamento e reembolsos das suas reservas." />
      <section className="overflow-x-auto rounded-panel border border-line bg-surface">
        <Table><THead><TR><TH>Data</TH><TH>Reserva</TH><TH>Forma</TH><TH>Status</TH><TH className="text-right">Valor</TH></TR></THead>
          <TBody>{payments.map((p) => <TR key={p.id}><TD>{formatDateTime(p.createdAt)}</TD><TD><Link className="text-brand-700 underline" href={`/minhas-viagens/${p.order.number}`}>{p.order.number}</Link></TD><TD>{PAYMENT_METHOD_LABELS[p.method]}{p.cardLast4 ? ` •••• ${p.cardLast4}` : ""}{p.installments > 1 ? ` · ${p.installments}x` : ""}{p.isSandbox ? " (teste)" : ""}</TD><TD>{PAYMENT_STATUS_LABELS[p.status]}</TD><TD className="text-right tabular">{formatBRL(p.amountCents)}</TD></TR>)}</TBody>
        </Table>
        {!payments.length ? <p className="p-5 text-sm text-fg-muted">Nenhum pagamento ainda.</p> : null}
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Reembolsos</h2>
        {refunds.length ? refunds.map((r) => <p key={r.id} className="flex flex-wrap justify-between gap-2 rounded-panel border border-line bg-surface p-4 text-sm"><span>{formatDateTime(r.createdAt)} · {r.order.number} · {r.reason}</span><span><strong className="tabular">{formatBRL(r.amountCents)}</strong> · {REFUND[r.status]}</span></p>) : <p className="text-sm text-fg-muted">Nenhum reembolso.</p>}
      </section>
    </>
  );
}
