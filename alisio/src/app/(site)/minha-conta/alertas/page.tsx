import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { ActionButton, ActionForm, inputClass, labelClass } from "@/components/forms/action-form";
import { createPriceAlertAction, deleteAlertAction, toggleAlertAction } from "@/features/alerts/actions";
import { formatBRL } from "@/lib/money";
import { brDate } from "@/lib/travel-format";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Alertas de preço", robots: { index: false } };

export default async function AlertsPage() {
  const alerts = await db.priceAlert.findMany({ where: { userId: (await requireUser()).id }, orderBy: { createdAt: "desc" } });
  return (
    <>
      <PageTitle title="Alertas de preço" description="Monitoramos os preços nos fornecedores ativos a cada 6 horas e avisamos por e-mail quando houver queda relevante (5% ou mais) ou o valor-alvo for atingido." />
      <div className="space-y-3">
        {alerts.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-line bg-surface p-4 text-sm">
            <div>
              <p className="font-semibold">{a.vertical === "FLIGHT" ? `${a.origin} → ${a.destination}` : `Hospedagem em ${a.destination}`} {a.active ? null : <span className="text-fg-muted">(pausado)</span>}</p>
              <p className="text-xs text-fg-muted">{brDate(a.departDate.toISOString())}{a.returnDate ? ` – ${brDate(a.returnDate.toISOString())}` : ""} · {a.adults} adulto(s){a.targetPriceCents ? ` · alvo ${formatBRL(a.targetPriceCents)}` : ""}</p>
              <p className="text-xs text-fg-muted">Último preço: {a.lastPriceCents ? formatBRL(a.lastPriceCents) : "—"} · menor: {a.lowestPriceCents ? formatBRL(a.lowestPriceCents) : "—"}{a.lastCheckedAt ? ` · verificado ${formatDateTime(a.lastCheckedAt)}` : " · aguardando 1ª verificação"}</p>
            </div>
            <div className="flex gap-2">
              <ActionButton action={toggleAlertAction} payload={{ id: a.id, active: !a.active }}>{a.active ? "Pausar" : "Reativar"}</ActionButton>
              <ActionButton action={deleteAlertAction} payload={{ id: a.id }} variant="ghost" confirm="Excluir este alerta?">Excluir</ActionButton>
            </div>
          </div>
        ))}
        {!alerts.length ? <p className="text-sm text-fg-muted">Nenhum alerta. Crie um abaixo ou pelos resultados de busca.</p> : null}
      </div>
      <ActionForm action={createPriceAlertAction} resetOnSuccess submitLabel="Criar alerta" className="max-w-2xl rounded-panel border border-line bg-surface p-5">
        <h2 className="font-semibold">Novo alerta de voo</h2>
        <input type="hidden" name="vertical" value="FLIGHT" />
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={labelClass}>Origem (IATA)<input name="origin" required maxLength={3} placeholder="REC" className={`${inputClass} uppercase`} /></label>
          <label className={labelClass}>Destino (IATA)<input name="destination" required maxLength={3} placeholder="GRU" className={`${inputClass} uppercase`} /></label>
          <label className={labelClass}>Adultos<input type="number" name="adults" min={1} max={9} defaultValue={1} className={inputClass} /></label>
          <label className={labelClass}>Ida<input type="date" name="departDate" required className={inputClass} /></label>
          <label className={labelClass}>Volta (opcional)<input type="date" name="returnDate" className={inputClass} /></label>
          <label className={labelClass}>Preço-alvo em centavos (opcional)<input type="number" name="targetPriceCents" min={100} className={inputClass} /></label>
        </div>
      </ActionForm>
    </>
  );
}
