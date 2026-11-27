import type { Metadata } from "next";
import { BedDouble } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { getCurrentUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { runSearch } from "@/features/search/service";
import { HOTEL_AMENITIES, PROPERTY_TYPE_LABELS, facet, filterHotels, groupHotels, sortHotels } from "@/features/search/filters";
import { HotelOfferCard, ProviderNotice } from "@/features/search/components/offer-cards";
import { FiltersForm, ResultsLayout, SearchError, SortBar } from "@/features/search/components/results-layout";
import { SearchSummary } from "@/features/search/components/landing";
import { HotelSearchForm } from "@/features/search/components/search-forms";
import { PriceAlertButton } from "@/features/alerts/components/price-alert-button";
import { hotelParamsFromUrl, issuesToMessages } from "@/features/travel/search-params";
import { shortDay } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Resultados de hospedagens", robots: { index: false } };
type SP = Record<string, string | string[] | undefined>;

export default async function HotelResultsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const parsed = hotelParamsFromUrl(sp);
  if (!parsed.success) return <SearchError messages={issuesToMessages(parsed.error)}><HotelSearchForm /></SearchError>;
  const p = parsed.data;
  const user = await getCurrentUser();
  const [result, dest] = await Promise.all([runSearch("HOTEL", p, { userId: user?.id }), db.destination.findFirst({ where: { slug: p.destination.toLowerCase() }, select: { name: true } })]);
  const label = dest?.name ?? p.destination;
  const groups = groupHotels(sortHotels(filterHotels(result.offers, sp), Array.isArray(sp.ordem) ? sp.ordem[0] : sp.ordem));
  const guests = p.adults + p.childAges.length;
  return (
    <ResultsLayout
      summary={<SearchSummary title={`Hospedagens em ${label}`} detail={`${shortDay(p.checkIn)} – ${shortDay(p.checkOut)} · ${p.rooms} ${p.rooms === 1 ? "quarto" : "quartos"} · ${guests} ${guests === 1 ? "hóspede" : "hóspedes"}`} form={<HotelSearchForm initial={p} destinationLabel={label} />} />}
      filters={
        <FiltersForm
          action="/hospedagens/resultados"
          searchParams={sp}
          baseKeys={["destino", "entrada", "saida", "quartos", "adultos", "idades"]}
          groups={[
            { kind: "number", name: "precoMax", title: "Preço máximo da estadia", placeholder: "R$", suffix: "reais" },
            { kind: "checks", name: "estrelas", title: "Estrelas", options: [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} ${n === 1 ? "estrela" : "estrelas"}` })) },
            { kind: "radio", name: "nota", title: "Avaliação dos hóspedes", options: [{ value: "9", label: "Excelente: 9+" }, { value: "8", label: "Muito bom: 8+" }, { value: "7", label: "Bom: 7+" }] },
            { kind: "toggle", name: "cancelamento", title: "Política", label: "Cancelamento grátis" },
            { kind: "checks", name: "comodidades", title: "Comodidades", options: Object.entries(HOTEL_AMENITIES).map(([value, l]) => ({ value, label: l })) },
            { kind: "checks", name: "tipo", title: "Tipo de hospedagem", options: facet(result.offers, (o) => o.details.propertyType).map(([value, count]) => ({ value, label: PROPERTY_TYPE_LABELS[value] ?? value, count })) },
            { kind: "number", name: "distancia", title: "Distância do centro", placeholder: "Ex.: 5", suffix: "km" },
          ]}
        />
      }
    >
      <ProviderNotice providers={result.providers} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SortBar action="/hospedagens/resultados" searchParams={sp} count={groups.length} label="hospedagens disponíveis" options={[{ value: "preco", label: "Menor preço" }, { value: "avaliacao", label: "Melhor avaliação" }, { value: "estrelas", label: "Mais estrelas" }, { value: "distancia", label: "Mais perto do centro" }]} />
        <PriceAlertButton vertical="HOTEL" destination={p.destination} departDate={p.checkIn} returnDate={p.checkOut} adults={p.adults} loggedIn={Boolean(user)} />
      </div>
      {groups.length ? (
        groups.slice(0, 50).map(({ best, options }) => (
          <HotelOfferCard key={best.id} offer={best} options={options} searchId={result.searchId} detailHref={best.details.hotelSlug ? `/hospedagens/${best.details.hotelSlug}?${new URLSearchParams({ entrada: p.checkIn, saida: p.checkOut, quartos: String(p.rooms), adultos: String(p.adults), ...(p.childAges.length ? { idades: p.childAges.join(",") } : {}) })}` : `/hospedagens/oferta?busca=${result.searchId}&oferta=${encodeURIComponent(best.id)}`} />
        ))
      ) : (
        <EmptyState icon={<BedDouble className="size-8" />} title={result.offers.length ? "Nenhuma hospedagem com esses filtros" : "Nenhuma hospedagem disponível"} description={result.offers.length ? "Remova alguns filtros para ver mais opções." : "Tente outras datas ou um destino próximo."} />
      )}
    </ResultsLayout>
  );
}
