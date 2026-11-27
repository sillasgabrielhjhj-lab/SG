import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, Languages, MapPin } from "lucide-react";
import { getActivityBySlug } from "@/features/catalog/queries";
import { runSearch } from "@/features/search/service";
import { activitySearchSchema } from "@/features/travel/search-params";
import { ACTIVITY_CATEGORY_LABELS } from "@/features/travel/labels";
import { DemoBadge, PriceBlock } from "@/features/search/components/offer-cards";
import { AddToCartButton } from "@/features/search/components/add-to-cart";
import { DestinationArt } from "@/components/travel/destination-art";
import { MapEmbed } from "@/components/travel/map-embed";
import { JsonLd } from "@/components/travel/json-ld";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { FavoriteButton } from "@/features/account/components/favorite-button";
import { formatBRL } from "@/lib/money";
import { duration, hhmm, shortDay } from "@/lib/travel-format";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const a = await getActivityBySlug((await params).slug);
  return a ? { title: `${a.title} — ${a.destination.name}`, description: a.summary, alternates: { canonical: `/passeios/${a.slug}` }, robots: a.isDemo ? { index: false } : undefined } : { title: "Passeio não encontrado" };
}

export default async function ActivityPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const a = await getActivityBySlug(slug);
  if (!a) notFound();
  const sp = await searchParams;
  const parsed = activitySearchSchema.safeParse({ destination: a.destination.slug, date: sp.data || undefined, adults: sp.adultos ?? 2, children: sp.criancas ?? 0, activitySlug: a.slug });
  const result = parsed.success ? await runSearch("ACTIVITY", parsed.data) : null;
  const sessions = (result?.offers ?? []).filter((o) => o.vertical === "ACTIVITY");
  return (
    <div className="container-page space-y-6 py-6">
      <JsonLd data={{ "@context": "https://schema.org", "@type": "TouristTrip", name: a.title, description: a.summary, touristType: ACTIVITY_CATEGORY_LABELS[a.category], offers: { "@type": "Offer", price: (a.adultPriceCents / 100).toFixed(2), priceCurrency: "BRL" } }} />
      <Breadcrumbs items={[{ label: "Início", href: "/" }, { label: "Passeios", href: "/passeios" }, { label: a.destination.name, href: `/destinos/${a.destination.slug}` }, { label: a.title }]} />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <div className="relative aspect-[16/7] overflow-hidden rounded-panel">{a.images[0] ? <img src={a.images[0]} alt={a.title} className="size-full object-cover" /> : <DestinationArt slug={a.slug} theme={a.destination.artTheme} />}</div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex gap-2"><Badge tone="brand" size="xs">{ACTIVITY_CATEGORY_LABELS[a.category]}</Badge><DemoBadge show={a.isDemo} /></div>
              <h1 className="mt-1 font-display text-3xl font-semibold text-brand-950">{a.title}</h1>
              <div className="mt-2 flex flex-wrap gap-4 text-sm text-fg-muted">
                <span className="flex items-center gap-1"><Clock className="size-4" aria-hidden /> {duration(a.durationMinutes)}</span>
                <span className="flex items-center gap-1"><MapPin className="size-4" aria-hidden /> {a.meetingPoint}</span>
                <span className="flex items-center gap-1"><Languages className="size-4" aria-hidden /> {a.languages.join(", ")}</span>
              </div>
            </div>
            <FavoriteButton targetType="ACTIVITY" targetId={a.id} />
          </div>
          <p className="text-sm leading-relaxed whitespace-pre-line text-fg-muted">{a.description}</p>
          <section><h2 className="mb-2 font-semibold">O que está incluído</h2><ul className="space-y-1 text-sm">{a.included.map((i) => <li key={i} className="flex gap-2"><CheckCircle2 className="size-4 text-success-600" aria-hidden /> {i}</li>)}</ul></section>
          <section><h2 className="mb-2 font-semibold">Regras</h2><p className="text-sm text-fg-muted">{a.rules}{a.minAge ? ` Idade mínima: ${a.minAge} anos.` : ""} Cancelamento grátis até {a.freeCancellationHours}h antes.</p></section>
          {a.lat != null && a.lng != null ? <MapEmbed lat={a.lat} lng={a.lng} label={a.title} /> : null}
          <section>
            <h2 className="mb-2 font-semibold">Avaliações</h2>
            {a.reviews.length ? a.reviews.map((r) => <p key={r.id} className="mb-2 rounded-card border border-line p-3 text-sm"><strong>{r.rating}/5 · {r.authorName}</strong><br />{r.body}</p>) : <p className="text-sm text-fg-muted">Ainda sem avaliações publicadas.</p>}
          </section>
        </div>
        <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-panel border border-line bg-surface p-5 shadow-card">
            <p className="text-sm text-fg-muted">Adulto a partir de</p>
            <p className="text-2xl font-bold tabular">{formatBRL(a.adultPriceCents)}</p>
            {a.childPriceCents ? <p className="text-xs text-fg-muted">Criança: {formatBRL(a.childPriceCents)}</p> : null}
            <form method="get" className="mt-4 grid grid-cols-3 gap-2 text-xs">
              <label className="col-span-3 font-semibold">Data<input type="date" name="data" defaultValue={sp.data} className="mt-1 h-10 w-full rounded-field border border-line-strong px-2 text-sm" /></label>
              <label className="font-semibold">Adultos<input type="number" name="adultos" min={1} max={20} defaultValue={sp.adultos ?? 2} className="mt-1 h-10 w-full rounded-field border border-line-strong px-2 text-sm" /></label>
              <label className="font-semibold">Crianças<input type="number" name="criancas" min={0} max={10} defaultValue={sp.criancas ?? 0} className="mt-1 h-10 w-full rounded-field border border-line-strong px-2 text-sm" /></label>
              <button type="submit" className="self-end rounded-field bg-brand-700 py-2.5 text-sm font-semibold text-white">Ver</button>
            </form>
            {!parsed.success ? <p className="mt-2 text-xs text-danger-700">{parsed.error.issues[0]?.message}</p> : null}
          </div>
          <div className="max-h-[28rem] space-y-2 overflow-y-auto">
            {sessions.length ? sessions.slice(0, 30).map((o) => o.vertical === "ACTIVITY" && (
              <div key={o.id} className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-3">
                <div className="text-sm"><p className="font-semibold">{shortDay(o.details.startsAt)} · {hhmm(o.details.startsAt)}</p><p className="text-xs text-fg-muted">{o.details.remaining} vagas</p></div>
                <div className="text-right"><PriceBlock offer={o} /><div className="mt-1"><AddToCartButton searchId={result!.searchId} offerId={o.id} label="Reservar" size="sm" /></div></div>
              </div>
            )) : <p className="rounded-card bg-surface-muted p-3 text-sm text-fg-muted">Sem horários disponíveis para os critérios escolhidos.</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
