import { Compass } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { getCurrentUser } from "@/server/auth/guards";
import { runSearch } from "@/features/search/service";
import { facet, filterActivities, sortByPrice } from "@/features/search/filters";
import { ActivityOfferCard, ProviderNotice } from "@/features/search/components/offer-cards";
import { FiltersForm, ResultsLayout, SearchError, SortBar } from "@/features/search/components/results-layout";
import { SearchSummary } from "@/features/search/components/landing";
import { ActivitySearchForm } from "@/features/search/components/search-forms";
import { activityParamsFromUrl, issuesToMessages } from "@/features/travel/search-params";
import { ACTIVITY_CATEGORY_LABELS } from "@/features/travel/labels";
import { shortDay } from "@/lib/travel-format";

type SP = Record<string, string | string[] | undefined>;

/** Resultados de passeios (tickets=false) e ingressos (tickets=true). */
export async function ActivityResults({ sp, tickets }: { sp: SP; tickets: boolean }) {
  const parsed = activityParamsFromUrl(sp, tickets);
  if (!parsed.success) return <SearchError messages={issuesToMessages(parsed.error)}><ActivitySearchForm tickets={tickets} /></SearchError>;
  const p = parsed.data;
  const base = tickets ? "/ingressos/resultados" : "/passeios/resultados";
  const result = await runSearch("ACTIVITY", p, { userId: (await getCurrentUser())?.id });
  const offers = sortByPrice(filterActivities(result.offers, sp), Array.isArray(sp.ordem) ? sp.ordem[0] : sp.ordem);
  return (
    <ResultsLayout
      summary={<SearchSummary title={`${tickets ? "Ingressos" : "Passeios"} em ${p.destination}`} detail={`${p.date ? shortDay(p.date) : "Próximas 3 semanas"} · ${p.adults + p.children} participantes`} form={<ActivitySearchForm initial={p} tickets={tickets} />} />}
      filters={<FiltersForm action={base} searchParams={sp} baseKeys={["destino", "data", "adultos", "criancas", "categoria"]} groups={[
        { kind: "checks", name: "tipo", title: "Categoria", options: facet(result.offers, (o) => o.details.category).map(([v, count]) => ({ value: v, label: ACTIVITY_CATEGORY_LABELS[v] ?? v, count })) },
        { kind: "number", name: "duracaoMax", title: "Duração máxima", placeholder: "Ex.: 4", suffix: "horas" },
        { kind: "number", name: "precoMax", title: "Preço máximo (total)", placeholder: "R$", suffix: "reais" },
        { kind: "toggle", name: "cancelamento", title: "Política", label: "Cancelamento grátis" },
      ]} />}
    >
      <ProviderNotice providers={result.providers} />
      <SortBar action={base} searchParams={sp} count={offers.length} label={tickets ? "ingressos" : "experiências"} options={[{ value: "preco", label: "Menor preço" }, { value: "maior-preco", label: "Maior preço" }]} />
      {offers.length ? offers.map((o) => <ActivityOfferCard key={o.id} offer={o} searchId={result.searchId} detailHref={o.details.activitySlug ? `/passeios/${o.details.activitySlug}?adultos=${p.adults}&criancas=${p.children}` : undefined} />) : <EmptyState icon={<Compass className="size-8" />} title="Nada encontrado por aqui" description="Tente outra data, categoria ou destino." />}
    </ResultsLayout>
  );
}
