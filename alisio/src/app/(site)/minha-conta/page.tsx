import type { Metadata } from "next";
import Link from "next/link";
import { BellRing, Briefcase, Heart, Star } from "lucide-react";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { OrderBadge } from "@/features/orders/components/order-badge";
import { ResendVerification } from "@/features/account/components/resend-verification";
import { getSiteSettings } from "@/features/settings/queries";
import { formatBRL } from "@/lib/money";
import { brDate } from "@/lib/travel-format";

export const metadata: Metadata = { title: "Minha conta", robots: { index: false } };

export default async function AccountPage() {
  const user = await requireUser();
  const [profile, upcoming, alerts, favorites, settings] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, emailVerifiedAt: true, loyaltyPoints: true, loyaltyTier: true } }),
    db.order.findMany({ where: { userId: user.id, status: { in: ["CONFIRMED", "PARTIALLY_CONFIRMED", "PROCESSING"] }, items: { some: { startDate: { gte: new Date() } } } }, include: { items: { orderBy: { startDate: "asc" }, take: 1 } }, orderBy: { createdAt: "desc" }, take: 3 }),
    db.priceAlert.count({ where: { userId: user.id, active: true } }),
    db.favorite.count({ where: { userId: user.id } }),
    getSiteSettings(),
  ]);
  const cards = [
    { href: "/minhas-viagens", icon: Briefcase, label: "Próximas viagens", value: upcoming.length },
    { href: "/minha-conta/alertas", icon: BellRing, label: "Alertas ativos", value: alerts },
    { href: "/minha-conta/favoritos", icon: Heart, label: "Favoritos", value: favorites },
    ...(settings.loyaltyEnabled ? [{ href: "/minha-conta/fidelidade", icon: Star, label: `Pontos (${profile.loyaltyTier})`, value: profile.loyaltyPoints }] : []),
  ];
  return (
    <>
      <PageTitle title={`Olá, ${profile.name.split(" ")[0]}!`} description="Tudo sobre suas viagens em um só lugar." />
      {!profile.emailVerifiedAt ? <ResendVerification /> : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="rounded-panel border border-line bg-surface p-4 hover-lift">
            <c.icon className="size-5 text-coral-600" aria-hidden />
            <p className="mt-2 text-2xl font-bold tabular">{c.value}</p>
            <p className="text-xs text-fg-muted">{c.label}</p>
          </Link>
        ))}
      </div>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Próximas viagens</h2>
        {upcoming.length ? upcoming.map((o) => (
          <Link key={o.id} href={`/minhas-viagens/${o.number}`} className="flex items-center justify-between gap-3 rounded-panel border border-line bg-surface p-4 hover-lift">
            <div><p className="font-semibold">{o.items[0]?.title}</p><p className="text-xs text-fg-muted">{o.number} · {o.items[0]?.startDate ? brDate(o.items[0].startDate.toISOString()) : ""}</p></div>
            <div className="text-right"><OrderBadge status={o.status} /><p className="mt-1 text-sm font-semibold tabular">{formatBRL(o.totalCents)}</p></div>
          </Link>
        )) : <p className="rounded-panel border border-dashed border-line-strong p-6 text-center text-sm text-fg-muted">Nenhuma viagem marcada. <Link href="/" className="font-semibold text-brand-700 underline">Que tal planejar a próxima?</Link></p>}
      </section>
    </>
  );
}
