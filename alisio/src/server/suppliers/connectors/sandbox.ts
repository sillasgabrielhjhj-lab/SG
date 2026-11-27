import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { addDaysISO, diffDays, todayISO, type SearchParamsByVertical } from "@/features/travel/search-params";
import type { CarCategory, FlightSlice, Offer } from "@/features/travel/types";
import type { Vertical } from "@/generated/prisma/enums";
import type { BookingInput, BookingResult, CancellationInput, CancellationResult, ProviderOffer, RevalidationResult, TravelProvider } from "@/server/suppliers/types";

/**
 * FORNECEDOR DE DEMONSTRAÇÃO — inventário SIMULADO e determinístico para os
 * ambientes de desenvolvimento e homologação. Nunca disponível em produção
 * (env.ts bloqueia DEMO_SUPPLIERS_ENABLED com APP_ENV=production).
 * Companhias, hotéis e empresas são fictícios e marcados como DEMO na interface.
 */

function rng(seed: string) {
  let h = createHash("sha256").update(seed).digest().readUInt32LE(0);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T,>(r: () => number, arr: readonly T[]) => arr[Math.floor(r() * arr.length)]!;
const int = (r: () => number, min: number, max: number) => min + Math.floor(r() * (max - min + 1));
const money = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
const pad = (n: number) => String(n).padStart(2, "0");
const quoteExpiry = () => new Date(Date.now() + 30 * 60 * 1000).toISOString();
const ref = (...parts: (string | number)[]) => parts.join("|");

const CARRIERS = [
  { code: "D1", name: "Aero Demo" },
  { code: "D2", name: "Céu Teste Linhas Aéreas" },
  { code: "D3", name: "Voo Simulado" },
];

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Offset (minutos) do fuso em uma data — para horários locais coerentes. */
function tzOffsetMinutes(timeZone: string, isoDate: string): number {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(part);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

function localIso(baseDate: string, minutesFromMidnight: number) {
  const d = new Date(`${baseDate}T00:00:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() + minutesFromMidnight);
  return d.toISOString().slice(0, 19);
}

type AirportGeo = { iata: string; city: string; lat: number; lng: number; timezone: string; countryCode: string; isMajor: boolean };

async function airports(codes: string[]) {
  const rows = await db.airport.findMany({ where: { iata: { in: codes } }, select: { iata: true, city: true, lat: true, lng: true, timezone: true, countryCode: true, isMajor: true } });
  return new Map(rows.map((a) => [a.iata, a as AirportGeo]));
}

async function hubsFor(a: AirportGeo, b: AirportGeo): Promise<AirportGeo[]> {
  const domestic = a.countryCode === "BR" && b.countryCode === "BR";
  const codes = domestic ? ["GRU", "BSB", "CNF", "VCP", "REC"] : a.countryCode === "BR" ? ["GRU", "GIG", "LIS", "MAD", "PTY", "MIA", "SCL"] : ["LIS", "MAD", "CDG", "MIA", "PTY"];
  const map = await airports(codes);
  return [...map.values()].filter((h) => h.iata !== a.iata && h.iata !== b.iata);
}

async function buildSliceOptions(slice: { origin: string; destination: string; date: string }, seed: string): Promise<{ slice: FlightSlice; carrier: (typeof CARRIERS)[number]; km: number }[]> {
  const map = await airports([slice.origin, slice.destination]);
  const o = map.get(slice.origin);
  const d = map.get(slice.destination);
  if (!o || !d) return [];
  const km = haversineKm(o, d);
  const hubs = await hubsFor(o, d);
  const r = rng(`${seed}|${slice.origin}|${slice.destination}|${slice.date}`);
  const offO = tzOffsetMinutes(o.timezone, slice.date);
  const options: { slice: FlightSlice; carrier: (typeof CARRIERS)[number]; km: number }[] = [];
  const n = km < 600 ? 7 : 9;
  for (let i = 0; i < n; i++) {
    const carrier = CARRIERS[i % CARRIERS.length]!;
    const stops = km > 9000 ? int(r, 1, 2) : km > 2500 ? int(r, 0, 1) : r() < 0.6 ? 0 : 1;
    const departMin = int(r, 5 * 60, 23 * 60) - (int(r, 0, 11) % 12) * 5;
    const legs: FlightSlice["segments"] = [];
    const route: AirportGeo[] = [o];
    for (let s = 0; s < stops; s++) route.push(hubs[(i + s) % Math.max(1, hubs.length)] ?? o);
    route.push(d);
    let clock = departMin - offO; // minutos UTC a partir da meia-noite local da origem
    for (let s = 0; s < route.length - 1; s++) {
      const from = route[s]!;
      const to = route[s + 1]!;
      const dur = Math.round(haversineKm(from, to) / 780 * 60 + 35);
      const fOff = tzOffsetMinutes(from.timezone, slice.date);
      const tOff = tzOffsetMinutes(to.timezone, slice.date);
      legs.push({
        carrierCode: carrier.code,
        carrierName: carrier.name,
        flightNumber: `${carrier.code}${int(r, 1000, 9899)}`,
        origin: from.iata,
        destination: to.iata,
        departAt: localIso(slice.date, clock + fOff),
        arriveAt: localIso(slice.date, clock + dur + tOff),
        durationMinutes: dur,
        aircraft: dur > 360 ? "Widebody (demo)" : "Narrowbody (demo)",
      });
      clock += dur + (s < route.length - 2 ? int(r, 55, 180) : 0);
    }
    const total = clock - (departMin - offO);
    options.push({
      carrier,
      km,
      slice: {
        origin: o.iata,
        destination: d.iata,
        departAt: legs[0]!.departAt,
        arriveAt: legs[legs.length - 1]!.arriveAt,
        durationMinutes: total,
        stops,
        segments: legs,
      },
    });
  }
  return options;
}

const CABIN_FACTOR = { economy: 1, premium_economy: 1.65, business: 3.4, first: 5.8 } as const;

async function searchFlights(p: SearchParamsByVertical["FLIGHT"]): Promise<ProviderOffer<"FLIGHT">[]> {
  const seed = JSON.stringify(p);
  const perSlice = await Promise.all(p.slices.map((s, i) => buildSliceOptions(s, `${seed}|${i}`)));
  if (perSlice.some((opts) => opts.length === 0)) return [];
  const r = rng(seed);
  const count = Math.min(...perSlice.map((o) => o.length));
  const paying = p.adults + p.children;
  const offers: ProviderOffer<"FLIGHT">[] = [];
  for (let i = 0; i < count; i++) {
    const chosen = perSlice.map((opts, si) => opts[(i + si * 2) % opts.length]!);
    const daysAhead = diffDays(todayISO(), p.slices[0]!.date);
    const base = chosen.reduce((sum, c) => sum + (c.km < 1500 ? 160 + c.km * 0.32 : 420 + c.km * 0.19) * (1 - c.slice.stops * 0.08), 0);
    const perAdult = base * CABIN_FACTOR[p.cabin] * (0.85 + r() * 0.5) * (daysAhead < 15 ? 1.25 : 1);
    const taxes = 48 * p.slices.length;
    const total = perAdult * p.adults + perAdult * 0.85 * p.children + perAdult * 0.1 * p.infants + taxes * (paying + p.infants);
    const checked = p.cabin === "economy" ? (r() < 0.45 ? 1 : 0) : 2;
    const refundable = p.cabin !== "economy" || r() < 0.3;
    offers.push({
      vertical: "FLIGHT",
      providerRef: ref("FL", i, ...chosen.map((c) => c.slice.segments.map((s) => s.flightNumber).join("+"))),
      title: `${p.slices[0]!.origin} → ${p.slices[0]!.destination}`,
      subtitle: chosen.map((c) => c.carrier.name).filter((v, idx, a) => a.indexOf(v) === idx).join(" + "),
      cost: { amount: money(total), currency: "BRL", taxes: money(taxes * (paying + p.infants)) },
      paymentModel: "PREPAID",
      refundable,
      cancellationPolicy: refundable ? "Reembolsável com multa de R$ 250 por passageiro até 24h antes do embarque (tarifa de demonstração)." : "Tarifa não reembolsável; somente taxas de embarque são devolvidas (tarifa de demonstração).",
      changePolicy: checked > 0 ? "Alteração permitida mediante diferença tarifária." : "Alteração com multa de R$ 180 + diferença tarifária.",
      startDate: p.slices[0]!.date,
      endDate: p.slices[p.slices.length - 1]!.date,
      travelers: paying + p.infants,
      expiresAt: quoteExpiry(),
      details: {
        slices: chosen.map((c) => c.slice),
        carriers: chosen.map((c) => ({ code: c.carrier.code, name: c.carrier.name })).filter((v, idx, a) => a.findIndex((x) => x.code === v.code) === idx),
        cabin: p.cabin,
        fareBrand: checked > 0 ? "Plus (demo)" : "Light (demo)",
        baggage: { carryOn: 1, checked },
        passengers: { adults: p.adults, children: p.children, infants: p.infants },
        seatSelection: true,
      },
    });
  }
  return offers;
}

const HOTEL_NAMES = ["Maré Alta", "Vila Serena", "Recanto das Palmeiras", "Bela Vista", "Jardim Atlântico", "Solar dos Ventos", "Porto Azul", "Mirante do Sol", "Brisa Leve", "Alameda Central", "Pedra Bonita", "Casa do Farol"];
const PROPERTY = [
  { type: "HOTEL", label: "Hotel" },
  { type: "POUSADA", label: "Pousada" },
  { type: "RESORT", label: "Resort" },
  { type: "HOSTEL", label: "Hostel" },
  { type: "APARTMENT", label: "Apartamento" },
  { type: "HOUSE", label: "Casa de temporada" },
] as const;
const AMENITIES = ["wifi", "breakfast", "pool", "parking", "gym", "air_conditioning", "restaurant", "pet_friendly"];

async function searchHotels(p: SearchParamsByVertical["HOTEL"]): Promise<ProviderOffer<"HOTEL">[]> {
  if (p.hotelSlug) return [];
  const r = rng(JSON.stringify(p));
  const nights = diffDays(p.checkIn, p.checkOut);
  return HOTEL_NAMES.map((n, i) => {
    const prop = PROPERTY[i % PROPERTY.length]!;
    const stars = prop.type === "HOSTEL" ? 2 : prop.type === "RESORT" ? 5 : int(r, 3, 5);
    const nightly = (prop.type === "HOSTEL" ? 90 : 160 + stars * 85) * (0.8 + r() * 0.6);
    const breakfast = r() < 0.6;
    const refundable = r() < 0.65;
    const amenities = AMENITIES.filter((a) => (a === "breakfast" ? breakfast : r() < 0.55));
    const total = nightly * nights * p.rooms;
    return {
      vertical: "HOTEL",
      providerRef: ref("HT", i, p.checkIn, p.checkOut, p.rooms),
      title: `${prop.label} ${n}`,
      subtitle: p.destination,
      cost: { amount: money(total), currency: "BRL", taxes: money(total * 0.05) },
      paymentModel: prop.type === "HOUSE" && r() < 0.5 ? "PAY_AT_DESTINATION" : "PREPAID",
      refundable,
      cancellationPolicy: refundable ? `Cancelamento grátis até ${addDaysISO(p.checkIn, -3).split("-").reverse().join("/")}; depois, cobrança da 1ª diária.` : "Tarifa não reembolsável.",
      startDate: p.checkIn,
      endDate: p.checkOut,
      travelers: p.adults + p.childAges.length,
      expiresAt: quoteExpiry(),
      details: {
        name: `${prop.label} ${n}`,
        propertyType: prop.type,
        stars,
        address: `Rua Exemplo, ${int(r, 10, 990)} — ${p.destination}`,
        distanceCenterKm: Math.round(r() * 120) / 10,
        rating: Math.round((7 + r() * 2.8) * 10) / 10,
        ratingCount: int(r, 12, 1800),
        amenities,
        room: { name: prop.type === "HOSTEL" ? "Quarto compartilhado" : r() < 0.5 ? "Quarto Standard" : "Quarto Superior", beds: r() < 0.5 ? "1 cama de casal" : "2 camas de solteiro", maxAdults: 2, breakfast },
        board: breakfast ? "Café da manhã incluído" : "Somente hospedagem",
        nights,
        rooms: p.rooms,
        adults: p.adults,
        children: p.childAges.length,
        checkIn: p.checkIn,
        checkOut: p.checkOut,
        checkInTime: "14:00",
        checkOutTime: "12:00",
        freeCancellationUntil: refundable ? addDaysISO(p.checkIn, -3) : null,
        images: [],
      },
    } satisfies ProviderOffer<"HOTEL">;
  });
}

const CAR_MODELS: { category: CarCategory; vehicle: string; seats: number; doors: number; bags: number; daily: number }[] = [
  { category: "ECONOMY", vehicle: "Hatch econômico 1.0 ou similar", seats: 5, doors: 4, bags: 1, daily: 95 },
  { category: "COMPACT", vehicle: "Hatch compacto 1.3 ou similar", seats: 5, doors: 4, bags: 2, daily: 125 },
  { category: "SEDAN", vehicle: "Sedan médio ou similar", seats: 5, doors: 4, bags: 3, daily: 165 },
  { category: "SUV", vehicle: "SUV compacto ou similar", seats: 5, doors: 4, bags: 3, daily: 230 },
  { category: "LUXURY", vehicle: "Sedan premium ou similar", seats: 5, doors: 4, bags: 3, daily: 520 },
  { category: "VAN", vehicle: "Minivan 7 lugares ou similar", seats: 7, doors: 4, bags: 4, daily: 310 },
];

async function searchCars(p: SearchParamsByVertical["CAR"]): Promise<ProviderOffer<"CAR">[]> {
  const r = rng(JSON.stringify(p));
  const days = Math.ceil((Date.parse(`${p.dropoffAt}:00Z`) - Date.parse(`${p.pickupAt}:00Z`)) / 86400000);
  const companies = ["Rota Demo Locadora", "Demo Rent a Car", "Via Teste Veículos"];
  return companies.flatMap((company, ci) =>
    CAR_MODELS.map((m, mi) => {
      const manual = m.category === "ECONOMY" && r() < 0.5;
      const youngFee = p.driverAge < 25 ? 1.2 : 1;
      const total = m.daily * days * (0.9 + r() * 0.3) * youngFee;
      const unlimited = r() < 0.8;
      return {
        vertical: "CAR",
        providerRef: ref("CR", ci, mi, p.pickupAt, p.dropoffAt),
        title: m.vehicle,
        subtitle: company,
        cost: { amount: money(total), currency: "BRL" },
        paymentModel: r() < 0.3 ? "PAY_AT_DESTINATION" : "PREPAID",
        refundable: true,
        cancellationPolicy: "Cancelamento grátis até 48h antes da retirada (demonstração).",
        startDate: p.pickupAt.slice(0, 10),
        endDate: p.dropoffAt.slice(0, 10),
        travelers: 1,
        expiresAt: quoteExpiry(),
        details: {
          company,
          vehicle: m.vehicle,
          category: m.category,
          transmission: manual ? "MANUAL" : "AUTOMATIC",
          airConditioning: true,
          seats: m.seats,
          doors: m.doors,
          bags: m.bags,
          mileage: unlimited ? "UNLIMITED" : "LIMITED",
          mileageLimitKm: unlimited ? undefined : 200 * days,
          fuelPolicy: "Retire cheio, devolva cheio",
          insurance: "Proteção básica do veículo (CDW) incluída",
          deductibleCents: m.category === "LUXURY" ? 900000 : 350000,
          pickup: { location: p.pickupLocation, at: p.pickupAt },
          dropoff: { location: p.dropoffLocation || p.pickupLocation, at: p.dropoffAt },
          days,
          driverMinAge: m.category === "LUXURY" ? 25 : 21,
        },
      } satisfies ProviderOffer<"CAR">;
    }),
  ).filter((o) => p.driverAge >= o.details.driverMinAge);
}

const ACTIVITIES = [
  { title: "City tour panorâmico", category: "CITY_TOUR", minutes: 240, price: 129 },
  { title: "Passeio de barco ao pôr do sol", category: "TOUR", minutes: 180, price: 189 },
  { title: "Trilha guiada com mirante", category: "ADVENTURE", minutes: 300, price: 159 },
  { title: "Ingresso — museu de história local", category: "MUSEUM", minutes: 120, price: 45 },
  { title: "Ingresso — parque aquático", category: "PARK", minutes: 480, price: 219 },
  { title: "Roteiro gastronômico a pé", category: "GASTRONOMY", minutes: 210, price: 249 },
  { title: "Show cultural com jantar", category: "SHOW", minutes: 150, price: 279 },
  { title: "Excursão de dia inteiro", category: "EXCURSION", minutes: 600, price: 299 },
] as const;
const TICKET_CATEGORIES = new Set(["PARK", "MUSEUM", "ATTRACTION", "SHOW", "EVENT"]);

async function searchActivities(p: SearchParamsByVertical["ACTIVITY"]): Promise<ProviderOffer<"ACTIVITY">[]> {
  if (p.activitySlug) return [];
  const r = rng(JSON.stringify(p));
  const date = p.date ?? addDaysISO(todayISO(), 7);
  return ACTIVITIES.filter((a) => (p.category ? a.category === p.category : p.tickets ? TICKET_CATEGORIES.has(a.category) : true)).map((a, i) => {
    const hour = int(r, 8, 18);
    const total = a.price * p.adults + a.price * 0.6 * p.children;
    return {
      vertical: "ACTIVITY",
      providerRef: ref("AC", i, date, hour),
      title: `${a.title} em ${p.destination}`,
      subtitle: "Operador de demonstração",
      cost: { amount: money(total), currency: "BRL" },
      paymentModel: "PREPAID",
      refundable: true,
      cancellationPolicy: "Cancelamento grátis até 24h antes do início.",
      startDate: date,
      travelers: p.adults + p.children,
      expiresAt: quoteExpiry(),
      details: {
        category: a.category,
        durationMinutes: a.minutes,
        location: p.destination,
        startsAt: `${date}T${pad(hour)}:00:00`,
        adults: p.adults,
        children: p.children,
        languages: ["Português", "Espanhol"],
        included: ["Guia local", "Seguro de acidentes pessoais"],
        rules: "Chegue com 15 minutos de antecedência. Apresente o voucher no celular.",
        instantConfirmation: true,
        rating: Math.round((8 + r() * 1.9) * 10) / 10,
        ratingCount: int(r, 8, 900),
        remaining: int(r, 4, 30),
      },
    } satisfies ProviderOffer<"ACTIVITY">;
  });
}

const REGION_FACTOR: Record<string, number> = { BRASIL: 0.35, AMERICA_DO_SUL: 0.8, AMERICA_DO_NORTE: 1.6, EUROPA: 1.2, ASIA: 1.5, AFRICA: 1.3, OCEANIA: 1.6, MUNDO: 1.8 };

async function searchInsurance(p: SearchParamsByVertical["INSURANCE"]): Promise<ProviderOffer<"INSURANCE">[]> {
  const days = diffDays(p.start, p.end) + 1;
  const f = REGION_FACTOR[p.region] ?? 1;
  const plans = [
    { name: "Essencial", daily: 9, medical: p.region === "BRASIL" ? 3_000_000 : 21_000_000, dental: 50_000, baggage: 120_000, cancel: 0, sports: false },
    { name: "Plus", daily: 16, medical: p.region === "BRASIL" ? 6_000_000 : 45_000_000, dental: 120_000, baggage: 250_000, cancel: 500_000, sports: false },
    { name: "Premium", daily: 27, medical: p.region === "BRASIL" ? 12_000_000 : 120_000_000, dental: 300_000, baggage: 600_000, cancel: 1_500_000, sports: true },
  ];
  return plans.map((plan, i) => {
    const perTraveler = plan.daily * f * days;
    const total = perTraveler * (p.travelers - p.seniors) + perTraveler * 1.8 * p.seniors;
    return {
      vertical: "INSURANCE",
      providerRef: ref("IN", i, p.region, p.start, p.end, p.travelers, p.seniors),
      title: `Plano ${plan.name}`,
      subtitle: "Seguradora de demonstração",
      cost: { amount: money(total), currency: "BRL" },
      paymentModel: "PREPAID",
      refundable: true,
      cancellationPolicy: "Cancelamento com reembolso integral antes do início da vigência.",
      startDate: p.start,
      endDate: p.end,
      travelers: p.travelers,
      expiresAt: quoteExpiry(),
      details: {
        insurer: "Seguradora Demo",
        planName: plan.name,
        region: p.region,
        medicalCoverageCents: plan.medical,
        dentalCoverageCents: plan.dental,
        baggageCoverageCents: plan.baggage,
        cancellationCoverageCents: plan.cancel,
        sportsCoverage: plan.sports,
        covid: true,
        assistance24h: true,
        perTravelerCents: Math.round(perTraveler * 100),
        days,
        conditions: "Condições gerais de demonstração — em produção, exibidas conforme a seguradora parceira.",
      },
    } satisfies ProviderOffer<"INSURANCE">;
  });
}

async function searchTransfers(p: SearchParamsByVertical["TRANSFER"]): Promise<ProviderOffer<"TRANSFER">[]> {
  const r = rng(JSON.stringify(p));
  const minutes = int(r, 25, 70);
  const options = [
    { kind: "SHARED", vehicle: "Van compartilhada", max: 15, base: 55, perPax: true },
    { kind: "PRIVATE", vehicle: "Sedan executivo", max: 3, base: 180, perPax: false },
    { kind: "PRIVATE", vehicle: "Minivan privativa", max: 7, base: 260, perPax: false },
    { kind: "PRIVATE", vehicle: "Van privativa", max: 15, base: 390, perPax: false },
  ] as const;
  return options
    .filter((o) => o.max >= p.passengers)
    .map((o, i) => {
      const total = (o.perPax ? o.base * p.passengers : o.base) * (0.9 + r() * 0.25);
      return {
        vertical: "TRANSFER",
        providerRef: ref("TR", i, p.date, p.time, p.passengers),
        title: `${o.vehicle} — ${p.from} → ${p.to}`,
        subtitle: "Transportadora de demonstração",
        cost: { amount: money(total), currency: "BRL" },
        paymentModel: "PREPAID",
        refundable: true,
        cancellationPolicy: "Cancelamento grátis até 24h antes do horário marcado.",
        startDate: p.date,
        travelers: p.passengers,
        expiresAt: quoteExpiry(),
        details: { company: "Transfer Demo", from: p.from, to: p.to, at: `${p.date}T${p.time}:00`, kind: o.kind, vehicle: o.vehicle, maxPassengers: o.max, bags: o.max, durationMinutes: minutes, passengers: p.passengers },
      } satisfies ProviderOffer<"TRANSFER">;
    });
}

async function searchBus(p: SearchParamsByVertical["BUS"]): Promise<ProviderOffer<"BUS">[]> {
  const r = rng(JSON.stringify(p));
  const duration = int(r, 240, 900);
  const classes = [
    { c: "CONVENCIONAL", f: 1 },
    { c: "EXECUTIVO", f: 1.3 },
    { c: "SEMILEITO", f: 1.5 },
    { c: "LEITO", f: 2.1 },
  ] as const;
  const companies = ["Expresso Demo", "Viação Teste"];
  const offers: ProviderOffer<"BUS">[] = [];
  for (let i = 0; i < 8; i++) {
    const cls = classes[i % classes.length]!;
    const depart = int(r, 6, 23) * 60 + pick(r, [0, 15, 30, 45]);
    const total = (60 + duration * 0.18) * cls.f * p.passengers;
    offers.push({
      vertical: "BUS",
      providerRef: ref("BU", i, p.date),
      title: `${p.origin} → ${p.destination}`,
      subtitle: companies[i % 2],
      cost: { amount: money(total), currency: "BRL" },
      paymentModel: "PREPAID",
      refundable: true,
      cancellationPolicy: "Cancelamento até 3h antes do embarque com retenção de 5% (regra da ANTT para viagens interestaduais).",
      startDate: p.date,
      travelers: p.passengers,
      expiresAt: quoteExpiry(),
      details: {
        company: companies[i % 2]!,
        origin: p.origin,
        destination: p.destination,
        departAt: localIso(p.date, depart),
        arriveAt: localIso(p.date, depart + duration),
        durationMinutes: duration,
        seatClass: cls.c,
        seatsAvailable: int(r, 2, 38),
        baggage: "1 mala de até 30 kg no bagageiro + 1 volume de mão de até 5 kg",
        passengers: p.passengers,
      },
    });
  }
  return offers;
}

const CRUISE_ITINERARIES: Record<string, { port: string; stops: string[] }> = {
  LITORAL_BRASILEIRO: { port: "Santos (SP)", stops: ["Ilhabela", "Búzios", "Rio de Janeiro", "Navegação", "Ilha Grande"] },
  AMERICA_DO_SUL: { port: "Santos (SP)", stops: ["Navegação", "Punta del Este", "Buenos Aires", "Montevidéu", "Navegação"] },
  CARIBE: { port: "Miami (EUA)", stops: ["Navegação", "Cozumel", "Roatán", "Costa Maya", "Navegação"] },
  MEDITERRANEO: { port: "Barcelona (Espanha)", stops: ["Marselha", "Gênova", "Civitavecchia (Roma)", "Nápoles", "Navegação"] },
  NORTE_EUROPA: { port: "Copenhague (Dinamarca)", stops: ["Navegação", "Estocolmo", "Helsinque", "Tallinn", "Navegação"] },
};

async function searchCruises(p: SearchParamsByVertical["CRUISE"]): Promise<ProviderOffer<"CRUISE">[]> {
  const r = rng(JSON.stringify(p));
  const it = CRUISE_ITINERARIES[p.region]!;
  const cabins = [
    { category: "INTERNA", f: 1 },
    { category: "EXTERNA", f: 1.25 },
    { category: "VARANDA", f: 1.6 },
    { category: "SUITE", f: 2.6 },
  ] as const;
  const offers: ProviderOffer<"CRUISE">[] = [];
  for (let w = 0; w < 3; w++) {
    const nights = p.nights === "curto" ? int(r, 3, 4) : p.nights === "longo" ? int(r, 8, 12) : int(r, 5, 7);
    const day = Math.min(28, 3 + w * 9 + int(r, 0, 3));
    const departDate = `${p.month}-${pad(day)}`;
    const itinerary = [{ day: 1, port: it.port }, ...Array.from({ length: nights - 1 }, (_, i) => ({ day: i + 2, port: it.stops[i % it.stops.length]! })), { day: nights + 1, port: it.port }];
    for (const cabin of cabins) {
      const total = (p.region === "LITORAL_BRASILEIRO" ? 520 : 780) * nights * cabin.f * p.guests * (0.9 + r() * 0.3);
      offers.push({
        vertical: "CRUISE",
        providerRef: ref("CZ", w, cabin.category, departDate, p.guests),
        title: `${nights} noites — ${it.port}`,
        subtitle: `Navio Demo ${["Aurora", "Brisa", "Corrente"][w]}`,
        cost: { amount: money(total), currency: "BRL", taxes: money(total * 0.12) },
        paymentModel: "PREPAID",
        refundable: false,
        cancellationPolicy: "Multas progressivas conforme a antecedência: 25% até 60 dias, 50% até 30 dias e 100% após (regra de demonstração).",
        startDate: departDate,
        endDate: addDaysISO(departDate, nights),
        travelers: p.guests,
        expiresAt: quoteExpiry(),
        details: {
          cruiseLine: "Companhia Marítima Demo",
          ship: `Navio Demo ${["Aurora", "Brisa", "Corrente"][w]}`,
          embarkPort: it.port,
          region: p.region,
          departDate,
          nights,
          itinerary,
          cabin: { category: cabin.category, occupancy: p.guests },
          meals: "Pensão completa (café, almoço e jantar) — bebidas à parte",
          availableCabins: int(r, 1, 25),
        },
      });
    }
  }
  return offers;
}

function code6(seed: string) {
  return createHash("sha256").update(seed).digest("base64").replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 6);
}

export class SandboxProvider implements TravelProvider {
  readonly code = "demo";
  readonly name = "Fornecedor de demonstração";
  readonly verticals: Vertical[] = ["FLIGHT", "HOTEL", "CAR", "ACTIVITY", "INSURANCE", "TRANSFER", "BUS", "CRUISE"];
  readonly isDemo = true;
  readonly credentialKeys: string[] = [];

  async search<V extends Vertical>(vertical: V, params: SearchParamsByVertical[V]): Promise<ProviderOffer<V>[]> {
    const run: { [K in Vertical]: (p: SearchParamsByVertical[K]) => Promise<ProviderOffer<K>[]> } = {
      FLIGHT: searchFlights,
      HOTEL: searchHotels,
      CAR: searchCars,
      ACTIVITY: searchActivities,
      INSURANCE: searchInsurance,
      TRANSFER: searchTransfers,
      BUS: searchBus,
      CRUISE: searchCruises,
    };
    return (run[vertical] as (p: SearchParamsByVertical[V]) => Promise<ProviderOffer<V>[]>)(params);
  }

  /** Determinístico: ~6% das ofertas mudam de preço (+4%) para exercitar o fluxo de revalidação. */
  async revalidate(offer: Offer): Promise<RevalidationResult> {
    const h = createHash("sha256").update(offer.providerRef).digest().readUInt16LE(0);
    const amount = Number(offer.price.originalAmount);
    if (h % 17 === 0) return { available: true, cost: { amount: money(amount * 1.04), currency: offer.price.originalCurrency }, expiresAt: quoteExpiry(), message: "A tarifa foi atualizada pelo fornecedor." };
    return { available: true, cost: { amount: offer.price.originalAmount, currency: offer.price.originalCurrency }, expiresAt: quoteExpiry() };
  }

  async book(input: BookingInput): Promise<BookingResult> {
    return { status: "CONFIRMED", supplierReference: `DM${code6(input.itemId)}`, supplierOrderId: `demo_${input.itemId}`, voucherCode: `DEMO-${code6(input.orderNumber + input.itemId)}`, message: "Reserva de demonstração — sem validade comercial." };
  }

  async cancel(input: CancellationInput): Promise<CancellationResult> {
    if (!input.offer.refundable) return { status: "NOT_ALLOWED", message: "Tarifa não reembolsável: o cancelamento não gera reembolso." };
    return { status: "CANCELLED", refundCost: { amount: input.offer.price.originalAmount, currency: input.offer.price.originalCurrency }, message: "Cancelada no fornecedor de demonstração." };
  }
}
