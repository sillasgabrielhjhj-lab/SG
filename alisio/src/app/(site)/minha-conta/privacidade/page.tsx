import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { ActionForm, inputClass, labelClass } from "@/components/forms/action-form";
import { dataRequestAction } from "@/features/account/actions";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Privacidade e dados pessoais", robots: { index: false } };
const TYPE: Record<string, string> = { ACCESS: "Acesso/portabilidade", DELETION: "Exclusão", CORRECTION: "Correção" };
const STATUS: Record<string, string> = { OPEN: "Em análise", COMPLETED: "Concluída", REJECTED: "Recusada" };

export default async function PrivacyPage() {
  const requests = await db.dataRequest.findMany({ where: { userId: (await requireUser()).id }, orderBy: { createdAt: "desc" } });
  return (
    <>
      <PageTitle title="Privacidade (LGPD)" description="Exerça seus direitos de titular: acesso, portabilidade, correção e exclusão de dados." />
      <div className="flex flex-wrap gap-3">
        <a href="/api/account/export" className="rounded-field bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white">Baixar meus dados (JSON)</a>
        <Link href="/privacidade" className="rounded-field border border-line-strong px-4 py-2.5 text-sm font-semibold">Política de privacidade</Link>
      </div>
      <ActionForm action={dataRequestAction} resetOnSuccess submitLabel="Enviar solicitação" className="max-w-xl rounded-panel border border-line bg-surface p-5">
        <label className={labelClass}>Tipo de solicitação<select name="type" className={inputClass}><option value="ACCESS">Acesso / portabilidade</option><option value="CORRECTION">Correção de dados</option><option value="DELETION">Exclusão da conta e dos dados</option></select></label>
        <label className={labelClass}>Detalhes (opcional)<textarea name="details" maxLength={1000} rows={3} className={`${inputClass} h-auto py-2`} /></label>
        <p className="text-xs text-fg-muted">Dados de reservas e pagamentos podem ser mantidos pelo prazo exigido em lei (obrigações fiscais e de defesa do consumidor), mesmo após a exclusão da conta.</p>
      </ActionForm>
      {requests.length ? <ul className="space-y-2 text-sm">{requests.map((r) => <li key={r.id} className="rounded-panel border border-line bg-surface p-3">{TYPE[r.type]} · {formatDate(r.createdAt)} · <strong>{STATUS[r.status]}</strong>{r.resolution ? ` — ${r.resolution}` : ""}</li>)}</ul> : null}
    </>
  );
}
