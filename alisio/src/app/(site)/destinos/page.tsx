import type { Metadata } from "next";
import Link from "next/link";
import { listDestinations } from "@/features/catalog/queries";
import { DestinationCard } from "@/components/travel/cards";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Destinos", description: "Inspiração de viagem: destinos nacionais e internacionais com dicas, melhor época e ofertas.", alternates: { canonical: "/destinos" } };

export default async function DestinationsPage({ searchParams }: { searchParams: Promise<{ escopo?: string; tema?: string }> }) {
  const { escopo, tema } = await searchParams;
  const scope = escopo === "nacional" ? "NATIONAL" : escopo === "internacional" ? "INTERNATIONAL" : undefined;
  const items = await listDestinations(scope, tema);
  const tabs = [{ v: "", l: "Todos" }, { v: "nacional", l: "Nacionais" }, { v: "internacional", l: "Internacionais" }];
  return (
    <div className="container-page py-8">
      <h1 className="font-display text-4xl font-semibold text-brand-950">Destinos{tema ? ` · ${tema}` : ""}</h1>
      <p className="mt-2 text-fg-muted">Escolha um destino para ver dicas, hospedagens, passeios e ofertas.</p>
      <nav className="my-6 flex gap-2" aria-label="Filtrar destinos">
        {tabs.map((t) => <Link key={t.v} href={t.v ? `/destinos?escopo=${t.v}` : "/destinos"} className={cn("rounded-full px-4 py-2 text-sm font-semibold", (escopo ?? "") === t.v ? "bg-brand-900 text-white" : "border border-line-strong bg-surface")}>{t.l}</Link>)}
      </nav>
      {items.length ? <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">{items.map((d, i) => <DestinationCard key={d.id} d={d} priority={i < 4} />)}</div> : <p className="text-fg-muted">Nenhum destino encontrado.</p>}
    </div>
  );
}
