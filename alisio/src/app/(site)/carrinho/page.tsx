import type { Metadata } from "next";
import { getCartView } from "@/features/cart/service";
import { getSiteSettings } from "@/features/settings/queries";
import { installmentsFor } from "@/features/checkout/installments";
import { CartPageView } from "@/features/cart/components/cart-view";
import { formatBRL } from "@/lib/money";

export const metadata: Metadata = { title: "Carrinho de viagem", robots: { index: false } };

export default async function CartPage() {
  const [cart, settings] = await Promise.all([getCartView(), getSiteSettings()]);
  const opts = cart.totals.totalCents > 0 && settings.cardEnabled ? installmentsFor(cart.totals.totalCents, settings) : [];
  const freeMax = [...opts].reverse().find((o) => o.interestFree);
  const hint = freeMax && freeMax.count > 1 ? `ou em até ${freeMax.count}x de ${formatBRL(freeMax.installmentCents)} sem juros no cartão` : null;
  return (
    <div className="container-page py-8">
      <h1 className="mb-6 font-display text-3xl font-semibold text-brand-950">Carrinho de viagem</h1>
      <CartPageView cart={cart} installmentsHint={hint} />
    </div>
  );
}
