import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, Clock, MapPin } from "lucide-react";
import { getOfferFromSearch } from "@/features/search/service";
import { DemoBadge, PriceBlock, Stars } from "@/features/search/components/offer-cards";
import { AddToCartButton } from "@/features/search/components/add-to-cart";
import { HOTEL_AMENITIES, PROPERTY_TYPE_LABELS } from "@/features/search/filters";
import { MapEmbed } from "@/components/travel/map-embed";
import { longDay } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Detalhes da hospedagem", robots: { index: false } };

/** Detalhe de uma tarifa de hotel de fornecedor externo (dados da cotação em cache). */
export default async function HotelOfferPage({ searchParams }: { searchParams: Promise<{ busca?: string; oferta?: string }> }) {
  const { busca, oferta } = await searchParams;
  const offer = busca && oferta ? await getOfferFromSearch(busca, oferta) : null;
  if (!offer || offer.vertical !== "HOTEL") {
    if (busca && oferta) return <div className="container-page py-12 text-center"><p className="text-lg font-semibold">Esta cotação expirou.</p><Link href="/hospedagens" className="mt-3 inline-block font-semibold text-brand-700 underline">Fazer nova busca</Link></div>;
    notFound();
  }
  const d = offer.details;
  return (
    <div className="container-page grid gap-6 py-8 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-5">
        <div>
          <div className="flex flex-wrap items-center gap-2"><Stars n={d.stars} /><span className="text-xs font-semibold text-fg-muted">{PROPERTY_TYPE_LABELS[d.propertyType]}</span><DemoBadge show={offer.isDemo} /></div>
          <h1 className="font-display text-3xl font-semibold text-brand-950">{d.name}</h1>
          <p className="mt-1 flex items-center gap-1 text-sm text-fg-muted"><MapPin className="size-4" aria-hidden /> {d.address}</p>
        </div>
        <section className="rounded-panel border border-line bg-surface p-5">
          <h2 className="mb-3 font-semibold">Sua tarifa</h2>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-fg-muted">Quarto</dt><dd className="font-semibold">{d.room.name} · {d.room.beds}</dd></div>
            <div><dt className="text-fg-muted">Regime</dt><dd className="font-semibold">{d.board}</dd></div>
            <div><dt className="flex items-center gap-1 text-fg-muted"><CalendarDays className="size-4" aria-hidden /> Check-in</dt><dd className="font-semibold">{longDay(d.checkIn)}{d.checkInTime ? `, a partir das ${d.checkInTime}` : ""}</dd></div>
            <div><dt className="flex items-center gap-1 text-fg-muted"><Clock className="size-4" aria-hidden /> Check-out</dt><dd className="font-semibold">{longDay(d.checkOut)}{d.checkOutTime ? `, até ${d.checkOutTime}` : ""}</dd></div>
          </dl>
          <p className="mt-4 text-sm"><strong>Cancelamento:</strong> {offer.cancellationPolicy}</p>
          {d.amenities.length ? <p className="mt-2 text-sm text-fg-muted">Comodidades: {d.amenities.map((a) => HOTEL_AMENITIES[a] ?? a).join(", ")}</p> : null}
        </section>
        {d.lat != null && d.lng != null ? <MapEmbed lat={d.lat} lng={d.lng} label={d.name} /> : null}
      </div>
      <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
        <div className="space-y-4 rounded-panel border border-line bg-surface p-5 shadow-card">
          <p className="text-sm text-fg-muted">{d.nights} {d.nights === 1 ? "noite" : "noites"} · {d.rooms} {d.rooms === 1 ? "quarto" : "quartos"} · {d.adults + d.children} hóspedes</p>
          <PriceBlock offer={offer} perLabel="por hóspede" />
          <AddToCartButton searchId={busca!} offerId={offer.id} label="Reservar" fullWidth goToCart />
          <p className="text-xs text-fg-muted">Fornecedor: {offer.providerName}. Disponibilidade e preço são confirmados novamente antes do pagamento.</p>
        </div>
      </aside>
    </div>
  );
}
