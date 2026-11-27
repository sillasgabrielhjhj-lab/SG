import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { ActionForm, inputClass, labelClass } from "@/components/forms/action-form";
import { updateProfileAction } from "@/features/account/actions";

export const metadata: Metadata = { title: "Dados pessoais", robots: { index: false } };

export default async function ProfilePage() {
  const u = await db.user.findUniqueOrThrow({ where: { id: (await requireUser()).id } });
  const prefs = (u.preferences as { whatsapp?: boolean } | null) ?? {};
  return (
    <>
      <PageTitle title="Dados pessoais" description={`E-mail de acesso: ${u.email}`} />
      <ActionForm action={updateProfileAction} className="max-w-xl rounded-panel border border-line bg-surface p-5">
        <label className={labelClass}>Nome completo<input name="name" defaultValue={u.name} required className={inputClass} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Celular<input name="phone" defaultValue={u.phone ?? ""} className={inputClass} inputMode="tel" /></label>
          <label className={labelClass}>CPF<input name="cpf" defaultValue={u.cpf ?? ""} className={inputClass} inputMode="numeric" /></label>
          <label className={labelClass}>Data de nascimento<input type="date" name="birthDate" defaultValue={u.birthDate?.toISOString().slice(0, 10) ?? ""} className={inputClass} /></label>
          <label className={labelClass}>Aeroporto preferido (IATA)<input name="homeAirport" defaultValue={u.homeAirport ?? ""} maxLength={3} className={inputClass} /></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="marketingOptIn" defaultChecked={u.marketingOptIn} className="size-4 accent-brand-700" /> Quero receber ofertas por e-mail</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="whatsappOptIn" defaultChecked={prefs.whatsapp === true} className="size-4 accent-brand-700" /> Aceito receber avisos das minhas reservas por WhatsApp</label>
      </ActionForm>
    </>
  );
}
