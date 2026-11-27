import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { ActionButton, ActionForm, inputClass, labelClass } from "@/components/forms/action-form";
import { deleteTravelerAction, saveTravelerAction } from "@/features/account/actions";
import { brDate } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Viajantes frequentes", robots: { index: false } };
const DOC: Record<string, string> = { CPF: "CPF", RG: "RG", PASSPORT: "Passaporte", OTHER: "Documento" };

export default async function TravelersPage() {
  const travelers = await db.traveler.findMany({ where: { userId: (await requireUser()).id }, orderBy: { createdAt: "asc" } });
  return (
    <>
      <PageTitle title="Viajantes frequentes" description="Salve os dados de quem viaja com você para preencher o checkout em segundos. Documentos ficam criptografados." />
      <div className="grid gap-3 sm:grid-cols-2">
        {travelers.map((t) => (
          <div key={t.id} className="flex items-start justify-between gap-3 rounded-panel border border-line bg-surface p-4 text-sm">
            <div><p className="font-semibold">{t.firstName} {t.lastName}</p><p className="text-xs text-fg-muted">Nascimento {brDate(t.birthDate.toISOString())} · {DOC[t.documentType]} •••• {t.documentLast4}{t.documentExpiry ? ` · validade ${brDate(t.documentExpiry.toISOString())}` : ""}</p></div>
            <ActionButton action={deleteTravelerAction} payload={{ id: t.id }} variant="ghost" confirm="Remover este viajante?">Remover</ActionButton>
          </div>
        ))}
      </div>
      <ActionForm action={saveTravelerAction} resetOnSuccess submitLabel="Adicionar viajante" className="max-w-2xl rounded-panel border border-line bg-surface p-5">
        <h2 className="font-semibold">Novo viajante</h2>
        <input type="hidden" name="type" value="ADULT" />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Nome<input name="firstName" required className={inputClass} /></label>
          <label className={labelClass}>Sobrenome<input name="lastName" required className={inputClass} /></label>
          <label className={labelClass}>Data de nascimento<input type="date" name="birthDate" required className={inputClass} /></label>
          <label className={labelClass}>Sexo<select name="gender" className={inputClass}><option value="FEMALE">Feminino</option><option value="MALE">Masculino</option><option value="OTHER">Outro</option></select></label>
          <label className={labelClass}>Documento<select name="documentType" className={inputClass}><option value="CPF">CPF</option><option value="RG">RG</option><option value="PASSPORT">Passaporte</option><option value="OTHER">Outro</option></select></label>
          <label className={labelClass}>Número<input name="documentNumber" required className={inputClass} /></label>
          <label className={labelClass}>Validade (passaporte)<input type="date" name="documentExpiry" className={inputClass} /></label>
          <label className={labelClass}>Nacionalidade<input name="nationality" defaultValue="BR" maxLength={2} className={inputClass} /></label>
        </div>
      </ActionForm>
    </>
  );
}
