import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { ActionButton } from "@/components/forms/action-form";
import { toggleFavoriteAction } from "@/features/account/actions";

export const metadata: Metadata = { title: "Favoritos", robots: { index: false } };

export default async function FavoritesPage() {
  const favs = await db.favorite.findMany({ where: { userId: (await requireUser()).id }, orderBy: { createdAt: "desc" } });
  const ids = (t: string) => favs.filter((f) => f.targetType === t).map((f) => f.targetId);
  const [hotels, activities, destinations, deals] = await Promise.all([
    db.hotel.findMany({ where: { id: { in: ids("HOTEL") } }, select: { id: true, name: true, slug: true } }),
    db.activity.findMany({ where: { id: { in: ids("ACTIVITY") } }, select: { id: true, title: true, slug: true } }),
    db.destination.findMany({ where: { id: { in: ids("DESTINATION") } }, select: { id: true, name: true, slug: true } }),
    db.deal.findMany({ where: { id: { in: ids("DEAL") } }, select: { id: true, title: true, slug: true } }),
  ]);
  const items = [
    ...hotels.map((h) => ({ type: "HOTEL" as const, id: h.id, label: h.name, href: `/hospedagens/${h.slug}`, kind: "Hospedagem" })),
    ...activities.map((a) => ({ type: "ACTIVITY" as const, id: a.id, label: a.title, href: `/passeios/${a.slug}`, kind: "Passeio" })),
    ...destinations.map((d) => ({ type: "DESTINATION" as const, id: d.id, label: d.name, href: `/destinos/${d.slug}`, kind: "Destino" })),
    ...deals.map((d) => ({ type: "DEAL" as const, id: d.id, label: d.title, href: `/ofertas/${d.slug}`, kind: "Oferta" })),
  ];
  return (
    <>
      <PageTitle title="Favoritos" />
      {items.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">{items.map((i) => <li key={i.id} className="flex items-center justify-between gap-2 rounded-panel border border-line bg-surface p-4"><Link href={i.href} className="hover:underline"><span className="block text-xs text-fg-muted">{i.kind}</span><span className="font-semibold">{i.label}</span></Link><ActionButton action={toggleFavoriteAction} payload={{ targetType: i.type, targetId: i.id }} variant="ghost">Remover</ActionButton></li>)}</ul>
      ) : <p className="text-sm text-fg-muted">Toque no coração em hospedagens, passeios e destinos para salvá-los aqui.</p>}
    </>
  );
}
