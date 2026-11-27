import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable, Panel } from "@/components/admin/ui";
import { ActionButton, ActionForm } from "@/components/forms/action-form";
import { A, C, Grid, S, T } from "@/components/admin/fields";
import { ImageUploader } from "@/components/admin/image-uploader";
import { saveDestinationAction, toggleActiveAction } from "@/features/admin/actions";

export const metadata = { title: "Destinos" };

export default async function AdminDestinations({ searchParams }: { searchParams: Promise<{ editar?: string }> }) {
  await requirePermissionPage("admin:catalog", "/admin/produtos/destinos");
  const { editar } = await searchParams;
  const [rows, d] = await Promise.all([db.destination.findMany({ orderBy: [{ featured: "desc" }, { sort: "asc" }], include: { _count: { select: { hotels: true, activities: true } } } }), editar && editar !== "novo" ? db.destination.findUnique({ where: { id: editar } }) : null]);
  return (
    <>
      <AdminTitle title="Destinos" action={<Link href="/admin/produtos/destinos?editar=novo" className="rounded-field bg-brand-700 px-4 py-2 text-sm font-semibold text-white">Novo destino</Link>} />
      {editar ? (
        <Panel title={d ? `Editar ${d.name}` : "Novo destino"}>
          <ActionForm action={saveDestinationAction}>
            {d ? <input type="hidden" name="id" value={d.id} /> : null}
            <Grid cols={3}><T name="name" label="Nome" value={d?.name} required /><T name="slug" label="Slug (URL)" value={d?.slug} /><T name="airportIata" label="Aeroporto (IATA)" value={d?.airportIata} /></Grid>
            <Grid cols={4}><T name="state" label="UF/Estado" value={d?.state} /><T name="country" label="País" value={d?.country ?? "Brasil"} required /><T name="countryCode" label="Código do país" value={d?.countryCode ?? "BR"} required /><S name="scope" label="Escopo" value={d?.scope} options={[["NATIONAL", "Nacional"], ["INTERNATIONAL", "Internacional"]]} /></Grid>
            <A name="summary" label="Resumo" value={d?.summary} rows={2} required />
            <A name="description" label="Descrição" value={d?.description} rows={6} required />
            <Grid cols={3}><T name="lat" label="Latitude" type="number" value={d?.lat} /><T name="lng" label="Longitude" type="number" value={d?.lng} /><S name="artTheme" label="Arte (sem foto)" value={d?.artTheme} options={[["beach", "Praia"], ["city", "Cidade"], ["mountain", "Serra"], ["nature", "Natureza"], ["snow", "Neve"], ["desert", "Dunas"]]} /></Grid>
            <ImageUploader name="imageUrl" label="Foto de capa (licenciada)" value={d?.imageUrl} />
            <Grid><T name="tags" label="Temas (separados por vírgula)" value={d?.tags.join(", ")} /><T name="bestSeason" label="Melhor época" value={d?.bestSeason} /></Grid>
            <Grid><T name="seoTitle" label="SEO: título" value={d?.seoTitle} /><T name="seoDescription" label="SEO: descrição" value={d?.seoDescription} /></Grid>
            <div className="flex gap-4"><C name="featured" label="Destaque na home" checked={d?.featured} /><C name="active" label="Ativo" checked={d?.active ?? true} /></div>
          </ActionForm>
        </Panel>
      ) : null}
      <DataTable rows={rows} rowKey={(r) => r.id} columns={[
        { header: "Destino", cell: (r) => <Link href={`/admin/produtos/destinos?editar=${r.id}`} className="font-semibold text-brand-700 underline">{r.name}</Link> },
        { header: "País", cell: (r) => r.country },
        { header: "Inventário próprio", cell: (r) => `${r._count.hotels} hotéis · ${r._count.activities} passeios` },
        { header: "Destaque", cell: (r) => (r.featured ? "Sim" : "—") },
        { header: "Ativo", cell: (r) => <ActionButton action={toggleActiveAction} payload={{ entity: "destination", id: r.id, active: !r.active }}>{r.active ? "Desativar" : "Ativar"}</ActionButton> },
      ]} />
    </>
  );
}
