import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { runSearch } from "@/features/search/service";
import { placeOrder } from "@/features/checkout/service";
import { applyPaymentStatus } from "@/features/payments/service";
import { expireOrder, fulfillOrder, cancelOrderItem } from "@/features/bookings/fulfillment";
import { addDaysISO, todayISO } from "@/features/travel/search-params";
import type { Offer } from "@/features/travel/types";
import type { Prisma } from "@/generated/prisma/client";

const run = randomUUID().slice(0, 8);
let destinationId = "";

async function makeUser() {
  return db.user.create({ data: { email: `int-${run}-${randomUUID().slice(0, 6)}@test.dev`, name: "Teste Integração" } });
}

async function cartWith(userId: string, offers: Offer[]) {
  const cart = await db.cart.create({ data: { userId } });
  for (const o of offers) {
    await db.cartItem.create({ data: { cartId: cart.id, vertical: o.vertical, providerCode: o.provider, offerRef: o.providerRef, title: o.title, snapshot: o as unknown as Prisma.InputJsonValue, priceCents: o.price.totalCents, paymentModel: o.paymentModel, travelers: o.travelers, isDemo: o.isDemo, startDate: new Date(`${o.startDate}T12:00:00Z`), expiresAt: new Date(Date.now() + 20 * 60000) } });
  }
}

const traveler = { type: "ADULT" as const, firstName: "Ana", lastName: "Teste", birthDate: "1990-01-01", gender: "FEMALE" as const, nationality: "BR", documentType: "CPF" as const, documentNumber: "52998224725" };
const contact = { name: "Ana Teste", email: "ana@test.dev", phone: "11987654321" };

async function pay(orderNumber: string) {
  const order = await db.order.findUniqueOrThrow({ where: { number: orderNumber }, include: { payments: true } });
  const p = order.payments[0]!;
  await applyPaymentStatus({ provider: p.provider, providerPaymentId: p.providerPaymentId!, status: "PAID", eventId: `evt-${randomUUID()}`, paidAmountCents: p.amountCents });
  return order;
}

beforeAll(async () => {
  await db.siteSettings.upsert({ where: { id: "default" }, create: { id: "default" }, update: { serviceFeeBps: 0, serviceFeeFixedCents: 0, pixEnabled: true } });
  for (const code of ["demo", "direct"]) {
    await db.supplier.upsert({ where: { code }, create: { code, name: code, verticals: code === "demo" ? ["FLIGHT", "HOTEL", "CAR", "ACTIVITY", "INSURANCE", "TRANSFER", "BUS", "CRUISE"] : ["HOTEL", "ACTIVITY"], status: "ACTIVE", environment: code === "demo" ? "SANDBOX" : "PRODUCTION" }, update: { status: "ACTIVE", markupBps: 0 } });
  }
  for (const [iata, city, lat, lng] of [["GRU", "São Paulo", -23.43, -46.47], ["SSA", "Salvador", -12.91, -38.33]] as const) {
    await db.airport.upsert({ where: { iata }, create: { iata, name: iata, city, country: "Brasil", countryCode: "BR", lat, lng, timezone: "America/Sao_Paulo", isMajor: true }, update: {} });
  }
  const dest = await db.destination.upsert({ where: { slug: `int-${run}` }, create: { slug: `int-${run}`, name: `Destino ${run}`, country: "Brasil", countryCode: "BR", scope: "NATIONAL", summary: "Destino de teste", description: "Destino criado pelos testes de integração." }, update: {} });
  destinationId = dest.id;
});

describe("fluxo de reserva", () => {
  it("cria reserva, confirma pagamento por webhook e emite no fornecedor", async () => {
    const user = await makeUser();
    const d1 = addDaysISO(todayISO(), 30);
    const search = await runSearch("FLIGHT", { tripType: "oneway", slices: [{ origin: "GRU", destination: "SSA", date: d1 }], adults: 1, children: 0, infants: 0, cabin: "economy", flexible: false });
    expect(search.offers.length).toBeGreaterThan(0);
    const offer = search.offers[0]!;
    await cartWith(user.id, [offer]);

    const key = randomUUID();
    const input = { idempotencyKey: key, travelers: [traveler], contact, paymentMethod: "PIX" as const, installments: 1, acceptedTotalCents: offer.price.totalCents, acceptTerms: true as const };
    const { orderNumber } = await placeOrder(user.id, input);
    // Clique duplo: mesma chave → mesma reserva, sem duplicar.
    expect((await placeOrder(user.id, input)).orderNumber).toBe(orderNumber);
    expect(await db.order.count({ where: { userId: user.id } })).toBe(1);

    const order = await db.order.findUniqueOrThrow({ where: { number: orderNumber }, include: { payments: true, travelers: true } });
    expect(order.status).toBe("PENDING_PAYMENT");
    expect(order.payments[0]?.pixQrCode).toBeTruthy();
    expect(order.travelers[0]?.documentNumberEnc).not.toContain("52998224725");

    await pay(orderNumber);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PROCESSING");
    // Webhook repetido não regride nem duplica efeitos.
    await applyPaymentStatus({ provider: order.payments[0]!.provider, providerPaymentId: order.payments[0]!.providerPaymentId!, status: "PENDING", eventId: "late-pending" });

    await fulfillOrder(order.id);
    const done = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
    expect(done.status).toBe("CONFIRMED");
    expect(done.items[0]?.supplierReference).toMatch(/^DM/);
  });

  it("recusa quando o total aceito difere do recalculado no servidor", async () => {
    const user = await makeUser();
    const search = await runSearch("INSURANCE", { region: "EUROPA", start: addDaysISO(todayISO(), 10), end: addDaysISO(todayISO(), 20), travelers: 1, seniors: 0 });
    await cartWith(user.id, [search.offers[0]!]);
    await expect(placeOrder(user.id, { idempotencyKey: randomUUID(), travelers: [traveler], contact, paymentMethod: "PIX", installments: 1, acceptedTotalCents: 1, acceptTerms: true })).rejects.toThrow(/valor total foi atualizado/);
  });

  it("inventário próprio: allotment esgotado → item não emitido e reembolso automático", async () => {
    const hotel = await db.hotel.create({ data: { slug: `int-h-${run}`, name: "Hotel Integração", destinationId, address: "Rua Teste", summary: "Hotel de teste", description: "Hotel de teste de integração.", amenities: [], images: [], cancellationPolicy: "Teste" } });
    const room = await db.room.create({ data: { hotelId: hotel.id, name: "Duplo", description: "Quarto", beds: "1 casal", baseRateCents: 30_000 } });
    const checkIn = addDaysISO(todayISO(), 15);
    const checkOut = addDaysISO(checkIn, 2);
    for (const date of [checkIn, addDaysISO(checkIn, 1)]) await db.roomInventory.create({ data: { roomId: room.id, date: new Date(`${date}T00:00:00Z`), allotment: 1 } });
    const params = { destination: `int-${run}`, checkIn, checkOut, rooms: 1, adults: 1, childAges: [], hotelSlug: hotel.slug };
    const offer = (await runSearch("HOTEL", params)).offers.find((o) => o.provider === "direct")!;
    expect(offer.price.totalCents).toBe(60_000);

    const [u1, u2] = [await makeUser(), await makeUser()];
    await cartWith(u1.id, [offer]);
    await cartWith(u2.id, [offer]);
    const o1 = await placeOrder(u1.id, { idempotencyKey: randomUUID(), travelers: [traveler], contact, paymentMethod: "PIX", installments: 1, acceptedTotalCents: 60_000, acceptTerms: true });
    const o2 = await placeOrder(u2.id, { idempotencyKey: randomUUID(), travelers: [traveler], contact, paymentMethod: "PIX", installments: 1, acceptedTotalCents: 60_000, acceptTerms: true });
    const first = await pay(o1.orderNumber);
    const second = await pay(o2.orderNumber);
    await Promise.all([fulfillOrder(first.id), fulfillOrder(second.id)]);
    const results = await db.order.findMany({ where: { id: { in: [first.id, second.id] } }, include: { refunds: true, items: true } });
    expect(results.map((r) => r.status).sort()).toEqual(["CONFIRMED", "REFUNDED"]);
    const failed = results.find((r) => r.status === "REFUNDED")!;
    expect(failed.items[0]?.status).toBe("FAILED");
    expect(failed.refunds[0]?.amountCents).toBe(60_000);
    const inv = await db.roomInventory.findMany({ where: { roomId: room.id } });
    expect(inv.every((i) => i.booked === 1)).toBe(true);

    // Cancelamento dentro do prazo gratuito devolve o valor e libera o allotment.
    const confirmed = results.find((r) => r.status === "CONFIRMED")!;
    const c = await cancelOrderItem({ itemId: confirmed.items[0]!.id, userId: confirmed.userId, reason: "teste" });
    expect(c.refundCents).toBe(60_000);
    expect((await db.roomInventory.findMany({ where: { roomId: room.id } })).every((i) => i.booked === 0)).toBe(true);
  });

  it("reserva não paga expira e pagamento tardio é estornado", async () => {
    const user = await makeUser();
    const search = await runSearch("TRANSFER", { from: "GRU", to: "Hotel", date: addDaysISO(todayISO(), 9), time: "10:00", passengers: 2 });
    await cartWith(user.id, [search.offers[0]!]);
    const { orderNumber } = await placeOrder(user.id, { idempotencyKey: randomUUID(), travelers: [traveler, { ...traveler, firstName: "Bia" }], contact, paymentMethod: "PIX", installments: 1, acceptedTotalCents: search.offers[0]!.price.totalCents, acceptTerms: true });
    const order = await db.order.update({ where: { number: orderNumber }, data: { expiresAt: new Date(Date.now() - 1000) }, include: { payments: true } });
    const providerPaymentId = order.payments[0]!.providerPaymentId!;
    await expireOrder(order.id);
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("EXPIRED");
    // O pagamento cancelado volta a "pago" no provedor (PIX liquidado tarde): estorno integral.
    await db.payment.update({ where: { providerPaymentId }, data: { status: "PENDING" } });
    await applyPaymentStatus({ provider: "dev", providerPaymentId, status: "PAID", eventId: `late-${run}`, paidAmountCents: order.payments[0]!.amountCents });
    const refunds = await db.refund.findMany({ where: { orderId: order.id } });
    expect(refunds[0]?.amountCents).toBe(order.payments[0]!.amountCents);
  });
});
