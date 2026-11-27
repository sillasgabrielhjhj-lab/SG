import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUserPage } from "@/server/auth/guards";
import { db } from "@/server/db";
import { tryGetPaymentGateway } from "@/server/providers/payments";
import { getSiteSettings } from "@/features/settings/queries";
import { installmentsFor } from "@/features/checkout/installments";
import { PaymentStatusView } from "@/features/checkout/components/payment-status";

export const metadata: Metadata = { title: "Pagamento", robots: { index: false } };

export default async function PaymentPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const user = await requireUserPage(`/checkout/pagamento/${number}`);
  const order = await db.order.findFirst({ where: { number, userId: user.id }, include: { payments: { orderBy: { createdAt: "desc" }, take: 1 }, items: { select: { title: true, status: true, priceCents: true } } } });
  if (!order) notFound();
  const gw = tryGetPaymentGateway();
  const payment = order.payments[0] ?? null;
  const clientAction = payment?.providerPaymentId && payment.status === "PENDING" && gw.gateway?.getClientAction ? await gw.gateway.getClientAction(payment.providerPaymentId).catch(() => null) : null;
  const settings = await getSiteSettings();
  return (
    <PaymentStatusView
      order={{ number: order.number, status: order.status, totalCents: order.totalCents, expiresAt: order.expiresAt.toISOString(), items: order.items }}
      payment={payment ? { status: payment.status, method: payment.method, amountCents: payment.amountCents, installments: payment.installments, pixQrCode: payment.pixQrCode, pixQrCodeImage: payment.pixQrCodeImage, pixExpiresAt: payment.pixExpiresAt?.toISOString() ?? null, failureReason: payment.failureReason, isSandbox: payment.isSandbox, cardLast4: payment.cardLast4 } : null}
      gateway={{ name: gw.gateway?.name ?? "", publicKey: gw.gateway?.publicKey ?? process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ?? null, pix: settings.pixEnabled && Boolean(gw.gateway?.supportsMethods.includes("PIX")), card: settings.cardEnabled && Boolean(gw.gateway?.supportsMethods.includes("CREDIT_CARD")) }}
      installments={installmentsFor(order.totalCents, settings)}
      clientAction={clientAction}
    />
  );
}
