import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { getSession } from "@/server/auth/session";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { ActionForm, inputClass, labelClass } from "@/components/forms/action-form";
import { changePasswordAction, logoutOtherSessionsAction } from "@/features/auth/actions";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Segurança da conta", robots: { index: false } };

export default async function SecurityPage() {
  const user = await requireUser();
  const [session, sessions, hasPassword] = await Promise.all([getSession(), db.session.findMany({ where: { userId: user.id }, orderBy: { lastUsedAt: "desc" } }), db.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } })]);
  return (
    <>
      <PageTitle title="Segurança" />
      {hasPassword.passwordHash ? (
        <ActionForm action={changePasswordAction} resetOnSuccess submitLabel="Alterar senha" className="max-w-md rounded-panel border border-line bg-surface p-5">
          <h2 className="font-semibold">Alterar senha</h2>
          <label className={labelClass}>Senha atual<input type="password" name="currentPassword" autoComplete="current-password" required className={inputClass} /></label>
          <label className={labelClass}>Nova senha<input type="password" name="password" autoComplete="new-password" required minLength={8} className={inputClass} /></label>
          <label className={labelClass}>Confirmar nova senha<input type="password" name="confirmPassword" autoComplete="new-password" required className={inputClass} /></label>
          <p className="text-xs text-fg-muted">Ao alterar a senha, as outras sessões são encerradas.</p>
        </ActionForm>
      ) : <p className="rounded-panel border border-line bg-surface p-5 text-sm text-fg-muted">Você entra com login social. Para criar uma senha, use “Esqueci minha senha” na tela de login.</p>}
      <section className="rounded-panel border border-line bg-surface p-5">
        <h2 className="mb-3 font-semibold">Sessões ativas</h2>
        <ul className="divide-y divide-line text-sm">{sessions.map((s) => <li key={s.id} className="py-2"><p className="font-medium">{s.userAgent?.slice(0, 80) ?? "Navegador"} {s.id === session?.sessionId ? <span className="text-success-700">(esta sessão)</span> : null}</p><p className="text-xs text-fg-muted">Último uso {formatDateTime(s.lastUsedAt)} · IP {s.ipAddress ?? "—"}</p></li>)}</ul>
        <form action={async () => { "use server"; await logoutOtherSessionsAction(); }} className="mt-3"><button type="submit" className="text-sm font-semibold text-danger-700 underline">Encerrar todas as outras sessões</button></form>
      </section>
    </>
  );
}
