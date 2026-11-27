import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { CopyButton } from "@/components/ui/copy-button";
import { formatBRL } from "@/lib/money";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Cupons", robots: { index: false } };

export default async function CouponsPage() {
  const user = await requireUser();
  const now = new Date();
  const [personal, publicCoupons, used] = await Promise.all([
    db.coupon.findMany({ where: { userId: user.id, active: true, OR: [{ endsAt: null }, { endsAt: { gt: now } }] } }),
    db.coupon.findMany({ where: { userId: null, active: true, minTier: null, AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, { OR: [{ startsAt: null }, { startsAt: { lte: now } }] }] }, take: 20 }),
    db.couponRedemption.findMany({ where: { userId: user.id }, include: { coupon: { select: { code: true } }, order: { select: { number: true } } }, orderBy: { createdAt: "desc" } }),
  ]);
  const usedIds = new Set(used.map((u) => u.couponId));
  const list = [...personal, ...publicCoupons].filter((c) => !(usedIds.has(c.id) && c.perUserLimit <= 1));
  return (
    <>
      <PageTitle title="Cupons" description="Cupons disponíveis para a sua conta. As regras são validadas no carrinho." />
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((c) => (
          <div key={c.id} className="rounded-panel border border-dashed border-coral-600 bg-coral-50 p-4">
            <div className="flex items-center justify-between"><p className="font-display text-xl font-semibold text-coral-700">{c.code}</p><CopyButton value={c.code} /></div>
            <p className="text-sm">{c.description}</p>
            <p className="text-xs text-fg-muted">{c.type === "PERCENT" ? `${c.value}%` : formatBRL(c.value)}{c.maxDiscountCents ? ` (até ${formatBRL(c.maxDiscountCents)})` : ""}{c.minOrderCents ? ` · mínimo ${formatBRL(c.minOrderCents)}` : ""}{c.firstPurchaseOnly ? " · primeira compra" : ""}{c.endsAt ? ` · até ${formatDate(c.endsAt)}` : ""}</p>
          </div>
        ))}
      </div>
      {!list.length ? <p className="text-sm text-fg-muted">Nenhum cupom disponível agora.</p> : null}
      {used.length ? <section><h2 className="mb-2 font-semibold">Cupons utilizados</h2>{used.map((u) => <p key={u.id} className="text-sm text-fg-muted">{u.coupon.code} · reserva {u.order.number} · −{formatBRL(u.discountCents)}</p>)}</section> : null}
    </>
  );
}
