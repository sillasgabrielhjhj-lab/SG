import "server-only";
import { db } from "@/server/db";
import { isLiveEnvironment } from "@/server/env";
import { addDaysISO, diffDays, todayISO, type SearchParamsByVertical } from "@/features/travel/search-params";
import type { ActivityOffer, HotelOffer, Offer } from "@/features/travel/types";
import type { Prisma } from "@/generated/prisma/client";
import type { Vertical } from "@/generated/prisma/enums";
import type { BookingInput, BookingResult, CancellationInput, CancellationResult, ProviderOffer, RevalidationResult, TravelProvider } from "@/server/suppliers/types";

/**
 * INVENTÁRIO PRÓPRIO — hotéis e passeios contratados diretamente pela agência
 * e administrados no painel (allotment por noite / capacidade por horário).
 * Reserva = decremento atômico condicional dentro de transação.
 * Confirmação imediata somente quando o produto está marcado como
 * `instantConfirmation`; caso contrário a reserva fica "sob consulta" até a
 * equipe de operações confirmar com o estabelecimento.
 */
const money = (cents: number) => (cents / 100).toFixed(2);
const quoteExpiry = () => new Date(Date.now() + 30 * 60 * 1000).toISOString();
const nightsBetween = (checkIn: string, checkOut: string) => Array.from({ length: diffDays(checkIn, checkOut) }, (_, i) => new Date(`${addDaysISO(checkIn, i)}T00:00:00Z`));
const demoFilter = isLiveEnvironment ? { isDemo: false } : {};

async function destinationIds(term: string): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Destination"
    WHERE "active" AND ("slug" = ${term.toLowerCase()} OR unaccent(lower("name")) = unaccent(lower(${term})) OR unaccent(lower("name")) LIKE unaccent(lower(${term + "%"})))
    LIMIT 5`;
  return rows.map((r) => r.id);
}

type RoomRow = Prisma.RoomGetPayload<{ include: { hotel: { include: { destination: true } }; inventory: true } }>;

function hotelOfferFor(room: RoomRow, p: SearchParamsByVertical["HOTEL"]): ProviderOffer<"HOTEL"> | null {
  const nights = nightsBetween(p.checkIn, p.checkOut);
  const children = p.childAges.length;
  if (room.maxAdults * p.rooms < p.adults || room.maxChildren * p.rooms < children) return null;
  let totalCents = 0;
  for (const night of nights) {
    const inv = room.inventory.find((i) => i.date.getTime() === night.getTime());
    if (!inv || inv.closed || inv.allotment - inv.booked < p.rooms) return null;
    totalCents += (inv.rateCents ?? room.baseRateCents) * p.rooms;
  }
  const h = room.hotel;
  const deadline = room.refundable ? addDaysISO(p.checkIn, -room.freeCancellationDays) : null;
  const freeCancellation = deadline && deadline >= todayISO() ? deadline : null;
  return {
    vertical: "HOTEL",
    providerRef: [room.id, p.checkIn, p.checkOut, p.rooms, p.adults, children].join("|"),
    title: h.name,
    subtitle: `${h.destination.name} · ${room.name}`,
    cost: { amount: money(totalCents), currency: "BRL" },
    paymentModel: "PREPAID",
    refundable: Boolean(freeCancellation),
    cancellationPolicy: freeCancellation
      ? `Cancelamento grátis até ${freeCancellation.split("-").reverse().join("/")}. ${h.cancellationPolicy}`
      : `Tarifa sem cancelamento gratuito para estas datas. ${h.cancellationPolicy}`,
    startDate: p.checkIn,
    endDate: p.checkOut,
    travelers: p.adults + children,
    expiresAt: quoteExpiry(),
    image: h.images[0] ?? null,
    details: {
      hotelSlug: h.slug,
      name: h.name,
      propertyType: h.type,
      stars: h.stars,
      address: h.address,
      lat: h.lat,
      lng: h.lng,
      distanceCenterKm: h.distanceCenterKm,
      rating: h.ratingCount > 0 ? h.ratingAvg : null,
      ratingCount: h.ratingCount,
      amenities: room.breakfastIncluded && !h.amenities.includes("breakfast") ? [...h.amenities, "breakfast"] : h.amenities,
      room: { id: room.id, name: room.name, beds: room.beds, maxAdults: room.maxAdults, breakfast: room.breakfastIncluded },
      board: room.breakfastIncluded ? "Café da manhã incluído" : "Somente hospedagem",
      nights: nights.length,
      rooms: p.rooms,
      adults: p.adults,
      children,
      checkIn: p.checkIn,
      checkOut: p.checkOut,
      checkInTime: h.checkInTime,
      checkOutTime: h.checkOutTime,
      freeCancellationUntil: freeCancellation,
      images: h.images,
    },
  };
}

async function searchHotels(p: SearchParamsByVertical["HOTEL"]): Promise<ProviderOffer<"HOTEL">[]> {
  const hotelWhere: Prisma.HotelWhereInput = p.hotelSlug ? { slug: p.hotelSlug } : { destinationId: { in: await destinationIds(p.destination) } };
  const nights = nightsBetween(p.checkIn, p.checkOut);
  const rooms = await db.room.findMany({
    where: { active: true, hotel: { ...hotelWhere, active: true, ...demoFilter } },
    include: { hotel: { include: { destination: true } }, inventory: { where: { date: { in: nights } } } },
    take: 300,
  });
  return rooms.map((r) => hotelOfferFor(r, p)).filter((o): o is ProviderOffer<"HOTEL"> => o !== null);
}

const TICKET_CATEGORIES = ["PARK", "MUSEUM", "ATTRACTION", "SHOW", "EVENT"] as const;

type SessionRow = Prisma.ActivitySessionGetPayload<{ include: { activity: { include: { destination: true } } } }>;

const tzCache = new Map<string, string>();
async function timezoneOf(airportIata: string | null): Promise<string> {
  if (!airportIata) return "America/Sao_Paulo";
  if (!tzCache.has(airportIata)) {
    const a = await db.airport.findUnique({ where: { iata: airportIata }, select: { timezone: true } });
    tzCache.set(airportIata, a?.timezone ?? "America/Sao_Paulo");
  }
  return tzCache.get(airportIata)!;
}

/** Data/hora local (YYYY-MM-DDTHH:mm:ss, sem fuso) no fuso do destino. */
function localIso(date: Date, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date).map((x) => [x.type, x.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

function activityOfferFor(s: SessionRow, adults: number, children: number, timeZone: string): ProviderOffer<"ACTIVITY"> | null {
  const a = s.activity;
  const people = adults + children;
  if (s.capacity - s.booked < people) return null;
  const adult = s.priceCents ?? a.adultPriceCents;
  const child = a.childPriceCents ?? adult;
  const totalCents = adult * adults + child * children;
  const startsAt = localIso(s.startsAt, timeZone);
  const freeUntil = new Date(s.startsAt.getTime() - a.freeCancellationHours * 3600000);
  const refundable = freeUntil.getTime() > Date.now();
  return {
    vertical: "ACTIVITY",
    providerRef: [s.id, adults, children].join("|"),
    title: a.title,
    subtitle: a.destination.name,
    cost: { amount: money(totalCents), currency: "BRL" },
    paymentModel: "PREPAID",
    refundable,
    cancellationPolicy: refundable ? `Cancelamento grátis até ${a.freeCancellationHours}h antes do início.` : "Sem cancelamento gratuito para este horário.",
    startDate: startsAt.slice(0, 10),
    travelers: people,
    expiresAt: quoteExpiry(),
    image: a.images[0] ?? null,
    details: {
      activitySlug: a.slug,
      sessionId: s.id,
      category: a.category,
      durationMinutes: a.durationMinutes,
      location: a.meetingPoint,
      startsAt,
      adults,
      children,
      languages: a.languages,
      included: a.included,
      rules: a.rules,
      instantConfirmation: a.instantConfirmation,
      rating: a.ratingCount > 0 ? a.ratingAvg : null,
      ratingCount: a.ratingCount,
      remaining: s.capacity - s.booked,
    },
  };
}

async function searchActivities(p: SearchParamsByVertical["ACTIVITY"]): Promise<ProviderOffer<"ACTIVITY">[]> {
  const from = p.date ? new Date(`${p.date}T00:00:00-03:00`) : new Date(Date.now() + 2 * 3600000);
  const to = p.date ? new Date(`${p.date}T23:59:59-03:00`) : new Date(Date.now() + 21 * 86400000);
  const activityWhere: Prisma.ActivityWhereInput = p.activitySlug
    ? { slug: p.activitySlug }
    : {
        destinationId: { in: await destinationIds(p.destination) },
        ...(p.category ? { category: p.category } : p.tickets ? { category: { in: [...TICKET_CATEGORIES] } } : {}),
      };
  const sessions = await db.activitySession.findMany({
    where: { active: true, startsAt: { gte: from, lte: to }, activity: { ...activityWhere, active: true, ...demoFilter } },
    include: { activity: { include: { destination: true } } },
    orderBy: { startsAt: "asc" },
    take: 400,
  });
  const tz = new Map<string, string>();
  for (const s of sessions) if (!tz.has(s.activity.destinationId)) tz.set(s.activity.destinationId, await timezoneOf(s.activity.destination.airportIata));
  const offers = sessions.map((s) => activityOfferFor(s, p.adults, p.children, tz.get(s.activity.destinationId)!)).filter((o): o is ProviderOffer<"ACTIVITY"> => o !== null);
  if (p.activitySlug) return offers;
  // Lista: um resultado por atividade (primeiro horário disponível).
  const seen = new Set<string>();
  return offers.filter((o) => (seen.has(o.details.activitySlug!) ? false : (seen.add(o.details.activitySlug!), true)));
}

export class DirectInventoryProvider implements TravelProvider {
  readonly code = "direct";
  readonly name = "Inventário próprio";
  readonly verticals: Vertical[] = ["HOTEL", "ACTIVITY"];
  readonly isDemo = false;
  readonly credentialKeys: string[] = [];

  async search<V extends Vertical>(vertical: V, params: SearchParamsByVertical[V]): Promise<ProviderOffer<V>[]> {
    if (vertical === "HOTEL") return (await searchHotels(params as SearchParamsByVertical["HOTEL"])) as ProviderOffer<V>[];
    if (vertical === "ACTIVITY") return (await searchActivities(params as SearchParamsByVertical["ACTIVITY"])) as ProviderOffer<V>[];
    return [];
  }

  async revalidate(offer: Offer): Promise<RevalidationResult> {
    let fresh: ProviderOffer | null = null;
    if (offer.vertical === "HOTEL") fresh = await this.requoteHotel(offer);
    if (offer.vertical === "ACTIVITY") fresh = await this.requoteActivity(offer);
    if (!fresh) return { available: false, message: "Sem disponibilidade para as datas escolhidas." };
    return { available: true, cost: fresh.cost, expiresAt: quoteExpiry() };
  }

  private async requoteHotel(offer: HotelOffer) {
    const [roomId, checkIn, checkOut, rooms, adults, children] = offer.providerRef.split("|");
    const nights = nightsBetween(checkIn!, checkOut!);
    const room = await db.room.findFirst({
      where: { id: roomId, active: true, hotel: { active: true } },
      include: { hotel: { include: { destination: true } }, inventory: { where: { date: { in: nights } } } },
    });
    if (!room) return null;
    return hotelOfferFor(room, { destination: "", checkIn: checkIn!, checkOut: checkOut!, rooms: Number(rooms), adults: Number(adults), childAges: Array.from({ length: Number(children) }, () => 8) });
  }

  private async requoteActivity(offer: ActivityOffer) {
    const [sessionId, adults, children] = offer.providerRef.split("|");
    const s = await db.activitySession.findFirst({ where: { id: sessionId, active: true, activity: { active: true } }, include: { activity: { include: { destination: true } } } });
    if (!s || s.startsAt.getTime() < Date.now()) return null;
    return activityOfferFor(s, Number(adults), Number(children), await timezoneOf(s.activity.destination.airportIata));
  }

  async book(input: BookingInput): Promise<BookingResult> {
    const { offer } = input;
    const reference = `ALS${input.orderNumber.replace(/\W/g, "").slice(-6)}${input.itemId.slice(-4).toUpperCase()}`;
    if (offer.vertical === "HOTEL") {
      const [roomId, checkIn, checkOut, rooms] = offer.providerRef.split("|");
      const nights = nightsBetween(checkIn!, checkOut!);
      const qty = Number(rooms);
      const hotel = await db.room.findUnique({ where: { id: roomId }, select: { hotel: { select: { instantConfirmation: true } } } });
      const ok = await db.$transaction(async (tx) => {
        for (const night of nights) {
          const updated = await tx.$executeRaw`
            UPDATE "RoomInventory" SET "booked" = "booked" + ${qty}
            WHERE "roomId" = ${roomId} AND "date" = ${night} AND NOT "closed" AND "booked" + ${qty} <= "allotment"`;
          if (updated !== 1) throw new Error("NO_ALLOTMENT");
        }
        return true;
      }).catch((e: unknown) => (e instanceof Error && e.message === "NO_ALLOTMENT" ? false : Promise.reject(e)));
      if (!ok) return { status: "FAILED", message: "O quarto esgotou para uma das noites escolhidas." };
      return hotel?.hotel.instantConfirmation
        ? { status: "CONFIRMED", supplierReference: reference, voucherCode: reference }
        : { status: "ON_REQUEST", supplierReference: reference, message: "Aguardando confirmação do estabelecimento pela equipe de operações." };
    }
    if (offer.vertical === "ACTIVITY") {
      const [sessionId, adults, children] = offer.providerRef.split("|");
      const people = Number(adults) + Number(children);
      const updated = await db.$executeRaw`
        UPDATE "ActivitySession" SET "booked" = "booked" + ${people}
        WHERE "id" = ${sessionId} AND "active" AND "booked" + ${people} <= "capacity"`;
      if (updated !== 1) return { status: "FAILED", message: "As vagas deste horário esgotaram." };
      return offer.details.instantConfirmation
        ? { status: "CONFIRMED", supplierReference: reference, voucherCode: reference }
        : { status: "ON_REQUEST", supplierReference: reference, message: "Aguardando confirmação do operador." };
    }
    return { status: "FAILED", message: "Produto não suportado pelo inventário próprio." };
  }

  async cancel(input: CancellationInput): Promise<CancellationResult> {
    const { offer } = input;
    let refundable = false;
    if (offer.vertical === "HOTEL") refundable = Boolean(offer.details.freeCancellationUntil && offer.details.freeCancellationUntil >= todayISO());
    if (offer.vertical === "ACTIVITY") {
      const session = await db.activitySession.findUnique({ where: { id: offer.providerRef.split("|")[0] }, include: { activity: { select: { freeCancellationHours: true } } } });
      refundable = Boolean(session && session.startsAt.getTime() - session.activity.freeCancellationHours * 3600000 > Date.now());
    }
    if (offer.vertical === "HOTEL") {
      const [roomId, checkIn, checkOut, rooms] = offer.providerRef.split("|");
      const nights = nightsBetween(checkIn!, checkOut!);
      if (nights[0]!.getTime() > Date.now()) {
        await db.$executeRaw`UPDATE "RoomInventory" SET "booked" = GREATEST(0, "booked" - ${Number(rooms)}) WHERE "roomId" = ${roomId} AND "date" = ANY(${nights}::date[])`;
      }
    } else if (offer.vertical === "ACTIVITY") {
      const [sessionId, adults, children] = offer.providerRef.split("|");
      await db.$executeRaw`UPDATE "ActivitySession" SET "booked" = GREATEST(0, "booked" - ${Number(adults) + Number(children)}) WHERE "id" = ${sessionId} AND "startsAt" > now()`;
    }
    return refundable
      ? { status: "CANCELLED", refundCost: { amount: offer.price.originalAmount, currency: offer.price.originalCurrency }, message: "Cancelada dentro do prazo de cancelamento gratuito." }
      : { status: "CANCELLED", refundCost: { amount: "0.00", currency: "BRL" }, message: "Cancelada fora do prazo gratuito: sem reembolso conforme a política." };
  }
}
