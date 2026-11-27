"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { CheckCircle2, CreditCard, QrCode, RefreshCw, ShieldCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { formatBRL, type InstallmentOption } from "@/lib/money";
import { brDate } from "@/lib/travel-format";
import type { CartView } from "@/features/cart/service";
import type { PaxRequirement } from "@/features/orders/travelers";
import { VERTICAL_LABELS } from "@/features/travel/types";
import { applyCouponAction, removeCouponAction, revalidateCartAction } from "@/features/cart/actions";
import { placeOrderAction } from "@/features/checkout/actions";
import { TotalsBox } from "@/features/cart/components/cart-view";
import { CardTokenizer, type CardTokenResult } from "@/features/checkout/components/card-tokenizer";

type Traveler = { type: "ADULT" | "CHILD" | "INFANT"; firstName: string; lastName: string; birthDate: string; gender: "MALE" | "FEMALE" | "OTHER"; nationality: string; documentType: "CPF" | "RG" | "PASSPORT" | "OTHER"; documentNumber: string; documentExpiry: string; saveToProfile: boolean };
type Saved = Omit<Traveler, "type" | "saveToProfile"> & { id: string };
type Props = {
  cart: CartView;
  requirement: PaxRequirement;
  user: { name: string; email: string; phone: string };
  savedTravelers: Saved[];
  payment: { gateway: string | null; configError: string | null; publicKey: string | null; pix: boolean; card: boolean; installments: InstallmentOption[] };
};

const STEPS = ["Identificação", "Passageiros", "Contato", "Conferência", "Cupom", "Pagamento", "Revisão"];
const TYPE_LABEL = { ADULT: "Adulto", CHILD: "Criança (2–11)", INFANT: "Bebê (0–1)" };
const field = "h-11 w-full rounded-field border border-line-strong bg-surface px-3 text-sm focus:border-brand-600 focus:shadow-focus focus:outline-none aria-[invalid=true]:border-danger-600";

function blank(type: Traveler["type"]): Traveler {
  return { type, firstName: "", lastName: "", birthDate: "", gender: "FEMALE", nationality: "BR", documentType: type === "ADULT" ? "CPF" : "CPF", documentNumber: "", documentExpiry: "", saveToProfile: false };
}

function Step({ index, current, title, done, onEdit, children }: { index: number; current: number; title: string; done: boolean; onEdit: () => void; children: ReactNode }) {
  const open = index === current;
  return (
    <section className={cn("rounded-panel border bg-surface", open ? "border-brand-300 shadow-card" : "border-line")} aria-current={open ? "step" : undefined}>
      <header className="flex items-center justify-between gap-3 p-4">
        <h2 className="flex items-center gap-3 font-semibold">
          <span className={cn("flex size-7 items-center justify-center rounded-full text-xs font-bold", done ? "bg-success-600 text-white" : open ? "bg-brand-700 text-white" : "bg-surface-muted text-fg-muted")}>{done ? <CheckCircle2 className="size-4" /> : index + 1}</span>
          {title}
        </h2>
        {done && !open ? <button type="button" onClick={onEdit} className="text-sm font-semibold text-brand-700 hover:underline">Editar</button> : null}
      </header>
      {open ? <div className="border-t border-line p-4">{children}</div> : null}
    </section>
  );
}

export function CheckoutFlow({ cart, requirement, user, savedTravelers, payment }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [step, setStep] = useState(1);
  const [maxStep, setMaxStep] = useState(1);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const initialTravelers = useMemo(() => [...Array(requirement.adults).fill("ADULT"), ...Array(requirement.children).fill("CHILD"), ...Array(requirement.infants).fill("INFANT")].map((t) => blank(t)), [requirement]);
  const [travelers, setTravelers] = useState<Traveler[]>(initialTravelers);
  const [contact, setContact] = useState(user);
  const [reviewed, setReviewed] = useState<{ ok: boolean; changes: { title: string; status: string; oldPriceCents: number; newPriceCents?: number; message?: string }[] } | null>(null);
  const [acceptChanges, setAcceptChanges] = useState(false);
  const [coupon, setCoupon] = useState("");
  const [method, setMethod] = useState<"PIX" | "CREDIT_CARD">(payment.pix ? "PIX" : "CREDIT_CARD");
  const [installments, setInstallments] = useState(1);
  const [card, setCard] = useState<CardTokenResult | null>(null);
  const [accept, setAccept] = useState(false);

  const go = (n: number) => {
    setStep(n);
    setMaxStep((m) => Math.max(m, n));
    requestAnimationFrame(() => document.querySelector('[aria-current="step"]')?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const setT = (i: number, patch: Partial<Traveler>) => setTravelers((ts) => ts.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const err = (k: string) => errors[k]?.[0];

  const validateTravelers = () => {
    const e: Record<string, string[]> = {};
    travelers.forEach((t, i) => {
      if (t.firstName.trim().length < 2) e[`travelers.${i}.firstName`] = ["Informe o nome"];
      if (t.lastName.trim().length < 2) e[`travelers.${i}.lastName`] = ["Informe o sobrenome"];
      if (!t.birthDate) e[`travelers.${i}.birthDate`] = ["Informe a data de nascimento"];
      if (t.documentNumber.trim().length < 4) e[`travelers.${i}.documentNumber`] = ["Informe o documento"];
      if (t.documentType === "PASSPORT" && !t.documentExpiry) e[`travelers.${i}.documentExpiry`] = ["Informe a validade"];
    });
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const revalidate = () =>
    start(async () => {
      const r = await revalidateCartAction();
      if (!r.ok) return toast.error(r.error);
      const bad = r.data.filter((c) => c.status === "unavailable" || c.status === "error");
      setReviewed({ ok: bad.length === 0, changes: r.data });
      setAcceptChanges(false);
      router.refresh();
    });

  const priceChanged = reviewed?.changes.some((c) => c.status === "price_changed") ?? false;
  const canPay = method === "PIX" || Boolean(card);
  const installmentOption = payment.installments.find((o) => o.count === installments);

  const submit = () =>
    start(async () => {
      const r = await placeOrderAction({
        idempotencyKey,
        travelers: travelers.map((t) => ({ ...t, documentExpiry: t.documentExpiry || undefined })),
        contact,
        paymentMethod: method,
        installments: method === "CREDIT_CARD" ? installments : 1,
        cardToken: card?.token,
        cardBrand: card?.label.split(" ")[0],
        cardLast4: card?.label.match(/(\d{4})\s*$/)?.[1],
        paymentMethodId: card?.paymentMethodId,
        issuerId: card?.issuerId,
        acceptedTotalCents: cart.totals.totalCents,
        acceptTerms: accept as true,
      });
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error);
        if (r.fieldErrors && Object.keys(r.fieldErrors).some((k) => k.startsWith("travelers"))) go(1);
        router.refresh();
        return;
      }
      router.push(`/checkout/pagamento/${r.data.orderNumber}`);
    });

  if (payment.configError || !payment.gateway) {
    return <p className="rounded-panel bg-danger-50 p-5 text-sm text-danger-700">Pagamentos temporariamente indisponíveis. Tente novamente em instantes ou fale com o atendimento.</p>;
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-3">
        <ol className="mb-2 hidden gap-2 text-xs font-semibold text-fg-muted sm:flex" aria-label="Etapas">
          {STEPS.map((s, i) => <li key={s} className={cn("flex-1 rounded-full py-1 text-center", i <= step ? "bg-brand-100 text-brand-800" : "bg-surface-muted")}>{s}</li>)}
        </ol>
        <section className="flex flex-wrap items-center gap-3 rounded-panel border border-line bg-surface p-4">
          <span className="flex size-7 items-center justify-center rounded-full bg-success-600 text-white"><CheckCircle2 className="size-4" aria-hidden /></span>
          <h2 className="font-semibold">Identificação</h2>
          <p className="flex items-center gap-2 text-sm text-fg-muted"><UserRound className="size-4" aria-hidden /> {user.email} · <Link href="/entrar?redirect=/checkout" className="text-brand-700 underline">trocar de conta</Link></p>
        </section>

        <Step index={1} current={step} title="Dados dos passageiros" done={maxStep > 1} onEdit={() => setStep(1)}>
          <p className="mb-4 text-sm text-fg-muted">Preencha exatamente como no documento que será apresentado no embarque/check-in.</p>
          <div className="space-y-5">
            {travelers.map((t, i) => (
              <fieldset key={i} className="space-y-3 rounded-card border border-line p-4">
                <legend className="px-1 text-sm font-semibold">Viajante {i + 1} · {TYPE_LABEL[t.type]}</legend>
                {savedTravelers.length ? (
                  <select aria-label="Usar viajante salvo" className={field} defaultValue="" onChange={(e) => { const s = savedTravelers.find((x) => x.id === e.target.value); if (s) setT(i, { ...s }); }}>
                    <option value="">Preencher com viajante salvo…</option>
                    {savedTravelers.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
                  </select>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-semibold">Nome<input className={field} autoComplete={i === 0 ? "given-name" : "off"} value={t.firstName} aria-invalid={Boolean(err(`travelers.${i}.firstName`))} onChange={(e) => setT(i, { firstName: e.target.value })} />{err(`travelers.${i}.firstName`) ? <span className="text-danger-700">{err(`travelers.${i}.firstName`)}</span> : null}</label>
                  <label className="text-xs font-semibold">Sobrenome<input className={field} autoComplete={i === 0 ? "family-name" : "off"} value={t.lastName} aria-invalid={Boolean(err(`travelers.${i}.lastName`))} onChange={(e) => setT(i, { lastName: e.target.value })} />{err(`travelers.${i}.lastName`) ? <span className="text-danger-700">{err(`travelers.${i}.lastName`)}</span> : null}</label>
                  <label className="text-xs font-semibold">Data de nascimento<input type="date" className={field} value={t.birthDate} aria-invalid={Boolean(err(`travelers.${i}.birthDate`))} onChange={(e) => setT(i, { birthDate: e.target.value })} />{err(`travelers.${i}.birthDate`) ? <span className="text-danger-700">{err(`travelers.${i}.birthDate`)}</span> : null}</label>
                  <label className="text-xs font-semibold">Sexo (como no documento)<select className={field} value={t.gender} onChange={(e) => setT(i, { gender: e.target.value as Traveler["gender"] })}><option value="FEMALE">Feminino</option><option value="MALE">Masculino</option><option value="OTHER">Outro</option></select></label>
                  <label className="text-xs font-semibold">Documento<select className={field} value={t.documentType} onChange={(e) => setT(i, { documentType: e.target.value as Traveler["documentType"] })}><option value="CPF">CPF</option><option value="RG">RG</option><option value="PASSPORT">Passaporte</option><option value="OTHER">Outro</option></select></label>
                  <label className="text-xs font-semibold">Número do documento<input className={field} value={t.documentNumber} aria-invalid={Boolean(err(`travelers.${i}.documentNumber`))} onChange={(e) => setT(i, { documentNumber: e.target.value })} />{err(`travelers.${i}.documentNumber`) ? <span className="text-danger-700">{err(`travelers.${i}.documentNumber`)}</span> : null}</label>
                  {t.documentType === "PASSPORT" ? <label className="text-xs font-semibold">Validade do passaporte<input type="date" className={field} value={t.documentExpiry} onChange={(e) => setT(i, { documentExpiry: e.target.value })} />{err(`travelers.${i}.documentExpiry`) ? <span className="text-danger-700">{err(`travelers.${i}.documentExpiry`)}</span> : null}</label> : null}
                  <label className="text-xs font-semibold">Nacionalidade (código)<input className={field} maxLength={2} value={t.nationality} onChange={(e) => setT(i, { nationality: e.target.value.toUpperCase() })} /></label>
                </div>
                <label className="flex items-center gap-2 text-xs text-fg-muted"><input type="checkbox" checked={t.saveToProfile} onChange={(e) => setT(i, { saveToProfile: e.target.checked })} className="size-4 accent-brand-700" /> Salvar este viajante na minha conta</label>
              </fieldset>
            ))}
          </div>
          <Button className="mt-4" onClick={() => validateTravelers() && go(2)}>Continuar</Button>
        </Step>

        <Step index={2} current={step} title="Dados de contato" done={maxStep > 2} onEdit={() => setStep(2)}>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold sm:col-span-3">Nome completo<input className={field} autoComplete="name" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} /></label>
            <label className="text-xs font-semibold sm:col-span-2">E-mail para vouchers<input type="email" className={field} autoComplete="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} />{err("contact.email") ? <span className="text-danger-700">{err("contact.email")}</span> : null}</label>
            <label className="text-xs font-semibold">Celular com DDD<input type="tel" className={field} autoComplete="tel" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />{err("contact.phone") ? <span className="text-danger-700">{err("contact.phone")}</span> : null}</label>
          </div>
          <Button className="mt-4" onClick={() => (contact.name.trim().length >= 3 && /\S+@\S+\.\S+/.test(contact.email) && contact.phone.replace(/\D/g, "").length >= 10 ? go(3) : toast.error("Confira nome, e-mail e celular."))}>Continuar</Button>
        </Step>

        <Step index={3} current={step} title="Conferência dos serviços" done={maxStep > 3} onEdit={() => setStep(3)}>
          <ul className="divide-y divide-line">
            {cart.items.map((i) => (
              <li key={i.id} className="flex justify-between gap-3 py-3 text-sm">
                <div><Badge tone="brand" size="xs">{VERTICAL_LABELS[i.vertical]}</Badge> {i.isDemo ? <Badge tone="sun" size="xs">DEMO</Badge> : null}<p className="mt-1 font-semibold">{i.title}</p><p className="text-xs text-fg-muted">{i.startDate ? brDate(i.startDate) : ""}{i.endDate && i.endDate !== i.startDate ? ` – ${brDate(i.endDate)}` : ""} · {i.offer.cancellationPolicy}</p></div>
                <span className="font-semibold tabular">{formatBRL(i.priceCents)}</span>
              </li>
            ))}
          </ul>
          {reviewed ? (
            <div className={cn("mt-3 space-y-1 rounded-card p-3 text-sm", reviewed.ok ? (priceChanged ? "bg-warning-50 text-warning-700" : "bg-success-50 text-success-700") : "bg-danger-50 text-danger-700")} role="status">
              {reviewed.changes.map((c, i) => (
                <p key={i}>{c.title}: {c.status === "unchanged" ? "preço e disponibilidade confirmados" : c.status === "price_changed" ? `preço atualizado de ${formatBRL(c.oldPriceCents)} para ${formatBRL(c.newPriceCents!)}` : c.status === "unavailable" ? `indisponível — ${c.message ?? "remova do carrinho"}` : c.message}</p>
              ))}
              {!reviewed.ok ? <Link href="/carrinho" className="font-semibold underline">Voltar ao carrinho</Link> : null}
              {priceChanged ? <label className="mt-2 flex items-center gap-2 font-semibold"><input type="checkbox" checked={acceptChanges} onChange={(e) => setAcceptChanges(e.target.checked)} className="size-4" /> Aceito os novos valores</label> : null}
            </div>
          ) : <p className="mt-3 text-sm text-fg-muted">Vamos confirmar preço e disponibilidade com cada fornecedor antes do pagamento.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" loading={pending} leftIcon={<RefreshCw className="size-4" />} onClick={revalidate}>{reviewed ? "Confirmar novamente" : "Confirmar preços com os fornecedores"}</Button>
            <Button disabled={!reviewed?.ok || (priceChanged && !acceptChanges)} onClick={() => go(4)}>Continuar</Button>
          </div>
        </Step>

        <Step index={4} current={step} title="Cupom de desconto" done={maxStep > 4} onEdit={() => setStep(4)}>
          {cart.couponCode ? (
            <p className="text-sm">Cupom <strong>{cart.couponCode}</strong> {cart.totals.couponError ? <span className="text-danger-700">— {cart.totals.couponError}</span> : <span className="text-success-700">aplicado (−{formatBRL(cart.totals.couponDiscountCents)})</span>} · <button type="button" className="font-semibold text-brand-700 underline" onClick={() => start(async () => { await removeCouponAction(); router.refresh(); })}>remover</button></p>
          ) : (
            <form className="flex max-w-sm gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await applyCouponAction({ code: coupon }); if (!r.ok) toast.error(r.error); else toast.success("Cupom aplicado."); router.refresh(); }); }}>
              <input aria-label="Código do cupom" placeholder="Código do cupom" value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} className={field} />
              <Button type="submit" variant="outline" disabled={!coupon} loading={pending}>Aplicar</Button>
            </form>
          )}
          <Button className="mt-4" onClick={() => go(5)}>{cart.couponCode ? "Continuar" : "Continuar sem cupom"}</Button>
        </Step>

        <Step index={5} current={step} title="Forma de pagamento" done={maxStep > 5} onEdit={() => setStep(5)}>
          {cart.totals.totalCents === 0 ? <p className="text-sm text-fg-muted">Nada a pagar agora: os serviços serão pagos diretamente no destino.</p> : (
            <>
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Forma de pagamento">
                {payment.pix ? <button type="button" role="radio" aria-checked={method === "PIX"} onClick={() => setMethod("PIX")} className={cn("flex items-center gap-3 rounded-card border p-4 text-left", method === "PIX" ? "border-brand-600 bg-brand-50" : "border-line")}><QrCode className="size-6 text-brand-700" aria-hidden /><span><strong className="block text-sm">PIX</strong><span className="text-xs text-fg-muted">Aprovação em instantes</span></span></button> : null}
                {payment.card ? <button type="button" role="radio" aria-checked={method === "CREDIT_CARD"} onClick={() => setMethod("CREDIT_CARD")} className={cn("flex items-center gap-3 rounded-card border p-4 text-left", method === "CREDIT_CARD" ? "border-brand-600 bg-brand-50" : "border-line")}><CreditCard className="size-6 text-brand-700" aria-hidden /><span><strong className="block text-sm">Cartão de crédito</strong><span className="text-xs text-fg-muted">Em até {payment.installments.at(-1)?.count ?? 1}x</span></span></button> : null}
              </div>
              {method === "CREDIT_CARD" ? (
                <div className="mt-4 space-y-3">
                  <label className="block text-xs font-semibold">Parcelas
                    <select className={field} value={installments} onChange={(e) => setInstallments(Number(e.target.value))}>
                      {payment.installments.map((o) => <option key={o.count} value={o.count}>{o.count}x de {formatBRL(o.installmentCents)}{o.interestFree ? " sem juros" : ` (total ${formatBRL(o.totalCents)})`}</option>)}
                    </select>
                  </label>
                  <CardTokenizer gateway={payment.gateway} publicKey={payment.publicKey} amountCents={installmentOption?.totalCents ?? cart.totals.totalCents} onToken={setCard} />
                </div>
              ) : <p className="mt-3 text-sm text-fg-muted">O QR Code PIX é gerado na próxima tela e vale por 30 minutos.</p>}
              <p className="mt-3 text-xs text-fg-muted">Cartão de débito, boleto e carteiras digitais ficam disponíveis quando habilitados no gateway contratado.</p>
            </>
          )}
          <Button className="mt-4" disabled={cart.totals.totalCents > 0 && !canPay} onClick={() => go(6)}>Revisar compra</Button>
        </Step>

        <Step index={6} current={step} title="Revisão e confirmação" done={false} onEdit={() => setStep(6)}>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-fg-muted">Passageiros</dt><dd className="font-semibold">{travelers.map((t) => `${t.firstName} ${t.lastName}`).join(", ")}</dd></div>
            <div><dt className="text-fg-muted">Contato</dt><dd className="font-semibold">{contact.email} · {contact.phone}</dd></div>
            <div><dt className="text-fg-muted">Pagamento</dt><dd className="font-semibold">{cart.totals.totalCents === 0 ? "No destino" : method === "PIX" ? "PIX" : `Cartão ${card?.label ?? ""} · ${installments}x`}</dd></div>
          </dl>
          <label className="mt-4 flex items-start gap-2 text-sm">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
            <span>Li e aceito os <Link href="/termos" target="_blank" className="font-semibold text-brand-700 underline">Termos de uso</Link>, a <Link href="/politica-de-cancelamento" target="_blank" className="font-semibold text-brand-700 underline">Política de cancelamento</Link> e as regras tarifárias de cada serviço.</span>
          </label>
          {err("acceptTerms") ? <p className="text-xs text-danger-700">{err("acceptTerms")}</p> : null}
          <Button variant="accent" size="lg" className="mt-4 w-full sm:w-auto" disabled={!accept} loading={pending} leftIcon={<ShieldCheck className="size-5" />} onClick={submit}>Confirmar e pagar {formatBRL(method === "CREDIT_CARD" && installmentOption ? installmentOption.totalCents : cart.totals.totalCents)}</Button>
          <p className="mt-2 text-xs text-fg-muted">A reserva só é confirmada após a aprovação do pagamento pelo gateway e a confirmação de cada fornecedor.</p>
        </Step>
      </div>
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <div className="space-y-3 rounded-panel border border-line bg-surface p-5 shadow-card">
          <h2 className="font-semibold">Resumo</h2>
          <ul className="space-y-1 text-sm">{cart.items.map((i) => <li key={i.id} className="flex justify-between gap-2"><span className="truncate text-fg-muted">{i.title}</span><span className="tabular">{formatBRL(i.priceCents)}</span></li>)}</ul>
          <TotalsBox cart={cart} />
        </div>
      </aside>
    </div>
  );
}
