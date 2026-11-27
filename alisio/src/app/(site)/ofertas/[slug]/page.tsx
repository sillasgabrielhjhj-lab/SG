import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Tag } from "lucide-react";
import { getDeal } from "@/features/catalog/queries";
import { DestinationVisual } from "@/components/travel/destination-art";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { CopyButton } from "@/components/ui/copy-button";
import { DemoBadge } from "@/features/search/components/offer-cards";
import { formatBRL } from "@/lib/money";
import { formatDate } from "@/lib/format";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const deal = await getDeal((await params).slug);
  return deal ? { title: deal.title, description: deal.subtitle ?? deal.description.slice(0, 150), alternates: { canonical: `/ofertas/${deal.slug}` }, robots: deal.isDemo ? { index: false } : undefined } : { title: "Oferta não encontrada" };
}

export default async function DealPage({ params }: Props) {
  const deal = await getDeal((await params).slug);
  if (!deal || (deal.validUntil && deal.validUntil < new Date())) notFound();
  const target = deal.searchUrl ?? (deal.hotel ? `/hospedagens/${deal.hotel.slug}` : deal.activity ? `/passeios/${deal.activity.slug}` : deal.destination ? `/destinos/${deal.destination.slug}` : "/");
  return (
    <div className="container-page grid gap-6 py-8 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-5">
        <Breadcrumbs items={[{ label: "Início", href: "/" }, { label: "Ofertas", href: "/ofertas" }, { label: deal.title }]} />
        <div className="relative aspect-[16/7] overflow-hidden rounded-panel"><DestinationVisual slug={deal.destination?.slug ?? deal.slug} theme={deal.destination?.artTheme ?? "beach"} imageUrl={deal.imageUrl ?? deal.destination?.imageUrl} alt={deal.title} sizes="(max-width: 1024px) 100vw, 66vw" priority /></div>
        <h1 className="font-display text-4xl font-semibold text-brand-950">{deal.title} <DemoBadge show={deal.isDemo} /></h1>
        {deal.subtitle ? <p className="text-lg text-fg-muted">{deal.subtitle}</p> : null}
        <p className="leading-relaxed whitespace-pre-line text-fg-muted">{deal.description}</p>
        <section className="rounded-panel border border-line bg-surface p-4 text-sm"><h2 className="mb-1 font-semibold">Condições</h2><p className="text-fg-muted whitespace-pre-line">{deal.terms}</p></section>
      </div>
      <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
        <div className="space-y-3 rounded-panel border border-line bg-surface p-5 shadow-card">
          {deal.priceFromCents ? <p className="text-sm text-fg-muted">A partir de {deal.previousPriceCents ? <span className="line-through">{formatBRL(deal.previousPriceCents)}</span> : null}<br /><strong className="text-3xl text-brand-950 tabular">{formatBRL(deal.priceFromCents)}</strong></p> : <p className="text-sm text-fg-muted">Preço calculado em tempo real na busca, conforme datas e disponibilidade.</p>}
          {deal.previousPriceCents && deal.previousPriceEvidence ? <p className="text-2xs text-fg-subtle">Preço anterior: {deal.previousPriceEvidence}</p> : null}
          {deal.validUntil ? <p className="text-xs text-fg-muted">Válida até {formatDate(deal.validUntil)}</p> : null}
          {deal.stock != null ? <p className="text-xs font-semibold text-coral-700">{deal.stock > 0 ? `${deal.stock} unidades promocionais` : "Esgotada"}</p> : null}
          {deal.coupon?.active ? <div className="flex items-center justify-between rounded-card border border-dashed border-coral-600 bg-coral-50 p-3"><span className="flex items-center gap-2 text-sm font-semibold text-coral-700"><Tag className="size-4" aria-hidden /> {deal.coupon.code}</span><CopyButton value={deal.coupon.code} /></div> : null}
          <Link href={target} className="flex h-12 items-center justify-center rounded-field bg-coral-600 font-semibold text-white hover:bg-coral-700">Ver disponibilidade</Link>
        </div>
      </aside>
    </div>
  );
}
