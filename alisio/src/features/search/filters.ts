/**
 * Filtros e ordenação de resultados (funções puras, isomórficas).
 * Os filtros vivem na URL (compartilháveis, funcionam sem JavaScript).
 */
import type { ActivityOffer, BusOffer, CarOffer, CruiseOffer, FlightOffer, HotelOffer, InsuranceOffer, Offer, TransferOffer } from "@/features/travel/types";

type Raw = Record<string, string | string[] | undefined>;
export const list = (sp: Raw, key: string): string[] => {
  const v = sp[key];
  return (Array.isArray(v) ? v : v ? [v] : []).flatMap((x) => x.split(",")).filter(Boolean);
};
export const num = (sp: Raw, key: string): number | undefined => {
  const v = list(sp, key)[0];
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const flag = (sp: Raw, key: string) => list(sp, key)[0] === "1";

export const DAY_PERIODS = [
  { value: "madrugada", label: "Madrugada (0h–6h)", from: 0, to: 6 },
  { value: "manha", label: "Manhã (6h–12h)", from: 6, to: 12 },
  { value: "tarde", label: "Tarde (12h–18h)", from: 12, to: 18 },
  { value: "noite", label: "Noite (18h–24h)", from: 18, to: 24 },
] as const;
const hourOf = (iso: string) => Number(iso.slice(11, 13));
const inPeriods = (iso: string, periods: string[]) => periods.length === 0 || periods.some((p) => DAY_PERIODS.some((d) => d.value === p && hourOf(iso) >= d.from && hourOf(iso) < d.to));
const maxPrice = (o: Offer, sp: Raw) => {
  const m = num(sp, "precoMax");
  return m === undefined || o.price.totalCents <= m * 100;
};
const minPrice = (o: Offer, sp: Raw) => {
  const m = num(sp, "precoMin");
  return m === undefined || o.price.totalCents >= m * 100;
};

export function filterFlights(offers: FlightOffer[], sp: Raw) {
  const airlines = list(sp, "cia");
  const stops = list(sp, "escalas");
  const periods = list(sp, "saida");
  const maxDuration = num(sp, "duracaoMax");
  return offers.filter((o) => {
    const first = o.details.slices[0]!;
    const maxStops = Math.max(...o.details.slices.map((s) => s.stops));
    if (airlines.length && !o.details.carriers.some((c) => airlines.includes(c.code))) return false;
    if (stops.length && !stops.includes(maxStops >= 2 ? "2" : String(maxStops))) return false;
    if (!inPeriods(first.departAt, periods)) return false;
    if (maxDuration !== undefined && o.details.slices.some((s) => s.durationMinutes > maxDuration * 60)) return false;
    if (flag(sp, "bagagem") && o.details.baggage.checked < 1) return false;
    if (flag(sp, "reembolsavel") && !o.refundable) return false;
    return maxPrice(o, sp) && minPrice(o, sp);
  });
}

export function sortFlights(offers: FlightOffer[], sort?: string) {
  const total = (o: FlightOffer) => o.details.slices.reduce((s, x) => s + x.durationMinutes, 0);
  const copy = [...offers];
  if (sort === "duracao") return copy.sort((a, b) => total(a) - total(b));
  if (sort === "partida") return copy.sort((a, b) => a.details.slices[0]!.departAt.localeCompare(b.details.slices[0]!.departAt));
  if (sort === "recomendado") return copy.sort((a, b) => a.price.totalCents / 100 + total(a) * 0.8 - (b.price.totalCents / 100 + total(b) * 0.8));
  return copy.sort((a, b) => a.price.totalCents - b.price.totalCents);
}

export const HOTEL_AMENITIES: Record<string, string> = {
  breakfast: "Café da manhã",
  pool: "Piscina",
  wifi: "Wi-Fi",
  parking: "Estacionamento",
  gym: "Academia",
  air_conditioning: "Ar-condicionado",
  restaurant: "Restaurante",
  pet_friendly: "Aceita pets",
};
export const PROPERTY_TYPE_LABELS: Record<string, string> = {
  HOTEL: "Hotel",
  RESORT: "Resort",
  POUSADA: "Pousada",
  HOSTEL: "Hostel",
  APARTMENT: "Apartamento",
  HOUSE: "Casa de temporada",
};

export function filterHotels(offers: HotelOffer[], sp: Raw) {
  const stars = list(sp, "estrelas").map(Number);
  const amenities = list(sp, "comodidades");
  const types = list(sp, "tipo");
  const minRating = num(sp, "nota");
  const maxDistance = num(sp, "distancia");
  return offers.filter((o) => {
    const d = o.details;
    if (stars.length && !stars.includes(d.stars)) return false;
    if (amenities.some((a) => !d.amenities.includes(a))) return false;
    if (types.length && !types.includes(d.propertyType)) return false;
    if (minRating !== undefined && (d.rating ?? 0) < minRating) return false;
    if (maxDistance !== undefined && (d.distanceCenterKm ?? Infinity) > maxDistance) return false;
    if (flag(sp, "cancelamento") && !o.refundable) return false;
    return maxPrice(o, sp) && minPrice(o, sp);
  });
}

export function sortHotels(offers: HotelOffer[], sort?: string) {
  const copy = [...offers];
  if (sort === "avaliacao") return copy.sort((a, b) => (b.details.rating ?? 0) - (a.details.rating ?? 0));
  if (sort === "estrelas") return copy.sort((a, b) => b.details.stars - a.details.stars);
  if (sort === "distancia") return copy.sort((a, b) => (a.details.distanceCenterKm ?? 99) - (b.details.distanceCenterKm ?? 99));
  return copy.sort((a, b) => a.price.totalCents - b.price.totalCents);
}

/** Agrupa tarifas do mesmo hotel (vários quartos/fornecedores) mostrando a mais barata. */
export function groupHotels(offers: HotelOffer[]) {
  const map = new Map<string, { best: HotelOffer; options: number }>();
  for (const o of offers) {
    const key = o.details.hotelSlug ?? `${o.provider}:${o.details.name}`;
    const cur = map.get(key);
    if (!cur) map.set(key, { best: o, options: 1 });
    else map.set(key, { best: o.price.totalCents < cur.best.price.totalCents ? o : cur.best, options: cur.options + 1 });
  }
  return [...map.values()];
}

export function filterCars(offers: CarOffer[], sp: Raw) {
  const categories = list(sp, "categoria");
  const transmission = list(sp, "cambio")[0];
  const companies = list(sp, "locadora");
  return offers.filter((o) => {
    const d = o.details;
    if (categories.length && !categories.includes(d.category)) return false;
    if (transmission && d.transmission !== transmission) return false;
    if (companies.length && !companies.includes(d.company)) return false;
    if (flag(sp, "ar") && !d.airConditioning) return false;
    if (flag(sp, "kmLivre") && d.mileage !== "UNLIMITED") return false;
    if (flag(sp, "pagarOnline") && o.paymentModel !== "PREPAID") return false;
    return maxPrice(o, sp) && minPrice(o, sp);
  });
}

export function filterActivities(offers: ActivityOffer[], sp: Raw) {
  const categories = list(sp, "tipo");
  const maxHours = num(sp, "duracaoMax");
  return offers.filter((o) => {
    if (categories.length && !categories.includes(o.details.category)) return false;
    if (maxHours !== undefined && o.details.durationMinutes > maxHours * 60) return false;
    if (flag(sp, "cancelamento") && !o.refundable) return false;
    return maxPrice(o, sp);
  });
}

export function filterInsurance(offers: InsuranceOffer[], sp: Raw) {
  return offers.filter((o) => (!flag(sp, "esportes") || o.details.sportsCoverage) && (!flag(sp, "cancelamento") || o.details.cancellationCoverageCents > 0));
}

export function filterTransfers(offers: TransferOffer[], sp: Raw) {
  const kind = list(sp, "tipo")[0];
  return offers.filter((o) => !kind || o.details.kind === kind);
}

export function filterBus(offers: BusOffer[], sp: Raw) {
  const classes = list(sp, "classe");
  const companies = list(sp, "empresa");
  const periods = list(sp, "saida");
  return offers.filter((o) => (!classes.length || classes.includes(o.details.seatClass)) && (!companies.length || companies.includes(o.details.company)) && inPeriods(o.details.departAt, periods) && maxPrice(o, sp));
}

export function filterCruises(offers: CruiseOffer[], sp: Raw) {
  const cabins = list(sp, "cabine");
  return offers.filter((o) => (!cabins.length || cabins.includes(o.details.cabin.category)) && maxPrice(o, sp));
}

export function sortByPrice<T extends Offer>(offers: T[], sort?: string) {
  return [...offers].sort((a, b) => (sort === "maior-preco" ? b.price.totalCents - a.price.totalCents : a.price.totalCents - b.price.totalCents));
}

/** Facetas com contagem (para montar os filtros a partir dos resultados reais). */
export function facet<T>(items: T[], key: (item: T) => string | string[]) {
  const counts = new Map<string, number>();
  for (const it of items) for (const k of ([] as string[]).concat(key(it))) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}
