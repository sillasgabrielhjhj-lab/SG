"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAction, ok, runAction } from "@/server/action";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/request";
import { addOfferToCart, removeCartItem, revalidateCart, setCartCoupon } from "@/features/cart/service";

export const addToCartAction = createAction(
  z.object({ searchId: z.string().regex(/^[a-f0-9]{24}$/), offerId: z.string().min(3).max(80) }),
  async ({ searchId, offerId }) => {
    await enforceRateLimit(`cart:${await getClientIp()}`, 60, 60);
    const offer = await addOfferToCart(searchId, offerId);
    revalidatePath("/", "layout");
    return ok({ title: offer.title }, "Adicionado ao carrinho de viagem.");
  },
  "cart.add",
);

export const removeCartItemAction = createAction(z.object({ itemId: z.string().min(1).max(40) }), async ({ itemId }) => {
  await removeCartItem(itemId);
  revalidatePath("/", "layout");
  return ok(undefined, "Item removido.");
});

export const applyCouponAction = createAction(z.object({ code: z.string().trim().min(3, "Informe o cupom").max(30) }), async ({ code }) => {
  await enforceRateLimit(`coupon:${await getClientIp()}`, 15, 600);
  await setCartCoupon(code);
  revalidatePath("/carrinho");
  revalidatePath("/checkout");
  return ok(undefined, "Cupom aplicado.");
});

export async function removeCouponAction() {
  return runAction(async () => {
    await setCartCoupon(null);
    revalidatePath("/carrinho");
    revalidatePath("/checkout");
    return ok(undefined, "Cupom removido.");
  });
}

export async function revalidateCartAction() {
  return runAction(async () => {
    await enforceRateLimit(`revalidate:${await getClientIp()}`, 20, 600);
    const changes = await revalidateCart();
    revalidatePath("/carrinho");
    revalidatePath("/checkout");
    return ok(changes);
  });
}
