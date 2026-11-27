import { notFound } from "next/navigation";
import { requirePermissionPage } from "@/server/auth/guards";
import { hasPermission } from "@/server/auth/rbac";
import { db } from "@/server/db";
import { AdminTitle, Panel } from "@/components/admin/ui";
import { ActionButton, ActionForm, inputClass, labelClass } from "@/components/forms/action-form";
import { ItemBadge, OrderBadge } from "@/features/orders/components/order-badge";
import { addOrderNoteAction, adminCancelItemAction, manualRefundAction, resolveItemAction, retryFulfillmentAction } from "@/features/admin/actions";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from "@/features/travel/labels";
import { VERTICAL_LABELS, type Offer } from "@/features/travel/types";
import { formatBRL } from "@/lib/money";
import { formatDateTime } from "@/lib/format";
import { brDate } from "@/lib/travel-format";

export const metadata = { title: "Reserva" };

export default async function AdminOrderDetail({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const user = await requirePermissionPage("admin:bookings", `/admin/reservas/${number}`);
  const o = await db.order.findUnique({ where: { number }, include: { user: { select: { id: true, email: true } }, items: { include: { supplier: { select: { name: true } } } }, travelers: true, payments: { include: { events: { orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "desc" } }, refunds: { orderBy: { createdAt: "desc" } }, events: { orderBy: { createdAt: "desc" } } } });
  if (!o) notFound();
  const manage = hasPermission(user.role, "admin:bookings.manage");
  const refunds = hasPermission(user.role, "admin:refunds");
  return (
    <>
      <AdminTitle title={`Reserva ${o.number}`} description={`${o.contactName} · ${o.contactEmail} · ${o.contactPhone} · criada ${formatDateTime(o.createdAt)}${o.isDemo ? " · DEMO" : ""}`} action={<OrderBadge status={o.status} />} />
      {manage && o.status === "PROCESSING" ? <ActionButton action={retryFulfillmentAction} payload={{ orderId: o.id }}>Reprocessar emissão de itens pendentes</ActionButton> : null}
      <div className="space-y-3">
        {o.items.map((i) => {
          const offer = i.snapshot as unknown as Offer;
          return (
            <Panel key={i.id} title={`${VERTICAL_LABELS[i.vertical]} · ${i.title}`} action={<ItemBadge status={i.status} />}>
              <dl className="grid gap-2 text-sm sm:grid-cols-4">
                <div><dt className="text-xs text-fg-muted">Fornecedor</dt><dd>{i.supplier?.name ?? i.providerCode}</dd></div>
                <div><dt className="text-xs text-fg-muted">Localizador / ID</dt><dd className="font-mono text-xs">{i.supplierReference ?? "—"} / {i.supplierOrderId ?? "—"}</dd></div>
                <div><dt className="text-xs text-fg-muted">Datas</dt><dd>{i.startDate ? brDate(i.startDate.toISOString()) : "—"}{i.endDate ? ` – ${brDate(i.endDate.toISOString())}` : ""}</dd></div>
                <div><dt className="text-xs text-fg-muted">Venda / custo</dt><dd className="tabular">{formatBRL(i.priceCents)} / {offer.price.originalCurrency} {offer.price.originalAmount}</dd></div>
              </dl>
              {i.failureReason ? <p className="mt-2 text-xs text-danger-700">{i.failureReason}</p> : null}
              <p className="mt-2 text-xs text-fg-muted">{i.cancellationPolicy}</p>
              {manage && i.status === "ON_REQUEST" ? (
                <ActionForm action={resolveItemAction} submitLabel="Registrar decisão" className="mt-3 rounded-card bg-warning-50 p-3">
                  <input type="hidden" name="itemId" value={i.id} />
                  <p className="text-xs font-semibold text-warning-700">Verifique no fornecedor antes de decidir (evita reserva duplicada).</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirmed" className="size-4" /> Fornecedor confirmou</label>
                    <label className={labelClass}>Localizador<input name="supplierReference" className={inputClass} /></label>
                    <label className={labelClass}>Observação<input name="note" required className={inputClass} /></label>
                  </div>
                </ActionForm>
              ) : null}
              {manage && i.status === "CONFIRMED" ? (
                <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold text-danger-700">Cancelar no fornecedor</summary>
                  <ActionForm action={adminCancelItemAction} submitLabel="Cancelar item" variant="danger" confirm="Cancelar este item no fornecedor?" className="mt-2">
                    <input type="hidden" name="itemId" value={i.id} />
                    <label className={labelClass}>Motivo<input name="reason" required className={inputClass} /></label>
                  </ActionForm>
                </details>
              ) : null}
            </Panel>
          );
        })}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Pagamentos">
          {o.payments.map((p) => (
            <div key={p.id} className="mb-3 border-b border-line pb-3 text-sm last:border-0">
              <p className="font-semibold">{PAYMENT_METHOD_LABELS[p.method]} · {PAYMENT_STATUS_LABELS[p.status]} · {formatBRL(p.amountCents)}{p.installments > 1 ? ` (${p.installments}x)` : ""}{p.isSandbox ? " · teste" : ""}</p>
              <p className="text-xs text-fg-muted">{p.provider} · {p.providerPaymentId ?? "—"} · reembolsado {formatBRL(p.refundedCents)}</p>
              <ul className="mt-1 text-xs text-fg-subtle">{p.events.map((e) => <li key={e.id}>{formatDateTime(e.createdAt)} · {e.type} {e.status ?? ""} {e.message ?? ""}</li>)}</ul>
            </div>
          ))}
          {o.refunds.map((r) => <p key={r.id} className="text-xs">Reembolso {formatBRL(r.amountCents)} · {r.status} · {r.reason}</p>)}
          {refunds && o.payments.some((p) => p.status === "PAID" || p.status === "PARTIALLY_REFUNDED") ? (
            <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold">Reembolso manual</summary>
              <ActionForm action={manualRefundAction} submitLabel="Reembolsar" confirm="Confirmar reembolso no gateway?" className="mt-2">
                <input type="hidden" name="orderId" value={o.id} />
                <div className="grid gap-2 sm:grid-cols-2"><label className={labelClass}>Valor (R$)<input name="amount" required className={inputClass} placeholder="0,00" /></label><label className={labelClass}>Motivo<input name="reason" required className={inputClass} /></label></div>
              </ActionForm>
            </details>
          ) : null}
        </Panel>
        <Panel title="Viajantes e valores">
          <ul className="text-sm">{o.travelers.map((t) => <li key={t.id}>{t.firstName} {t.lastName} · {t.type} · {t.documentType} •••• {t.documentLast4} · nasc. {brDate(t.birthDate.toISOString())}</li>)}</ul>
          <p className="mt-3 text-sm">Subtotal {formatBRL(o.subtotalCents)} · pacote −{formatBRL(o.bundleDiscountCents)} · cupom {o.couponCode ?? "—"} −{formatBRL(o.discountCents)} · taxa {formatBRL(o.feesCents)} · <strong>total {formatBRL(o.totalCents)}</strong>{o.payLaterCents ? ` · no destino ${formatBRL(o.payLaterCents)}` : ""}</p>
        </Panel>
      </div>
      <Panel title="Linha do tempo">
        <ActionForm action={addOrderNoteAction} resetOnSuccess submitLabel="Adicionar anotação" className="mb-4">
          <input type="hidden" name="orderId" value={o.id} />
          <input name="note" required placeholder="Anotação interna ou mensagem ao cliente" className={inputClass} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="notifyCustomer" className="size-4" /> Notificar o cliente</label>
        </ActionForm>
        <ol className="space-y-1 text-sm">{o.events.map((e) => <li key={e.id}><span className="text-xs text-fg-subtle">{formatDateTime(e.createdAt)}</span> · {e.message}</li>)}</ol>
      </Panel>
    </>
  );
}
