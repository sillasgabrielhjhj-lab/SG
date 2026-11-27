import { notFound } from "next/navigation";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, Panel } from "@/components/admin/ui";
import { ActionForm } from "@/components/forms/action-form";
import { A, C, Grid, Multi, S, T, cents } from "@/components/admin/fields";
import { saveHotelAction, saveRoomAction, setInventoryAction } from "@/features/admin/actions";
import { HOTEL_AMENITIES, PROPERTY_TYPE_LABELS } from "@/features/search/filters";
import { todayISO, addDaysISO } from "@/features/travel/search-params";
import { formatBRL } from "@/lib/money";

export const metadata = { title: "Hotel" };

export default async function AdminHotel({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePermissionPage("admin:catalog", `/admin/produtos/hoteis/${id}`);
  const [h, destinations] = await Promise.all([id === "novo" ? null : db.hotel.findUnique({ where: { id }, include: { rooms: { orderBy: { baseRateCents: "asc" }, include: { inventory: { where: { date: { gte: new Date(`${todayISO()}T00:00:00Z`), lte: new Date(`${addDaysISO(todayISO(), 13)}T00:00:00Z`) } }, orderBy: { date: "asc" } } } } } }), db.destination.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })]);
  if (id !== "novo" && !h) notFound();
  return (
    <>
      <AdminTitle title={h ? h.name : "Novo hotel"} description={h?.isDemo ? "Registro de demonstração" : undefined} />
      <Panel title="Dados do estabelecimento">
        <ActionForm action={saveHotelAction}>
          {h ? <input type="hidden" name="id" value={h.id} /> : null}
          <Grid cols={3}><T name="name" label="Nome" value={h?.name} required /><T name="slug" label="Slug" value={h?.slug} /><S name="destinationId" label="Destino" value={h?.destinationId} options={destinations.map((d) => [d.id, d.name])} /></Grid>
          <Grid cols={4}><S name="type" label="Tipo" value={h?.type} options={Object.entries(PROPERTY_TYPE_LABELS)} /><S name="stars" label="Estrelas" value={String(h?.stars ?? 3)} options={[1, 2, 3, 4, 5].map((n) => [String(n), `${n}★`])} /><T name="checkInTime" label="Check-in" value={h?.checkInTime ?? "14:00"} /><T name="checkOutTime" label="Check-out" value={h?.checkOutTime ?? "12:00"} /></Grid>
          <T name="address" label="Endereço" value={h?.address} required />
          <Grid cols={3}><T name="lat" label="Latitude" type="number" value={h?.lat} /><T name="lng" label="Longitude" type="number" value={h?.lng} /><T name="distanceCenterKm" label="Distância do centro (km)" type="number" value={h?.distanceCenterKm} /></Grid>
          <A name="summary" label="Resumo" value={h?.summary} rows={2} required />
          <A name="description" label="Descrição completa" value={h?.description} rows={6} required />
          <A name="images" label="Fotos (uma URL por linha; use o envio em Destinos/Ofertas ou URLs do armazenamento)" value={h?.images.join("\n")} rows={3} />
          <Multi name="amenities" label="Comodidades" options={Object.entries(HOTEL_AMENITIES)} selected={h?.amenities ?? []} />
          <A name="cancellationPolicy" label="Política de cancelamento" value={h?.cancellationPolicy} rows={2} required />
          <A name="houseRules" label="Regras da hospedagem" value={h?.houseRules} rows={2} />
          <Grid><T name="seoTitle" label="SEO: título" value={h?.seoTitle} /><T name="seoDescription" label="SEO: descrição" value={h?.seoDescription} /></Grid>
          <div className="flex gap-4"><C name="instantConfirmation" label="Confirmação imediata" checked={h?.instantConfirmation ?? true} /><C name="active" label="Ativo" checked={h?.active ?? true} /></div>
        </ActionForm>
      </Panel>
      {h ? (
        <>
          {h.rooms.map((r) => (
            <Panel key={r.id} title={`Quarto: ${r.name}`}>
              <ActionForm action={saveRoomAction} submitLabel="Salvar quarto">
                <input type="hidden" name="id" value={r.id} /><input type="hidden" name="hotelId" value={h.id} />
                <RoomFields r={r} />
              </ActionForm>
              <div className="mt-4 overflow-x-auto">
                <p className="mb-1 text-xs font-semibold text-fg-muted">Próximos 14 dias (reservado/allotment · diária)</p>
                <div className="flex gap-1 text-2xs">{r.inventory.map((i) => <div key={i.id} className={`min-w-16 rounded p-1 text-center ${i.closed ? "bg-danger-50" : i.booked >= i.allotment ? "bg-warning-50" : "bg-success-50"}`}><p>{i.date.toISOString().slice(5, 10).split("-").reverse().join("/")}</p><p className="font-semibold">{i.booked}/{i.allotment}</p><p>{formatBRL(i.rateCents ?? r.baseRateCents)}</p></div>)}{!r.inventory.length ? <span className="text-fg-muted">Sem disponibilidade cadastrada — o quarto não aparece nas buscas.</span> : null}</div>
              </div>
              <ActionForm action={setInventoryAction} submitLabel="Aplicar disponibilidade" className="mt-4 rounded-card bg-surface-muted p-3">
                <input type="hidden" name="roomId" value={r.id} />
                <Grid cols={4}><T name="from" label="De" type="date" value={todayISO()} required /><T name="to" label="Até" type="date" value={addDaysISO(todayISO(), 90)} required /><T name="allotment" label="Quartos disponíveis/noite" type="number" value={4} required /><T name="rate" label="Diária (R$, vazio = base)" placeholder={cents(r.baseRateCents)} /></Grid>
                <C name="closed" label="Fechar vendas no período" />
              </ActionForm>
            </Panel>
          ))}
          <Panel title="Adicionar tipo de quarto">
            <ActionForm action={saveRoomAction} submitLabel="Adicionar quarto" resetOnSuccess>
              <input type="hidden" name="hotelId" value={h.id} />
              <RoomFields />
            </ActionForm>
          </Panel>
        </>
      ) : null}
    </>
  );
}

function RoomFields({ r }: { r?: { name: string; description: string; beds: string; maxAdults: number; maxChildren: number; sizeM2: number | null; baseRateCents: number; breakfastIncluded: boolean; refundable: boolean; freeCancellationDays: number; active: boolean } }) {
  return (
    <>
      <Grid cols={3}><T name="name" label="Nome" value={r?.name} required /><T name="beds" label="Camas" value={r?.beds} required /><T name="baseRate" label="Diária base (R$)" value={cents(r?.baseRateCents)} required /></Grid>
      <A name="description" label="Descrição" value={r?.description} rows={2} required />
      <Grid cols={4}><T name="maxAdults" label="Máx. adultos" type="number" value={r?.maxAdults ?? 2} /><T name="maxChildren" label="Máx. crianças" type="number" value={r?.maxChildren ?? 0} /><T name="sizeM2" label="Área (m²)" type="number" value={r?.sizeM2} /><T name="freeCancellationDays" label="Cancelamento grátis (dias antes)" type="number" value={r?.freeCancellationDays ?? 2} /></Grid>
      <div className="flex flex-wrap gap-4"><C name="breakfastIncluded" label="Café da manhã" checked={r?.breakfastIncluded} /><C name="refundable" label="Reembolsável" checked={r?.refundable ?? true} /><C name="active" label="Ativo" checked={r?.active ?? true} /></div>
    </>
  );
}
