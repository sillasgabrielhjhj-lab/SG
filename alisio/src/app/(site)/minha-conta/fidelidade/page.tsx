import type { Metadata } from "next";
import { requireUser } from "@/server/auth/guards";
import { db } from "@/server/db";
import { PageTitle } from "@/components/layout/account-shell";
import { ActionButton } from "@/components/forms/action-form";
import { redeemRewardAction } from "@/features/account/actions";
import { getSiteSettings } from "@/features/settings/queries";
import { DEFAULT_TIER_THRESHOLDS } from "@/features/loyalty/service";
import { formatDate, formatNumber } from "@/lib/format";
import type { LoyaltyTier } from "@/generated/prisma/enums";

export const metadata: Metadata = { title: "Programa de fidelidade", robots: { index: false } };
const TIER: Record<LoyaltyTier, string> = { BRONZE: "Bronze", SILVER: "Prata", GOLD: "Ouro", PLATINUM: "Platina" };

export default async function LoyaltyPage() {
  const user = await requireUser();
  const settings = await getSiteSettings();
  if (!settings.loyaltyEnabled) return (<><PageTitle title="Programa de fidelidade" /><p className="rounded-panel border border-line bg-surface p-5 text-sm text-fg-muted">O programa de fidelidade ainda não está ativo. Quando for lançado, as regras de acúmulo e resgate aparecerão aqui — nenhuma compra anterior gera pontos retroativos sem regra divulgada.</p></>);
  const [u, txs, rewards] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { loyaltyPoints: true, loyaltyLifetime: true, loyaltyTier: true } }),
    db.loyaltyTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.loyaltyReward.findMany({ where: { active: true }, orderBy: { pointsCost: "asc" } }),
  ]);
  const thresholds = (settings.tierThresholds as Record<LoyaltyTier, number> | null) ?? DEFAULT_TIER_THRESHOLDS;
  return (
    <>
      <PageTitle title="Programa de fidelidade" description={`Ganhe ${settings.pointsPerBRL} ponto(s) por real gasto em reservas confirmadas. Pontos expiram em ${settings.pointsExpiryMonths} meses.`} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-panel bg-brand-900 p-5 text-white"><p className="text-xs text-white/70">Saldo</p><p className="text-3xl font-bold tabular">{formatNumber(u.loyaltyPoints)}</p><p className="text-xs">pontos</p></div>
        <div className="rounded-panel border border-line bg-surface p-5"><p className="text-xs text-fg-muted">Categoria</p><p className="font-display text-2xl font-semibold">{TIER[u.loyaltyTier]}</p></div>
        <div className="rounded-panel border border-line bg-surface p-5 text-xs text-fg-muted">{(Object.keys(TIER) as LoyaltyTier[]).map((t) => <p key={t}>{TIER[t]}: a partir de {formatNumber(thresholds[t])} pontos acumulados</p>)}</div>
      </div>
      <section><h2 className="mb-2 font-semibold">Recompensas</h2><div className="grid gap-3 sm:grid-cols-2">{rewards.map((r) => <div key={r.id} className="rounded-panel border border-line bg-surface p-4"><p className="font-semibold">{r.name}</p><p className="text-sm text-fg-muted">{r.description}</p><p className="mt-1 text-xs">{formatNumber(r.pointsCost)} pontos · categoria mínima {TIER[r.minTier]}</p><div className="mt-2"><ActionButton action={redeemRewardAction} payload={{ rewardId: r.id }} confirm={`Resgatar por ${r.pointsCost} pontos?`}>Resgatar</ActionButton></div></div>)}</div></section>
      <section><h2 className="mb-2 font-semibold">Extrato</h2><ul className="divide-y divide-line rounded-panel border border-line bg-surface text-sm">{txs.map((t) => <li key={t.id} className="flex justify-between p-3"><span>{formatDate(t.createdAt)} · {t.description}</span><span className={t.points > 0 ? "text-success-700" : "text-danger-700"}>{t.points > 0 ? "+" : ""}{formatNumber(t.points)}</span></li>)}{!txs.length ? <li className="p-3 text-fg-muted">Sem movimentações.</li> : null}</ul></section>
    </>
  );
}
