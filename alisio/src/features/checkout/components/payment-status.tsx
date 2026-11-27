"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { CheckCircle2, Clock, CreditCard, FlaskConical, Loader2, QrCode, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { useToast } from "@/components/ui/toast";
import { formatBRL, type InstallmentOption } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ClientPaymentAction } from "@/server/providers/payments/types";
import { retryPaymentAction } from "@/features/checkout/actions";
import { CardTokenizer, type CardTokenResult } from "@/features/checkout/components/card-tokenizer";
import { getStripe } from "@/features/checkout/components/stripe-client";
import { ITEM_STATUS_LABELS } from "@/features/travel/labels";

type Props = {
  order: { number: string; status: string; totalCents: number; expiresAt: string; items: { title: string; status: string; priceCents: number }[] };
  payment: { status: string; method: string; amountCents: number; installments: number; pixQrCode: string | null; pixQrCodeImage: string | null; pixExpiresAt: string | null; failureReason: string | null; isSandbox: boolean; cardLast4: string | null } | null;
  gateway: { name: string; publicKey: string | null; pix: boolean; card: boolean };
  installments: InstallmentOption[];
  clientAction: ClientPaymentAction | null;
};

function useCountdown(iso: string | null) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!iso) return;
    const tick = () => setLeft(Math.max(0, Date.parse(iso) - Date.now()));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [iso]);
  if (left === null) return null;
  const m = Math.floor(left / 60000);
  const s = Math.floor((left % 60000) / 1000);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function PaymentStatusView({ order, payment, gateway, installments, clientAction }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [method, setMethod] = useState<"PIX" | "CREDIT_CARD">(gateway.pix ? "PIX" : "CREDIT_CARD");
  const [card, setCard] = useState<CardTokenResult | null>(null);
  const [inst, setInst] = useState(1);
  const actionDone = useRef(false);
  const countdown = useCountdown(payment?.status === "PENDING" ? (payment.pixExpiresAt ?? order.expiresAt) : null);
  const awaiting = order.status === "PENDING_PAYMENT" && (payment?.status === "PENDING" || payment?.status === "AUTHORIZED");
  const processing = order.status === "PROCESSING";

  const refresh = useCallback(() => router.refresh(), [router]);

  // Acompanhamento: consulta leve do status enquanto aguarda pagamento/emissão.
  useEffect(() => {
    if (!awaiting && !processing) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/orders/${order.number}/status`, { cache: "no-store" }).catch(() => null);
      if (!r?.ok) return;
      const d = (await r.json()) as { status: string; payment: { status: string } | null };
      if (d.status !== order.status || d.payment?.status !== payment?.status) refresh();
    }, 4000);
    return () => clearInterval(t);
  }, [awaiting, processing, order.number, order.status, payment?.status, refresh]);

  // Autenticação 3D Secure (Stripe) quando o banco exigir.
  useEffect(() => {
    if (!clientAction || clientAction.type !== "stripe_sdk" || actionDone.current || !gateway.publicKey) return;
    actionDone.current = true;
    void getStripe(gateway.publicKey).then(async (stripe) => {
      if (!stripe) return;
      const res = await stripe.handleNextAction({ clientSecret: clientAction.clientSecret });
      if (res.error) toast.error(res.error.message ?? "A autenticação no banco não foi concluída.");
      refresh();
    });
  }, [clientAction, gateway.publicKey, refresh, toast]);

  const simulate = (outcome: "approve" | "decline" | "expire") =>
    start(async () => {
      const r = await fetch("/api/dev/payments/simulate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderNumber: order.number, outcome }) });
      if (!r.ok) toast.error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Falha na simulação.");
      setTimeout(refresh, 600);
    });

  const retry = () =>
    start(async () => {
      const r = await retryPaymentAction({ orderNumber: order.number, method, installments: method === "CREDIT_CARD" ? inst : 1, cardToken: card?.token, cardBrand: card?.label.split(" ")[0], cardLast4: card?.label.match(/(\d{4})\s*$/)?.[1], paymentMethodId: card?.paymentMethodId, issuerId: card?.issuerId });
      if (!r.ok) toast.error(r.error);
      refresh();
    });

  if (["PROCESSING", "CONFIRMED", "PARTIALLY_CONFIRMED"].includes(order.status)) {
    const done = order.status !== "PROCESSING";
    return (
      <div className="mx-auto max-w-2xl space-y-5 text-center">
        {done ? <CheckCircle2 className="mx-auto size-14 animate-check text-success-600" aria-hidden /> : <Loader2 className="mx-auto size-14 animate-spin text-brand-600" aria-hidden />}
        <h1 className="font-display text-3xl font-semibold text-brand-950">{done ? (order.status === "CONFIRMED" ? "Reserva confirmada!" : "Reserva confirmada parcialmente") : "Pagamento aprovado — emitindo suas reservas"}</h1>
        <p className="text-fg-muted">Reserva <strong>{order.number}</strong>. {done ? "Enviamos os detalhes por e-mail." : "Estamos confirmando cada serviço com os fornecedores. Isso costuma levar poucos instantes."}</p>
        <ul className="divide-y divide-line rounded-panel border border-line bg-surface text-left text-sm">
          {order.items.map((i, idx) => <li key={idx} className="flex justify-between gap-3 p-3"><span>{i.title}</span><span className={cn("font-semibold", i.status === "CONFIRMED" ? "text-success-700" : i.status === "FAILED" ? "text-danger-700" : "text-fg-muted")}>{ITEM_STATUS_LABELS[i.status]?.label ?? i.status}</span></li>)}
        </ul>
        <Link href={`/minhas-viagens/${order.number}`} className="inline-flex h-12 items-center rounded-field bg-brand-700 px-6 font-semibold text-white">Ver minha viagem</Link>
      </div>
    );
  }

  if (order.status !== "PENDING_PAYMENT") {
    return (
      <div className="mx-auto max-w-xl space-y-4 text-center">
        <XCircle className="mx-auto size-12 text-fg-subtle" aria-hidden />
        <h1 className="font-display text-2xl font-semibold">Esta reserva não aguarda mais pagamento</h1>
        <p className="text-fg-muted">Status: {order.status === "EXPIRED" ? "prazo de pagamento encerrado" : order.status.toLowerCase()}. Nenhuma cobrança foi concluída para reservas expiradas.</p>
        <Link href="/" className="font-semibold text-brand-700 underline">Fazer nova busca</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-6 lg:grid-cols-[1fr_18rem]">
      <div className="space-y-4">
        <h1 className="font-display text-3xl font-semibold text-brand-950">Pagamento da reserva {order.number}</h1>
        {awaiting && payment?.method === "PIX" && payment.pixQrCode ? (
          <section className="space-y-4 rounded-panel border border-line bg-surface p-5 shadow-card">
            <p className="flex items-center gap-2 font-semibold"><QrCode className="size-5 text-brand-700" aria-hidden /> Pague {formatBRL(payment.amountCents)} com PIX</p>
            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              {payment.pixQrCodeImage ? <img src={payment.pixQrCodeImage} alt="QR Code PIX" className="size-52 rounded-card border border-line" /> : null}
              <ol className="list-decimal space-y-1 pl-5 text-sm text-fg-muted">
                <li>Abra o app do seu banco e escolha pagar com PIX.</li>
                <li>Escaneie o QR Code ou use o código “copia e cola”.</li>
                <li>Confirme o pagamento; esta página atualiza sozinha.</li>
              </ol>
            </div>
            <div className="flex gap-2"><input readOnly value={payment.pixQrCode} aria-label="Código PIX copia e cola" className="h-11 min-w-0 flex-1 rounded-field border border-line-strong bg-surface-muted px-3 text-xs" /><CopyButton value={payment.pixQrCode} /></div>
            {countdown ? <p className="flex items-center gap-2 text-sm text-fg-muted"><Clock className="size-4" aria-hidden /> Expira em <strong className="tabular">{countdown}</strong></p> : null}
          </section>
        ) : null}
        {awaiting && payment?.method === "CREDIT_CARD" ? <p className="flex items-center gap-2 rounded-panel border border-line bg-surface p-5 text-sm"><Loader2 className="size-4 animate-spin" aria-hidden /> Aguardando a confirmação do cartão{payment.cardLast4 ? ` final ${payment.cardLast4}` : ""} pelo emissor…</p> : null}
        {clientAction?.type === "pix_test_page" ? <a href={clientAction.url} target="_blank" rel="noopener noreferrer" className="block rounded-panel border border-dashed border-warning-600/40 bg-warning-50 p-4 text-sm font-semibold text-warning-700">Modo de teste do gateway: abrir página de simulação do PIX</a> : null}
        {awaiting && gateway.name === "dev" ? (
          <section className="rounded-panel border border-dashed border-warning-600/40 bg-warning-50 p-4">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-warning-700"><FlaskConical className="size-4" aria-hidden /> Gateway de desenvolvimento — simule a resposta do banco (webhook assinado):</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" loading={pending} onClick={() => simulate("approve")}>Aprovar pagamento</Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => simulate("decline")}>Recusar</Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => simulate("expire")}>Expirar</Button>
            </div>
          </section>
        ) : null}
        {!awaiting ? (
          <section className="space-y-4 rounded-panel border border-line bg-surface p-5 shadow-card">
            {payment?.status === "FAILED" ? <p className="rounded-card bg-danger-50 p-3 text-sm text-danger-700">Pagamento não aprovado{payment.failureReason ? `: ${payment.failureReason}` : "."} Tente novamente.</p> : <p className="text-sm text-fg-muted">Escolha como pagar.</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              {gateway.pix ? <button type="button" onClick={() => setMethod("PIX")} aria-pressed={method === "PIX"} className={cn("flex items-center gap-2 rounded-card border p-3 text-sm font-semibold", method === "PIX" ? "border-brand-600 bg-brand-50" : "border-line")}><QrCode className="size-5" aria-hidden /> PIX</button> : null}
              {gateway.card ? <button type="button" onClick={() => setMethod("CREDIT_CARD")} aria-pressed={method === "CREDIT_CARD"} className={cn("flex items-center gap-2 rounded-card border p-3 text-sm font-semibold", method === "CREDIT_CARD" ? "border-brand-600 bg-brand-50" : "border-line")}><CreditCard className="size-5" aria-hidden /> Cartão de crédito</button> : null}
            </div>
            {method === "CREDIT_CARD" ? (
              <div className="space-y-3">
                <select aria-label="Parcelas" value={inst} onChange={(e) => setInst(Number(e.target.value))} className="h-11 w-full rounded-field border border-line-strong px-3 text-sm">
                  {installments.map((o) => <option key={o.count} value={o.count}>{o.count}x de {formatBRL(o.installmentCents)}{o.interestFree ? " sem juros" : ` (total ${formatBRL(o.totalCents)})`}</option>)}
                </select>
                <CardTokenizer gateway={gateway.name} publicKey={gateway.publicKey} amountCents={installments.find((o) => o.count === inst)?.totalCents ?? order.totalCents} onToken={setCard} />
              </div>
            ) : null}
            <Button variant="accent" loading={pending} disabled={method === "CREDIT_CARD" && !card} onClick={retry}>Pagar {formatBRL(order.totalCents)}</Button>
          </section>
        ) : null}
      </div>
      <aside className="space-y-2 rounded-panel border border-line bg-surface p-5 text-sm lg:self-start">
        <p className="font-semibold">Resumo</p>
        {order.items.map((i, idx) => <p key={idx} className="flex justify-between gap-2"><span className="truncate text-fg-muted">{i.title}</span><span className="tabular">{formatBRL(i.priceCents)}</span></p>)}
        <p className="flex justify-between border-t border-line pt-2 font-bold"><span>Total</span><span className="tabular">{formatBRL(order.totalCents)}</span></p>
        <p className="text-xs text-fg-muted">Prazo para pagamento: até {new Date(order.expiresAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.</p>
      </aside>
    </div>
  );
}
