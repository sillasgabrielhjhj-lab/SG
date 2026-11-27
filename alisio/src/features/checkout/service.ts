import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { AppError, conflict, notFound } from "@/server/errors";
import { encrypt, last4 } from "@/server/crypto";
import { env } from "@/server/env";
import { logger } from "@/server/observability/logger";
import { getPaymentGateway } from "@/server/providers/payments";
import { isProviderError } from "@/server/providers/errors";
import { enqueue } from "@/server/jobs/queue";
import { computeTotals } from "@/features/pricing/engine";
import { loadValidCoupon } from "@/features/coupons/validate.server";
import { getSiteSettings } from "@/features/settings/queries";
import { generateOrderNumber } from "@/features/orders/numbers";
import { ageOn, orderRequirement } from "@/features/orders/travelers";
import { chargeAmountFor, installmentsFor } from "@/features/checkout/installments";
import type { PlaceOrderInput } from "@/features/checkout/schemas";
import type { Offer } from "@/features/travel/types";
import type { Prisma } from "@/generated/prisma/client";
import { onlyDigits } from "@/lib/format";

const ORDER_PAYMENT_WINDOW_MIN = 30;

function validateTravelers(offers: Offer[], travelers: PlaceOrderInput["travelers"]) {
  const req = orderRequirement(offers);
  const count = (t: string) => travelers.filter((x) => x.type === t).length;
  if (count("ADULT") !== req.adults || count("CHILD") !== req.children || count("INFANT") !== req.infants) {
    throw new AppError("VALIDATION", `Informe ${req.adults} adulto(s)${req.children ? `, ${req.children} criança(s)` : ""}${req.infants ? ` e ${req.infants} bebê(s)` : ""}.`);
  }
  const firstTrip = offers.map((o) => o.startDate).sort()[0]!;
  travelers.forEach((t, i) => {
    const age = ageOn(t.birthDate, firstTrip);
    if (t.type === "ADULT" && age < 12) throw new AppError("VALIDATION", `Viajante ${i + 1}: adultos devem ter 12 anos ou mais na data da viagem.`, { fieldErrors: { [`travelers.${i}.birthDate`]: ["Idade incompatível"] } });
    if (t.type === "CHILD" && (age < 2 || age > 11)) throw new AppError("VALIDATION", `Viajante ${i + 1}: crianças devem ter de 2 a 11 anos na data da viagem.`, { fieldErrors: { [`travelers.${i}.birthDate`]: ["Idade incompatível"] } });
    if (t.type === "INFANT" && age >= 2) throw new AppError("VALIDATION", `Viajante ${i + 1}: bebês devem ter menos de 2 anos na data da viagem.`, { fieldErrors: { [`travelers.${i}.birthDate`]: ["Idade incompatível"] } });
    const lastDay = offers.map((o) => o.endDate ?? o.startDate).sort().at(-1)!;
    if (t.documentType === "PASSPORT" && t.documentExpiry && t.documentExpiry <= lastDay) throw new AppError("VALIDATION", `Viajante ${i + 1}: o passaporte vence antes do fim da viagem.`);
  });
}

/**
 * Cria a reserva a partir do carrinho do usuário. Tudo é recalculado no
 * servidor; o total aceito pelo cliente precisa bater com o calculado
 * (proteção contra preço alterado entre a revisão e o clique).
 * Idempotente pela chave enviada pelo navegador (clique duplo / reenvio).
 */
export async function placeOrder(userId: string, input: PlaceOrderInput): Promise<{ orderNumber: string }> {
  const existing = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { number: true, userId: true } });
  if (existing) {
    if (existing.userId !== userId) throw conflict("Requisição duplicada.");
    return { orderNumber: existing.number };
  }

  const cart = await db.cart.findUnique({ where: { userId }, include: { items: { orderBy: { createdAt: "asc" } } } });
  if (!cart || cart.items.length === 0) throw conflict("Seu carrinho está vazio.");
  if (cart.items.some((i) => i.expiresAt.getTime() <= Date.now())) throw conflict("Algumas cotações expiraram. Revalide os preços na etapa de conferência.");
  const offers = cart.items.map((i) => i.snapshot as unknown as Offer);
  validateTravelers(offers, input.travelers);

  const settings = await getSiteSettings();
  if (input.paymentMethod === "PIX" && !settings.pixEnabled) throw conflict("PIX indisponível no momento.");
  if (input.paymentMethod === "CREDIT_CARD" && !settings.cardEnabled) throw conflict("Cartão indisponível no momento.");
  const gateway = getPaymentGateway();
  if (!gateway.supportsMethods.includes(input.paymentMethod)) throw conflict("Forma de pagamento indisponível.");

  const [bundleRules, couponResult] = await Promise.all([
    db.bundleRule.findMany({ where: { active: true } }),
    cart.couponCode ? loadValidCoupon(cart.couponCode, userId) : Promise.resolve({ coupon: null, error: null }),
  ]);
  if (couponResult.error) throw conflict(`Cupom: ${couponResult.error} Remova-o para continuar.`);
  const totals = computeTotals({ items: cart.items, coupon: couponResult.coupon, bundleRules, fees: settings });
  if (totals.couponError) throw conflict(`Cupom: ${totals.couponError}`);
  if (totals.totalCents !== input.acceptedTotalCents) throw conflict("O valor total foi atualizado. Revise o resumo antes de confirmar.");
  if (input.paymentMethod === "CREDIT_CARD") {
    if (!installmentsFor(totals.totalCents, settings).some((o) => o.count === input.installments)) throw conflict("Número de parcelas indisponível para este valor.");
    if (!input.cardToken) throw new AppError("VALIDATION", "Informe os dados do cartão.");
  }
  const isDemo = cart.items.some((i) => i.isDemo);
  const number = generateOrderNumber();

  const order = await db.$transaction(async (tx) => {
    const created = await tx.order.create({
      data: {
        number,
        userId,
        status: totals.totalCents === 0 ? "PROCESSING" : "PENDING_PAYMENT",
        contactName: input.contact.name,
        contactEmail: input.contact.email,
        contactPhone: input.contact.phone,
        subtotalCents: totals.subtotalCents,
        discountCents: totals.couponDiscountCents,
        bundleDiscountCents: totals.bundleDiscountCents,
        feesCents: totals.feesCents,
        totalCents: totals.totalCents,
        payLaterCents: totals.payLaterCents,
        couponId: couponResult.coupon?.id ?? null,
        couponCode: couponResult.coupon?.code ?? null,
        paymentMethod: totals.totalCents > 0 ? input.paymentMethod : null,
        installments: input.paymentMethod === "CREDIT_CARD" ? input.installments : 1,
        idempotencyKey: input.idempotencyKey,
        isDemo,
        expiresAt: new Date(Date.now() + ORDER_PAYMENT_WINDOW_MIN * 60000),
        paidAt: totals.totalCents === 0 ? new Date() : null,
        items: {
          create: cart.items.map((i) => {
            const offer = i.snapshot as unknown as Offer;
            return {
              vertical: i.vertical,
              providerCode: i.providerCode,
              offerRef: i.offerRef,
              title: i.title,
              subtitle: i.subtitle,
              snapshot: i.snapshot as Prisma.InputJsonValue,
              priceCents: i.priceCents,
              paymentModel: i.paymentModel,
              refundable: offer.refundable,
              cancellationPolicy: offer.cancellationPolicy,
              changePolicy: offer.changePolicy ?? null,
              startDate: i.startDate,
              endDate: i.endDate,
              isDemo: i.isDemo,
              hotelRoomId: offer.vertical === "HOTEL" ? (offer.details.room.id ?? null) : null,
              activitySessionId: offer.vertical === "ACTIVITY" ? (offer.details.sessionId ?? null) : null,
            };
          }),
        },
        travelers: {
          create: input.travelers.map((t) => ({
            type: t.type,
            firstName: t.firstName,
            lastName: t.lastName,
            birthDate: new Date(`${t.birthDate}T00:00:00Z`),
            gender: t.gender,
            nationality: t.nationality,
            documentType: t.documentType,
            documentNumberEnc: encrypt(JSON.stringify({ number: t.documentType === "CPF" ? onlyDigits(t.documentNumber) : t.documentNumber.toUpperCase(), expiry: t.documentExpiry ?? null })),
            documentLast4: last4(t.documentNumber),
          })),
        },
        events: { create: { type: "order.created", message: "Reserva criada. Aguardando pagamento.", actorId: userId } },
      },
    });
    if (couponResult.coupon) {
      const claimed = await tx.$executeRaw`UPDATE "Coupon" SET "usageCount" = "usageCount" + 1 WHERE "id" = ${couponResult.coupon.id} AND ("usageLimit" IS NULL OR "usageCount" < "usageLimit")`;
      if (claimed !== 1) throw conflict("O cupom acabou de atingir o limite de utilizações.");
      await tx.couponRedemption.create({ data: { couponId: couponResult.coupon.id, userId, orderId: created.id, discountCents: totals.couponDiscountCents } });
    }
    // Salva viajantes no perfil quando solicitado (documento criptografado).
    for (const t of input.travelers.filter((x) => x.saveToProfile)) {
      await tx.traveler.create({
        data: {
          userId,
          firstName: t.firstName,
          lastName: t.lastName,
          birthDate: new Date(`${t.birthDate}T00:00:00Z`),
          gender: t.gender,
          nationality: t.nationality,
          documentType: t.documentType,
          documentNumberEnc: encrypt(t.documentType === "CPF" ? onlyDigits(t.documentNumber) : t.documentNumber.toUpperCase()),
          documentLast4: last4(t.documentNumber),
          documentExpiry: t.documentExpiry ? new Date(`${t.documentExpiry}T00:00:00Z`) : null,
        },
      });
    }
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({ where: { id: cart.id }, data: { couponCode: null } });
    if (totals.totalCents === 0) await enqueue("booking.fulfill", { orderId: created.id }, { dedupeKey: `fulfill:${created.id}` }, tx);
    else await enqueue("order.expire", { orderId: created.id }, { runAt: new Date(Date.now() + (ORDER_PAYMENT_WINDOW_MIN + 1) * 60000), dedupeKey: `expire:${created.id}` }, tx);
    return created;
  });

  if (totals.totalCents > 0) {
    await startPayment(order.id, userId, {
      method: input.paymentMethod,
      installments: input.installments,
      cardToken: input.cardToken,
      cardBrand: input.cardBrand,
      cardLast4: input.cardLast4,
      paymentMethodId: input.paymentMethodId,
      issuerId: input.issuerId,
      payerCpf: input.travelers.find((t) => t.documentType === "CPF")?.documentNumber,
    }).catch((error: unknown) => {
      // O pedido existe; a página de pagamento permite tentar novamente.
      logger.warn("checkout.payment_start_failed", { orderId: order.id, error });
    });
  }
  return { orderNumber: number };
}

export type StartPaymentInput = {
  method: "PIX" | "CREDIT_CARD";
  installments: number;
  cardToken?: string;
  cardBrand?: string;
  cardLast4?: string;
  paymentMethodId?: string;
  issuerId?: string;
  payerCpf?: string;
};

/** Cria uma tentativa de pagamento no gateway (nova tentativa após recusa também passa aqui). */
export async function startPayment(orderId: string, userId: string, input: StartPaymentInput) {
  const order = await db.order.findFirst({ where: { id: orderId, userId }, include: { payments: { orderBy: { createdAt: "desc" } }, user: { select: { cpf: true } } } });
  if (!order) throw notFound("Reserva não encontrada.");
  if (order.status !== "PENDING_PAYMENT") throw conflict("Esta reserva não aguarda pagamento.");
  if (order.expiresAt.getTime() <= Date.now()) throw conflict("O prazo de pagamento expirou. Faça uma nova cotação.");
  if (order.payments.some((p) => p.status === "PENDING" || p.status === "AUTHORIZED")) {
    const pending = order.payments.find((p) => p.status === "PENDING" || p.status === "AUTHORIZED")!;
    if (pending.method === input.method) return pending;
    await cancelPendingPayment(pending.id);
  }
  const attempts = order.payments.length;
  if (attempts >= 6) throw conflict("Limite de tentativas de pagamento atingido. Fale com o atendimento.");

  const settings = await getSiteSettings();
  const gateway = getPaymentGateway();
  const installments = input.method === "CREDIT_CARD" ? input.installments : 1;
  const amountCents = chargeAmountFor(order.totalCents, installments, settings);
  if (gateway.minAmountCents && amountCents < gateway.minAmountCents) throw conflict("Valor abaixo do mínimo aceito pelo meio de pagamento.");
  const cpf = onlyDigits(input.payerCpf ?? order.user.cpf ?? "");

  const payment = await db.payment.create({
    data: {
      orderId: order.id,
      provider: gateway.name,
      idempotencyKey: `${order.id}:${attempts + 1}:${randomUUID()}`,
      method: input.method,
      amountCents,
      installments,
      isSandbox: gateway.isSandbox,
      events: { create: { type: "payment.created", status: "PENDING", message: `Tentativa ${attempts + 1} (${input.method})` } },
    },
  });
  try {
    const result = await gateway.createPayment({
      idempotencyKey: payment.idempotencyKey,
      paymentId: payment.id,
      amountCents,
      method: input.method,
      installments,
      description: `Reserva ${order.number}`,
      payer: { name: order.contactName, email: order.contactEmail, cpf, phone: order.contactPhone },
      cardToken: input.cardToken ?? null,
      cardBrand: input.cardBrand ?? null,
      cardLast4: input.cardLast4 ?? null,
      paymentMethodId: input.paymentMethodId ?? null,
      issuerId: input.issuerId ?? null,
      expiresAt: order.expiresAt,
      notificationUrl: `${env.APP_URL}/api/webhooks/payments/${gateway.name}`,
    });
    const updated = await db.payment.update({
      where: { id: payment.id },
      data: {
        providerPaymentId: result.providerPaymentId,
        pixQrCode: result.pix?.qrCode,
        pixQrCodeImage: result.pix?.qrCodeImageDataUrl,
        pixExpiresAt: result.pix?.expiresAt,
        cardBrand: result.card?.brand ?? input.cardBrand ?? null,
        cardLast4: result.card?.last4 ?? input.cardLast4 ?? null,
        failureReason: result.failureReason ?? null,
        events: { create: { type: "payment.gateway_response", status: result.status, message: result.failureReason ?? undefined } },
      },
    });
    await db.order.update({ where: { id: order.id }, data: { paymentMethod: input.method, installments } });
    // Status inicial também passa pela máquina de estados (ex.: cartão aprovado na hora).
    if (result.status !== "PENDING") {
      const { applyPaymentStatus } = await import("@/features/payments/service");
      await applyPaymentStatus({ provider: gateway.name, providerPaymentId: result.providerPaymentId, status: result.status, eventId: `create:${payment.id}` });
    }
    return updated;
  } catch (error) {
    const reason = isProviderError(error) || error instanceof AppError ? error.message : "Falha ao iniciar o pagamento.";
    await db.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureReason: reason.slice(0, 300), events: { create: { type: "payment.create_failed", status: "FAILED", message: reason.slice(0, 300) } } } });
    throw error;
  }
}

export async function cancelPendingPayment(paymentId: string) {
  const p = await db.payment.findUnique({ where: { id: paymentId } });
  if (!p || (p.status !== "PENDING" && p.status !== "AUTHORIZED")) return;
  if (p.providerPaymentId) await getPaymentGateway().cancelPayment(p.providerPaymentId).catch((error: unknown) => logger.warn("payments.cancel_failed", { paymentId, error }));
  await db.payment.update({ where: { id: paymentId }, data: { status: "CANCELLED", events: { create: { type: "payment.cancelled", status: "CANCELLED" } } } });
}
