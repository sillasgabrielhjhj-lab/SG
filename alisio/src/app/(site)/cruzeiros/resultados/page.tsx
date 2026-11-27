import type { Metadata } from "next";
import { Ship } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { runSearch } from "@/features/search/service";
import { filterCruises, sortByPrice } from "@/features/search/filters";
import { CruiseOfferCard, ProviderNotice } from "@/features/search/components/offer-cards";
import { FiltersForm, ResultsLayout, SearchError, SortBar } from "@/features/search/components/results-layout";
import { SearchSummary } from "@/features/search/components/landing";
import { CruiseSearchForm } from "@/features/search/components/search-forms";
import { CRUISE_REGION_LABELS, cruiseParamsFromUrl, issuesToMessages } from "@/features/travel/search-params";

export const metadata: Metadata = { title: "Resultados de cruzeiros", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const parsed = cruiseParamsFromUrl(sp);
  if (!parsed.success) return <SearchError messages={issuesToMessages(parsed.error)}><CruiseSearchForm /></SearchError>;
  const p = parsed.data;
  const result = await runSearch("CRUISE", p);
  const offers = sortByPrice(filterCruises(result.offers, sp), Array.isArray(sp.ordem) ? sp.ordem[0] : sp.ordem);
  return (
    <ResultsLayout
      summary={<SearchSummary title={`Cruzeiros — ${CRUISE_REGION_LABELS[p.region]}`} detail={`Saídas em ${p.month.split("-").reverse().join("/")} · ${p.guests} hóspede(s)`} form={<CruiseSearchForm initial={p} />} />}
      filters={<FiltersForm action="/cruzeiros/resultados" searchParams={sp} baseKeys={["regiao", "mes", "hospedes", "noites"]} groups={[{ kind: "checks", name: "cabine", title: "Cabine", options: [{ value: "INTERNA", label: "Interna" }, { value: "EXTERNA", label: "Externa" }, { value: "VARANDA", label: "Com varanda" }, { value: "SUITE", label: "Suíte" }] }, { kind: "number", name: "precoMax", title: "Preço máximo", placeholder: "R$", suffix: "reais" }]} />}
    >
      <ProviderNotice providers={result.providers} />
      <SortBar action="/cruzeiros/resultados" searchParams={sp} count={offers.length} label="opções de cabine" options={[{ value: "preco", label: "Menor preço" }, { value: "maior-preco", label: "Maior preço" }]} />
      {offers.length ? offers.map((o) => <CruiseOfferCard key={o.id} offer={o} searchId={result.searchId} />) : <EmptyState icon={<Ship className="size-8" />} title="Nenhum cruzeiro disponível" description="Tente outro mês ou região." />}
    </ResultsLayout>
  );
}
