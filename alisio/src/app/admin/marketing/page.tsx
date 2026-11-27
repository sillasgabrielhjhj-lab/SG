import { requirePermissionPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { AdminTitle, DataTable, Panel } from "@/components/admin/ui";
import { ActionButton, ActionForm } from "@/components/forms/action-form";
import { A, C, Grid, S, T } from "@/components/admin/fields";
import { ImageUploader } from "@/components/admin/image-uploader";
import { moderateReviewAction, saveBannerAction, saveCampaignAction, saveTemplateAction, sendCampaignAction, toggleActiveAction } from "@/features/admin/actions";
import { DEFAULT_TEMPLATES } from "@/features/notifications/templates";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Marketing" };
const PLACEMENT: Record<string, string> = { HOME_HERO: "Home (destaque)", HOME_STRIP: "Home (faixa)", OFFERS: "Página de ofertas", POPUP: "Pop-up" };

export default async function AdminMarketing({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  await requirePermissionPage("admin:marketing", "/admin/marketing");
  const { template } = await searchParams;
  const [banners, campaigns, subs, reviews, custom] = await Promise.all([
    db.banner.findMany({ orderBy: [{ placement: "asc" }, { sort: "asc" }] }),
    db.campaign.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    db.newsletterSubscriber.groupBy({ by: ["status"], _count: true }),
    db.review.findMany({ where: { status: "PENDING" }, include: { hotel: { select: { name: true } }, activity: { select: { title: true } } }, orderBy: { createdAt: "asc" }, take: 30 }),
    template ? db.notificationTemplate.findUnique({ where: { key: template } }) : null,
  ]);
  const tpl = template ? DEFAULT_TEMPLATES[template] : null;
  return (
    <>
      <AdminTitle title="Marketing" description={`Newsletter: ${subs.find((s) => s.status === "CONFIRMED")?._count ?? 0} inscritos confirmados · ${subs.find((s) => s.status === "PENDING")?._count ?? 0} pendentes`} />
      <Panel title="Banners e pop-ups">
        <DataTable rows={banners} rowKey={(b) => b.id} columns={[{ header: "Local", cell: (b) => PLACEMENT[b.placement] }, { header: "Título", cell: (b) => b.title }, { header: "Link", cell: (b) => b.linkUrl }, { header: "Status", cell: (b) => <ActionButton action={toggleActiveAction} payload={{ entity: "banner", id: b.id, active: !b.active }}>{b.active ? "Desativar" : "Ativar"}</ActionButton> }]} />
        <ActionForm action={saveBannerAction} submitLabel="Criar banner" resetOnSuccess className="mt-4">
          <Grid cols={3}><S name="placement" label="Local" options={Object.entries(PLACEMENT)} /><T name="title" label="Título" required /><T name="subtitle" label="Subtítulo" /></Grid>
          <Grid cols={4}><T name="linkUrl" label="Link (/...)" value="/ofertas" required /><T name="ctaLabel" label="Texto do botão" value="Ver ofertas" required /><T name="startsAt" label="Início" type="date" /><T name="endsAt" label="Fim" type="date" /></Grid>
          <ImageUploader name="imageUrl" label="Imagem (opcional)" />
          <C name="active" label="Ativo" checked />
        </ActionForm>
      </Panel>
      <Panel title="Campanhas de e-mail (newsletter)">
        <ul className="mb-4 space-y-2 text-sm">{campaigns.map((c) => <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line p-3"><span><strong>{c.name}</strong> · {c.subject} · {c.status === "SENT" ? `enviada para ${c.sentCount} em ${c.sentAt ? formatDateTime(c.sentAt) : ""}` : c.status === "SENDING" ? `enviando (${c.sentCount})` : "rascunho"}</span>{c.status === "DRAFT" ? <ActionButton action={sendCampaignAction} payload={{ id: c.id }} confirm="Enviar para todos os inscritos confirmados?" variant="primary">Enviar</ActionButton> : null}</li>)}</ul>
        <ActionForm action={saveCampaignAction} submitLabel="Salvar rascunho" resetOnSuccess>
          <Grid cols={3}><T name="name" label="Nome interno" required /><T name="subject" label="Assunto" required /><T name="ctaUrl" label="Link do botão (/...)" /></Grid>
          <A name="body" label="Mensagem" rows={5} required />
        </ActionForm>
      </Panel>
      <Panel title="Templates de notificação">
        <div className="mb-3 flex flex-wrap gap-2 text-xs">{Object.keys(DEFAULT_TEMPLATES).map((k) => <a key={k} href={`/admin/marketing?template=${k}`} className="rounded-full border border-line-strong px-3 py-1 hover:border-brand-600">{k}</a>)}</div>
        {template && tpl ? (
          <ActionForm action={saveTemplateAction} submitLabel="Salvar template">
            <input type="hidden" name="key" value={template} />
            <T name="subject" label="Assunto" value={custom?.subject ?? tpl.subject} required />
            <A name="body" label="Corpo" value={custom?.body ?? tpl.body} rows={6} required hint="Variáveis entre chaves duplas, ex.: {{name}}, {{orderNumber}}." />
            <C name="active" label="Usar este texto (desmarque para voltar ao padrão)" checked={custom?.active ?? true} />
          </ActionForm>
        ) : <p className="text-sm text-fg-muted">Escolha um template para editar.</p>}
      </Panel>
      <Panel title={`Avaliações aguardando moderação (${reviews.length})`}>
        <ul className="space-y-2 text-sm">{reviews.map((r) => <li key={r.id} className="rounded-card border border-line p-3"><p><strong>{r.rating}/5</strong> · {r.hotel?.name ?? r.activity?.title} · {r.authorName}</p>{r.title ? <p className="font-medium">{r.title}</p> : null}<p className="text-fg-muted">{r.body}</p><div className="mt-2 flex gap-2"><ActionButton action={moderateReviewAction} payload={{ id: r.id, status: "PUBLISHED" }} variant="primary">Publicar</ActionButton><ActionButton action={moderateReviewAction} payload={{ id: r.id, status: "REJECTED" }}>Rejeitar</ActionButton></div></li>)}{!reviews.length ? <li className="text-fg-muted">Nada pendente.</li> : null}</ul>
      </Panel>
    </>
  );
}
