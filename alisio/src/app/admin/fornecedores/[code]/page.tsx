import { notFound } from "next/navigation";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { decryptJson } from "@/server/crypto";
import { connectorCredentialKeys, hasConnector } from "@/server/suppliers/registry";
import { SUPPLIER_CATALOG } from "@/server/suppliers/catalog";
import { AdminTitle, DataTable, Panel } from "@/components/admin/ui";
import { ActionButton, ActionForm } from "@/components/forms/action-form";
import { A, Grid, S, T } from "@/components/admin/fields";
import { saveSupplierAction, saveSupplierCredentialsAction, testSupplierAction } from "@/features/admin/actions";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Fornecedor" };

export default async function AdminSupplier({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  await requirePermissionPage("admin:suppliers", `/admin/fornecedores/${code}`);
  const s = await db.supplier.findUnique({ where: { code }, include: { logs: { orderBy: { createdAt: "desc" }, take: 30 } } });
  if (!s) notFound();
  const def = SUPPLIER_CATALOG.find((d) => d.code === code);
  const keys = connectorCredentialKeys(code);
  const stored = s.credentialsEnc ? Object.keys(decryptJson<Record<string, string>>(s.credentialsEnc)) : [];
  const envKeys = Object.entries(def?.envCredentials ?? {}).filter(([, envName]) => process.env[envName]).map(([k]) => k);
  return (
    <>
      <AdminTitle title={s.name} description={def?.notes} action={s.docsUrl ? <a href={s.docsUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-brand-700 underline">Documentação oficial</a> : undefined} />
      {!hasConnector(code) ? <p className="rounded-panel bg-warning-50 p-4 text-sm text-warning-700">Conector ainda não implementado: esta integração exige contrato comercial e acesso à documentação de certificação do fornecedor. Após a contratação, implemente um conector em <code>src/server/suppliers/connectors</code> seguindo o contrato <code>TravelProvider</code>.</p> : null}
      <Panel title="Configuração comercial">
        <ActionForm action={saveSupplierAction}>
          <input type="hidden" name="id" value={s.id} />
          <Grid cols={4}><S name="status" label="Status" value={s.status} options={[["ACTIVE", "Ativo"], ["INACTIVE", "Inativo"]]} /><S name="environment" label="Ambiente" value={s.environment} options={[["SANDBOX", "Demonstração"], ["TEST", "Homologação"], ["PRODUCTION", "Produção"]]} /><T name="markupPercent" label="Markup (%)" type="number" value={s.markupBps / 100} /><T name="commissionPercent" label="Comissão recebida (%)" type="number" value={s.commissionBps / 100} /></Grid>
          <A name="notes" label="Observações internas" value={s.notes} rows={2} />
        </ActionForm>
      </Panel>
      {keys.length ? (
        <Panel title="Credenciais (somente escrita)" action={<ActionButton action={testSupplierAction} payload={{ code }}>Verificar configuração</ActionButton>}>
          <p className="mb-3 text-xs text-fg-muted">Armazenadas com criptografia AES-256-GCM; nunca são exibidas. Configuradas: {[...new Set([...stored, ...envKeys])].join(", ") || "nenhuma"}{envKeys.length ? " (parte via variáveis de ambiente)" : ""}. Deixe em branco para manter o valor atual.</p>
          <ActionForm action={saveSupplierCredentialsAction} resetOnSuccess submitLabel="Salvar credenciais">
            <input type="hidden" name="id" value={s.id} />
            <Grid>{[...keys, "webhookSecret"].map((k) => <T key={k} name={k} label={k} type="password" />)}</Grid>
          </ActionForm>
        </Panel>
      ) : null}
      <Panel title="Histórico de operações e erros">
        <DataTable rows={s.logs} rowKey={(l) => l.id} columns={[{ header: "Data", cell: (l) => <span className="text-xs">{formatDateTime(l.createdAt)}</span> }, { header: "Operação", cell: (l) => l.operation }, { header: "Resultado", cell: (l) => (l.success ? "OK" : <span className="text-danger-700">Erro</span>) }, { header: "Tempo", cell: (l) => `${l.durationMs} ms` }, { header: "Mensagem", cell: (l) => <span className="text-xs">{l.message ?? ""}</span> }]} empty="Sem operações registradas." />
      </Panel>
    </>
  );
}
