import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUserPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { decrypt } from "@/server/crypto";
import { tryGetPaymentGateway } from "@/server/providers/payments";
import { getCartView } from "@/features/cart/service";
import { getSiteSettings } from "@/features/settings/queries";
import { installmentsFor } from "@/features/checkout/installments";
import { orderRequirement } from "@/features/orders/travelers";
import { CheckoutFlow } from "@/features/checkout/components/checkout-flow";

export const metadata: Metadata = { title: "Finalizar compra", robots: { index: false } };

export default async function CheckoutPage() {
  const user = await requireUserPage("/checkout");
  const cart = await getCartView();
  if (!cart.items.length) redirect("/carrinho");
  const [settings, saved, profile] = await Promise.all([
    getSiteSettings(),
    db.traveler.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, email: true, phone: true } }),
  ]);
  const gw = tryGetPaymentGateway();
  const req = orderRequirement(cart.items.map((i) => i.offer));
  return (
    <CheckoutFlow
      cart={cart}
      requirement={req}
      user={{ name: profile.name, email: profile.email, phone: profile.phone ?? "" }}
      savedTravelers={saved.map((t) => ({ id: t.id, firstName: t.firstName, lastName: t.lastName, birthDate: t.birthDate.toISOString().slice(0, 10), gender: t.gender, nationality: t.nationality, documentType: t.documentType, documentNumber: decrypt(t.documentNumberEnc), documentExpiry: t.documentExpiry?.toISOString().slice(0, 10) ?? "" }))}
      payment={{
        gateway: gw.gateway?.name ?? null,
        configError: gw.configError,
        publicKey: gw.gateway?.publicKey ?? process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ?? null,
        pix: settings.pixEnabled && Boolean(gw.gateway?.supportsMethods.includes("PIX")),
        card: settings.cardEnabled && Boolean(gw.gateway?.supportsMethods.includes("CREDIT_CARD")),
        installments: cart.totals.totalCents > 0 ? installmentsFor(cart.totals.totalCents, settings) : [],
      }}
    />
  );
}
