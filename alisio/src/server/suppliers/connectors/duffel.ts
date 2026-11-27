import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { providerRequest } from "@/server/providers/http";
import type { SearchParamsByVertical } from "@/features/travel/search-params";
import type { CabinClass, FlightOffer, FlightSlice, Offer } from "@/features/travel/types";
import type { Vertical } from "@/generated/prisma/enums";
import type { BookingInput, BookingResult, CancellationInput, CancellationResult, ProviderContext, ProviderOffer, RevalidationResult, TravelProvider } from "@/server/suppliers/types";

/**
 * Duffel — conteúdo aéreo (NDC/GDS) via API REST v2.
 * Docs: https://duffel.com/docs/api — Busca: POST /air/offer_requests;
 * Revalidação: GET /air/offers/{id}; Emissão: POST /air/orders (pagamento
 * "balance" = saldo pré-pago da agência na Duffel); Cancelamento:
 * POST /air/order_cancellations + /actions/confirm.
 * Token de teste (duffel_test_*) opera contra "Duffel Airways" sem emissão real.
 */
const BASE = "https://api.duffel.com";

type DuffelPlace = { iata_code: string; name?: string; city_name?: string | null };
type DuffelSegment = {
  origin: DuffelPlace;
  destination: DuffelPlace;
  departing_at: string;
  arriving_at: string;
  duration: string | null;
  marketing_carrier: { iata_code: string; name: string; logo_symbol_url?: string | null };
  operating_carrier?: { name: string } | null;
  marketing_carrier_flight_number: string;
  aircraft?: { name: string } | null;
  passengers?: { baggages?: { type: "checked" | "carry_on"; quantity: number }[]; fare_brand_name?: string | null }[];
};
type DuffelOffer = {
  id: string;
  total_amount: string;
  total_currency: string;
  tax_amount: string | null;
  expires_at: string;
  owner: { iata_code: string; name: string; logo_symbol_url?: string | null };
  slices: { origin: DuffelPlace; destination: DuffelPlace; duration: string | null; fare_brand_name?: string | null; segments: DuffelSegment[] }[];
  passengers: { id: string; type?: string | null; age?: number | null }[];
  conditions?: {
    refund_before_departure?: { allowed: boolean; penalty_amount?: string | null; penalty_currency?: string | null } | null;
    change_before_departure?: { allowed: boolean; penalty_amount?: string | null; penalty_currency?: string | null } | null;
  };
  available_services?: unknown[] | null;
  supported_passenger_identity_document_types?: string[];
};

function isoDurationMinutes(d: string | null | undefined): number {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(d ?? "");
  if (!m) return 0;
  return Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}
const minutesBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 60000);

function headers(ctx: ProviderContext) {
  return { Authorization: `Bearer ${ctx.credentials.accessToken}`, "Duffel-Version": "v2", "Accept-Encoding": "gzip" };
}

function policy(c: { allowed: boolean; penalty_amount?: string | null; penalty_currency?: string | null } | null | undefined, verb: string) {
  if (!c) return `Regras de ${verb} conforme a tarifa da companhia aérea.`;
  if (!c.allowed) return `${verb[0]!.toUpperCase()}${verb.slice(1)} não permitido(a) nesta tarifa.`;
  return c.penalty_amount && Number(c.penalty_amount) > 0 ? `${verb[0]!.toUpperCase()}${verb.slice(1)} permitido(a) com multa de ${c.penalty_currency} ${c.penalty_amount}.` : `${verb[0]!.toUpperCase()}${verb.slice(1)} permitido(a) sem multa.`;
}

function normalize(o: DuffelOffer, p: { cabin: CabinClass; adults: number; children: number; infants: number }): ProviderOffer<"FLIGHT"> {
  const slices: FlightSlice[] = o.slices.map((s) => {
    const first = s.segments[0]!;
    const last = s.segments[s.segments.length - 1]!;
    return {
      origin: s.origin.iata_code,
      destination: s.destination.iata_code,
      departAt: first.departing_at,
      arriveAt: last.arriving_at,
      durationMinutes: isoDurationMinutes(s.duration) || minutesBetween(first.departing_at, last.arriving_at),
      stops: s.segments.length - 1,
      segments: s.segments.map((g) => ({
        carrierCode: g.marketing_carrier.iata_code,
        carrierName: g.marketing_carrier.name,
        flightNumber: `${g.marketing_carrier.iata_code}${g.marketing_carrier_flight_number}`,
        operatingCarrierName: g.operating_carrier?.name,
        origin: g.origin.iata_code,
        destination: g.destination.iata_code,
        departAt: g.departing_at,
        arriveAt: g.arriving_at,
        durationMinutes: isoDurationMinutes(g.duration) || minutesBetween(g.departing_at, g.arriving_at),
        aircraft: g.aircraft?.name,
      })),
    };
  });
  const bags = o.slices[0]?.segments[0]?.passengers?.[0]?.baggages ?? [];
  const carriers = new Map<string, { code: string; name: string; logoUrl?: string | null }>();
  for (const s of o.slices) for (const g of s.segments) carriers.set(g.marketing_carrier.iata_code, { code: g.marketing_carrier.iata_code, name: g.marketing_carrier.name, logoUrl: g.marketing_carrier.logo_symbol_url });
  const refund = o.conditions?.refund_before_departure;
  return {
    vertical: "FLIGHT",
    providerRef: o.id,
    title: `${slices[0]!.origin} → ${slices[0]!.destination}`,
    subtitle: [...carriers.values()].map((c) => c.name).join(" + "),
    cost: { amount: o.total_amount, currency: o.total_currency, taxes: o.tax_amount ?? undefined },
    paymentModel: "PREPAID",
    refundable: Boolean(refund?.allowed),
    cancellationPolicy: policy(refund, "reembolso"),
    changePolicy: policy(o.conditions?.change_before_departure, "alteração"),
    startDate: slices[0]!.departAt.slice(0, 10),
    endDate: slices[slices.length - 1]!.departAt.slice(0, 10),
    travelers: o.passengers.length,
    expiresAt: o.expires_at,
    details: {
      slices,
      carriers: [...carriers.values()],
      cabin: p.cabin,
      fareBrand: o.slices[0]?.fare_brand_name ?? undefined,
      baggage: { carryOn: bags.filter((b) => b.type === "carry_on").reduce((s, b) => s + b.quantity, 0), checked: bags.filter((b) => b.type === "checked").reduce((s, b) => s + b.quantity, 0) },
      passengers: { adults: p.adults, children: p.children, infants: p.infants },
      seatSelection: Array.isArray(o.available_services),
      providerPassengerIds: o.passengers.map((x) => x.id),
    },
  };
}

const TITLE: Record<string, string> = { MALE: "mr", FEMALE: "ms", OTHER: "mx" };

export class DuffelProvider implements TravelProvider {
  readonly code = "duffel";
  readonly name = "Duffel";
  readonly verticals: Vertical[] = ["FLIGHT"];
  readonly isDemo = false;
  readonly credentialKeys = ["accessToken"];

  async search<V extends Vertical>(vertical: V, params: SearchParamsByVertical[V], ctx: ProviderContext): Promise<ProviderOffer<V>[]> {
    if (vertical !== "FLIGHT") return [];
    const p = params as SearchParamsByVertical["FLIGHT"];
    const passengers = [
      ...Array.from({ length: p.adults }, () => ({ type: "adult" })),
      ...Array.from({ length: p.children }, () => ({ type: "child" })),
      ...Array.from({ length: p.infants }, () => ({ type: "infant_without_seat" })),
    ];
    const res = await providerRequest<{ data: { offers: DuffelOffer[] } }>({
      provider: this.code,
      url: `${BASE}/air/offer_requests?return_offers=true&supplier_timeout=${Math.min(ctx.timeoutMs - 1000, 20000)}`,
      headers: headers(ctx),
      json: { data: { slices: p.slices.map((s) => ({ origin: s.origin, destination: s.destination, departure_date: s.date })), passengers, cabin_class: p.cabin, max_connections: 2 } },
      timeoutMs: ctx.timeoutMs,
      userMessage: "A busca de voos está temporariamente indisponível.",
    });
    return res.data.data.offers.slice(0, 80).map((o) => normalize(o, p)) as ProviderOffer<V>[];
  }

  async revalidate(offer: Offer, ctx: ProviderContext): Promise<RevalidationResult> {
    const res = await providerRequest<{ data: DuffelOffer }>({
      provider: this.code,
      url: `${BASE}/air/offers/${encodeURIComponent(offer.providerRef)}?return_available_services=false`,
      headers: headers(ctx),
      timeoutMs: ctx.timeoutMs,
      userMessage: "Não foi possível confirmar a tarifa com a companhia aérea.",
      acceptStatuses: [404, 410, 422],
    });
    if (res.status !== 200 || !res.data?.data) return { available: false, message: "Esta tarifa não está mais disponível. Faça uma nova busca." };
    const o = res.data.data;
    if (Date.parse(o.expires_at) <= Date.now()) return { available: false, message: "A cotação expirou. Faça uma nova busca." };
    return { available: true, cost: { amount: o.total_amount, currency: o.total_currency, taxes: o.tax_amount ?? undefined }, expiresAt: o.expires_at };
  }

  async book(input: BookingInput, ctx: ProviderContext): Promise<BookingResult> {
    const offer = input.offer as FlightOffer;
    const ids = offer.details.providerPassengerIds ?? [];
    if (ids.length !== input.travelers.length) return { status: "FAILED", message: "Quantidade de passageiros diferente da tarifa cotada." };
    // Revalida imediatamente antes de emitir: preço/moeda exatos exigidos pela Duffel.
    const fresh = await this.revalidate(offer, ctx);
    if (!fresh.available || !fresh.cost) return { status: "FAILED", message: fresh.message ?? "Tarifa indisponível no momento da emissão." };
    if (input.acceptedCost && Number(fresh.cost.amount) > Number(input.acceptedCost.amount) + 0.009) {
      return { status: "FAILED", message: "A companhia aérea aumentou a tarifa antes da emissão; a reserva não foi emitida." };
    }
    const res = await providerRequest<{ data: { id: string; booking_reference: string } }>({
      provider: this.code,
      url: `${BASE}/air/orders`,
      headers: headers(ctx),
      json: {
        data: {
          type: "instant",
          selected_offers: [offer.providerRef],
          payments: [{ type: "balance", currency: fresh.cost.currency, amount: fresh.cost.amount }],
          passengers: input.travelers.map((t, i) => ({
            id: ids[i],
            given_name: t.firstName,
            family_name: t.lastName,
            born_on: t.birthDate,
            gender: t.gender === "FEMALE" ? "f" : "m",
            title: TITLE[t.gender] ?? "mr",
            email: t.email ?? input.contact.email,
            phone_number: t.phone ?? input.contact.phone,
            ...(t.documentType === "PASSPORT" && t.documentExpiry
              ? { identity_documents: [{ type: "passport", unique_identifier: t.documentNumber, issuing_country_code: t.nationality, expires_on: t.documentExpiry }] }
              : {}),
          })),
          metadata: { order_number: input.orderNumber, item_id: input.itemId },
        },
      },
      timeoutMs: Math.max(ctx.timeoutMs, 30000),
      userMessage: "A companhia aérea não confirmou a emissão.",
      acceptStatuses: [400, 422],
    });
    if (res.status !== 201 && res.status !== 200) {
      const err = (res.data as unknown as { errors?: { message?: string }[] })?.errors?.[0]?.message;
      return { status: "FAILED", message: err ? `Emissão recusada: ${err.slice(0, 200)}` : "Emissão recusada pela companhia aérea." };
    }
    return { status: "CONFIRMED", supplierReference: res.data.data.booking_reference, supplierOrderId: res.data.data.id };
  }

  async cancel(input: CancellationInput, ctx: ProviderContext): Promise<CancellationResult> {
    if (!input.supplierOrderId) return { status: "FAILED", message: "Pedido sem identificador no fornecedor." };
    const quote = await providerRequest<{ data: { id: string; refund_amount: string | null; refund_currency: string | null } }>({
      provider: this.code,
      url: `${BASE}/air/order_cancellations`,
      headers: headers(ctx),
      json: { data: { order_id: input.supplierOrderId } },
      timeoutMs: ctx.timeoutMs,
      userMessage: "Não foi possível consultar o cancelamento com a companhia aérea.",
      acceptStatuses: [422],
    });
    if (quote.status === 422) return { status: "NOT_ALLOWED", message: "A companhia aérea não permite cancelar esta reserva online. Abra um chamado." };
    const confirm = await providerRequest<{ data: { refund_amount: string | null; refund_currency: string | null } }>({
      provider: this.code,
      url: `${BASE}/air/order_cancellations/${quote.data.data.id}/actions/confirm`,
      method: "POST",
      headers: headers(ctx),
      timeoutMs: ctx.timeoutMs,
      userMessage: "Não foi possível confirmar o cancelamento com a companhia aérea.",
    });
    const d = confirm.data.data;
    return { status: "CANCELLED", refundCost: { amount: d.refund_amount ?? "0", currency: d.refund_currency ?? input.offer.price.originalCurrency }, message: "Cancelada na companhia aérea." };
  }
}

/** Verifica `X-Duffel-Signature: t=<ts>,v1=<hmac>` (HMAC-SHA256 de "<ts>.<corpo>"). */
export function verifyDuffelSignature(secret: string, header: string | null, rawBody: string, toleranceSeconds = 300): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=").map((x) => x.trim()) as [string, string]));
  const ts = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}

