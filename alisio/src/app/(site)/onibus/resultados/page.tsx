import type { Metadata } from "next";
import { Bus } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { runSearch } from "@/features/search/service";
import { DAY_PERIODS, facet, filterBus, sortByPrice } from "@/features/search/filters";
import { BusOfferCard, ProviderNotice } from "@/features/search/components/offer-cards";
import { FiltersForm, ResultsLayout, SearchError, SortBar } from "@/features/search/components/results-layout";
import { SearchSummary } from "@/features/search/components/landing";
import { BusSearchForm } from "@/features/search/components/search-forms";
import { busParamsFromUrl, issuesToMessages } from "@/features/travel/search-params";
import { shortDay } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Resultados de ônibus", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const parsed = busParamsFromUrl(sp);
  if (!parsed.success) return <SearchError messages={issuesToMessages(parsed.error)}><BusSearchForm /></SearchError>;
  const p = parsed.data;
  const result = await runSearch("BUS", p);
  const offers = sortByPrice(filterBus(result.offers, sp), Array.isArray(sp.ordem) ? sp.ordem[0] : sp.ordem);
  return (
    <ResultsLayout
      summary={<SearchSummary title={`${p.origin} → ${p.destination}`} detail={`${shortDay(p.date)} · ${p.passengers} passageiro(s)`} form={<BusSearchForm initial={p} />} />}
      filters={<FiltersForm action="/onibus/resultados" searchParams={sp} baseKeys={["origem", "destino", "data", "passageiros"]} groups={[
        { kind: "checks", name: "classe", title: "Categoria", options: facet(result.offers, (o) => o.details.seatClass).map(([v, count]) => ({ value: v, label: v.charAt(0) + v.slice(1).toLowerCase(), count })) },
        { kind: "checks", name: "empresa", title: "Empresa", options: facet(result.offers, (o) => o.details.company).map(([v, count]) => ({ value: v, label: v, count })) },
        { kind: "checks", name: "saida", title: "Horário de saída", options: DAY_PERIODS.map((d) => ({ value: d.value, label: d.label })) },
        { kind: "number", name: "precoMax", title: "Preço máximo", placeholder: "R$", suffix: "reais" },
      ]} />}
    >
      <ProviderNotice providers={result.providers} />
      <SortBar action="/onibus/resultados" searchParams={sp} count={offers.length} label="horários" options={[{ value: "preco", label: "Menor preço" }, { value: "maior-preco", label: "Maior preço" }]} />
      {offers.length ? offers.map((o) => <BusOfferCard key={o.id} offer={o} searchId={result.searchId} />) : <EmptyState icon={<Bus className="size-8" />} title="Nenhum horário disponível" description="Tente outra data." />}
    </ResultsLayout>
  );
}
