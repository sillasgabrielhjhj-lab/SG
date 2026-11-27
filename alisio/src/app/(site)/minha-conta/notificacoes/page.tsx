import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { markNotificationsReadAction } from "@/features/account/actions";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Notificações", robots: { index: false } };

export default async function NotificationsPage() {
  const items = await db.notification.findMany({ where: { userId: (await requireUser()).id }, orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <>
      <PageTitle title="Notificações" action={items.some((n) => !n.readAt) ? <form action={async () => { "use server"; await markNotificationsReadAction(); }}><button className="text-sm font-semibold text-brand-700 underline">Marcar todas como lidas</button></form> : undefined} />
      <ul className="divide-y divide-line rounded-panel border border-line bg-surface">
        {items.map((n) => (
          <li key={n.id} className={cn("p-4 text-sm", !n.readAt && "bg-brand-50/50")}>
            <p className="font-semibold">{n.title}</p><p className="text-fg-muted">{n.body}</p>
            <p className="mt-1 text-xs text-fg-subtle">{formatRelative(n.createdAt)}{n.link ? <> · <Link href={n.link} className="font-semibold text-brand-700 underline">Abrir</Link></> : null}</p>
          </li>
        ))}
        {!items.length ? <li className="p-5 text-sm text-fg-muted">Nenhuma notificação.</li> : null}
      </ul>
    </>
  );
}
