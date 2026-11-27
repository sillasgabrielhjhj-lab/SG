import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Printer } from "lucide-react";
import { epochMs } from "@/lib/dates";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { Badge } from "@/components/ui/badge";
import { ItemBadge, OrderBadge } from "@/features/orders/components/order-badge";
import { TripItemActions } from "@/features/account/components/trip-item-actions";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from "@/features/travel/labels";
import { VERTICAL_LABELS, type Offer } from "@/features/travel/types";
import { formatBRL } from "@/lib/money";
import { formatDateTime } from "@/lib/format";
import { brDate } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Detalhes da reserva", robots: { index: false } };
const DOC: Record<string, string> = { CPF: "CPF", RG: "RG", PASSPORT: "Passaporte", OTHER: "Doc." };

export default async function TripDetailPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const user = await requireUser();
  const order = await db.order.findFirst({
    where: { number, userId: user.id },
    include: { items: { include: { supplier: { select: { name: true } }, review: { select: { id: true } } }, orderBy: { startDate: "asc" } }, travelers: true, payments: { orderBy: { createdAt: "desc" } }, refunds: { orderBy: { createdAt: "desc" } }, events: { orderBy: { createdAt: "desc" } } },
  });
  if (!order) notFound();
  return (
    <>
      <PageTitle title={`Reserva ${order.number}`} description={`Comprada em ${formatDateTime(order.createdAt)}`} action={<div className="flex items-center gap-2"><OrderBadge status={order.status} />{order.status === "PENDING_PAYMENT" ? <Link href={`/checkout/pagamento/${order.number}`} className="rounded-field bg-coral-600 px-4 py-2 text-sm font-semibold text-white">Pagar agora</Link> : null}</div>} />
      {order.isDemo ? <p className="rounded-card bg-sun-100 p-3 text-xs font-semibold text-sun-900">Reserva de DEMONSTRAÇÃO — sem validade comercial.</p> : null}
      <section className="space-y-3">
        {order.items.map((i) => {
          const offer = i.snapshot as unknown as Offer;
          const used = (i.endDate ?? i.startDate)?.getTime() ?? Infinity;
          return (
            <article key={i.id} className="space-y-3 rounded-panel border border-line bg-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><Badge tone="brand" size="xs">{VERTICAL_LABELS[i.vertical]}</Badge><h2 className="mt-1 text-lg font-semibold">{i.title}</h2>{i.subtitle ? <p className="text-sm text-fg-muted">{i.subtitle}</p> : null}</div>
                <ItemBadge status={i.status} />
              </div>
              <dl className="grid gap-2 text-sm sm:grid-cols-3">
                <div><dt className="text-xs text-fg-muted">Datas</dt><dd>{i.startDate ? brDate(i.startDate.toISOString()) : "—"}{i.endDate && i.endDate.getTime() !== i.startDate?.getTime() ? ` – ${brDate(i.endDate.toISOString())}` : ""}</dd></div>
                <div><dt className="text-xs text-fg-muted">Fornecedor</dt><dd>{i.supplier?.name ?? offer.providerName}</dd></div>
                <div><dt className="text-xs text-fg-muted">Código da reserva / localizador</dt><dd className="font-mono font-semibold">{i.supplierReference ?? "—"}</dd></div>
                <div><dt className="text-xs text-fg-muted">Voucher</dt><dd className="font-mono">{i.voucherCode ?? (i.status === "CONFIRMED" ? i.supplierReference : "—")}</dd></div>
                <div><dt className="text-xs text-fg-muted">Valor</dt><dd className="tabular">{formatBRL(i.priceCents)}{i.paymentModel === "PAY_AT_DESTINATION" ? " (pago no destino)" : ""}</dd></div>
              </dl>
              <div className="rounded-card bg-surface-muted p-3 text-xs text-fg-muted"><p><strong className="text-fg">Cancelamento:</strong> {i.cancellationPolicy}</p>{i.changePolicy ? <p><strong className="text-fg">Alteração:</strong> {i.changePolicy}</p> : null}{i.failureReason ? <p className="text-danger-700">{i.failureReason}</p> : null}</div>
              <div className="flex flex-wrap gap-2">
                {i.status === "CONFIRMED" ? <Link href={`/minhas-viagens/${order.number}/voucher/${i.id}`} className="flex items-center gap-1.5 rounded-field border border-line-strong px-3 py-2 text-sm font-semibold hover:border-brand-600"><Printer className="size-4" aria-hidden /> Voucher</Link> : null}
                <TripItemActions orderNumber={order.number} itemId={i.id} canCancel={["CONFIRMED", "ON_REQUEST"].includes(i.status) && used > epochMs()} canReview={i.status === "CONFIRMED" && !i.review && used < epochMs() && (i.vertical === "HOTEL" || i.vertical === "ACTIVITY")} />
              </div>
            </article>
          );
        })}
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-panel border border-line bg-surface p-4 text-sm">
          <h2 className="mb-2 font-semibold">Passageiros</h2>
          <ul className="space-y-1">{order.travelers.map((t) => <li key={t.id}>{t.firstName} {t.lastName} · {DOC[t.documentType]} •••• {t.documentLast4}</li>)}</ul>
          <p className="mt-3 text-xs text-fg-muted">Contato: {order.contactName} · {order.contactEmail} · {order.contactPhone}</p>
        </section>
        <section className="rounded-panel border border-line bg-surface p-4 text-sm">
          <h2 className="mb-2 font-semibold">Pagamento</h2>
          <p className="flex justify-between"><span>Subtotal</span><span className="tabular">{formatBRL(order.subtotalCents)}</span></p>
          {order.bundleDiscountCents ? <p className="flex justify-between text-success-700"><span>Desconto de pacote</span><span>−{formatBRL(order.bundleDiscountCents)}</span></p> : null}
          {order.discountCents ? <p className="flex justify-between text-success-700"><span>Cupom {order.couponCode}</span><span>−{formatBRL(order.discountCents)}</span></p> : null}
          {order.feesCents ? <p className="flex justify-between"><span>Taxa de serviço</span><span>{formatBRL(order.feesCents)}</span></p> : null}
          <p className="flex justify-between border-t border-line pt-1 font-bold"><span>Total</span><span className="tabular">{formatBRL(order.totalCents)}</span></p>
          <ul className="mt-2 space-y-0.5 text-xs text-fg-muted">{order.payments.map((p) => <li key={p.id}>{formatDateTime(p.createdAt)} · {PAYMENT_METHOD_LABELS[p.method]} · {PAYMENT_STATUS_LABELS[p.status]} · {formatBRL(p.amountCents)}</li>)}{order.refunds.map((r) => <li key={r.id} className="text-success-700">Reembolso {formatBRL(r.amountCents)} · {r.status}</li>)}</ul>
          {order.paidAt ? <Link href={`/minhas-viagens/${order.number}/voucher/comprovante`} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 underline"><FileText className="size-3.5" aria-hidden /> Comprovante de compra</Link> : null}
        </section>
      </div>
      <section className="rounded-panel border border-line bg-surface p-4">
        <h2 className="mb-2 font-semibold">Histórico</h2>
        <ol className="space-y-2 border-l-2 border-brand-100 pl-4 text-sm">{order.events.map((e) => <li key={e.id}><p>{e.message}</p><p className="text-xs text-fg-subtle">{formatDateTime(e.createdAt)}</p></li>)}</ol>
      </section>
    </>
  );
}
