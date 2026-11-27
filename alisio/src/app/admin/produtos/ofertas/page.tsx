import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable, Panel } from "@/components/admin/ui";
import { ActionButton, ActionForm } from "@/components/forms/action-form";
import { A, C, Grid, Multi, S, T, cents, dateInput } from "@/components/admin/fields";
import { ImageUploader } from "@/components/admin/image-uploader";
import { saveDealAction, toggleActiveAction } from "@/features/admin/actions";
import { VERTICAL_LABELS } from "@/features/travel/types";
import { formatBRL } from "@/lib/money";
import { formatDate } from "@/lib/format";

export const metadata = { title: "Ofertas" };
const CATS: [string, string][] = [["CHEAP_FLIGHTS", "Passagens baratas"], ["HOTEL_DEALS", "Hotéis em promoção"], ["BUDGET_PACKAGES", "Pacotes econômicos"], ["NATIONAL", "Nacionais"], ["INTERNATIONAL", "Internacionais"], ["VACATION", "Férias"], ["HOLIDAYS", "Feriados"], ["HONEYMOON", "Lua de mel"], ["FAMILY", "Família"], ["LAST_MINUTE", "Última hora"]];

export default async function AdminDeals({ searchParams }: { searchParams: Promise<{ editar?: string }> }) {
  await requirePermissionPage("admin:catalog", "/admin/produtos/ofertas");
  const { editar } = await searchParams;
  const [rows, destinations, d] = await Promise.all([db.deal.findMany({ include: { destination: { select: { name: true } }, coupon: { select: { code: true } } }, orderBy: [{ active: "desc" }, { sort: "asc" }] }), db.destination.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }), editar && editar !== "nova" ? db.deal.findUnique({ where: { id: editar }, include: { coupon: true } }) : null]);
  return (
    <>
      <AdminTitle title="Ofertas" description="Preço “de/por” somente com evidência registrada do preço anterior praticado." action={<Link href="/admin/produtos/ofertas?editar=nova" className="rounded-field bg-brand-700 px-4 py-2 text-sm font-semibold text-white">Nova oferta</Link>} />
      {editar ? (
        <Panel title={d ? `Editar ${d.title}` : "Nova oferta"}>
          <ActionForm action={saveDealAction}>
            {d ? <input type="hidden" name="id" value={d.id} /> : null}
            <Grid cols={3}><T name="title" label="Título" value={d?.title} required /><T name="slug" label="Slug" value={d?.slug} /><T name="subtitle" label="Subtítulo" value={d?.subtitle} /></Grid>
            <A name="description" label="Descrição" value={d?.description} required />
            <Grid cols={4}><S name="vertical" label="Serviço" value={d?.vertical} options={Object.entries(VERTICAL_LABELS)} /><S name="destinationId" label="Destino" value={d?.destinationId} options={[["", "—"], ...destinations.map((x) => [x.id, x.name] as [string, string])]} /><T name="couponCode" label="Cupom vinculado" value={d?.coupon?.code} /><T name="sort" label="Ordem" type="number" value={d?.sort ?? 0} /></Grid>
            <Multi name="categories" label="Categorias" options={CATS} selected={d?.categories ?? []} />
            <ImageUploader name="imageUrl" label="Imagem" value={d?.imageUrl} />
            <Grid cols={3}><T name="priceFrom" label="Preço a partir de (R$, opcional)" value={cents(d?.priceFromCents)} /><T name="previousPrice" label="Preço anterior (R$, opcional)" value={cents(d?.previousPriceCents)} /><T name="previousPriceEvidence" label="Evidência do preço anterior" value={d?.previousPriceEvidence} /></Grid>
            <Grid cols={4}><T name="searchUrl" label="Link de busca (/...)" value={d?.searchUrl} /><T name="validFrom" label="Início" type="date" value={dateInput(d?.validFrom)} /><T name="validUntil" label="Validade" type="date" value={dateInput(d?.validUntil)} /><T name="stock" label="Estoque promocional" type="number" value={d?.stock} /></Grid>
            <A name="terms" label="Condições" value={d?.terms} rows={2} required />
            <C name="active" label="Ativa" checked={d?.active ?? true} />
          </ActionForm>
        </Panel>
      ) : null}
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Oferta", cell: (r) => <Link href={`/admin/produtos/ofertas?editar=${r.id}`} className="font-semibold text-brand-700 underline">{r.title}</Link> },
        { header: "Destino", cell: (r) => r.destination?.name ?? "—" },
        { header: "Preço", cell: (r) => (r.priceFromCents ? formatBRL(r.priceFromCents) : "dinâmico") },
        { header: "Validade", cell: (r) => (r.validUntil ? formatDate(r.validUntil) : "—") },
        { header: "Status", cell: (r) => <span className="flex items-center gap-2">{r.isDemo ? <span className="text-xs text-sun-700">DEMO</span> : null}<ActionButton action={toggleActiveAction} payload={{ entity: "deal", id: r.id, active: !r.active }}>{r.active ? "Desativar" : "Ativar"}</ActionButton></span> },
      ]} />
    </>
  );
}
