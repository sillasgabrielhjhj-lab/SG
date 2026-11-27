import type { Metadata } from "next";
import { Suspense } from "react";
import { PlaneTakeoff } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { getCurrentUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { runSearch } from "@/features/search/service";
import { DAY_PERIODS, facet, filterFlights, sortFlights } from "@/features/search/filters";
import { FlightOfferCard, ProviderNotice } from "@/features/search/components/offer-cards";
import { FiltersForm, ResultsLayout, SearchError, SortBar } from "@/features/search/components/results-layout";
import { SearchSummary } from "@/features/search/components/landing";
import { FlightSearchForm } from "@/features/search/components/search-forms";
import { FlexibleDates } from "@/features/search/components/flexible-dates";
import { PriceAlertButton } from "@/features/alerts/components/price-alert-button";
import { flightParamsFromUrl, issuesToMessages } from "@/features/travel/search-params";
import { CABIN_LABELS } from "@/features/travel/types";
import { shortDay } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Resultados de voos", robots: { index: false } };
type SP = Record<string, string | string[] | undefined>;

export default async function FlightResultsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const parsed = flightParamsFromUrl(sp);
  if (!parsed.success) return <SearchError messages={issuesToMessages(parsed.error)}><FlightSearchForm /></SearchError>;
  const p = parsed.data;
  const user = await getCurrentUser();
  const [result, airports] = await Promise.all([runSearch("FLIGHT", p, { userId: user?.id }), db.airport.findMany({ where: { iata: { in: p.slices.flatMap((s) => [s.origin, s.destination]) } }, select: { iata: true, city: true } })]);
  const city = Object.fromEntries(airports.map((a) => [a.iata, `${a.city} (${a.iata})`]));
  const filtered = sortFlights(filterFlights(result.offers, sp), Array.isArray(sp.ordem) ? sp.ordem[0] : sp.ordem);
  const first = p.slices[0]!;
  const pax = p.adults + p.children + p.infants;
  const title = p.tripType === "multi" ? p.slices.map((s) => s.origin).concat(p.slices.at(-1)!.destination).join(" → ") : `${city[first.origin] ?? first.origin} → ${city[first.destination] ?? first.destination}`;
  const detail = `${p.tripType === "roundtrip" ? `${shortDay(first.date)} – ${shortDay(p.slices[1]!.date)}` : p.slices.map((s) => shortDay(s.date)).join(" · ")} · ${pax} ${pax === 1 ? "passageiro" : "passageiros"} · ${CABIN_LABELS[p.cabin]}`;
  const airlines = facet(result.offers, (o) => o.details.carriers.map((c) => c.code));
  const airlineName = Object.fromEntries(result.offers.flatMap((o) => o.details.carriers.map((c) => [c.code, c.name])));

  return (
    <ResultsLayout
      summary={
        <div className="space-y-3">
          <SearchSummary title={title} detail={detail} form={<FlightSearchForm initial={{ ...p, labels: city }} />} />
          {p.flexible && p.tripType !== "multi" ? (
            <Suspense fallback={<div className="h-20 skeleton rounded-panel" />}><FlexibleDates params={p} /></Suspense>
          ) : null}
        </div>
      }
      filters={
        <FiltersForm
          action="/passagens/resultados"
          searchParams={sp}
          baseKeys={["tipo", "origem", "destino", "ida", "volta", "trechos", "adultos", "criancas", "bebes", "classe", "flex"]}
          groups={[
            { kind: "checks", name: "escalas", title: "Escalas", options: [{ value: "0", label: "Voo direto" }, { value: "1", label: "1 escala" }, { value: "2", label: "2 ou mais" }] },
            { kind: "checks", name: "cia", title: "Companhias aéreas", options: airlines.map(([code, count]) => ({ value: code, label: airlineName[code] ?? code, count })) },
            { kind: "checks", name: "saida", title: "Horário de partida (ida)", options: DAY_PERIODS.map((d) => ({ value: d.value, label: d.label })) },
            { kind: "number", name: "duracaoMax", title: "Duração máxima por trecho", placeholder: "Ex.: 10", suffix: "horas" },
            { kind: "number", name: "precoMax", title: "Preço máximo (total)", placeholder: "R$", suffix: "reais" },
            { kind: "toggle", name: "bagagem", title: "Bagagem", label: "Com mala despachada" },
            { kind: "toggle", name: "reembolsavel", title: "Tarifa", label: "Somente reembolsáveis" },
          ]}
        />
      }
    >
      <ProviderNotice providers={result.providers} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SortBar action="/passagens/resultados" searchParams={sp} count={filtered.length} label="voos encontrados" options={[{ value: "preco", label: "Menor preço" }, { value: "duracao", label: "Menor duração" }, { value: "partida", label: "Partida mais cedo" }, { value: "recomendado", label: "Recomendados" }]} />
        {p.tripType !== "multi" ? <PriceAlertButton vertical="FLIGHT" origin={first.origin} destination={first.destination} departDate={first.date} returnDate={p.slices[1]?.date} adults={p.adults} loggedIn={Boolean(user)} /> : null}
      </div>
      {filtered.length ? (
        filtered.slice(0, 60).map((o) => <FlightOfferCard key={o.id} offer={o} searchId={result.searchId} />)
      ) : (
        <EmptyState icon={<PlaneTakeoff className="size-8" />} title={result.offers.length ? "Nenhum voo com esses filtros" : "Nenhum voo disponível"} description={result.offers.length ? "Remova alguns filtros para ver mais opções." : "Tente outras datas ou aeroportos próximos."} />
      )}
    </ResultsLayout>
  );
}
