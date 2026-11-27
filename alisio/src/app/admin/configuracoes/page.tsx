import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { isSandboxPayments } from "@/server/providers/payments";
import { AdminTitle, Panel } from "@/components/admin/ui";
import { ActionButton, ActionForm } from "@/components/forms/action-form";
import { A, C, Grid, T, cents } from "@/components/admin/fields";
import { ImageUploader } from "@/components/admin/image-uploader";
import { resolveDataRequestAction, saveSettingsAction, toggleActiveAction } from "@/features/admin/actions";
import { getSiteSettings } from "@/features/settings/queries";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Configurações" };

export default async function AdminSettings() {
  await requirePermissionPage("admin:settings", "/admin/configuracoes");
  const [s, requests, rewards] = await Promise.all([getSiteSettings(), db.dataRequest.findMany({ where: { status: "OPEN" }, include: { user: { select: { email: true, name: true } } }, orderBy: { createdAt: "asc" } }), db.loyaltyReward.findMany({ orderBy: { pointsCost: "asc" } })]);
  const social = (s.social as Record<string, string> | null) ?? {};
  return (
    <>
      <AdminTitle title="Configurações" description={`Ambiente ${env.APP_ENV} · gateway ${env.PAYMENT_PROVIDER}${isSandboxPayments() ? " (teste)" : ""} · e-mail ${env.EMAIL_PROVIDER} · armazenamento ${env.STORAGE_PROVIDER}`} />
      <ActionForm action={saveSettingsAction} submitLabel="Salvar configurações" className="space-y-5">
        <Panel title="Identidade e empresa">
          <Grid cols={4}><T name="brandName" label="Marca" value={s.brandName} required /><T name="legalName" label="Razão social" value={s.legalName} /><T name="cnpj" label="CNPJ" value={s.cnpj} /><T name="cadastur" label="Cadastur" value={s.cadastur} /></Grid>
          <Grid cols={3}><ImageUploader name="logoUrl" label="Logotipo (opcional)" value={s.logoUrl} /><T name="primaryColor" label="Cor primária" type="color" value={s.primaryColor} /><T name="accentColor" label="Cor de destaque" type="color" value={s.accentColor} /></Grid>
        </Panel>
        <Panel title="Contatos e redes sociais">
          <Grid cols={4}><T name="contactEmail" label="E-mail" type="email" value={s.contactEmail} required /><T name="contactPhone" label="Telefone" value={s.contactPhone} /><T name="whatsapp" label="WhatsApp (com DDI)" value={s.whatsapp} /><T name="supportHours" label="Horário de atendimento" value={s.supportHours} required /></Grid>
          <T name="address" label="Endereço" value={s.address} />
          <Grid cols={4}><T name="instagram" label="Instagram (https://)" value={social.instagram} /><T name="facebook" label="Facebook" value={social.facebook} /><T name="youtube" label="YouTube" value={social.youtube} /><T name="tiktok" label="TikTok" value={social.tiktok} /></Grid>
        </Panel>
        <Panel title="Pagamentos, taxas e comissões">
          <div className="flex gap-4"><C name="pixEnabled" label="Aceitar PIX" checked={s.pixEnabled} /><C name="cardEnabled" label="Aceitar cartão" checked={s.cardEnabled} /></div>
          <Grid cols={3}><T name="serviceFeePercent" label="Taxa de serviço (%)" type="number" value={s.serviceFeeBps / 100} /><T name="serviceFeeFixed" label="Taxa fixa por compra (R$)" value={cents(s.serviceFeeFixedCents)} /><T name="minInstallment" label="Parcela mínima (R$)" value={cents(s.minInstallmentCents)} /></Grid>
          <Grid cols={3}><T name="maxInstallments" label="Máx. parcelas" type="number" value={s.maxInstallments} /><T name="interestFreeInstallments" label="Parcelas sem juros" type="number" value={s.interestFreeInstallments} /><T name="monthlyInterestPercent" label="Juros ao mês (%)" type="number" value={s.monthlyInterestBps / 100} /></Grid>
          <p className="text-xs text-fg-muted">Markup e comissão por fornecedor ficam em Fornecedores.</p>
        </Panel>
        <Panel title="Programa de fidelidade">
          <C name="loyaltyEnabled" label="Programa ativo (pontos só em reservas confirmadas)" checked={s.loyaltyEnabled} />
          <Grid><T name="pointsPerBRL" label="Pontos por R$ 1" type="number" value={s.pointsPerBRL} /><T name="pointsExpiryMonths" label="Validade dos pontos (meses)" type="number" value={s.pointsExpiryMonths} /></Grid>
        </Panel>
        <Panel title="Políticas">
          <A name="cancellationPolicyText" label="Texto adicional da política de cancelamento" value={s.cancellationPolicyText} rows={4} />
        </Panel>
      </ActionForm>
      <Panel title="Recompensas de fidelidade">
        <ul className="space-y-2 text-sm">{rewards.map((r) => <li key={r.id} className="flex items-center justify-between rounded-card border border-line p-3"><span>{r.name} · {r.pointsCost} pontos</span><ActionButton action={toggleActiveAction} payload={{ entity: "reward", id: r.id, active: !r.active }}>{r.active ? "Desativar" : "Ativar"}</ActionButton></li>)}</ul>
      </Panel>
      <Panel title={`Solicitações LGPD em aberto (${requests.length})`}>
        {requests.map((r) => (
          <ActionForm key={r.id} action={resolveDataRequestAction} submitLabel="Registrar resposta" className="mb-4 rounded-card border border-line p-3">
            <p className="text-sm"><strong>{r.type}</strong> · {r.user.name} ({r.user.email}) · {formatDateTime(r.createdAt)}</p>
            {r.details ? <p className="text-xs text-fg-muted">{r.details}</p> : null}
            <input type="hidden" name="id" value={r.id} />
            <Grid><label className="text-xs font-semibold">Decisão<select name="status" className="block h-10 w-full rounded-field border border-line-strong px-2"><option value="COMPLETED">Concluir</option><option value="REJECTED">Recusar (justificar)</option></select></label><T name="resolution" label="Resposta ao titular" required /></Grid>
            {r.type === "DELETION" ? <C name="anonymize" label="Anonimizar conta (mantém registros de reservas exigidos por lei)" /> : null}
          </ActionForm>
        ))}
        {!requests.length ? <p className="text-sm text-fg-muted">Nenhuma solicitação pendente.</p> : null}
      </Panel>
    </>
  );
}
