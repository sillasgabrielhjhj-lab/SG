import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Clock, MapPin, ScrollText } from "lucide-react";
import { getHotelBySlug } from "@/features/catalog/queries";
import { runSearch } from "@/features/search/service";
import { hotelParamsFromUrl } from "@/features/travel/search-params";
import { HotelSearchForm } from "@/features/search/components/search-forms";
import { DemoBadge, PriceBlock, Stars } from "@/features/search/components/offer-cards";
import { AddToCartButton } from "@/features/search/components/add-to-cart";
import { HOTEL_AMENITIES, PROPERTY_TYPE_LABELS } from "@/features/search/filters";
import { DestinationArt } from "@/components/travel/destination-art";
import { MapEmbed } from "@/components/travel/map-embed";
import { JsonLd } from "@/components/travel/json-ld";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Badge } from "@/components/ui/badge";
import { FavoriteButton } from "@/features/account/components/favorite-button";
import { formatBRL } from "@/lib/money";
import { formatDate } from "@/lib/format";
import { resolveAppUrl } from "@/lib/app-url";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const hotel = await getHotelBySlug((await params).slug);
  if (!hotel) return { title: "Hospedagem não encontrada" };
  return { title: hotel.seoTitle ?? `${hotel.name} — ${hotel.destination.name}`, description: hotel.seoDescription ?? hotel.summary, alternates: { canonical: `/hospedagens/${hotel.slug}` }, robots: hotel.isDemo ? { index: false } : undefined, openGraph: { images: hotel.images[0] ? [hotel.images[0]] : undefined } };
}

export default async function HotelPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const hotel = await getHotelBySlug(slug);
  if (!hotel) notFound();
  const sp = await searchParams;
  const hasDates = Boolean(sp.entrada && sp.saida);
  const parsed = hasDates ? hotelParamsFromUrl({ ...sp, destino: hotel.destination.slug, hotel: hotel.slug }) : null;
  const result = parsed?.success ? await runSearch("HOTEL", parsed.data) : null;
  const minRate = hotel.rooms[0]?.baseRateCents;
  return (
    <div className="container-page space-y-6 py-6">
      <JsonLd data={{ "@context": "https://schema.org", "@type": hotel.type === "HOSTEL" ? "Hostel" : hotel.type === "RESORT" ? "Resort" : "Hotel", name: hotel.name, description: hotel.summary, address: hotel.address, starRating: { "@type": "Rating", ratingValue: hotel.stars }, url: `${resolveAppUrl()}/hospedagens/${hotel.slug}`, ...(hotel.lat != null ? { geo: { "@type": "GeoCoordinates", latitude: hotel.lat, longitude: hotel.lng } } : {}), ...(!hotel.isDemo && hotel.ratingCount > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: hotel.ratingAvg, reviewCount: hotel.ratingCount, bestRating: 5 } } : {}) }} />
      <Breadcrumbs items={[{ label: "Início", href: "/" }, { label: "Hospedagens", href: "/hospedagens" }, { label: hotel.destination.name, href: `/destinos/${hotel.destination.slug}` }, { label: hotel.name }]} />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2"><Stars n={hotel.stars} /><Badge tone="brand" size="xs">{PROPERTY_TYPE_LABELS[hotel.type]}</Badge><DemoBadge show={hotel.isDemo} /></div>
          <h1 className="mt-1 font-display text-3xl font-semibold text-brand-950 sm:text-4xl">{hotel.name}</h1>
          <p className="mt-1 flex items-center gap-1 text-sm text-fg-muted"><MapPin className="size-4" aria-hidden /> {hotel.address}</p>
        </div>
        <div className="flex items-center gap-3">
          {minRate ? <p className="text-right text-sm text-fg-muted">Diárias a partir de<br /><strong className="text-2xl text-brand-950 tabular">{formatBRL(minRate)}</strong></p> : null}
          <FavoriteButton targetType="HOTEL" targetId={hotel.id} />
        </div>
      </header>
      <section aria-label="Galeria de fotos" className="grid h-64 grid-cols-4 grid-rows-2 gap-2 overflow-hidden rounded-panel sm:h-96">
        {(hotel.images.length ? hotel.images.slice(0, 5) : [null, null, null]).map((src, i) => (
          <div key={i} className={i === 0 ? "col-span-4 row-span-2 sm:col-span-2" : "hidden sm:block"}>
            {src ? <img src={src} alt={`${hotel.name} — foto ${i + 1}`} className="size-full object-cover" loading={i ? "lazy" : "eager"} /> : <DestinationArt slug={`${hotel.slug}-${i}`} theme={hotel.destination.artTheme} />}
          </div>
        ))}
      </section>

      <section id="disponibilidade" className="rounded-panel border border-line bg-surface p-4 shadow-card sm:p-5">
        <h2 className="mb-3 text-lg font-semibold">Disponibilidade e preços</h2>
        <HotelSearchForm path={`/hospedagens/${hotel.slug}`} fixedHotel={hotel.slug} initial={parsed?.success ? parsed.data : { destination: hotel.destination.slug }} destinationLabel={hotel.destination.name} />
        {parsed && !parsed.success ? <p className="mt-3 text-sm text-danger-700">{parsed.error.issues[0]?.message}</p> : null}
        {result ? (
          result.offers.length ? (
            <div className="mt-4 divide-y divide-line rounded-card border border-line">
              {result.offers.map((o) => o.vertical === "HOTEL" && (
                <div key={o.id} className="grid gap-3 p-4 sm:grid-cols-[1fr_auto_12rem] sm:items-center">
                  <div>
                    <p className="font-semibold">{o.details.room.name}</p>
                    <p className="text-xs text-fg-muted">{o.details.room.beds} · até {o.details.room.maxAdults} adultos · {o.details.board}</p>
                    <p className={o.refundable ? "text-xs text-success-700" : "text-xs text-fg-muted"}>{o.cancellationPolicy}</p>
                  </div>
                  <PriceBlock offer={o} perLabel="por hóspede" />
                  <AddToCartButton searchId={result.searchId} offerId={o.id} label="Reservar" fullWidth />
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-card bg-warning-50 p-3 text-sm text-warning-700">Sem quartos disponíveis para essas datas e ocupação. Tente outras datas.</p>
          )
        ) : null}
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <section><h2 className="mb-2 text-lg font-semibold">Sobre a hospedagem</h2><p className="text-sm leading-relaxed whitespace-pre-line text-fg-muted">{hotel.description}</p></section>
          <section>
            <h2 className="mb-2 text-lg font-semibold">Comodidades</h2>
            <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">{hotel.amenities.map((a) => <li key={a} className="rounded-field bg-surface-muted px-3 py-2">{HOTEL_AMENITIES[a] ?? a}</li>)}</ul>
          </section>
          <section>
            <h2 className="mb-2 text-lg font-semibold">Tipos de quarto</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {hotel.rooms.map((r) => (
                <div key={r.id} className="rounded-panel border border-line bg-surface p-4">
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-xs text-fg-muted">{r.beds} · até {r.maxAdults} adultos{r.maxChildren ? ` e ${r.maxChildren} crianças` : ""}{r.sizeM2 ? ` · ${r.sizeM2} m²` : ""}</p>
                  <p className="mt-1 text-xs">{r.breakfastIncluded ? "Café da manhã incluído" : "Sem café da manhã"} · {r.refundable ? `Cancelamento grátis até ${r.freeCancellationDays} dias antes` : "Não reembolsável"}</p>
                  <p className="mt-2 text-sm">Diárias a partir de <strong className="tabular">{formatBRL(r.baseRateCents)}</strong></p>
                </div>
              ))}
            </div>
          </section>
          {hotel.lat != null && hotel.lng != null ? <MapEmbed lat={hotel.lat} lng={hotel.lng} label={hotel.name} /> : null}
          <section>
            <h2 className="mb-2 text-lg font-semibold">Avaliações</h2>
            {hotel.reviews.length ? (
              <ul className="space-y-3">{hotel.reviews.map((r) => <li key={r.id} className="rounded-panel border border-line bg-surface p-4 text-sm"><p className="font-semibold">{r.rating}/5 · {r.authorName} {r.isDemo ? <DemoBadge show /> : null}</p>{r.title ? <p className="font-medium">{r.title}</p> : null}<p className="text-fg-muted whitespace-pre-line">{r.body}</p><p className="mt-1 text-xs text-fg-subtle">{formatDate(r.createdAt)}</p></li>)}</ul>
            ) : <p className="text-sm text-fg-muted">Ainda não há avaliações publicadas. Hóspedes com reserva concluída podem avaliar em Minhas viagens.</p>}
          </section>
        </div>
        <aside className="space-y-3">
          <div className="rounded-panel border border-line bg-surface p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold"><Clock className="size-4 text-brand-600" aria-hidden /> Horários</p>
            <p className="mt-1 text-fg-muted">Check-in a partir das {hotel.checkInTime} · Check-out até {hotel.checkOutTime}</p>
          </div>
          <div className="rounded-panel border border-line bg-surface p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold"><ScrollText className="size-4 text-brand-600" aria-hidden /> Regras e cancelamento</p>
            <p className="mt-1 text-fg-muted">{hotel.cancellationPolicy}</p>
            {hotel.houseRules ? <p className="mt-2 text-fg-muted">{hotel.houseRules}</p> : null}
            <p className="mt-2 text-fg-muted">{hotel.instantConfirmation ? "Confirmação imediata após o pagamento." : "Reserva sob confirmação do estabelecimento (até 24h)."}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
