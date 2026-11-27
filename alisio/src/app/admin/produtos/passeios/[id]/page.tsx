import { notFound } from "next/navigation";
import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, Panel } from "@/components/admin/ui";
import { ActionForm } from "@/components/forms/action-form";
import { A, C, Grid, Multi, S, T, cents } from "@/components/admin/fields";
import { createSessionsAction, saveActivityAction } from "@/features/admin/actions";
import { ACTIVITY_CATEGORY_LABELS } from "@/features/travel/labels";
import { addDaysISO, todayISO } from "@/features/travel/search-params";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Passeio" };

export default async function AdminActivity({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePermissionPage("admin:catalog", `/admin/produtos/passeios/${id}`);
  const [a, destinations] = await Promise.all([id === "novo" ? null : db.activity.findUnique({ where: { id }, include: { sessions: { where: { startsAt: { gt: new Date() } }, orderBy: { startsAt: "asc" }, take: 20 } } }), db.destination.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })]);
  if (id !== "novo" && !a) notFound();
  return (
    <>
      <AdminTitle title={a?.title ?? "Novo passeio"} />
      <Panel>
        <ActionForm action={saveActivityAction}>
          {a ? <input type="hidden" name="id" value={a.id} /> : null}
          <Grid cols={3}><T name="title" label="Título" value={a?.title} required /><T name="slug" label="Slug" value={a?.slug} /><S name="destinationId" label="Destino" value={a?.destinationId} options={destinations.map((d) => [d.id, d.name])} /></Grid>
          <Grid cols={4}><S name="category" label="Categoria" value={a?.category} options={Object.entries(ACTIVITY_CATEGORY_LABELS)} /><T name="durationMinutes" label="Duração (min)" type="number" value={a?.durationMinutes ?? 120} /><T name="adultPrice" label="Adulto (R$)" value={cents(a?.adultPriceCents)} required /><T name="childPrice" label="Criança (R$)" value={cents(a?.childPriceCents)} /></Grid>
          <A name="summary" label="Resumo" value={a?.summary} rows={2} required />
          <A name="description" label="Descrição" value={a?.description} rows={5} required />
          <Grid cols={3}><T name="meetingPoint" label="Ponto de encontro" value={a?.meetingPoint} required /><T name="lat" label="Latitude" type="number" value={a?.lat} /><T name="lng" label="Longitude" type="number" value={a?.lng} /></Grid>
          <Grid><A name="included" label="Incluído (um por linha)" value={a?.included.join("\n")} rows={3} /><A name="images" label="Fotos (URLs, uma por linha)" value={a?.images.join("\n")} rows={3} /></Grid>
          <Grid cols={3}><T name="languages" label="Idiomas (vírgula)" value={a?.languages.join(", ") ?? "Português"} /><T name="minAge" label="Idade mínima" type="number" value={a?.minAge ?? 0} /><T name="freeCancellationHours" label="Cancelamento grátis (h antes)" type="number" value={a?.freeCancellationHours ?? 24} /></Grid>
          <A name="rules" label="Regras" value={a?.rules} rows={2} required />
          <div className="flex gap-4"><C name="instantConfirmation" label="Confirmação imediata" checked={a?.instantConfirmation ?? true} /><C name="active" label="Ativo" checked={a?.active ?? true} /></div>
        </ActionForm>
      </Panel>
      {a ? (
        <Panel title="Horários">
          <ul className="mb-4 grid gap-1 text-sm sm:grid-cols-2">{a.sessions.map((s) => <li key={s.id}>{formatDateTime(s.startsAt)} · {s.booked}/{s.capacity} vagas</li>)}{!a.sessions.length ? <li className="text-fg-muted">Nenhum horário futuro — o passeio não aparece nas buscas.</li> : null}</ul>
          <ActionForm action={createSessionsAction} submitLabel="Criar horários" className="rounded-card bg-surface-muted p-3">
            <input type="hidden" name="activityId" value={a.id} />
            <Grid cols={4}><T name="from" label="De" type="date" value={todayISO()} /><T name="to" label="Até" type="date" value={addDaysISO(todayISO(), 60)} /><T name="times" label="Horários (ex.: 09:00, 14:00)" value="09:00" /><T name="capacity" label="Vagas por horário" type="number" value={20} /></Grid>
            <T name="utcOffset" label="Fuso do destino (UTC)" type="number" value={-3} hint="Brasília = -3; Lisboa = 0 (inverno) / +1 (verão)" />
            <Multi name="weekdays" label="Dias da semana" options={[["0", "Dom"], ["1", "Seg"], ["2", "Ter"], ["3", "Qua"], ["4", "Qui"], ["5", "Sex"], ["6", "Sáb"]]} selected={["0", "1", "2", "3", "4", "5", "6"]} />
          </ActionForm>
        </Panel>
      ) : null}
    </>
  );
}
