import Link from "next/link";
import { ArrowRight, Tag } from "lucide-react";
import { DestinationVisual } from "@/components/travel/destination-art";
import { Badge } from "@/components/ui/badge";
import { formatBRL } from "@/lib/money";

export function DestinationCard({ d, priority }: { d: { slug: string; name: string; state?: string | null; country: string; summary: string; artTheme: string; imageUrl?: string | null }; priority?: boolean }) {
  return (
    <Link href={`/destinos/${d.slug}`} className="group relative block overflow-hidden rounded-panel bg-brand-900 shadow-card hover-lift focus-ring">
      <div className="relative aspect-[4/5] sm:aspect-[3/4]">
        <DestinationVisual slug={d.slug} theme={d.artTheme} imageUrl={d.imageUrl} alt={d.name} sizes="(max-width: 640px) 50vw, 25vw" priority={priority} className="transition-transform duration-(--motion-slow) group-hover:scale-105" />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-950/85 via-brand-950/15 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-4 text-white">
          <p className="text-2xs font-semibold tracking-wider text-white/75 uppercase">{d.state ? `${d.state} · ` : ""}{d.country}</p>
          <h3 className="font-display text-2xl leading-tight font-semibold">{d.name}</h3>
          <p className="mt-1 line-clamp-2 text-xs text-white/80">{d.summary}</p>
        </div>
      </div>
    </Link>
  );
}

export type DealCardData = { slug: string; title: string; subtitle: string | null; priceFromCents: number | null; previousPriceCents: number | null; isDemo: boolean; imageUrl: string | null; validUntil: Date | null; destination: { slug: string; name: string; artTheme: string; imageUrl: string | null } | null; coupon: { code: string; active: boolean } | null };

export function DealCard({ deal }: { deal: DealCardData }) {
  return (
    <Link href={`/ofertas/${deal.slug}`} className="group flex flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-card hover-lift focus-ring">
      <div className="relative aspect-[16/10] bg-brand-100">
        <DestinationVisual slug={deal.destination?.slug ?? deal.slug} theme={deal.destination?.artTheme ?? "beach"} imageUrl={deal.imageUrl ?? deal.destination?.imageUrl} alt={deal.title} sizes="(max-width: 640px) 100vw, 33vw" />
        <div className="absolute top-3 left-3 flex gap-1.5">
          {deal.coupon?.active ? <Badge tone="coral" size="xs" icon={<Tag className="size-3" />}>Cupom {deal.coupon.code}</Badge> : null}
          {deal.isDemo ? <Badge tone="sun" size="xs">DEMO</Badge> : null}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <p className="text-xs font-semibold text-coral-700">{deal.destination?.name}</p>
        <h3 className="font-display text-lg leading-snug font-semibold text-brand-950">{deal.title}</h3>
        {deal.subtitle ? <p className="text-sm text-fg-muted">{deal.subtitle}</p> : null}
        <div className="mt-auto flex items-end justify-between pt-3">
          {deal.priceFromCents ? (
            <p className="text-sm">
              {deal.previousPriceCents ? <span className="mr-1 text-xs text-fg-subtle line-through">{formatBRL(deal.previousPriceCents)}</span> : null}
              <span className="text-xs text-fg-muted">a partir de </span>
              <strong className="text-lg text-brand-950 tabular">{formatBRL(deal.priceFromCents)}</strong>
            </p>
          ) : (
            <span className="text-sm font-semibold text-brand-700">Ver preços atualizados</span>
          )}
          <ArrowRight className="size-5 text-brand-700 transition-transform group-hover:translate-x-1" aria-hidden />
        </div>
      </div>
    </Link>
  );
}

export function SectionTitle({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        {eyebrow ? <p className="text-xs font-semibold tracking-[0.18em] text-coral-700 uppercase">{eyebrow}</p> : null}
        <h2 className="font-display text-2xl font-semibold text-brand-950 sm:text-3xl">{title}</h2>
      </div>
      {action}
    </div>
  );
}
