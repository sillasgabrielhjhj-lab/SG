"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, FlaskConical, QrCode, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { formatBRL } from "@/lib/money";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Countdown } from "@/components/ui/countdown";
import { useToast } from "@/components/ui/toast";
import { cancelPendingCheckoutAction, getCheckoutStatusAction, getPaymentClientActionAction, retryPaymentAction } from "@/features/checkout/actions";
import { CardTokenizer, type CardTokenResult } from "@/features/checkout/components/card-tokenizer";
import { getStripe } from "@/features/checkout/components/stripe-client";

type Payment = { id: string; status: string; method: "PIX" | "CREDIT_CARD"; amountCents: number; installments: number; pixQrCode: string | null; pixQrCodeImage: string | null; pixExpiresAt: string | null; cardBrand: string | null; cardLast4: string | null; failureReason: string | null; isSandbox: boolean };

/**
 * Acompanhamento do pagamento: QR PIX com expiração, polling seguro do status
 * (somente do próprio usuário) e, no gateway dev, botões que disparam o MESMO
 * webhook assinado usado em produção.
 */
export function PaymentStatus({ checkoutId, status: initialStatus, payment, expiresAt, totalCents, gateway }: { checkoutId: string; status: string; payment: Payment | null; expiresAt: string; totalCents: number; gateway: { name: string; isSandbox: boolean; publicKey: string | null; hostedCheckout: boolean } }) {
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState(initialStatus);
  const [paymentStatus, setPaymentStatus] = useState(payment?.status ?? "PENDING");
  const [pending, start] = useTransition();
  const [retryMethod, setRetryMethod] = useState<"PIX" | "CREDIT_CARD">("PIX");
  const [card, setCard] = useState<CardTokenResult | null>(null);

  useEffect(() => {
    if (status !== "PENDING_PAYMENT") return;
    const t = window.setInterval(async () => {
      const res = await getCheckoutStatusAction({ checkoutId });
      if (!res.ok) return;
      setStatus(res.data.status);
      setPaymentStatus(res.data.paymentStatus ?? "PENDING");
      if (res.data.status !== "PENDING_PAYMENT") router.refresh();
    }, 4000);
    return () => window.clearInterval(t);
  }, [status, checkoutId, router]);

  const refreshStatus = useCallback(async () => {
    const res = await getCheckoutStatusAction({ checkoutId });
    if (!res.ok) return;
    setStatus(res.data.status);
    setPaymentStatus(res.data.paymentStatus ?? "PENDING");
    router.refresh();
  }, [checkoutId, router]);

  useEffect(() => {
    if (status === "PAID") router.replace(`/checkout/confirmacao/${checkoutId}`);
  }, [status, checkoutId, router]);

  const simulate = (outcome: "approve" | "decline" | "expire") =>
    start(async () => {
      const res = await fetch("/api/dev/payments/simulate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ checkoutId, outcome }) });
      if (!res.ok) toast.error("Não foi possível simular", { description: ((await res.json().catch(() => ({}))) as { error?: string }).error });
      router.refresh();
      const s = await getCheckoutStatusAction({ checkoutId });
      if (s.ok) {
        setStatus(s.data.status);
        setPaymentStatus(s.data.paymentStatus ?? "PENDING");
      }
    });

  if (status === "EXPIRED" || status === "CANCELLED") {
    return (
      <div className="flex flex-col items-center gap-3 rounded-panel border border-line bg-surface p-8 text-center">
        <XCircle className="size-12 text-danger-600" aria-hidden />
        <h2 className="text-xl font-bold">{status === "EXPIRED" ? "O prazo para pagamento terminou" : "Compra cancelada"}</h2>
        <p className="max-w-md text-sm text-fg-muted">Os itens foram liberados. Você pode montar o carrinho novamente e gerar um novo pagamento.</p>
        <ButtonLink href="/carrinho">Voltar ao carrinho</ButtonLink>
      </div>
    );
  }

  const failed = paymentStatus === "FAILED";
  return (
    <div className="flex flex-col gap-4">
      {gateway.isSandbox ? (
        <Alert tone="warning" title="Ambiente de demonstração">
          Este pagamento é simulado: o QR Code abaixo <strong>não é um PIX válido</strong> e nenhuma cobrança será feita.
        </Alert>
      ) : null}

      {gateway.hostedCheckout && payment && !failed && paymentStatus !== "PAID" ? <HostedPaymentAction key={payment.id} checkoutId={checkoutId} method={payment.method} /> : null}

      {payment?.method === "PIX" && !failed && !gateway.hostedCheckout ? (
        <div className="grid gap-5 rounded-panel border border-line bg-surface p-5 sm:grid-cols-[240px_minmax(0,1fr)]">
          <div className="mx-auto flex flex-col items-center gap-2">
            {payment.pixQrCodeImage ? <Image src={payment.pixQrCodeImage} alt="QR Code para pagamento via PIX" width={240} height={240} unoptimized className="rounded-md border border-line" /> : <QrCode className="size-40 text-fg-subtle" aria-hidden />}
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            <h2 className="text-lg font-bold">Pague com PIX para concluir</h2>
            <p className="text-2xl font-extrabold tabular">{formatBRL(payment.amountCents)}</p>
            <p className="flex items-center gap-2 text-sm text-fg-muted">
              <Clock className="size-4" aria-hidden /> O código expira em <Countdown endsAt={payment.pixExpiresAt ?? expiresAt} variant="inline" className="font-bold text-fg" refreshOnExpire />
            </p>
            <ol className="list-inside list-decimal text-sm text-fg-muted">
              <li>Abra o app do seu banco e escolha pagar com PIX.</li>
              <li>Escaneie o QR Code ou use o código copia e cola.</li>
              <li>Confirme o pagamento. A aprovação é automática.</li>
            </ol>
            {payment.pixQrCode ? (
              <div className="flex flex-col gap-2">
                <label htmlFor="pix-code" className="text-xs font-semibold text-fg-muted">
                  PIX copia e cola
                </label>
                <textarea id="pix-code" readOnly value={payment.pixQrCode} rows={3} className="w-full resize-none rounded-md border border-line bg-surface-muted p-2 font-mono text-xs break-all" />
                <CopyButton value={payment.pixQrCode} label="Copiar código PIX" />
              </div>
            ) : null}
            <p className="flex items-center gap-2 text-xs text-fg-subtle" aria-live="polite">
              <RefreshCw className="size-3.5 animate-spin" aria-hidden /> Aguardando a confirmação do pagamento…
            </p>
          </div>
        </div>
      ) : null}

      {payment?.method === "CREDIT_CARD" && !failed && paymentStatus !== "PAID" && !gateway.hostedCheckout ? (
        gateway.name === "stripe" && paymentStatus === "PENDING" ? (
          <StripePaymentAction key={payment.id} checkoutId={checkoutId} publicKey={gateway.publicKey} onDone={refreshStatus} />
        ) : (
          <Alert tone="info" title="Processando pagamento com cartão">
            Estamos aguardando a confirmação da operadora.
          </Alert>
        )
      ) : null}

      {payment?.method === "PIX" && !failed && gateway.name === "stripe" && gateway.isSandbox && paymentStatus === "PENDING" ? (
        <StripePaymentAction key={payment.id} checkoutId={checkoutId} publicKey={gateway.publicKey} onDone={refreshStatus} />
      ) : null}

      {failed ? (
        <div className="flex flex-col gap-4 rounded-panel border border-danger-600/30 bg-surface p-5">
          <p className="flex items-center gap-2 text-base font-bold text-danger-700">
            <AlertTriangle className="size-5" aria-hidden /> Pagamento não aprovado
          </p>
          <p className="text-sm text-fg-muted">{payment?.failureReason ?? "O pagamento foi recusado."} Os itens continuam reservados até o prazo terminar. Tente outra forma de pagamento:</p>
          <div className="flex flex-wrap gap-2">
            <Button variant={retryMethod === "PIX" ? "secondary" : "outline"} onClick={() => setRetryMethod("PIX")}>
              PIX
            </Button>
            <Button variant={retryMethod === "CREDIT_CARD" ? "secondary" : "outline"} onClick={() => setRetryMethod("CREDIT_CARD")}>
              Outro cartão
            </Button>
          </div>
          {retryMethod === "CREDIT_CARD" && !gateway.hostedCheckout ? <CardTokenizer gateway={gateway.name} publicKey={gateway.publicKey} amountCents={totalCents} onToken={setCard} /> : null}
          <Button
            loading={pending}
            className="self-start"
            onClick={() =>
              start(async () => {
                const res = await retryPaymentAction({ checkoutId, method: retryMethod, installments: 1, cardToken: card?.token, cardPaymentMethodId: card?.paymentMethodId, cardIssuerId: card?.issuerId });
                if (!res.ok) return toast.error(res.error);
                setPaymentStatus(res.data.status);
                router.refresh();
              })
            }
          >
            Tentar novamente
          </Button>
        </div>
      ) : null}

      {gateway.name === "dev" ? (
        <div className="rounded-panel border border-dashed border-warning-600/40 bg-warning-50 p-4">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-warning-700">
            <FlaskConical className="size-4" aria-hidden /> Simulador do gateway (somente desenvolvimento)
          </p>
          <p className="mb-3 text-xs text-fg-muted">Dispara um webhook assinado pelo mesmo caminho usado em produção.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" leftIcon={<CheckCircle2 className="size-4" />} loading={pending} onClick={() => simulate("approve")}>
              Simular pagamento aprovado
            </Button>
            <Button size="sm" variant="outline" onClick={() => simulate("decline")} disabled={pending}>
              Simular recusa
            </Button>
            <Button size="sm" variant="ghost" onClick={() => simulate("expire")} disabled={pending}>
              Simular expiração
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => {
            if (!window.confirm("Cancelar esta compra? Os itens serão liberados.")) return;
            start(async () => {
              const res = await cancelPendingCheckoutAction({ checkoutId });
              if (!res.ok) return toast.error(res.error);
              toast.success(res.message ?? "Compra cancelada.");
              setStatus("CANCELLED");
            });
          }}
        >
          Cancelar compra
        </Button>
      </div>
    </div>
  );
}

/**
 * Stripe: conclui no navegador o que o pagamento ainda exige. Cartão => abre a
 * confirmação 3D Secure do banco (stripe.handleNextAction). PIX em modo de
 * teste => link para a página da Stripe que simula o pagamento.
 * Executa uma vez ao abrir; o botão permite tentar de novo.
 */
function StripePaymentAction({ checkoutId, publicKey, onDone }: { checkoutId: string; publicKey: string | null; onDone: () => Promise<void> }) {
  const [state, setState] = useState<"working" | "waiting" | "error">("working");
  const [message, setMessage] = useState<string | null>(null);
  const [testUrl, setTestUrl] = useState<string | null>(null);
  const started = useRef(false);

  const run = useCallback(async () => {
    const res = await getPaymentClientActionAction({ checkoutId });
    if (!res.ok) {
      setState("error");
      setMessage(res.error);
      return;
    }
    const action = res.data;
    if (!action) {
      setState("waiting");
      return onDone();
    }
    if (action.type === "pix_test_page") {
      setTestUrl(action.url);
      setState("waiting");
      return;
    }
    if (action.type !== "stripe_sdk") {
      setState("error");
      setMessage("Ação de pagamento não suportada. Recarregue a página.");
      return;
    }
    const stripe = publicKey ? await getStripe(publicKey).catch(() => null) : null;
    if (!stripe) {
      setState("error");
      setMessage("Não foi possível abrir a confirmação do banco. Recarregue a página e tente novamente.");
      return;
    }
    const result = await stripe.handleNextAction({ clientSecret: action.clientSecret });
    if (result.error) {
      setState("error");
      setMessage(result.error.message ?? "A confirmação no banco não foi concluída.");
    } else {
      setState("waiting");
    }
    await onDone();
  }, [checkoutId, publicKey, onDone]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
  }, [run]);

  if (testUrl) {
    return (
      <div className="rounded-panel border border-dashed border-warning-600/40 bg-warning-50 p-4">
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-warning-700">
          <FlaskConical className="size-4" aria-hidden /> Modo de teste da Stripe
        </p>
        <p className="mb-3 text-xs text-fg-muted">O QR Code de teste não é pago por bancos reais. Use a página da Stripe para simular o pagamento.</p>
        <a href={testUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 underline">
          Abrir página de teste do PIX <ExternalLink className="size-4" aria-hidden />
        </a>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-5">
      <p className="flex items-center gap-2 text-base font-bold">
        <ShieldCheck className="size-5 text-brand-700" aria-hidden /> Confirmação do pagamento com cartão
      </p>
      {state === "error" ? (
        <>
          <Alert tone="warning">{message}</Alert>
          <Button
            className="self-start"
            onClick={() => {
              setState("working");
              setMessage(null);
              void run();
            }}
          >
            Confirmar com o banco
          </Button>
        </>
      ) : (
        <p className="flex items-center gap-2 text-sm text-fg-muted" aria-live="polite">
          <RefreshCw className="size-4 animate-spin" aria-hidden />
          {state === "working" ? "Se o seu banco pedir, confirme a compra na janela que vai abrir…" : "Aguardando a confirmação da operadora…"}
        </p>
      )}
    </div>
  );
}

/**
 * Pagamento em página hospedada (Nerix): o comprador conclui o Pix ou o cartão na
 * página segura do gateway. O botão usa o link ativo deste pagamento; a confirmação
 * chega pelo webhook e o acompanhamento de status segue no PaymentStatus.
 */
function HostedPaymentAction({ checkoutId, method }: { checkoutId: string; method: "PIX" | "CREDIT_CARD" }) {
  const [state, setState] = useState<"loading" | "ready" | "unavailable" | "error">("loading");
  const [url, setUrl] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void getPaymentClientActionAction({ checkoutId }).then((res) => {
      if (!active) return;
      if (!res.ok) {
        setMessage(res.error);
        setState("error");
        return;
      }
      const action = res.data;
      if (action?.type !== "redirect") {
        setState("unavailable");
        return;
      }
      setUrl(action.url);
      setState("ready");
    });
    return () => {
      active = false;
    };
  }, [checkoutId, attempt]);

  if (state === "loading") {
    return (
      <div className="flex items-center gap-2 rounded-panel border border-line bg-surface p-5 text-sm text-fg-muted" aria-live="polite">
        <RefreshCw className="size-4 animate-spin" aria-hidden /> Preparando o pagamento seguro…
      </div>
    );
  }

  if (state === "ready" && url) {
    return (
      <div className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-5">
        <p className="flex items-center gap-2 text-base font-bold">
          <ShieldCheck className="size-5 text-brand-700" aria-hidden /> {method === "PIX" ? "Pague com Pix na página segura" : "Pague com cartão na página segura"}
        </p>
        <p className="text-sm text-fg-muted">
          {method === "PIX" ? "Você vai para a página de pagamento, onde aparecem o QR Code e o código Pix." : "Você informa o cartão na página de pagamento e escolhe as parcelas disponíveis."} O pedido é confirmado automaticamente após o pagamento.
        </p>
        <ButtonLink href={url} className="self-start" rightIcon={<ExternalLink className="size-4" aria-hidden />}>
          Ir para o pagamento
        </ButtonLink>
        <p className="text-xs text-fg-subtle">Se você fechar a página de pagamento, pode voltar por este botão enquanto o prazo estiver valendo.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-5">
      <Alert tone="warning">{message ?? "Este pagamento não está mais disponível. Cancele a compra e faça um novo pedido."}</Alert>
      <Button
        className="self-start"
        variant="outline"
        onClick={() => {
          setState("loading");
          setMessage(null);
          setAttempt((n) => n + 1);
        }}
      >
        Tentar novamente
      </Button>
    </div>
  );
}
