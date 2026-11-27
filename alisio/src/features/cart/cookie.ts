import "server-only";
import { cookies } from "next/headers";
import { isProduction } from "@/server/env";
import { generateToken, hashToken } from "@/server/auth/tokens";

const CART_COOKIE = isProduction ? "__Host-als_cart" : "als_cart";

export async function getGuestCartTokenHash(): Promise<string | null> {
  const token = (await cookies()).get(CART_COOKIE)?.value;
  return token && token.length <= 100 ? hashToken(token) : null;
}

/** Garante o cookie do carrinho de convidado (somente em Server Actions/Route Handlers). */
export async function ensureGuestCartTokenHash(): Promise<string> {
  const store = await cookies();
  let token = store.get(CART_COOKIE)?.value;
  if (!token || token.length > 100) {
    token = generateToken();
    store.set(CART_COOKIE, token, { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  }
  return hashToken(token);
}

export async function clearGuestCartCookie() {
  (await cookies()).delete(CART_COOKIE);
}
