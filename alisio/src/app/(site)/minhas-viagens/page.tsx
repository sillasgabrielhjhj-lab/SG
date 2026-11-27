import type { Metadata } from "next";
import Link from "next/link";
import { Briefcase } from "lucide-react";
import { epochMs } from "@/lib/dates";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { OrderBadge } from "@/features/orders/components/order-badge";
import { VERTICAL_LABELS } from "@/features/travel/types";
import { formatBRL } from "@/lib/money";
import { formatDate } from "@/lib/format";
import { brDate } from "@/lib/travel-format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Minhas viagens", robots: { index: false } };

export default async function TripsPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const { aba } = await searchParams;
  const user = await requireUser();
  const orders = await db.order.findMany({ where: { userId: user.id }, include: { items: { orderBy: { startDate: "asc" } } }, orderBy: { createdAt: "desc" }, take: 100 });
  const now = epochMs();
  const isUpcoming = (o: (typeof orders)[number]) => ["PENDING_PAYMENT", "PROCESSING", "CONFIRMED", "PARTIALLY_CONFIRMED"].includes(o.status) && o.items.some((i) => ((i.endDate ?? i.startDate)?.getTime() ?? 0) >= now);
  const tab = aba === "historico" ? "historico" : "proximas";
  const list = orders.filter((o) => (tab === "proximas" ? isUpcoming(o) : !isUpcoming(o)));
  return (
    <>
      <PageTitle title="Minhas viagens" />
      <nav className="flex gap-2">{[["proximas", "Próximas"], ["historico", "Histórico"]].map(([v, l]) => <Link key={v} href={`/minhas-viagens?aba=${v}`} className={cn("rounded-full px-4 py-2 text-sm font-semibold", tab === v ? "bg-brand-900 text-white" : "border border-line-strong bg-surface")}>{l}</Link>)}</nav>
      {list.length ? (
        <ul className="space-y-3">
          {list.map((o) => (
            <li key={o.id}>
              <Link href={`/minhas-viagens/${o.number}`} className="block rounded-panel border border-line bg-surface p-4 hover-lift">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{o.number} {o.isDemo ? <span className="text-xs text-sun-700">(DEMO)</span> : null}</p><OrderBadge status={o.status} /></div>
                <ul className="mt-2 space-y-0.5 text-sm text-fg-muted">{o.items.map((i) => <li key={i.id}>{VERTICAL_LABELS[i.vertical]}: <span className="text-fg">{i.title}</span>{i.startDate ? ` · ${brDate(i.startDate.toISOString())}` : ""}</li>)}</ul>
                <p className="mt-2 text-xs text-fg-subtle">Comprada em {formatDate(o.createdAt)} · {formatBRL(o.totalCents)}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : <EmptyState icon={<Briefcase className="size-8" />} title={tab === "proximas" ? "Nenhuma viagem futura" : "Sem viagens no histórico"} action={<Link href="/" className="font-semibold text-brand-700 underline">Buscar viagens</Link>} />}
    </>
  );
}
