import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/server/db";
import { runSearch } from "@/features/search/service";
import { carSearchSchema, flightSearchSchema, hotelSearchSchema } from "@/features/travel/search-params";
import { groupHotels } from "@/features/search/filters";
import { CarOfferCard, FlightOfferCard, HotelOfferCard, ProviderNotice } from "@/features/search/components/offer-cards";
import { PackageSearchForm } from "@/features/packages/components/package-form";
import { getCartView } from "@/features/cart/service";
import { formatBRL } from "@/lib/money";
import { VERTICAL_LABELS } from "@/features/travel/types";
import { shortDay } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Montar pacote", robots: { index: false } };

export default async function PackageBuilderPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const origin = sp.origem?.toUpperCase() ?? "";
  const destination = sp.destino?.toUpperCase() ?? "";
  const adults = Number(sp.adultos ?? 2);
  const flightP = flightSearchSchema.safeParse({ tripType: "roundtrip", slices: [{ origin, destination, date: sp.ida ?? "" }, { origin: destination, destination: origin, date: sp.volta ?? "" }], adults, children: 0, infants: 0, cabin: "economy" });
  if (!flightP.success) return <div className="container-page py-8"><p className="mb-4 rounded-card bg-warning-50 p-4 text-sm text-warning-700">{flightP.error.issues[0]?.message ?? "Revise os dados do pacote."}</p><PackageSearchForm /></div>;
  const airport = await db.airport.findUnique({ where: { iata: destination }, select: { city: true } });
  const dest = await db.destination.findFirst({ where: { OR: [{ airportIata: destination }, { name: { equals: airport?.city ?? "", mode: "insensitive" } }] }, select: { slug: true, name: true } });
  const city = dest?.slug ?? airport?.city ?? destination;
  const rooms = Math.max(1, Math.ceil(adults / 2));
  const hotelP = hotelSearchSchema.safeParse({ destination: city, checkIn: sp.ida, checkOut: sp.volta, rooms, adults, childAges: [] });
  const carP = sp.carro === "1" ? carSearchSchema.safeParse({ pickupLocation: destination, pickupAt: `${sp.ida}T14:00`, dropoffAt: `${sp.volta}T10:00`, driverAge: 30 }) : null;
  const [flights, hotels, cars, cart] = await Promise.all([
    runSearch("FLIGHT", flightP.data),
    hotelP.success ? runSearch("HOTEL", hotelP.data) : null,
    carP?.success ? runSearch("CAR", carP.data) : null,
    getCartView(),
  ]);
  const hotelGroups = hotels ? groupHotels(hotels.offers).slice(0, 6) : [];
  return (
    <div className="container-page grid gap-6 py-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-8">
        <div>
          <h1 className="font-display text-3xl font-semibold text-brand-950">Seu pacote para {dest?.name ?? airport?.city ?? destination}</h1>
          <p className="text-sm text-fg-muted">{shortDay(sp.ida!)} – {shortDay(sp.volta!)} · {adults} adulto(s). Escolha um item de cada etapa; o desconto de pacote aparece no resumo quando aplicável.</p>
        </div>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">1. Voo de ida e volta</h2>
          <ProviderNotice providers={flights.providers} />
          {flights.offers.slice(0, 5).map((o) => <FlightOfferCard key={o.id} offer={o} searchId={flights.searchId} />)}
          {!flights.offers.length ? <p className="text-sm text-fg-muted">Nenhum voo encontrado para essas datas.</p> : null}
          <Link href={`/passagens/resultados?tipo=ida-volta&origem=${origin}&destino=${destination}&ida=${sp.ida}&volta=${sp.volta}&adultos=${adults}&classe=economica`} className="text-sm font-semibold text-brand-700 underline">Ver todos os voos com filtros</Link>
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">2. Hospedagem</h2>
          {hotels ? <ProviderNotice providers={hotels.providers} /> : null}
          {hotelGroups.map(({ best, options }) => <HotelOfferCard key={best.id} offer={best} options={options} searchId={hotels!.searchId} detailHref={best.details.hotelSlug ? `/hospedagens/${best.details.hotelSlug}?entrada=${sp.ida}&saida=${sp.volta}&quartos=${rooms}&adultos=${adults}` : `/hospedagens/oferta?busca=${hotels!.searchId}&oferta=${encodeURIComponent(best.id)}`} />)}
          {!hotelGroups.length ? <p className="text-sm text-fg-muted">Nenhuma hospedagem encontrada para o destino.</p> : null}
          <Link href={`/hospedagens/resultados?destino=${encodeURIComponent(city)}&entrada=${sp.ida}&saida=${sp.volta}&quartos=${rooms}&adultos=${adults}`} className="text-sm font-semibold text-brand-700 underline">Ver todas as hospedagens</Link>
        </section>
        {cars ? (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">3. Carro</h2>
            {cars.offers.slice(0, 4).map((o) => <CarOfferCard key={o.id} offer={o} searchId={cars.searchId} />)}
          </section>
        ) : null}
        <section className="rounded-panel border border-line bg-surface p-4 text-sm">
          <p className="font-semibold">Quer completar com passeios ou seguro?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href={`/passeios/resultados?destino=${encodeURIComponent(city)}&adultos=${adults}`} className="rounded-full border border-line-strong px-3 py-1.5 font-semibold hover:border-brand-600">Passeios no destino</Link>
            <Link href={`/seguro-viagem`} className="rounded-full border border-line-strong px-3 py-1.5 font-semibold hover:border-brand-600">Seguro viagem</Link>
            <Link href={`/transfers`} className="rounded-full border border-line-strong px-3 py-1.5 font-semibold hover:border-brand-600">Transfer</Link>
          </div>
        </section>
      </div>
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="space-y-3 rounded-panel border border-line bg-surface p-5 shadow-card">
          <h2 className="font-semibold">Resumo do pacote</h2>
          {cart.items.length ? (
            <ul className="space-y-2 text-sm">
              {cart.items.map((i) => <li key={i.id} className="flex justify-between gap-2"><span className="truncate"><span className="text-xs text-fg-muted">{VERTICAL_LABELS[i.vertical]}</span><br />{i.title}</span><span className="tabular">{formatBRL(i.priceCents)}</span></li>)}
            </ul>
          ) : <p className="text-sm text-fg-muted">Adicione voo e hospedagem para montar o pacote.</p>}
          {cart.totals.bundleDiscountCents ? <p className="flex justify-between text-sm font-semibold text-success-700"><span>{cart.totals.bundleName}</span><span>−{formatBRL(cart.totals.bundleDiscountCents)}</span></p> : null}
          <p className="flex justify-between border-t border-line pt-3 font-bold"><span>Total</span><span className="tabular">{formatBRL(cart.totals.totalCents)}</span></p>
          <Link href="/carrinho" className="flex h-11 items-center justify-center rounded-field bg-coral-600 font-semibold text-white hover:bg-coral-700">Ir para o carrinho</Link>
        </div>
      </aside>
    </div>
  );
}
