import "server-only";
import { db } from "@/server/db";
import { conflict, notFound } from "@/server/errors";
import { getCurrentUser } from "@/server/auth/guards";
import { getOfferFromSearch, priceFromCost } from "@/features/search/service";
import { computeTotals, type Totals } from "@/features/pricing/engine";
import { loadValidCoupon } from "@/features/coupons/validate.server";
import { getSiteSettings } from "@/features/settings/queries";
import { getActiveProvider, tracked } from "@/server/suppliers/registry";
import { clearGuestCartCookie, ensureGuestCartTokenHash, getGuestCartTokenHash } from "@/features/cart/cookie";
import type { Offer } from "@/features/travel/types";
import type { Prisma } from "@/generated/prisma/client";

const MAX_ITEMS = 12;

export type CartItemView = {
  id: string;
  vertical: Offer["vertical"];
  title: string;
  subtitle: string | null;
  priceCents: number;
  paymentModel: "PREPAID" | "PAY_AT_DESTINATION";
  startDate: string | null;
  endDate: string | null;
  travelers: number;
  isDemo: boolean;
  expired: boolean;
  offer: Offer;
};

export type CartView = { id: string | null; items: CartItemView[]; couponCode: string | null; totals: Totals };

async function findCart(create: boolean) {
  const user = await getCurrentUser();
  if (user) {
    const existing = await db.cart.findUnique({ where: { userId: user.id } });
    if (existing || !create) return existing;
    return db.cart.create({ data: { userId: user.id } });
  }
  const tokenHash = create ? await ensureGuestCartTokenHash() : await getGuestCartTokenHash();
  if (!tokenHash) return null;
  const existing = await db.cart.findUnique({ where: { guestTokenHash: tokenHash } });
  if (existing || !create) return existing;
  return db.cart.create({ data: { guestTokenHash: tokenHash } });
}

export async function getCartView(): Promise<CartView> {
  const user = await getCurrentUser();
  const cart = await findCart(false);
  const settings = await getSiteSettings();
  const empty = computeTotals({ items: [], fees: settings });
  if (!cart) return { id: null, items: [], couponCode: null, totals: empty };
  const rows = await db.cartItem.findMany({ where: { cartId: cart.id }, orderBy: { createdAt: "asc" } });
  const now = Date.now();
  const items: CartItemView[] = rows.map((r) => ({
    id: r.id,
    vertical: r.vertical,
    title: r.title,
    subtitle: r.subtitle,
    priceCents: r.priceCents,
    paymentModel: r.paymentModel,
    startDate: r.startDate?.toISOString().slice(0, 10) ?? null,
    endDate: r.endDate?.toISOString().slice(0, 10) ?? null,
    travelers: r.travelers,
    isDemo: r.isDemo,
    expired: r.expiresAt.getTime() <= now,
    offer: r.snapshot as unknown as Offer,
  }));
  const [bundleRules, couponResult] = await Promise.all([
    db.bundleRule.findMany({ where: { active: true } }),
    cart.couponCode ? loadValidCoupon(cart.couponCode, user?.id ?? null) : Promise.resolve({ coupon: null, error: null }),
  ]);
  const totals = computeTotals({ items, coupon: couponResult.coupon, couponError: couponResult.error, bundleRules, fees: settings });
  return { id: cart.id, items, couponCode: cart.couponCode, totals };
}

export async function getCartCount(): Promise<number> {
  const cart = await findCart(false);
  return cart ? db.cartItem.count({ where: { cartId: cart.id } }) : 0;
}

function toDate(iso?: string) {
  return iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`) : null;
}

export async function addOfferToCart(searchId: string, offerId: string) {
  const offer = await getOfferFromSearch(searchId, offerId);
  if (!offer) throw notFound("Esta cotação expirou. Refaça a busca para ver preços atualizados.");
  if (Date.parse(offer.expiresAt) <= Date.now()) throw conflict("Esta cotação expirou. Refaça a busca para ver preços atualizados.");
  const cart = await findCart(true);
  const count = await db.cartItem.count({ where: { cartId: cart!.id } });
  if (count >= MAX_ITEMS) throw conflict(`O carrinho aceita até ${MAX_ITEMS} serviços por compra.`);
  const data = {
    vertical: offer.vertical,
    providerCode: offer.provider,
    offerRef: offer.providerRef,
    title: offer.title,
    subtitle: offer.subtitle ?? null,
    snapshot: offer as unknown as Prisma.InputJsonValue,
    priceCents: offer.price.totalCents,
    paymentModel: offer.paymentModel,
    startDate: toDate(offer.startDate),
    endDate: toDate(offer.endDate),
    travelers: offer.travelers,
    isDemo: offer.isDemo,
    expiresAt: new Date(offer.expiresAt),
  };
  await db.cartItem.upsert({
    where: { cartId_providerCode_offerRef: { cartId: cart!.id, providerCode: offer.provider, offerRef: offer.providerRef } },
    create: { cartId: cart!.id, ...data },
    update: data,
  });
  await db.cart.update({ where: { id: cart!.id }, data: { updatedAt: new Date() } });
  return offer;
}

export async function removeCartItem(itemId: string) {
  const cart = await findCart(false);
  if (!cart) return;
  await db.cartItem.deleteMany({ where: { id: itemId, cartId: cart.id } });
}

export async function setCartCoupon(code: string | null) {
  const cart = await findCart(true);
  if (code) {
    const user = await getCurrentUser();
    const { error } = await loadValidCoupon(code, user?.id ?? null);
    if (error) throw conflict(error);
  }
  await db.cart.update({ where: { id: cart!.id }, data: { couponCode: code ? code.trim().toUpperCase() : null } });
}

/** Mescla o carrinho de convidado no carrinho do usuário (login/cadastro). */
export async function mergeGuestCart(userId: string) {
  const tokenHash = await getGuestCartTokenHash();
  if (!tokenHash) return;
  const guest = await db.cart.findUnique({ where: { guestTokenHash: tokenHash }, include: { items: true } });
  if (!guest) return;
  const target = (await db.cart.findUnique({ where: { userId } })) ?? (await db.cart.create({ data: { userId } }));
  for (const item of guest.items) {
    const { id: _id, cartId: _cartId, createdAt: _c, snapshot, ...rest } = item;
    await db.cartItem.upsert({
      where: { cartId_providerCode_offerRef: { cartId: target.id, providerCode: item.providerCode, offerRef: item.offerRef } },
      create: { ...rest, snapshot: snapshot as Prisma.InputJsonValue, cartId: target.id },
      update: {},
    });
  }
  if (guest.couponCode && !target.couponCode) await db.cart.update({ where: { id: target.id }, data: { couponCode: guest.couponCode } });
  await db.cart.delete({ where: { id: guest.id } });
  await clearGuestCartCookie();
}

export type RevalidationChange = { itemId: string; title: string; status: "unchanged" | "price_changed" | "unavailable" | "error"; oldPriceCents: number; newPriceCents?: number; message?: string };

/**
 * Revalida disponibilidade e preço de cada item no fornecedor antes do
 * pagamento. Itens com preço alterado são atualizados (o cliente precisa
 * aceitar o novo valor); indisponíveis são sinalizados para remoção.
 */
export async function revalidateCart(): Promise<RevalidationChange[]> {
  const cart = await findCart(false);
  if (!cart) return [];
  const rows = await db.cartItem.findMany({ where: { cartId: cart.id } });
  return Promise.all(
    rows.map(async (row): Promise<RevalidationChange> => {
      const offer = row.snapshot as unknown as Offer;
      const base = { itemId: row.id, title: row.title, oldPriceCents: row.priceCents };
      const active = await getActiveProvider(row.providerCode);
      if (!active) return { ...base, status: "unavailable", message: "Fornecedor indisponível no momento." };
      try {
        const r = await tracked(active.ctx, "revalidate", () => active.provider.revalidate(offer, active.ctx));
        if (!r.available || !r.cost) return { ...base, status: "unavailable", message: r.message ?? "Sem disponibilidade." };
        const price = await priceFromCost(r.cost, active.markupBps, offer.travelers);
        const expiresAt = new Date(r.expiresAt ?? Date.now() + 15 * 60000);
        const newOffer = { ...offer, price, expiresAt: expiresAt.toISOString() };
        await db.cartItem.update({ where: { id: row.id }, data: { priceCents: price.totalCents, expiresAt, snapshot: newOffer as unknown as Prisma.InputJsonValue } });
        return price.totalCents === row.priceCents ? { ...base, status: "unchanged", newPriceCents: price.totalCents } : { ...base, status: "price_changed", newPriceCents: price.totalCents, message: r.message };
      } catch {
        return { ...base, status: "error", message: "Não foi possível confirmar com o fornecedor. Tente novamente." };
      }
    }),
  );
}
