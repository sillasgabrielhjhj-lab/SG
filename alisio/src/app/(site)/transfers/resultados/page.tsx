import type { Metadata } from "next";
import { CarTaxiFront } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { runSearch } from "@/features/search/service";
import { filterTransfers, sortByPrice } from "@/features/search/filters";
import { ProviderNotice, TransferOfferCard } from "@/features/search/components/offer-cards";
import { FiltersForm, ResultsLayout, SearchError } from "@/features/search/components/results-layout";
import { SearchSummary } from "@/features/search/components/landing";
import { TransferSearchForm } from "@/features/search/components/search-forms";
import { issuesToMessages, transferParamsFromUrl } from "@/features/travel/search-params";
import { shortDay } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Resultados de transfers", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const parsed = transferParamsFromUrl(sp);
  if (!parsed.success) return <SearchError messages={issuesToMessages(parsed.error)}><TransferSearchForm /></SearchError>;
  const p = parsed.data;
  const result = await runSearch("TRANSFER", p);
  const offers = sortByPrice(filterTransfers(result.offers, sp));
  return (
    <ResultsLayout summary={<SearchSummary title={`${p.from} → ${p.to}`} detail={`${shortDay(p.date)} às ${p.time} · ${p.passengers} passageiro(s)`} form={<TransferSearchForm initial={p} />} />} filters={<FiltersForm action="/transfers/resultados" searchParams={sp} baseKeys={["de", "para", "data", "hora", "passageiros"]} groups={[{ kind: "radio", name: "tipo", title: "Tipo", options: [{ value: "SHARED", label: "Compartilhado" }, { value: "PRIVATE", label: "Privativo" }] }]} />}>
      <ProviderNotice providers={result.providers} />
      {offers.length ? offers.map((o) => <TransferOfferCard key={o.id} offer={o} searchId={result.searchId} />) : <EmptyState icon={<CarTaxiFront className="size-8" />} title="Nenhum transfer disponível" description="Tente outro horário ou trajeto." />}
    </ResultsLayout>
  );
}
