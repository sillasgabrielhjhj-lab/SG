import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable, Panel } from "@/components/admin/ui";
import { ActionButton, ActionForm } from "@/components/forms/action-form";
import { C, Grid, Multi, S, T, cents, dateInput } from "@/components/admin/fields";
import { saveBundleRuleAction, saveCouponAction, toggleActiveAction } from "@/features/admin/actions";
import { VERTICAL_LABELS } from "@/features/travel/types";
import { formatBRL } from "@/lib/money";
import { formatDate } from "@/lib/format";

export const metadata = { title: "Cupons e pacotes" };

export default async function AdminPromotions({ searchParams }: { searchParams: Promise<{ cupom?: string }> }) {
  await requirePermissionPage("admin:promotions", "/admin/promocoes");
  const { cupom } = await searchParams;
  const [coupons, rules, c] = await Promise.all([db.coupon.findMany({ where: { userId: null }, orderBy: { createdAt: "desc" }, take: 200 }), db.bundleRule.findMany({ orderBy: { createdAt: "desc" } }), cupom && cupom !== "novo" ? db.coupon.findUnique({ where: { id: cupom } }) : null]);
  const verticals = Object.entries(VERTICAL_LABELS);
  return (
    <>
      <AdminTitle title="Cupons e descontos de pacote" action={<Link href="/admin/promocoes?cupom=novo" className="rounded-field bg-brand-700 px-4 py-2 text-sm font-semibold text-white">Novo cupom</Link>} />
      {cupom ? (
        <Panel title={c ? `Editar ${c.code}` : "Novo cupom"}>
          <ActionForm action={saveCouponAction}>
            {c ? <input type="hidden" name="id" value={c.id} /> : null}
            <Grid cols={4}><T name="code" label="Código" value={c?.code} required /><S name="type" label="Tipo" value={c?.type} options={[["PERCENT", "Percentual (%)"], ["FIXED", "Valor fixo (R$)"]]} /><T name="value" label="Valor (% ou R$)" value={c ? (c.type === "PERCENT" ? String(c.value) : cents(c.value)) : ""} required /><T name="maxDiscount" label="Desconto máximo (R$)" value={cents(c?.maxDiscountCents)} /></Grid>
            <T name="description" label="Descrição" value={c?.description} required />
            <Grid cols={4}><T name="minOrder" label="Valor mínimo (R$)" value={cents(c?.minOrderCents)} /><T name="usageLimit" label="Limite total de usos" type="number" value={c?.usageLimit} /><T name="perUserLimit" label="Usos por cliente" type="number" value={c?.perUserLimit ?? 1} /><S name="minTier" label="Categoria mínima (fidelidade)" value={c?.minTier ?? ""} options={[["", "Todas"], ["SILVER", "Prata"], ["GOLD", "Ouro"], ["PLATINUM", "Platina"]]} /></Grid>
            <Grid><T name="startsAt" label="Início" type="date" value={dateInput(c?.startsAt)} /><T name="endsAt" label="Validade" type="date" value={dateInput(c?.endsAt)} /></Grid>
            <Multi name="verticals" label="Válido para (vazio = todos)" options={verticals} selected={c?.verticals ?? []} />
            <div className="flex gap-4"><C name="firstPurchaseOnly" label="Somente primeira compra" checked={c?.firstPurchaseOnly} /><C name="active" label="Ativo" checked={c?.active ?? true} /></div>
          </ActionForm>
        </Panel>
      ) : null}
      <DataTable rows={coupons} rowKey={(r) => r.id} columns={[
        { header: "Código", cell: (r) => <Link href={`/admin/promocoes?cupom=${r.id}`} className="font-mono font-semibold text-brand-700 underline">{r.code}</Link> },
        { header: "Desconto", cell: (r) => (r.type === "PERCENT" ? `${r.value}%` : formatBRL(r.value)) + (r.maxDiscountCents ? ` (máx. ${formatBRL(r.maxDiscountCents)})` : "") },
        { header: "Usos", cell: (r) => `${r.usageCount}${r.usageLimit ? `/${r.usageLimit}` : ""}` },
        { header: "Validade", cell: (r) => (r.endsAt ? formatDate(r.endsAt) : "—") },
        { header: "Status", cell: (r) => <ActionButton action={toggleActiveAction} payload={{ entity: "coupon", id: r.id, active: !r.active }}>{r.active ? "Desativar" : "Ativar"}</ActionButton> },
      ]} />
      <Panel title="Descontos de pacote (combinados)">
        <p className="mb-3 text-sm text-fg-muted">Aplicados automaticamente quando o carrinho reúne os serviços exigidos — única origem de “economia” exibida em pacotes.</p>
        <ul className="mb-4 space-y-2 text-sm">{rules.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line p-3"><span><strong>{r.name}</strong> · {(r.discountBps / 100).toLocaleString("pt-BR")}%{r.maxDiscountCents ? ` (máx. ${formatBRL(r.maxDiscountCents)})` : ""} · {r.requiredVerticals.map((v) => VERTICAL_LABELS[v]).join(" + ")}</span><ActionButton action={toggleActiveAction} payload={{ entity: "bundleRule", id: r.id, active: !r.active }}>{r.active ? "Desativar" : "Ativar"}</ActionButton></li>)}</ul>
        <ActionForm action={saveBundleRuleAction} submitLabel="Criar regra" resetOnSuccess>
          <Grid cols={3}><T name="name" label="Nome" required /><T name="discountPercent" label="Desconto (%)" type="number" required /><T name="maxDiscount" label="Teto (R$)" /></Grid>
          <Multi name="requiredVerticals" label="Serviços exigidos" options={verticals} selected={[]} />
          <C name="active" label="Ativa" checked />
        </ActionForm>
      </Panel>
    </>
  );
}
