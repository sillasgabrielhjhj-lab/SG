import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { Logo } from "@/components/brand/logo";
import { PrintButton } from "@/features/account/components/print-button";
import { getSiteSettings } from "@/features/settings/queries";
import { VERTICAL_LABELS, type Offer } from "@/features/travel/types";
import { formatBRL } from "@/lib/money";
import { formatDateTime } from "@/lib/format";
import { brDate, hhmm } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Voucher", robots: { index: false } };

/** Voucher do serviço (ou comprovante de compra quando itemId = "comprovante"). Imprimível. */
export default async function VoucherPage({ params }: { params: Promise<{ number: string; itemId: string }> }) {
  const { number, itemId } = await params;
  const user = await requireUser();
  const order = await db.order.findFirst({ where: { number, userId: user.id }, include: { items: true, travelers: true, payments: { where: { status: { in: ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"] } } } } });
  if (!order) notFound();
  const settings = await getSiteSettings();
  const receipt = itemId === "comprovante";
  const items = receipt ? order.items : order.items.filter((i) => i.id === itemId && i.status === "CONFIRMED");
  if (!items.length || (receipt && !order.paidAt)) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-5 bg-white p-6 print:p-0">
      <div className="flex items-center justify-between border-b border-line pb-4"><Logo /><div className="text-right text-xs text-fg-muted"><p className="font-semibold text-fg">{receipt ? "Comprovante de compra" : "Voucher de serviço"}</p><p>Reserva {order.number}</p>{order.isDemo ? <p className="font-bold text-sun-700">DEMONSTRAÇÃO — SEM VALIDADE</p> : null}</div></div>
      {items.map((i) => {
        const o = i.snapshot as unknown as Offer;
        return (
          <section key={i.id} className="space-y-2 rounded-panel border border-line p-4 text-sm">
            <p className="text-xs font-semibold text-fg-muted uppercase">{VERTICAL_LABELS[i.vertical]}</p>
            <h1 className="text-lg font-semibold">{i.title}</h1>
            {i.subtitle ? <p>{i.subtitle}</p> : null}
            <p><strong>Localizador:</strong> <span className="font-mono">{i.supplierReference ?? "—"}</span> · <strong>Voucher:</strong> <span className="font-mono">{i.voucherCode ?? i.supplierReference ?? "—"}</span></p>
            <p><strong>Datas:</strong> {i.startDate ? brDate(i.startDate.toISOString()) : "—"}{i.endDate ? ` – ${brDate(i.endDate.toISOString())}` : ""}</p>
            {o.vertical === "FLIGHT" ? o.details.slices.flatMap((s) => s.segments).map((g, k) => <p key={k}>{g.flightNumber} · {g.origin} {brDate(g.departAt)} {hhmm(g.departAt)} → {g.destination} {hhmm(g.arriveAt)}</p>) : null}
            {o.vertical === "HOTEL" ? <p>{o.details.address} · {o.details.room.name} · check-in {o.details.checkInTime ?? "14:00"}, check-out {o.details.checkOutTime ?? "12:00"}</p> : null}
            {o.vertical === "ACTIVITY" ? <p>Ponto de encontro: {o.details.location} · início {brDate(o.details.startsAt)} {hhmm(o.details.startsAt)}</p> : null}
            {o.vertical === "CAR" ? <p>Retirada: {o.details.pickup.location} · {brDate(o.details.pickup.at)} {o.details.pickup.at.slice(11, 16)} — {o.details.company}</p> : null}
            <p className="text-xs text-fg-muted">Fornecedor: {o.providerName} · Cancelamento: {i.cancellationPolicy}</p>
            {receipt ? <p className="text-right font-semibold tabular">{formatBRL(i.priceCents)}</p> : null}
          </section>
        );
      })}
      <section className="text-sm"><p><strong>Viajantes:</strong> {order.travelers.map((t) => `${t.firstName} ${t.lastName}`).join(", ")}</p></section>
      {receipt ? <section className="text-sm"><p><strong>Total pago:</strong> {formatBRL(order.totalCents)}{order.paidAt ? ` em ${formatDateTime(order.paidAt)}` : ""}</p><p className="text-xs text-fg-muted">Este comprovante não substitui documento fiscal.</p></section> : null}
      <footer className="border-t border-line pt-3 text-xs text-fg-muted">{settings.legalName ?? settings.brandName}{settings.cnpj ? ` · CNPJ ${settings.cnpj}` : ""} · {settings.contactEmail}{settings.contactPhone ? ` · ${settings.contactPhone}` : ""}</footer>
      <PrintButton />
    </div>
  );
}
