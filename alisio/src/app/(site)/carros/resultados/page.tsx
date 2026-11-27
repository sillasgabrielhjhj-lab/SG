import type { Metadata } from "next";
import { Car } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { getCurrentUser } from "@/server/auth/guards";
import { runSearch } from "@/features/search/service";
import { facet, filterCars, sortByPrice } from "@/features/search/filters";
import { CarOfferCard, ProviderNotice } from "@/features/search/components/offer-cards";
import { FiltersForm, ResultsLayout, SearchError, SortBar } from "@/features/search/components/results-layout";
import { SearchSummary } from "@/features/search/components/landing";
import { CarSearchForm } from "@/features/search/components/search-forms";
import { carParamsFromUrl, issuesToMessages } from "@/features/travel/search-params";
import { CAR_CATEGORY_LABELS } from "@/features/travel/types";
import { brDate } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Resultados de aluguel de carros", robots: { index: false } };
type SP = Record<string, string | string[] | undefined>;

export default async function CarResultsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const parsed = carParamsFromUrl(sp);
  if (!parsed.success) return <SearchError messages={issuesToMessages(parsed.error)}><CarSearchForm /></SearchError>;
  const p = parsed.data;
  const result = await runSearch("CAR", p, { userId: (await getCurrentUser())?.id });
  const offers = sortByPrice(filterCars(result.offers, sp), Array.isArray(sp.ordem) ? sp.ordem[0] : sp.ordem);
  return (
    <ResultsLayout
      summary={<SearchSummary title={`Carros em ${p.pickupLocation}`} detail={`${brDate(p.pickupAt)} ${p.pickupAt.slice(11)} – ${brDate(p.dropoffAt)} ${p.dropoffAt.slice(11)} · motorista ${p.driverAge} anos`} form={<CarSearchForm initial={p} />} />}
      filters={<FiltersForm action="/carros/resultados" searchParams={sp} baseKeys={["retirada", "devolucao", "inicio", "fim", "idade"]} groups={[
        { kind: "checks", name: "categoria", title: "Categoria", options: facet(result.offers, (o) => o.details.category).map(([v, count]) => ({ value: v, label: CAR_CATEGORY_LABELS[v as keyof typeof CAR_CATEGORY_LABELS] ?? v, count })) },
        { kind: "radio", name: "cambio", title: "Câmbio", options: [{ value: "AUTOMATIC", label: "Automático" }, { value: "MANUAL", label: "Manual" }] },
        { kind: "checks", name: "locadora", title: "Locadora", options: facet(result.offers, (o) => o.details.company).map(([v, count]) => ({ value: v, label: v, count })) },
        { kind: "toggle", name: "ar", title: "Conforto", label: "Ar-condicionado" },
        { kind: "toggle", name: "kmLivre", title: "Quilometragem", label: "Somente km livre" },
        { kind: "toggle", name: "pagarOnline", title: "Pagamento", label: "Pagar online agora" },
        { kind: "number", name: "precoMax", title: "Preço máximo (total)", placeholder: "R$", suffix: "reais" },
      ]} />}
    >
      <ProviderNotice providers={result.providers} />
      <SortBar action="/carros/resultados" searchParams={sp} count={offers.length} label="carros disponíveis" options={[{ value: "preco", label: "Menor preço" }, { value: "maior-preco", label: "Maior preço" }]} />
      {offers.length ? offers.slice(0, 60).map((o) => <CarOfferCard key={o.id} offer={o} searchId={result.searchId} />) : <EmptyState icon={<Car className="size-8" />} title="Nenhum carro disponível" description="Ajuste os filtros, o horário ou o local de retirada." />}
    </ResultsLayout>
  );
}
