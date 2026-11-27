"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAction, ok } from "@/server/action";
import { requirePermission } from "@/server/auth/guards";
import { destroyAllSessions } from "@/server/auth/session";
import { db } from "@/server/db";
import { conflict, notFound } from "@/server/errors";
import { encryptJson, decryptJson } from "@/server/crypto";
import { audit } from "@/server/observability/audit";
import { enqueue } from "@/server/jobs/queue";
import { getClientIp } from "@/server/security/request";
import { clearSupplierCache, connectorCredentialKeys, getActiveProvider } from "@/server/suppliers/registry";
import { checkbox, intField, optionalText } from "@/lib/validators/common";
import { slugify } from "@/lib/slug";
import { parseBRL } from "@/lib/money";
import { cancelOrderItem, resolveOnRequestItem } from "@/features/bookings/fulfillment";
import { createRefund } from "@/features/payments/service";
import { addAgentMessage } from "@/features/support/service";
import { clearSiteSettingsCache } from "@/features/settings/queries";
import { notify } from "@/features/notifications/service";
import type { Prisma } from "@/generated/prisma/client";

const money = z.preprocess((v) => (typeof v === "string" ? (v.trim() === "" ? undefined : parseBRL(v)) : v), z.number().int().min(0).optional());
const lines = z.preprocess((v) => (typeof v === "string" ? v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean) : v), z.array(z.string().max(500)).max(30));
const verticals = z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.enum(["FLIGHT", "HOTEL", "CAR", "ACTIVITY", "INSURANCE", "TRANSFER", "BUS", "CRUISE"])));
const dateOpt = z.preprocess((v) => (typeof v === "string" && v ? new Date(v) : undefined), z.date().optional());
const ip = async () => getClientIp().catch(() => null);

// ---------------------------------------------------------------------------
// Reservas
// ---------------------------------------------------------------------------
export const resolveItemAction = createAction(z.object({ itemId: z.string(), confirmed: checkbox, supplierReference: optionalText(80), note: z.string().trim().min(3).max(300) }), async (i) => {
  const actor = await requirePermission("admin:bookings.manage");
  await resolveOnRequestItem(i.itemId, actor.id, { confirmed: i.confirmed, supplierReference: i.supplierReference, note: i.note });
  revalidatePath("/admin/reservas", "layout");
  return ok(undefined, i.confirmed ? "Item confirmado." : "Item marcado como não emitido (reembolso automático).");
});

export const adminCancelItemAction = createAction(z.object({ itemId: z.string(), reason: z.string().trim().min(3).max(300) }), async ({ itemId, reason }) => {
  const actor = await requirePermission("admin:bookings.manage");
  const r = await cancelOrderItem({ itemId, actorId: actor.id, reason });
  revalidatePath("/admin/reservas", "layout");
  return ok(undefined, r.status === "REQUESTED" ? "Cancelamento solicitado ao fornecedor." : `Cancelado. Reembolso: R$ ${(r.refundCents / 100).toFixed(2)}`);
});

export const manualRefundAction = createAction(z.object({ orderId: z.string(), amount: z.string(), reason: z.string().trim().min(3).max(300), itemId: optionalText(40) }), async (i) => {
  const actor = await requirePermission("admin:refunds");
  const cents = parseBRL(i.amount);
  if (!cents || cents <= 0) throw conflict("Valor inválido.");
  await createRefund({ orderId: i.orderId, amountCents: cents, reason: i.reason, orderItemId: i.itemId ?? null, actorId: actor.id });
  revalidatePath("/admin/reservas", "layout");
  return ok(undefined, "Reembolso processado no gateway.");
});

export const addOrderNoteAction = createAction(z.object({ orderId: z.string(), note: z.string().trim().min(2).max(500), notifyCustomer: checkbox.optional() }), async ({ orderId, note, notifyCustomer }) => {
  const actor = await requirePermission("admin:bookings");
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  await db.orderEvent.create({ data: { orderId, type: "note", message: note, actorId: actor.id } });
  if (notifyCustomer) await notify({ userId: order.userId, type: "booking.changed", title: `Atualização da reserva ${order.number}`, body: note, link: `/minhas-viagens/${order.number}`, email: { template: "booking.changed", to: order.contactEmail, vars: { name: order.contactName, orderNumber: order.number, message: note, link: `/minhas-viagens/${order.number}` } } });
  await audit({ actorId: actor.id, action: "booking.note_added", entityType: "Order", entityId: orderId, after: { note, notifyCustomer: Boolean(notifyCustomer) } });
  revalidatePath("/admin/reservas", "layout");
  return ok(undefined, "Anotação registrada.");
});

export const retryFulfillmentAction = createAction(z.object({ orderId: z.string() }), async ({ orderId }) => {
  const actor = await requirePermission("admin:bookings.manage");
  await enqueue("booking.fulfill", { orderId }, { dedupeKey: `fulfill:${orderId}:${Date.now()}` });
  await audit({ actorId: actor.id, action: "booking.fulfillment_retried", entityType: "Order", entityId: orderId });
  return ok(undefined, "Emissão reenfileirada.");
});

// ---------------------------------------------------------------------------
// Clientes e usuários
// ---------------------------------------------------------------------------
export const setUserStatusAction = createAction(z.object({ userId: z.string(), status: z.enum(["ACTIVE", "BLOCKED"]) }), async ({ userId, status }) => {
  const actor = await requirePermission("admin:customers.block");
  if (actor.id === userId) throw conflict("Você não pode bloquear a própria conta.");
  const before = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { status: true } });
  await db.user.update({ where: { id: userId }, data: { status } });
  if (status === "BLOCKED") await destroyAllSessions(userId);
  await audit({ actorId: actor.id, action: "user.status_changed", entityType: "User", entityId: userId, before, after: { status }, ipAddress: await ip() });
  revalidatePath("/admin/clientes", "layout");
  return ok(undefined, status === "BLOCKED" ? "Conta bloqueada e sessões encerradas." : "Conta desbloqueada.");
});

export const setUserRoleAction = createAction(z.object({ userId: z.string(), role: z.enum(["CUSTOMER", "SUPPORT", "OPERATIONS", "FINANCE", "MARKETING", "ADMIN"]) }), async ({ userId, role }) => {
  const actor = await requirePermission("admin:users.roles");
  if (actor.id === userId) throw conflict("Peça a outro administrador para alterar seu papel.");
  const before = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true } });
  await db.user.update({ where: { id: userId }, data: { role } });
  await destroyAllSessions(userId);
  await audit({ actorId: actor.id, action: "user.role_changed", entityType: "User", entityId: userId, before, after: { role }, ipAddress: await ip() });
  revalidatePath("/admin/clientes", "layout");
  return ok(undefined, "Papel atualizado.");
});

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------
const destinationSchema = z.object({
  id: optionalText(40), name: z.string().trim().min(2).max(80), slug: optionalText(80), state: optionalText(40), country: z.string().trim().min(2).max(60), countryCode: z.string().trim().length(2).toUpperCase(),
  scope: z.enum(["NATIONAL", "INTERNATIONAL"]), summary: z.string().trim().min(10).max(300), description: z.string().trim().min(20).max(5000), imageUrl: optionalText(500), artTheme: z.enum(["beach", "city", "mountain", "nature", "snow", "desert"]),
  airportIata: optionalText(3), lat: z.coerce.number().min(-90).max(90).optional(), lng: z.coerce.number().min(-180).max(180).optional(), tags: lines, bestSeason: optionalText(200), featured: checkbox, active: checkbox, seoTitle: optionalText(70), seoDescription: optionalText(170),
});
export const saveDestinationAction = createAction(destinationSchema, async ({ id, slug, ...d }) => {
  const actor = await requirePermission("admin:catalog");
  const data = { ...d, slug: slugify(slug || d.name), airportIata: d.airportIata?.toUpperCase() ?? null, state: d.state ?? null, imageUrl: d.imageUrl ?? null, bestSeason: d.bestSeason ?? null, seoTitle: d.seoTitle ?? null, seoDescription: d.seoDescription ?? null, lat: d.lat ?? null, lng: d.lng ?? null };
  const saved = id ? await db.destination.update({ where: { id }, data }) : await db.destination.create({ data });
  await audit({ actorId: actor.id, action: id ? "destination.updated" : "destination.created", entityType: "Destination", entityId: saved.id });
  revalidatePath("/admin/produtos/destinos");
  revalidatePath("/destinos", "layout");
  return ok({ id: saved.id }, "Destino salvo.");
});

const hotelSchema = z.object({
  id: optionalText(40), name: z.string().trim().min(2).max(120), slug: optionalText(120), type: z.enum(["HOTEL", "RESORT", "POUSADA", "HOSTEL", "APARTMENT", "HOUSE"]), stars: intField({ min: 1, max: 5 }), destinationId: z.string().min(1),
  address: z.string().trim().min(5).max(200), lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), distanceCenterKm: z.coerce.number().min(0).max(500).optional(), summary: z.string().trim().min(10).max(300), description: z.string().trim().min(20).max(8000),
  amenities: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.string().max(40))), images: lines, checkInTime: z.string().regex(/^\d{2}:\d{2}$/), checkOutTime: z.string().regex(/^\d{2}:\d{2}$/), houseRules: optionalText(2000), cancellationPolicy: z.string().trim().min(5).max(1000),
  instantConfirmation: checkbox, active: checkbox, seoTitle: optionalText(70), seoDescription: optionalText(170),
});
export const saveHotelAction = createAction(hotelSchema, async ({ id, slug, ...h }) => {
  const actor = await requirePermission("admin:catalog");
  const data = { ...h, slug: slugify(slug || h.name), lat: h.lat ?? null, lng: h.lng ?? null, distanceCenterKm: h.distanceCenterKm ?? null, houseRules: h.houseRules ?? null, seoTitle: h.seoTitle ?? null, seoDescription: h.seoDescription ?? null };
  const saved = id ? await db.hotel.update({ where: { id }, data }) : await db.hotel.create({ data });
  await audit({ actorId: actor.id, action: id ? "hotel.updated" : "hotel.created", entityType: "Hotel", entityId: saved.id, after: { active: saved.active } });
  revalidatePath("/admin/produtos/hoteis", "layout");
  return ok({ id: saved.id }, "Hotel salvo.");
});

export const saveRoomAction = createAction(z.object({ id: optionalText(40), hotelId: z.string(), name: z.string().trim().min(2).max(80), description: z.string().trim().min(5).max(1000), beds: z.string().trim().min(2).max(80), maxAdults: intField({ min: 1, max: 12 }), maxChildren: intField({ min: 0, max: 8 }), sizeM2: z.coerce.number().int().min(0).max(1000).optional(), baseRate: z.string(), breakfastIncluded: checkbox, refundable: checkbox, freeCancellationDays: intField({ min: 0, max: 60 }), active: checkbox }), async ({ id, baseRate, ...r }) => {
  const actor = await requirePermission("admin:catalog");
  const baseRateCents = parseBRL(baseRate);
  if (!baseRateCents) throw conflict("Informe a diária base.");
  const data = { ...r, sizeM2: r.sizeM2 ?? null, baseRateCents };
  const saved = id ? await db.room.update({ where: { id }, data }) : await db.room.create({ data });
  await audit({ actorId: actor.id, action: id ? "room.updated" : "room.created", entityType: "Room", entityId: saved.id, after: { baseRateCents } });
  revalidatePath(`/admin/produtos/hoteis/${r.hotelId}`);
  return ok(undefined, "Quarto salvo.");
});

/** Define allotment/tarifa por noite num intervalo (não reduz abaixo do já reservado). */
export const setInventoryAction = createAction(z.object({ roomId: z.string(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), allotment: intField({ min: 0, max: 500 }), rate: z.string().optional(), closed: checkbox }), async (i) => {
  const actor = await requirePermission("admin:catalog");
  const start = new Date(`${i.from}T00:00:00Z`);
  const end = new Date(`${i.to}T00:00:00Z`);
  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  if (days < 1 || days > 400) throw conflict("Intervalo inválido (máximo de 400 noites).");
  const rateCents = i.rate ? parseBRL(i.rate) : null;
  const room = await db.room.findUniqueOrThrow({ where: { id: i.roomId }, select: { hotelId: true } });
  let skipped = 0;
  for (let d = 0; d < days; d++) {
    const date = new Date(start.getTime() + d * 86400000);
    const existing = await db.roomInventory.findUnique({ where: { roomId_date: { roomId: i.roomId, date } } });
    if (existing && existing.booked > i.allotment) { skipped++; continue; }
    await db.roomInventory.upsert({ where: { roomId_date: { roomId: i.roomId, date } }, create: { roomId: i.roomId, date, allotment: i.allotment, rateCents, closed: i.closed }, update: { allotment: i.allotment, rateCents, closed: i.closed } });
  }
  await audit({ actorId: actor.id, action: "inventory.updated", entityType: "Room", entityId: i.roomId, after: { from: i.from, to: i.to, allotment: i.allotment, rateCents, closed: i.closed } });
  revalidatePath(`/admin/produtos/hoteis/${room.hotelId}`);
  return ok(undefined, `Disponibilidade atualizada para ${days - skipped} noite(s)${skipped ? `; ${skipped} ignorada(s) por já terem reservas acima do novo limite` : ""}.`);
});

const activitySchema = z.object({
  id: optionalText(40), title: z.string().trim().min(3).max(140), slug: optionalText(140), category: z.enum(["TOUR", "CITY_TOUR", "PARK", "MUSEUM", "EVENT", "SHOW", "ATTRACTION", "GASTRONOMY", "EXCURSION", "ADVENTURE"]), destinationId: z.string(), summary: z.string().trim().min(10).max(300), description: z.string().trim().min(20).max(8000),
  durationMinutes: intField({ min: 15, max: 4320 }), meetingPoint: z.string().trim().min(3).max(200), lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), images: lines, included: lines, rules: z.string().trim().min(5).max(2000), languages: lines,
  adultPrice: z.string(), childPrice: z.string().optional(), minAge: intField({ min: 0, max: 21 }), freeCancellationHours: intField({ min: 0, max: 720 }), instantConfirmation: checkbox, active: checkbox,
});
export const saveActivityAction = createAction(activitySchema, async ({ id, slug, adultPrice, childPrice, ...a }) => {
  const actor = await requirePermission("admin:catalog");
  const adultPriceCents = parseBRL(adultPrice);
  if (!adultPriceCents) throw conflict("Informe o preço por adulto.");
  const data = { ...a, slug: slugify(slug || a.title), lat: a.lat ?? null, lng: a.lng ?? null, adultPriceCents, childPriceCents: childPrice ? parseBRL(childPrice) : null };
  const saved = id ? await db.activity.update({ where: { id }, data }) : await db.activity.create({ data });
  await audit({ actorId: actor.id, action: id ? "activity.updated" : "activity.created", entityType: "Activity", entityId: saved.id, after: { adultPriceCents } });
  revalidatePath("/admin/produtos/passeios", "layout");
  return ok({ id: saved.id }, "Passeio salvo.");
});

/** Cria horários recorrentes (dias da semana × horários) num intervalo de datas. Horários no fuso de Brasília. */
export const createSessionsAction = createAction(z.object({ activityId: z.string(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), times: lines, weekdays: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.coerce.number().int().min(0).max(6)).min(1, "Escolha os dias da semana")), capacity: intField({ min: 1, max: 5000 }), utcOffset: z.coerce.number().int().min(-12).max(14).default(-3) }), async (i) => {
  const actor = await requirePermission("admin:catalog");
  const start = new Date(`${i.from}T00:00:00Z`);
  const days = Math.round((new Date(`${i.to}T00:00:00Z`).getTime() - start.getTime()) / 86400000) + 1;
  if (days < 1 || days > 366) throw conflict("Intervalo inválido.");
  const rows: Prisma.ActivitySessionCreateManyInput[] = [];
  for (let d = 0; d < days; d++) {
    const date = new Date(start.getTime() + d * 86400000);
    if (!i.weekdays.includes(date.getUTCDay())) continue;
    for (const t of i.times) {
      const m = /^(\d{2}):(\d{2})$/.exec(t);
      if (!m) throw conflict(`Horário inválido: ${t}`);
      rows.push({ activityId: i.activityId, startsAt: new Date(date.getTime() + (Number(m[1]) - i.utcOffset) * 3600000 + Number(m[2]) * 60000), capacity: i.capacity });
    }
  }
  const r = await db.activitySession.createMany({ data: rows, skipDuplicates: true });
  await audit({ actorId: actor.id, action: "activity.sessions_created", entityType: "Activity", entityId: i.activityId, after: { count: r.count } });
  revalidatePath(`/admin/produtos/passeios/${i.activityId}`);
  return ok(undefined, `${r.count} horário(s) criados.`);
});

const dealSchema = z.object({
  id: optionalText(40), title: z.string().trim().min(3).max(120), slug: optionalText(120), subtitle: optionalText(160), description: z.string().trim().min(10).max(4000), categories: z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.enum(["CHEAP_FLIGHTS", "HOTEL_DEALS", "BUDGET_PACKAGES", "NATIONAL", "INTERNATIONAL", "VACATION", "HOLIDAYS", "HONEYMOON", "FAMILY", "LAST_MINUTE"]))),
  vertical: z.enum(["FLIGHT", "HOTEL", "CAR", "ACTIVITY", "INSURANCE", "TRANSFER", "BUS", "CRUISE"]), destinationId: optionalText(40), couponCode: optionalText(30), imageUrl: optionalText(500), priceFrom: money, previousPrice: money, previousPriceEvidence: optionalText(300), searchUrl: optionalText(500),
  terms: z.string().trim().min(5).max(2000), validFrom: dateOpt, validUntil: dateOpt, stock: z.coerce.number().int().min(0).optional(), active: checkbox, sort: z.coerce.number().int().default(0),
});
export const saveDealAction = createAction(dealSchema, async ({ id, slug, couponCode, priceFrom, previousPrice, ...d }) => {
  const actor = await requirePermission("admin:catalog");
  if (previousPrice && !d.previousPriceEvidence) throw conflict("Preço anterior exige evidência (ex.: período e fonte do preço praticado).");
  if (previousPrice && priceFrom && previousPrice <= priceFrom) throw conflict("O preço anterior deve ser maior que o preço promocional.");
  if (d.searchUrl && !d.searchUrl.startsWith("/")) throw conflict("O link de busca deve ser um caminho interno (começando com /).");
  const coupon = couponCode ? await db.coupon.findUnique({ where: { code: couponCode.toUpperCase() } }) : null;
  if (couponCode && !coupon) throw notFound("Cupom não encontrado.");
  const data = { ...d, slug: slugify(slug || d.title), subtitle: d.subtitle ?? null, destinationId: d.destinationId ?? null, couponId: coupon?.id ?? null, imageUrl: d.imageUrl ?? null, priceFromCents: priceFrom ?? null, previousPriceCents: previousPrice ?? null, previousPriceEvidence: d.previousPriceEvidence ?? null, searchUrl: d.searchUrl ?? null, validFrom: d.validFrom ?? null, validUntil: d.validUntil ?? null, stock: d.stock ?? null };
  const saved = id ? await db.deal.update({ where: { id }, data }) : await db.deal.create({ data });
  await audit({ actorId: actor.id, action: id ? "deal.updated" : "deal.created", entityType: "Deal", entityId: saved.id, after: { priceFromCents: data.priceFromCents, previousPriceCents: data.previousPriceCents } });
  revalidatePath("/admin/produtos/ofertas");
  revalidatePath("/ofertas", "layout");
  return ok({ id: saved.id }, "Oferta salva.");
});

export const toggleActiveAction = createAction(z.object({ entity: z.enum(["destination", "hotel", "activity", "deal", "coupon", "banner", "bundleRule", "reward"]), id: z.string(), active: z.boolean() }), async ({ entity, id, active }) => {
  const actor = await requirePermission(entity === "coupon" || entity === "bundleRule" ? "admin:promotions" : entity === "banner" ? "admin:marketing" : entity === "reward" ? "admin:settings" : "admin:catalog");
  const delegate = { destination: db.destination, hotel: db.hotel, activity: db.activity, deal: db.deal, coupon: db.coupon, banner: db.banner, bundleRule: db.bundleRule, reward: db.loyaltyReward }[entity] as unknown as { update: (a: { where: { id: string }; data: { active: boolean } }) => Promise<unknown> };
  await delegate.update({ where: { id }, data: { active } });
  await audit({ actorId: actor.id, action: `${entity}.${active ? "activated" : "deactivated"}`, entityType: entity, entityId: id });
  revalidatePath("/admin", "layout");
  return ok(undefined, active ? "Ativado." : "Desativado.");
});

// ---------------------------------------------------------------------------
// Promoções
// ---------------------------------------------------------------------------
export const saveCouponAction = createAction(z.object({ id: optionalText(40), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, "Use letras, números, - ou _"), description: z.string().trim().min(3).max(200), type: z.enum(["PERCENT", "FIXED"]), value: z.string(), maxDiscount: money, minOrder: money, verticals, startsAt: dateOpt, endsAt: dateOpt, usageLimit: z.coerce.number().int().min(1).optional(), perUserLimit: intField({ min: 1, max: 100 }), firstPurchaseOnly: checkbox, minTier: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["BRONZE", "SILVER", "GOLD", "PLATINUM"]).optional()), active: checkbox }), async ({ id, value, maxDiscount, minOrder, ...c }) => {
  const actor = await requirePermission("admin:promotions");
  const v = c.type === "PERCENT" ? Number(value) : parseBRL(value);
  if (!v || v <= 0 || (c.type === "PERCENT" && v > 100)) throw conflict("Valor do desconto inválido.");
  if (c.startsAt && c.endsAt && c.endsAt <= c.startsAt) throw conflict("A validade final deve ser após o início.");
  const data = { ...c, value: Math.round(v), maxDiscountCents: maxDiscount ?? null, minOrderCents: minOrder ?? 0, startsAt: c.startsAt ?? null, endsAt: c.endsAt ?? null, usageLimit: c.usageLimit ?? null, minTier: c.minTier ?? null };
  const before = id ? await db.coupon.findUnique({ where: { id } }) : null;
  const saved = id ? await db.coupon.update({ where: { id }, data }) : await db.coupon.create({ data });
  await audit({ actorId: actor.id, action: id ? "coupon.updated" : "coupon.created", entityType: "Coupon", entityId: saved.id, before: before ? { value: before.value, type: before.type, active: before.active } : undefined, after: { value: saved.value, type: saved.type, active: saved.active } });
  revalidatePath("/admin/promocoes");
  return ok(undefined, "Cupom salvo.");
});

export const saveBundleRuleAction = createAction(z.object({ id: optionalText(40), name: z.string().trim().min(3).max(120), requiredVerticals: verticals.refine((v) => v.length >= 2, "Escolha ao menos 2 serviços"), discountPercent: z.coerce.number().min(0.01).max(50), maxDiscount: money, active: checkbox }), async ({ id, discountPercent, maxDiscount, ...r }) => {
  const actor = await requirePermission("admin:promotions");
  const data = { name: r.name, requiredVerticals: r.requiredVerticals, discountBps: Math.round(discountPercent * 100), maxDiscountCents: maxDiscount ?? null, active: r.active };
  const saved = id ? await db.bundleRule.update({ where: { id }, data }) : await db.bundleRule.create({ data });
  await audit({ actorId: actor.id, action: id ? "bundle_rule.updated" : "bundle_rule.created", entityType: "BundleRule", entityId: saved.id, after: { discountBps: saved.discountBps } });
  revalidatePath("/admin/promocoes");
  return ok(undefined, "Regra de pacote salva.");
});

// ---------------------------------------------------------------------------
// Marketing
// ---------------------------------------------------------------------------
export const saveBannerAction = createAction(z.object({ id: optionalText(40), placement: z.enum(["HOME_HERO", "HOME_STRIP", "OFFERS", "POPUP"]), title: z.string().trim().min(3).max(120), subtitle: optionalText(200), imageUrl: optionalText(500), linkUrl: z.string().trim().startsWith("/", "Use um caminho interno (/...)").max(300), ctaLabel: z.string().trim().min(2).max(40), startsAt: dateOpt, endsAt: dateOpt, sort: z.coerce.number().int().default(0), active: checkbox }), async ({ id, ...b }) => {
  const actor = await requirePermission("admin:marketing");
  const data = { ...b, subtitle: b.subtitle ?? null, imageUrl: b.imageUrl ?? null, startsAt: b.startsAt ?? null, endsAt: b.endsAt ?? null };
  const saved = id ? await db.banner.update({ where: { id }, data }) : await db.banner.create({ data });
  await audit({ actorId: actor.id, action: id ? "banner.updated" : "banner.created", entityType: "Banner", entityId: saved.id });
  revalidatePath("/admin/marketing");
  revalidatePath("/", "layout");
  return ok(undefined, "Banner salvo.");
});

export const saveCampaignAction = createAction(z.object({ name: z.string().trim().min(3).max(120), subject: z.string().trim().min(3).max(150), body: z.string().trim().min(10).max(5000), ctaUrl: optionalText(300) }), async (c) => {
  const actor = await requirePermission("admin:marketing");
  if (c.ctaUrl && !c.ctaUrl.startsWith("/")) throw conflict("Use um link interno (/...).");
  const saved = await db.campaign.create({ data: { ...c, ctaUrl: c.ctaUrl ?? null, createdById: actor.id } });
  await audit({ actorId: actor.id, action: "campaign.created", entityType: "Campaign", entityId: saved.id });
  revalidatePath("/admin/marketing");
  return ok(undefined, "Campanha criada como rascunho.");
});

export const sendCampaignAction = createAction(z.object({ id: z.string() }), async ({ id }) => {
  const actor = await requirePermission("admin:marketing");
  const updated = await db.campaign.updateMany({ where: { id, status: "DRAFT" }, data: { status: "SENDING" } });
  if (!updated.count) throw conflict("A campanha já foi enviada ou está em envio.");
  await enqueue("campaign.send", { campaignId: id }, { dedupeKey: `campaign:${id}:0` });
  await audit({ actorId: actor.id, action: "campaign.sent", entityType: "Campaign", entityId: id });
  revalidatePath("/admin/marketing");
  return ok(undefined, "Envio iniciado para os inscritos confirmados.");
});

export const saveTemplateAction = createAction(z.object({ key: z.string().min(3).max(60), subject: z.string().trim().min(3).max(200), body: z.string().trim().min(10).max(5000), active: checkbox }), async (t) => {
  const actor = await requirePermission("admin:marketing");
  await db.notificationTemplate.upsert({ where: { key: t.key }, create: t, update: { subject: t.subject, body: t.body, active: t.active } });
  await audit({ actorId: actor.id, action: "template.updated", entityType: "NotificationTemplate", entityId: t.key });
  revalidatePath("/admin/marketing");
  return ok(undefined, "Template salvo.");
});

export const moderateReviewAction = createAction(z.object({ id: z.string(), status: z.enum(["PUBLISHED", "REJECTED"]) }), async ({ id, status }) => {
  const actor = await requirePermission("admin:marketing");
  const review = await db.review.update({ where: { id }, data: { status } });
  for (const [field, target] of [["hotelId", review.hotelId], ["activityId", review.activityId]] as const) {
    if (!target) continue;
    const agg = await db.review.aggregate({ where: { [field]: target, status: "PUBLISHED" }, _avg: { rating: true }, _count: true });
    const data = { ratingAvg: (agg._avg.rating ?? 0) * 2, ratingCount: agg._count };
    if (field === "hotelId") await db.hotel.update({ where: { id: target }, data });
    else await db.activity.update({ where: { id: target }, data });
  }
  await audit({ actorId: actor.id, action: "review.moderated", entityType: "Review", entityId: id, after: { status } });
  revalidatePath("/admin/marketing");
  return ok(undefined, status === "PUBLISHED" ? "Avaliação publicada." : "Avaliação rejeitada.");
});

// ---------------------------------------------------------------------------
// Atendimento
// ---------------------------------------------------------------------------
export const agentReplyAction = createAction(z.object({ ticketId: z.string(), body: z.string().trim().min(1).max(4000), internal: checkbox, status: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "RESOLVED", "CLOSED"]).optional()) }), async (i) => {
  const actor = await requirePermission("admin:support");
  await addAgentMessage(actor.id, i.ticketId, i.body, { internal: i.internal, status: i.status });
  revalidatePath("/admin/atendimento", "layout");
  return ok(undefined, i.internal ? "Nota interna salva." : "Resposta enviada ao cliente.");
});

// ---------------------------------------------------------------------------
// Fornecedores
// ---------------------------------------------------------------------------
export const saveSupplierAction = createAction(z.object({ id: z.string(), status: z.enum(["ACTIVE", "INACTIVE"]), environment: z.enum(["SANDBOX", "TEST", "PRODUCTION"]), commissionPercent: z.coerce.number().min(0).max(100), markupPercent: z.coerce.number().min(0).max(100), notes: optionalText(2000) }), async (s) => {
  const actor = await requirePermission("admin:suppliers");
  const before = await db.supplier.findUniqueOrThrow({ where: { id: s.id } });
  await db.supplier.update({ where: { id: s.id }, data: { status: s.status, environment: s.environment, commissionBps: Math.round(s.commissionPercent * 100), markupBps: Math.round(s.markupPercent * 100), notes: s.notes ?? null } });
  clearSupplierCache();
  await audit({ actorId: actor.id, action: "supplier.updated", entityType: "Supplier", entityId: s.id, before: { status: before.status, environment: before.environment, markupBps: before.markupBps, commissionBps: before.commissionBps }, after: { status: s.status, environment: s.environment, markupBps: Math.round(s.markupPercent * 100), commissionBps: Math.round(s.commissionPercent * 100) }, ipAddress: await ip() });
  revalidatePath("/admin/fornecedores", "layout");
  return ok(undefined, "Fornecedor atualizado.");
});

/** Credenciais são somente-escrita: armazenadas criptografadas e nunca exibidas de volta. */
export const saveSupplierCredentialsAction = createAction(z.object({ id: z.string() }).catchall(z.string().max(2000)), async ({ id, ...fields }) => {
  const actor = await requirePermission("admin:suppliers");
  const supplier = await db.supplier.findUniqueOrThrow({ where: { id } });
  const allowed = new Set([...connectorCredentialKeys(supplier.code), "webhookSecret"]);
  const current = supplier.credentialsEnc ? decryptJson<Record<string, string>>(supplier.credentialsEnc) : {};
  for (const [k, v] of Object.entries(fields)) if (allowed.has(k) && v.trim()) current[k] = v.trim();
  await db.supplier.update({ where: { id }, data: { credentialsEnc: encryptJson(current) } });
  clearSupplierCache();
  await audit({ actorId: actor.id, action: "supplier.credentials_updated", entityType: "Supplier", entityId: id, after: { keys: Object.keys(current) }, ipAddress: await ip() });
  revalidatePath("/admin/fornecedores", "layout");
  return ok(undefined, "Credenciais salvas com segurança.");
});

export const testSupplierAction = createAction(z.object({ code: z.string() }), async ({ code }) => {
  await requirePermission("admin:suppliers");
  const active = await getActiveProvider(code);
  if (!active) throw conflict("Fornecedor inativo, sem conector ou sem credenciais completas.");
  return ok(undefined, `Configuração válida para ${active.supplierName} (${active.ctx.environment}). Faça uma busca no site para validar a conexão.`);
});

// ---------------------------------------------------------------------------
// Configurações, LGPD e fila
// ---------------------------------------------------------------------------
export const saveSettingsAction = createAction(z.object({
  brandName: z.string().trim().min(2).max(60), legalName: optionalText(120), cnpj: optionalText(20), cadastur: optionalText(40), logoUrl: optionalText(500), primaryColor: z.string().regex(/^#[0-9a-f]{6}$/i), accentColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  contactEmail: z.string().email(), contactPhone: optionalText(30), whatsapp: optionalText(30), address: optionalText(300), supportHours: z.string().trim().min(3).max(200), instagram: optionalText(200), facebook: optionalText(200), youtube: optionalText(200), tiktok: optionalText(200),
  serviceFeePercent: z.coerce.number().min(0).max(30), serviceFeeFixed: money, maxInstallments: intField({ min: 1, max: 24 }), interestFreeInstallments: intField({ min: 1, max: 24 }), monthlyInterestPercent: z.coerce.number().min(0).max(15), minInstallment: money,
  pixEnabled: checkbox, cardEnabled: checkbox, loyaltyEnabled: checkbox, pointsPerBRL: intField({ min: 0, max: 100 }), pointsExpiryMonths: intField({ min: 1, max: 120 }), cancellationPolicyText: optionalText(5000),
}), async (s) => {
  const actor = await requirePermission("admin:settings");
  const before = await db.siteSettings.findUnique({ where: { id: "default" } });
  const social = Object.fromEntries((["instagram", "facebook", "youtube", "tiktok"] as const).filter((k) => s[k]?.startsWith("https://")).map((k) => [k, s[k]!]));
  const data = {
    brandName: s.brandName, legalName: s.legalName ?? null, cnpj: s.cnpj ?? null, cadastur: s.cadastur ?? null, logoUrl: s.logoUrl ?? null, primaryColor: s.primaryColor, accentColor: s.accentColor, contactEmail: s.contactEmail, contactPhone: s.contactPhone ?? null, whatsapp: s.whatsapp ?? null, address: s.address ?? null, supportHours: s.supportHours, social,
    serviceFeeBps: Math.round(s.serviceFeePercent * 100), serviceFeeFixedCents: s.serviceFeeFixed ?? 0, maxInstallments: s.maxInstallments, interestFreeInstallments: Math.min(s.interestFreeInstallments, s.maxInstallments), monthlyInterestBps: Math.round(s.monthlyInterestPercent * 100), minInstallmentCents: s.minInstallment ?? 5000,
    pixEnabled: s.pixEnabled, cardEnabled: s.cardEnabled, loyaltyEnabled: s.loyaltyEnabled, pointsPerBRL: s.pointsPerBRL, pointsExpiryMonths: s.pointsExpiryMonths, cancellationPolicyText: s.cancellationPolicyText ?? null,
  };
  await db.siteSettings.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
  clearSiteSettingsCache();
  await audit({ actorId: actor.id, action: "settings.updated", entityType: "SiteSettings", entityId: "default", before: before ? { serviceFeeBps: before.serviceFeeBps, maxInstallments: before.maxInstallments, loyaltyEnabled: before.loyaltyEnabled, pixEnabled: before.pixEnabled, cardEnabled: before.cardEnabled } : undefined, after: { serviceFeeBps: data.serviceFeeBps, maxInstallments: data.maxInstallments, loyaltyEnabled: data.loyaltyEnabled, pixEnabled: data.pixEnabled, cardEnabled: data.cardEnabled }, ipAddress: await ip() });
  revalidatePath("/", "layout");
  return ok(undefined, "Configurações salvas.");
});

export const resolveDataRequestAction = createAction(z.object({ id: z.string(), status: z.enum(["COMPLETED", "REJECTED"]), resolution: z.string().trim().min(3).max(1000), anonymize: checkbox.optional() }), async ({ id, status, resolution, anonymize }) => {
  const actor = await requirePermission("admin:settings");
  const req = await db.dataRequest.findUniqueOrThrow({ where: { id } });
  if (anonymize && req.type === "DELETION" && status === "COMPLETED") {
    // Anonimiza a conta mantendo registros de reservas exigidos por lei.
    await db.$transaction([
      db.user.update({ where: { id: req.userId }, data: { email: `anonimo+${req.userId}@removido.invalid`, name: "Titular removido", phone: null, cpf: null, birthDate: null, passwordHash: null, status: "BLOCKED", marketingOptIn: false, preferences: undefined } }),
      db.traveler.deleteMany({ where: { userId: req.userId } }),
      db.address.deleteMany({ where: { userId: req.userId } }),
      db.oAuthAccount.deleteMany({ where: { userId: req.userId } }),
      db.priceAlert.deleteMany({ where: { userId: req.userId } }),
      db.favorite.deleteMany({ where: { userId: req.userId } }),
      db.session.deleteMany({ where: { userId: req.userId } }),
    ]);
  }
  await db.dataRequest.update({ where: { id }, data: { status, resolution, completedAt: new Date() } });
  await audit({ actorId: actor.id, action: "privacy.request_resolved", entityType: "DataRequest", entityId: id, after: { status, anonymized: Boolean(anonymize) } });
  revalidatePath("/admin/configuracoes");
  return ok(undefined, "Solicitação atualizada.");
});

export const retryJobAction = createAction(z.object({ id: z.string() }), async ({ id }) => {
  const actor = await requirePermission("admin:bookings.manage");
  await db.job.updateMany({ where: { id, status: "FAILED" }, data: { status: "PENDING", attempts: 0, runAt: new Date(), lastError: null } });
  await audit({ actorId: actor.id, action: "job.retried", entityType: "Job", entityId: id });
  revalidatePath("/admin/fila");
  return ok(undefined, "Tarefa reenfileirada.");
});
