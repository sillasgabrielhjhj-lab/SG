import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarHeart, Plane } from "lucide-react";
import { getDestination } from "@/features/catalog/queries";
import { DestinationVisual } from "@/components/travel/destination-art";
import { DealCard, SectionTitle } from "@/components/travel/cards";
import { JsonLd } from "@/components/travel/json-ld";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { HotelSearchForm } from "@/features/search/components/search-forms";
import { DemoBadge, Stars } from "@/features/search/components/offer-cards";
import { formatBRL } from "@/lib/money";
import { resolveAppUrl } from "@/lib/app-url";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await getDestination((await params).slug);
  if (!d) return { title: "Destino não encontrado" };
  return { title: d.seoTitle ?? `${d.name}: hotéis, passagens e passeios`, description: d.seoDescription ?? d.summary, alternates: { canonical: `/destinos/${d.slug}` }, openGraph: { title: d.name, description: d.summary, images: d.imageUrl ? [d.imageUrl] : undefined } };
}

export default async function DestinationPage({ params }: Props) {
  const d = await getDestination((await params).slug);
  if (!d) notFound();
  return (
    <>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "TouristDestination", name: d.name, description: d.summary, url: `${resolveAppUrl()}/destinos/${d.slug}`, ...(d.lat != null ? { geo: { "@type": "GeoCoordinates", latitude: d.lat, longitude: d.lng } } : {}) }} />
      <section className="relative h-[46vh] min-h-80 overflow-hidden bg-brand-900 text-white">
        <DestinationVisual slug={d.slug} theme={d.artTheme} imageUrl={d.imageUrl} alt={d.name} sizes="100vw" priority />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-950/90 via-brand-950/30 to-transparent" />
        <div className="container-page relative flex h-full flex-col justify-end pb-8">
          <Breadcrumbs items={[{ label: "Início", href: "/" }, { label: "Destinos", href: "/destinos" }, { label: d.name }]} className="text-white/80 [&_a]:text-white/80" />
          <h1 className="mt-2 font-display text-5xl font-semibold">{d.name}</h1>
          <p className="mt-2 max-w-2xl text-white/85">{d.summary}</p>
        </div>
      </section>
      <div className="container-page grid gap-8 py-8 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-8">
          <section><p className="leading-relaxed whitespace-pre-line text-fg-muted">{d.description}</p></section>
          {d.hotels.length ? (
            <section>
              <SectionTitle title={`Onde ficar em ${d.name}`} />
              <div className="grid gap-3 sm:grid-cols-2">
                {d.hotels.map((h) => (
                  <Link key={h.id} href={`/hospedagens/${h.slug}`} className="rounded-panel border border-line bg-surface p-4 hover-lift">
                    <div className="flex items-center gap-2"><Stars n={h.stars} /><DemoBadge show={h.isDemo} /></div>
                    <p className="mt-1 font-semibold">{h.name}</p>
                    <p className="text-xs text-fg-muted">{h.summary}</p>
                    {h.rooms[0] ? <p className="mt-2 text-sm">Diárias a partir de <strong>{formatBRL(Math.min(...h.rooms.map((r) => r.baseRateCents)))}</strong></p> : null}
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
          {d.activities.length ? (
            <section>
              <SectionTitle title="O que fazer" />
              <div className="grid gap-3 sm:grid-cols-2">
                {d.activities.map((a) => (
                  <Link key={a.id} href={`/passeios/${a.slug}`} className="rounded-panel border border-line bg-surface p-4 hover-lift">
                    <p className="font-semibold">{a.title} <DemoBadge show={a.isDemo} /></p>
                    <p className="text-xs text-fg-muted">{a.summary}</p>
                    <p className="mt-2 text-sm">A partir de <strong>{formatBRL(a.adultPriceCents)}</strong></p>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
          {d.deals.length ? <section><SectionTitle title="Ofertas para este destino" /><div className="grid gap-3 sm:grid-cols-2">{d.deals.map((deal) => <DealCard key={deal.id} deal={{ ...deal, destination: { slug: d.slug, name: d.name, artTheme: d.artTheme, imageUrl: d.imageUrl }, coupon: null }} />)}</div></section> : null}
        </div>
        <aside className="space-y-4">
          <div className="rounded-panel border border-line bg-surface p-4 text-sm">
            {d.bestSeason ? <p className="flex gap-2"><CalendarHeart className="size-5 shrink-0 text-coral-600" aria-hidden /><span><strong>Melhor época:</strong> {d.bestSeason}</span></p> : null}
            {d.airportIata ? <p className="mt-3 flex gap-2"><Plane className="size-5 shrink-0 text-brand-600" aria-hidden /><span><strong>Aeroporto:</strong> {d.airportIata} · <Link className="font-semibold text-brand-700 underline" href={`/passagens?destino=${d.airportIata}`}>buscar voos</Link></span></p> : null}
          </div>
          <div className="rounded-panel border border-line bg-surface p-4">
            <p className="mb-3 font-semibold">Hospedagens em {d.name}</p>
            <div className="[&_form]:grid-cols-1 [&_form]:lg:grid-cols-1"><HotelSearchForm initial={{ destination: d.slug }} destinationLabel={d.name} /></div>
          </div>
        </aside>
      </div>
    </>
  );
}
