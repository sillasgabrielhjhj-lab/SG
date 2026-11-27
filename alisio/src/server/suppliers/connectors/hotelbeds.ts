import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { providerRequest } from "@/server/providers/http";
import { diffDays, type SearchParamsByVertical } from "@/features/travel/search-params";
import type { HotelOffer, Offer } from "@/features/travel/types";
import type { Vertical } from "@/generated/prisma/enums";
import type { BookingInput, BookingResult, CancellationInput, CancellationResult, ProviderContext, ProviderOffer, RevalidationResult, TravelProvider } from "@/server/suppliers/types";

/**
 * Hotelbeds APItude — Hotel Booking API 1.0.
 * Docs: https://developer.hotelbeds.com — autenticação por cabeçalhos
 * `Api-key` + `X-Signature` = SHA256(apiKey + secret + unix timestamp).
 * Fluxo: POST /hotels (disponibilidade por geolocalização do destino) →
 * POST /checkrates (tarifas RECHECK e confirmação de preço/políticas) →
 * POST /bookings → DELETE /bookings/{reference}?cancellationFlag=CANCELLATION.
 * Fotos/descrições exigem a Content API (não incluída nesta versão).
 */
type HbRate = {
  rateKey: string;
  rateType: "BOOKABLE" | "RECHECK";
  net: string;
  sellingRate?: string;
  paymentType: "AT_WEB" | "AT_HOTEL";
  boardName?: string;
  boardCode?: string;
  rooms: number;
  adults: number;
  children: number;
  cancellationPolicies?: { amount: string; from: string }[];
  rateComments?: string;
};
type HbHotel = {
  code: number;
  name: string;
  categoryName?: string;
  destinationName?: string;
  zoneName?: string;
  latitude?: string;
  longitude?: string;
  currency: string;
  rooms: { code: string; name: string; rates: HbRate[] }[];
};

function baseUrl(ctx: ProviderContext) {
  return ctx.environment === "PRODUCTION" ? "https://api.hotelbeds.com/hotel-api/1.0" : "https://api.test.hotelbeds.com/hotel-api/1.0";
}

function headers(ctx: ProviderContext) {
  const ts = Math.floor(Date.now() / 1000);
  const signature = createHash("sha256").update(`${ctx.credentials.apiKey}${ctx.credentials.secret}${ts}`).digest("hex");
  return { "Api-key": ctx.credentials.apiKey!, "X-Signature": signature, "Accept-Encoding": "gzip" };
}

function stars(category?: string) {
  const n = Number(/(\d)/.exec(category ?? "")?.[1] ?? 0);
  return n >= 1 && n <= 5 ? n : 3;
}

function cancellationText(rate: HbRate) {
  const first = [...(rate.cancellationPolicies ?? [])].sort((a, b) => a.from.localeCompare(b.from))[0];
  if (!first) return { refundable: false, until: null as string | null, text: "Tarifa não reembolsável." };
  const until = new Date(Date.parse(first.from) - 60000);
  const untilIso = until.toISOString().slice(0, 10);
  return { refundable: until.getTime() > Date.now(), until: untilIso, text: `Cancelamento grátis até ${untilIso.split("-").reverse().join("/")}; depois, multa de ${first.amount} (moeda da tarifa).` };
}

export class HotelbedsProvider implements TravelProvider {
  readonly code = "hotelbeds";
  readonly name = "Hotelbeds";
  readonly verticals: Vertical[] = ["HOTEL"];
  readonly isDemo = false;
  readonly credentialKeys = ["apiKey", "secret"];

  async search<V extends Vertical>(vertical: V, params: SearchParamsByVertical[V], ctx: ProviderContext): Promise<ProviderOffer<V>[]> {
    if (vertical !== "HOTEL") return [];
    const p = params as SearchParamsByVertical["HOTEL"];
    if (p.hotelSlug) return [];
    const dest = await db.destination.findFirst({
      where: { active: true, OR: [{ slug: p.destination.toLowerCase() }, { name: { equals: p.destination, mode: "insensitive" } }] },
      select: { lat: true, lng: true, name: true },
    });
    if (dest?.lat == null || dest.lng == null) return [];
    const childrenPerRoom = Math.ceil(p.childAges.length / p.rooms);
    const res = await providerRequest<{ hotels?: { hotels?: HbHotel[] } }>({
      provider: this.code,
      url: `${baseUrl(ctx)}/hotels`,
      headers: headers(ctx),
      json: {
        stay: { checkIn: p.checkIn, checkOut: p.checkOut },
        occupancies: [
          {
            rooms: p.rooms,
            adults: Math.ceil(p.adults / p.rooms),
            children: childrenPerRoom,
            ...(p.childAges.length ? { paxes: p.childAges.slice(0, childrenPerRoom).map((age) => ({ type: "CH", age })) } : {}),
          },
        ],
        geolocation: { latitude: dest.lat, longitude: dest.lng, radius: 20, unit: "km" },
        filter: { maxHotels: 60, maxRatesPerRoom: 1 },
      },
      timeoutMs: ctx.timeoutMs,
      userMessage: "A busca de hotéis está temporariamente indisponível.",
    });
    const nights = diffDays(p.checkIn, p.checkOut);
    const offers: ProviderOffer<"HOTEL">[] = [];
    for (const h of res.data.hotels?.hotels ?? []) {
      const room = h.rooms[0];
      const rate = room?.rates[0];
      if (!room || !rate) continue;
      const c = cancellationText(rate);
      const breakfast = /BREAKFAST|^BB$/i.test(`${rate.boardName ?? ""} ${rate.boardCode ?? ""}`);
      offers.push({
        vertical: "HOTEL",
        providerRef: rate.rateKey,
        title: h.name,
        subtitle: `${h.zoneName ?? h.destinationName ?? dest.name} · ${room.name}`,
        cost: { amount: rate.sellingRate ?? rate.net, currency: h.currency },
        paymentModel: rate.paymentType === "AT_HOTEL" ? "PAY_AT_DESTINATION" : "PREPAID",
        refundable: c.refundable,
        cancellationPolicy: c.text,
        startDate: p.checkIn,
        endDate: p.checkOut,
        travelers: p.adults + p.childAges.length,
        expiresAt: new Date(Date.now() + 20 * 60000).toISOString(),
        details: {
          name: h.name,
          propertyType: "HOTEL",
          stars: stars(h.categoryName),
          address: [h.zoneName, h.destinationName].filter(Boolean).join(", "),
          lat: h.latitude ? Number(h.latitude) : null,
          lng: h.longitude ? Number(h.longitude) : null,
          amenities: breakfast ? ["breakfast"] : [],
          room: { name: room.name, beds: room.name, maxAdults: rate.adults, breakfast },
          board: rate.boardName ?? "Conforme tarifa",
          nights,
          rooms: p.rooms,
          adults: p.adults,
          children: p.childAges.length,
          checkIn: p.checkIn,
          checkOut: p.checkOut,
          freeCancellationUntil: c.refundable ? c.until : null,
          images: [],
        },
      });
    }
    return offers as ProviderOffer<V>[];
  }

  async revalidate(offer: Offer, ctx: ProviderContext): Promise<RevalidationResult> {
    const res = await providerRequest<{ hotel?: { currency: string; rooms: { rates: HbRate[] }[] } }>({
      provider: this.code,
      url: `${baseUrl(ctx)}/checkrates`,
      headers: headers(ctx),
      json: { rooms: [{ rateKey: offer.providerRef }] },
      timeoutMs: ctx.timeoutMs,
      userMessage: "Não foi possível confirmar a tarifa com o hotel.",
      acceptStatuses: [400, 404],
    });
    const rate = res.data.hotel?.rooms[0]?.rates[0];
    if (res.status !== 200 || !rate || !res.data.hotel) return { available: false, message: "Esta tarifa não está mais disponível." };
    return { available: true, cost: { amount: rate.sellingRate ?? rate.net, currency: res.data.hotel.currency }, expiresAt: new Date(Date.now() + 15 * 60000).toISOString() };
  }

  async book(input: BookingInput, ctx: ProviderContext): Promise<BookingResult> {
    const offer = input.offer as HotelOffer;
    const lead = input.travelers.find((t) => t.type === "ADULT") ?? input.travelers[0]!;
    const res = await providerRequest<{ booking?: { reference: string; status: string } }>({
      provider: this.code,
      url: `${baseUrl(ctx)}/bookings`,
      headers: headers(ctx),
      json: {
        holder: { name: lead.firstName, surname: lead.lastName },
        rooms: [
          {
            rateKey: offer.providerRef,
            paxes: input.travelers.map((t) => ({ roomId: 1, type: t.type === "ADULT" ? "AD" : "CH", name: t.firstName, surname: t.lastName })),
          },
        ],
        clientReference: input.orderNumber.slice(0, 20),
        remark: `Reserva ${input.orderNumber}`,
        tolerance: 0,
      },
      timeoutMs: Math.max(ctx.timeoutMs, 30000),
      userMessage: "O hotel não confirmou a reserva.",
      acceptStatuses: [400, 409],
    });
    const b = res.data.booking;
    if (res.status !== 200 || !b) return { status: "FAILED", message: "Reserva recusada pelo fornecedor de hotéis." };
    return b.status === "CONFIRMED" ? { status: "CONFIRMED", supplierReference: b.reference, supplierOrderId: b.reference } : { status: "ON_REQUEST", supplierReference: b.reference, supplierOrderId: b.reference, message: `Status no fornecedor: ${b.status}` };
  }

  async cancel(input: CancellationInput, ctx: ProviderContext): Promise<CancellationResult> {
    if (!input.supplierReference) return { status: "FAILED", message: "Reserva sem localizador do fornecedor." };
    const res = await providerRequest<{ booking?: { status: string; hotel?: { cancellationAmount?: number; currency?: string }; totalNet?: number; currency?: string } }>({
      provider: this.code,
      url: `${baseUrl(ctx)}/bookings/${encodeURIComponent(input.supplierReference)}?cancellationFlag=CANCELLATION`,
      method: "DELETE",
      headers: headers(ctx),
      timeoutMs: ctx.timeoutMs,
      userMessage: "Não foi possível cancelar no fornecedor de hotéis.",
      acceptStatuses: [400, 409],
    });
    const b = res.data.booking;
    if (res.status !== 200 || !b || b.status !== "CANCELLED") return { status: "FAILED", message: "O fornecedor não confirmou o cancelamento." };
    const penalty = b.hotel?.cancellationAmount ?? 0;
    const original = Number(input.offer.price.originalAmount);
    return { status: "CANCELLED", refundCost: { amount: Math.max(0, original - penalty).toFixed(2), currency: input.offer.price.originalCurrency }, message: penalty > 0 ? "Cancelada com multa do hotel." : "Cancelada sem multa." };
  }
}
