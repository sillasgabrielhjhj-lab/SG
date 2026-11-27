import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { runSearch } from "@/features/search/service";
import { filterInsurance } from "@/features/search/filters";
import { InsuranceCompare, ProviderNotice } from "@/features/search/components/offer-cards";
import { FiltersForm, ResultsLayout, SearchError } from "@/features/search/components/results-layout";
import { SearchSummary } from "@/features/search/components/landing";
import { InsuranceSearchForm } from "@/features/search/components/search-forms";
import { INSURANCE_REGION_LABELS, insuranceParamsFromUrl, issuesToMessages } from "@/features/travel/search-params";
import { shortDay } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Planos de seguro viagem", robots: { index: false } };

export default async function InsuranceResultsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const parsed = insuranceParamsFromUrl(sp);
  if (!parsed.success) return <SearchError messages={issuesToMessages(parsed.error)}><InsuranceSearchForm /></SearchError>;
  const p = parsed.data;
  const result = await runSearch("INSURANCE", p);
  const offers = filterInsurance(result.offers, sp).sort((a, b) => a.price.totalCents - b.price.totalCents);
  return (
    <ResultsLayout
      summary={<SearchSummary title={`Seguro viagem — ${INSURANCE_REGION_LABELS[p.region]}`} detail={`${shortDay(p.start)} – ${shortDay(p.end)} · ${p.travelers} viajante(s)`} form={<InsuranceSearchForm initial={p} />} />}
      filters={<FiltersForm action="/seguro-viagem/resultados" searchParams={sp} baseKeys={["regiao", "inicio", "fim", "viajantes", "idosos"]} groups={[{ kind: "toggle", name: "esportes", title: "Esportes", label: "Cobertura para esportes" }, { kind: "toggle", name: "cancelamento", title: "Cancelamento", label: "Com cobertura de cancelamento" }]} />}
    >
      <ProviderNotice providers={result.providers} />
      {offers.length ? <InsuranceCompare offers={offers} searchId={result.searchId} /> : <EmptyState icon={<ShieldCheck className="size-8" />} title="Nenhum plano disponível" description="Ajuste os filtros ou as datas da viagem." />}
    </ResultsLayout>
  );
}
