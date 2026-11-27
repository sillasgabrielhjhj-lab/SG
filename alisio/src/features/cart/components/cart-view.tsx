"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AlertTriangle, Info, RefreshCw, ShoppingBag, Tag, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { applyCouponAction, removeCartItemAction, removeCouponAction, revalidateCartAction } from "@/features/cart/actions";
import type { CartView } from "@/features/cart/service";
import { VERTICAL_LABELS } from "@/features/travel/types";
import { formatBRL } from "@/lib/money";
import { brDate } from "@/lib/travel-format";

export function TotalsBox({ cart, installmentsHint }: { cart: CartView; installmentsHint?: string | null }) {
  const t = cart.totals;
  return (
    <dl className="space-y-2 text-sm">
      <div className="flex justify-between"><dt className="text-fg-muted">Serviços pagos agora</dt><dd className="tabular">{formatBRL(t.subtotalCents)}</dd></div>
      {t.bundleDiscountCents ? <div className="flex justify-between text-success-700"><dt>{t.bundleName}</dt><dd className="tabular">−{formatBRL(t.bundleDiscountCents)}</dd></div> : null}
      {t.couponDiscountCents ? <div className="flex justify-between text-success-700"><dt>Cupom {cart.couponCode}</dt><dd className="tabular">−{formatBRL(t.couponDiscountCents)}</dd></div> : null}
      {t.feesCents ? <div className="flex justify-between"><dt className="text-fg-muted">Taxa de serviço</dt><dd className="tabular">{formatBRL(t.feesCents)}</dd></div> : null}
      <div className="flex justify-between border-t border-line pt-3 text-base font-bold"><dt>Total a pagar agora</dt><dd className="tabular">{formatBRL(t.totalCents)}</dd></div>
      {installmentsHint ? <p className="text-right text-xs text-fg-muted">{installmentsHint}</p> : null}
      {t.payLaterCents ? <div className="flex justify-between rounded-card bg-warning-50 p-2 text-warning-700"><dt>Pagar no destino</dt><dd className="tabular">{formatBRL(t.payLaterCents)}</dd></div> : null}
    </dl>
  );
}

export function CartPageView({ cart, installmentsHint }: { cart: CartView; installmentsHint: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [code, setCode] = useState("");
  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error ?? "Erro");
      else if (r.message) toast.success(r.message);
      router.refresh();
    });

  if (!cart.items.length) {
    return <EmptyState icon={<ShoppingBag className="size-8" />} title="Seu carrinho de viagem está vazio" description="Busque voos, hospedagens, carros, passeios e mais — tudo pode ser pago de uma vez." action={<Link href="/" className="rounded-field bg-brand-700 px-5 py-3 text-sm font-semibold text-white">Começar a planejar</Link>} />;
  }
  const expired = cart.items.some((i) => i.expired);
  const suppliers = new Set(cart.items.map((i) => i.offer.providerName));
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-3">
        {expired ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-warning-600/30 bg-warning-50 p-4 text-sm text-warning-700">
            <span className="flex items-center gap-2"><AlertTriangle className="size-4" aria-hidden /> Algumas cotações expiraram. Atualize os preços com os fornecedores antes de pagar.</span>
            <Button size="sm" variant="outline" loading={pending} leftIcon={<RefreshCw className="size-4" />} onClick={() => run(async () => { const r = await revalidateCartAction(); if (!r.ok) return r; const changed = r.data.filter((c) => c.status !== "unchanged"); return { ok: true, message: changed.length ? `${changed.length} item(ns) com alteração: confira os novos valores.` : "Preços confirmados." }; })}>Atualizar preços</Button>
          </div>
        ) : null}
        {cart.items.map((i) => (
          <article key={i.id} className="flex gap-4 rounded-panel border border-line bg-surface p-4 shadow-card">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2"><Badge tone="brand" size="xs">{VERTICAL_LABELS[i.vertical]}</Badge>{i.isDemo ? <Badge tone="sun" size="xs">DEMO</Badge> : null}{i.expired ? <Badge tone="warning" size="xs">Cotação expirada</Badge> : null}{i.paymentModel === "PAY_AT_DESTINATION" ? <Badge tone="warning" size="xs">Pagamento no destino</Badge> : null}</div>
              <h2 className="font-semibold">{i.title}</h2>
              {i.subtitle ? <p className="text-sm text-fg-muted">{i.subtitle}</p> : null}
              <p className="text-xs text-fg-muted">{i.startDate ? brDate(i.startDate) : ""}{i.endDate && i.endDate !== i.startDate ? ` – ${brDate(i.endDate)}` : ""} · {i.travelers} viajante(s) · fornecedor: {i.offer.providerName}</p>
              <p className="text-xs text-fg-muted">{i.offer.cancellationPolicy}</p>
            </div>
            <div className="flex flex-col items-end justify-between">
              <p className="text-lg font-bold tabular">{formatBRL(i.priceCents)}</p>
              <button type="button" disabled={pending} onClick={() => run(() => removeCartItemAction({ itemId: i.id }))} className="flex items-center gap-1 text-xs font-semibold text-danger-700 hover:underline"><Trash2 className="size-3.5" aria-hidden /> Remover</button>
            </div>
          </article>
        ))}
        <p className="flex gap-2 rounded-panel bg-info-50 p-4 text-xs text-info-700">
          <Info className="size-4 shrink-0" aria-hidden />
          {suppliers.size > 1
            ? `Você faz um único pagamento, mas cada serviço é reservado separadamente com o respectivo fornecedor (${[...suppliers].join(", ")}). Se algum fornecedor não confirmar, o valor daquele serviço é reembolsado automaticamente — os demais seguem confirmados.`
            : "A reserva é feita com o fornecedor logo após a confirmação do pagamento; se ele não confirmar, o valor é reembolsado integralmente."}
          {cart.totals.payLaterCents ? " Itens com pagamento no destino são cobrados diretamente pelo fornecedor." : ""}
        </p>
      </div>
      <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
        <div className="space-y-4 rounded-panel border border-line bg-surface p-5 shadow-card">
          <h2 className="font-semibold">Resumo da compra</h2>
          <TotalsBox cart={cart} installmentsHint={installmentsHint} />
          {cart.totals.couponError ? <p className="text-xs font-medium text-danger-700">Cupom: {cart.totals.couponError}</p> : null}
          {cart.couponCode ? (
            <button type="button" className="text-xs font-semibold text-brand-700 underline" onClick={() => run(removeCouponAction)}>Remover cupom {cart.couponCode}</button>
          ) : (
            <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), run(() => applyCouponAction({ code })))}>
              <label htmlFor="coupon" className="sr-only">Cupom de desconto</label>
              <div className="relative flex-1"><Tag className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden /><input id="coupon" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Cupom" className="h-10 w-full rounded-field border border-line-strong pr-2 pl-9 text-sm uppercase" /></div>
              <Button type="submit" size="sm" variant="outline" disabled={!code || pending}>Aplicar</Button>
            </form>
          )}
          <Link href="/checkout" className="flex h-12 items-center justify-center rounded-field bg-coral-600 font-semibold text-white hover:bg-coral-700 focus-ring">Continuar para o pagamento</Link>
          <p className="text-center text-xs text-fg-muted">Preços e disponibilidade são confirmados novamente antes do pagamento.</p>
        </div>
      </aside>
    </div>
  );
}
