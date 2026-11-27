import Link from "next/link";
import { ArrowRight, BadgeCheck, CreditCard, Headphones, Receipt } from "lucide-react";
import { SearchHub } from "@/features/search/components/search-hub";
import { getActiveDeals, getBanners, getFeaturedDestinations } from "@/features/catalog/queries";
import { DealCard, DestinationCard, SectionTitle } from "@/components/travel/cards";
import { PRODUCT_NAV } from "@/components/layout/nav-items";
import { getSiteSettings } from "@/features/settings/queries";

export const dynamic = "force-dynamic";

const TRUST = [
  { icon: Receipt, title: "Preço final transparente", text: "Taxas incluídas e regras de cancelamento antes de pagar." },
  { icon: BadgeCheck, title: "Confirmação do fornecedor", text: "Sua reserva só é confirmada quando a companhia ou o hotel confirmam." },
  { icon: CreditCard, title: "Pagamento protegido", text: "PIX ou cartão em ambiente seguro; não guardamos dados do cartão." },
  { icon: Headphones, title: "Atendimento de verdade", text: "Central de ajuda, chamados e acompanhamento de cada reserva." },
];

const THEMES = [
  { tag: "praia", label: "Praias" },
  { tag: "serra", label: "Serra e frio" },
  { tag: "lua de mel", label: "Lua de mel" },
  { tag: "família", label: "Em família" },
  { tag: "natureza", label: "Natureza" },
  { tag: "neve", label: "Neve" },
  { tag: "gastronomia", label: "Gastronomia" },
];

export default async function HomePage() {
  const [destinations, deals, strips, settings] = await Promise.all([getFeaturedDestinations(), getActiveDeals(undefined, 6), getBanners("HOME_STRIP"), getSiteSettings()]);
  return (
    <>
      <section className="relative overflow-hidden bg-hero pb-10 text-white">
        <div className="container-page relative pt-10 pb-6 sm:pt-16">
          <p className="animate-fade-up text-xs font-semibold tracking-[0.22em] text-coral-200 uppercase">Agência de viagens digital</p>
          <h1 className="mt-3 max-w-3xl animate-enter font-display text-4xl leading-[1.05] font-semibold text-balance [--enter-delay:80ms] sm:text-6xl">
            Sua próxima viagem começa com a <em className="text-coral-200 not-italic">brisa certa</em>.
          </h1>
          <p className="mt-4 max-w-2xl animate-enter text-base text-white/80 [--enter-delay:160ms] sm:text-lg">Compare e reserve voos, hospedagens, pacotes, carros e experiências em um só carrinho — com preço final claro e confirmação direto com o fornecedor.</p>
        </div>
        <div className="container-page relative animate-enter [--enter-delay:240ms]">
          <SearchHub />
        </div>
      </section>

      <section className="container-page grid gap-3 py-8 sm:grid-cols-2 lg:grid-cols-4" aria-label="Por que reservar com a Alísio">
        {TRUST.map((t) => (
          <div key={t.title} className="flex gap-3 rounded-panel border border-line bg-surface p-4">
            <t.icon className="size-6 shrink-0 text-coral-600" aria-hidden />
            <div><p className="text-sm font-semibold">{t.title}</p><p className="text-xs text-fg-muted">{t.text}</p></div>
          </div>
        ))}
      </section>

      {strips.map((b) => (
        <section key={b.id} className="container-page pb-8">
          <Link href={b.linkUrl} className="flex flex-col items-start justify-between gap-3 rounded-panel bg-gradient-to-r from-coral-600 to-sun-500 p-5 text-white shadow-raised sm:flex-row sm:items-center sm:p-6 focus-ring">
            <div><p className="font-display text-2xl font-semibold">{b.title}</p>{b.subtitle ? <p className="text-sm text-white/90">{b.subtitle}</p> : null}</div>
            <span className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-coral-700">{b.ctaLabel} <ArrowRight className="size-4" aria-hidden /></span>
          </Link>
        </section>
      ))}

      {destinations.length ? (
        <section className="container-page py-8" data-reveal>
          <SectionTitle eyebrow="Inspiração" title="Destinos em alta" action={<Link href="/destinos" className="text-sm font-semibold text-brand-700 hover:underline">Ver todos</Link>} />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {destinations.map((d, i) => <DestinationCard key={d.id} d={d} priority={i < 2} />)}
          </div>
        </section>
      ) : null}

      <section className="container-page py-6">
        <div className="flex flex-wrap gap-2">
          {THEMES.map((t) => (
            <Link key={t.tag} href={`/destinos?tema=${encodeURIComponent(t.tag)}`} className="rounded-full border border-line-strong bg-surface px-4 py-2 text-sm font-medium hover:border-brand-600 hover:text-brand-800 focus-ring">{t.label}</Link>
          ))}
        </div>
      </section>

      {deals.length ? (
        <section className="container-page py-8">
          <SectionTitle eyebrow="Ofertas" title="Promoções selecionadas" action={<Link href="/ofertas" className="text-sm font-semibold text-brand-700 hover:underline">Todas as ofertas</Link>} />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{deals.map((d) => <DealCard key={d.id} deal={d} />)}</div>
        </section>
      ) : null}

      <section className="container-page py-8">
        <SectionTitle eyebrow="Tudo em um só lugar" title="Monte a viagem completa" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {PRODUCT_NAV.filter((p) => p.href !== "/ofertas").map((p) => (
            <Link key={p.href} href={p.href} className="flex flex-col items-start gap-3 rounded-panel border border-line bg-surface p-4 hover-lift focus-ring">
              <span className="flex size-10 items-center justify-center rounded-full bg-brand-50 text-brand-700"><p.icon className="size-5" aria-hidden /></span>
              <span className="text-sm font-semibold">{p.label}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="container-page py-8">
        <div className="grid items-center gap-6 rounded-panel bg-brand-950 p-6 text-white sm:p-10 lg:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl font-semibold">Viajar junto fica mais leve</h2>
            <p className="mt-2 text-white/80">Combine voo e hospedagem no mesmo carrinho e veja na hora o desconto de pacote quando houver regra ativa — sem economia inventada.</p>
          </div>
          <div className="flex flex-wrap gap-3 lg:justify-end">
            <Link href="/pacotes" className="rounded-full bg-coral-600 px-5 py-3 text-sm font-semibold hover:bg-coral-700">Montar pacote</Link>
            <Link href="/atendimento" className="rounded-full bg-white/10 px-5 py-3 text-sm font-semibold hover:bg-white/20">Falar com {settings.brandName}</Link>
          </div>
        </div>
      </section>
    </>
  );
}
