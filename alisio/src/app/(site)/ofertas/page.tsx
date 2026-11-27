import type { Metadata } from "next";
import Link from "next/link";
import { Tag } from "lucide-react";
import { getActiveDeals, getBanners } from "@/features/catalog/queries";
import { DealCard } from "@/components/travel/cards";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import type { DealCategory } from "@/generated/prisma/enums";

export const metadata: Metadata = { title: "Ofertas de viagem", description: "Passagens baratas, hotéis em promoção, pacotes econômicos, feriados, lua de mel, família e última hora.", alternates: { canonical: "/ofertas" } };

const CATEGORIES: { v: DealCategory; slug: string; l: string }[] = [
  { v: "CHEAP_FLIGHTS", slug: "passagens-baratas", l: "Passagens baratas" },
  { v: "HOTEL_DEALS", slug: "hoteis-em-promocao", l: "Hotéis em promoção" },
  { v: "BUDGET_PACKAGES", slug: "pacotes-economicos", l: "Pacotes econômicos" },
  { v: "NATIONAL", slug: "nacionais", l: "Destinos nacionais" },
  { v: "INTERNATIONAL", slug: "internacionais", l: "Destinos internacionais" },
  { v: "VACATION", slug: "ferias", l: "Férias" },
  { v: "HOLIDAYS", slug: "feriados", l: "Feriados" },
  { v: "HONEYMOON", slug: "lua-de-mel", l: "Lua de mel" },
  { v: "FAMILY", slug: "familia", l: "Viagens em família" },
  { v: "LAST_MINUTE", slug: "ultima-hora", l: "Última hora" },
];

export default async function DealsPage({ searchParams }: { searchParams: Promise<{ categoria?: string }> }) {
  const { categoria } = await searchParams;
  const cat = CATEGORIES.find((c) => c.slug === categoria);
  const [deals, banners] = await Promise.all([getActiveDeals(cat?.v, 48), getBanners("OFFERS")]);
  return (
    <div className="container-page py-8">
      <h1 className="font-display text-4xl font-semibold text-brand-950">Ofertas{cat ? ` · ${cat.l}` : ""}</h1>
      <p className="mt-2 max-w-2xl text-fg-muted">Promoções válidas por tempo limitado. O preço final é sempre recalculado na busca — preços “de/por” só aparecem com histórico comprovado.</p>
      {banners.map((b) => <Link key={b.id} href={b.linkUrl} className="mt-6 flex flex-col justify-between gap-2 rounded-panel bg-brand-900 p-5 text-white sm:flex-row sm:items-center"><span><strong className="font-display text-xl">{b.title}</strong>{b.subtitle ? <span className="block text-sm text-white/80">{b.subtitle}</span> : null}</span><span className="rounded-full bg-coral-600 px-4 py-2 text-sm font-semibold">{b.ctaLabel}</span></Link>)}
      <nav className="-mx-1 my-6 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-none" aria-label="Categorias de ofertas">
        <Link href="/ofertas" className={cn("shrink-0 rounded-full px-4 py-2 text-sm font-semibold", !cat ? "bg-brand-900 text-white" : "border border-line-strong bg-surface")}>Todas</Link>
        {CATEGORIES.map((c) => <Link key={c.v} href={`/ofertas?categoria=${c.slug}`} className={cn("shrink-0 rounded-full px-4 py-2 text-sm font-semibold", cat?.v === c.v ? "bg-brand-900 text-white" : "border border-line-strong bg-surface")}>{c.l}</Link>)}
      </nav>
      {deals.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{deals.map((d) => <DealCard key={d.id} deal={d} />)}</div> : <EmptyState icon={<Tag className="size-8" />} title="Nenhuma oferta nesta categoria agora" description="Volte em breve ou crie um alerta de preço para a sua rota." />}
    </div>
  );
}
