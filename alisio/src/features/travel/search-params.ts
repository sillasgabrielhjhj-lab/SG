/**
 * Parâmetros de busca por vertical: validação (Zod) e (de)serialização na URL.
 * Isomórfico: usado pelos formulários (client) e pelas páginas de resultado (server).
 */
import { z } from "zod";
import type { CabinClass } from "@/features/travel/types";

type RawParams = Record<string, string | string[] | undefined>;
const one = (sp: RawParams, key: string) => {
  const v = sp[key];
  return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
};

/** Data de hoje (YYYY-MM-DD) no fuso de São Paulo. */
export function todayISO(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function diffDays(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 86400000);
}

const MAX_AHEAD_DAYS = 360;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida").refine((v) => !Number.isNaN(Date.parse(`${v}T12:00:00Z`)), "Data inválida");
const futureDate = isoDate
  .refine((v) => v >= todayISO(), "A data não pode estar no passado")
  .refine((v) => diffDays(todayISO(), v) <= MAX_AHEAD_DAYS, `Escolha uma data em até ${MAX_AHEAD_DAYS} dias`);
const iata = z
  .string()
  .transform((v) => v.trim().toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{3}$/, "Informe um aeroporto válido (código IATA)"));
const count = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

// ---------------------------------------------------------------------------
// Voos
// ---------------------------------------------------------------------------
export const CABINS: CabinClass[] = ["economy", "premium_economy", "business", "first"];
const CABIN_URL: Record<CabinClass, string> = { economy: "economica", premium_economy: "premium", business: "executiva", first: "primeira" };
const URL_CABIN = Object.fromEntries(Object.entries(CABIN_URL).map(([k, v]) => [v, k])) as Record<string, CabinClass>;

export const flightSearchSchema = z
  .object({
    tripType: z.enum(["oneway", "roundtrip", "multi"]),
    slices: z.array(z.object({ origin: iata, destination: iata, date: futureDate })).min(1).max(5),
    adults: count(1, 9),
    children: count(0, 8),
    infants: count(0, 4),
    cabin: z.enum(["economy", "premium_economy", "business", "first"]),
    flexible: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.infants > v.adults) ctx.addIssue({ code: "custom", path: ["infants"], message: "Cada bebê precisa de um adulto responsável" });
    if (v.adults + v.children + v.infants > 9) ctx.addIssue({ code: "custom", path: ["adults"], message: "Máximo de 9 passageiros por reserva" });
    v.slices.forEach((s, i) => {
      if (s.origin === s.destination) ctx.addIssue({ code: "custom", path: ["slices", i, "destination"], message: "Origem e destino devem ser diferentes" });
      const prev = v.slices[i - 1];
      if (prev && s.date < prev.date) ctx.addIssue({ code: "custom", path: ["slices", i, "date"], message: "As datas dos trechos devem estar em ordem" });
    });
    if (v.tripType === "roundtrip" && v.slices.length !== 2) ctx.addIssue({ code: "custom", path: ["slices"], message: "Informe a data de volta" });
    if (v.tripType === "oneway" && v.slices.length !== 1) ctx.addIssue({ code: "custom", path: ["slices"], message: "Somente ida aceita um trecho" });
  });
export type FlightSearchParams = z.infer<typeof flightSearchSchema>;

export function flightParamsFromUrl(sp: RawParams) {
  const tipo = one(sp, "tipo") ?? "ida-volta";
  const tripType = tipo === "ida" ? "oneway" : tipo === "multi" ? "multi" : "roundtrip";
  let slices: { origin: string; destination: string; date: string }[] = [];
  if (tripType === "multi") {
    slices = (one(sp, "trechos") ?? "")
      .split(",")
      .filter(Boolean)
      .map((t) => {
        const [origin = "", destination = "", ...date] = t.split("-");
        return { origin, destination, date: date.join("-") };
      });
  } else {
    const origin = one(sp, "origem") ?? "";
    const destination = one(sp, "destino") ?? "";
    slices = [{ origin, destination, date: one(sp, "ida") ?? "" }];
    if (tripType === "roundtrip") slices.push({ origin: destination, destination: origin, date: one(sp, "volta") ?? "" });
  }
  return flightSearchSchema.safeParse({
    tripType,
    slices,
    adults: one(sp, "adultos") ?? 1,
    children: one(sp, "criancas") ?? 0,
    infants: one(sp, "bebes") ?? 0,
    cabin: URL_CABIN[one(sp, "classe") ?? "economica"] ?? "economy",
    flexible: one(sp, "flex") === "1",
  });
}

export function flightParamsToQuery(p: FlightSearchParams): string {
  const q = new URLSearchParams();
  q.set("tipo", p.tripType === "oneway" ? "ida" : p.tripType === "multi" ? "multi" : "ida-volta");
  if (p.tripType === "multi") {
    q.set("trechos", p.slices.map((s) => `${s.origin}-${s.destination}-${s.date}`).join(","));
  } else {
    const [first, back] = p.slices;
    q.set("origem", first!.origin);
    q.set("destino", first!.destination);
    q.set("ida", first!.date);
    if (back) q.set("volta", back.date);
  }
  q.set("adultos", String(p.adults));
  if (p.children) q.set("criancas", String(p.children));
  if (p.infants) q.set("bebes", String(p.infants));
  q.set("classe", CABIN_URL[p.cabin]);
  if (p.flexible) q.set("flex", "1");
  return q.toString();
}

// ---------------------------------------------------------------------------
// Hospedagens
// ---------------------------------------------------------------------------
export const hotelSearchSchema = z
  .object({
    destination: z.string().trim().min(2, "Informe o destino").max(80),
    checkIn: futureDate,
    checkOut: isoDate,
    rooms: count(1, 5),
    adults: count(1, 16),
    childAges: z.array(count(0, 17)).max(8),
    hotelSlug: z.string().max(120).optional(),
  })
  .superRefine((v, ctx) => {
    const nights = diffDays(v.checkIn, v.checkOut);
    if (nights < 1) ctx.addIssue({ code: "custom", path: ["checkOut"], message: "O check-out deve ser depois do check-in" });
    if (nights > 30) ctx.addIssue({ code: "custom", path: ["checkOut"], message: "Máximo de 30 noites por reserva" });
    if (v.adults < v.rooms) ctx.addIssue({ code: "custom", path: ["adults"], message: "Cada quarto precisa de pelo menos um adulto" });
  });
export type HotelSearchParams = z.infer<typeof hotelSearchSchema>;

const ages = (s?: string) => (s ? s.split(",").filter((x) => x !== "").map(Number) : []);

export function hotelParamsFromUrl(sp: RawParams) {
  return hotelSearchSchema.safeParse({
    destination: one(sp, "destino") ?? "",
    checkIn: one(sp, "entrada") ?? "",
    checkOut: one(sp, "saida") ?? "",
    rooms: one(sp, "quartos") ?? 1,
    adults: one(sp, "adultos") ?? 2,
    childAges: ages(one(sp, "idades")),
    hotelSlug: one(sp, "hotel"),
  });
}

export function hotelParamsToQuery(p: HotelSearchParams): string {
  const q = new URLSearchParams({ destino: p.destination, entrada: p.checkIn, saida: p.checkOut, quartos: String(p.rooms), adultos: String(p.adults) });
  if (p.childAges.length) q.set("idades", p.childAges.join(","));
  if (p.hotelSlug) q.set("hotel", p.hotelSlug);
  return q.toString();
}

// ---------------------------------------------------------------------------
// Carros
// ---------------------------------------------------------------------------
const dateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Data e hora inválidas");
export const carSearchSchema = z
  .object({
    pickupLocation: z.string().trim().min(2, "Informe o local de retirada").max(80),
    dropoffLocation: z.string().trim().max(80).optional(),
    pickupAt: dateTime,
    dropoffAt: dateTime,
    driverAge: count(18, 99),
  })
  .superRefine((v, ctx) => {
    if (v.pickupAt.slice(0, 10) < todayISO()) ctx.addIssue({ code: "custom", path: ["pickupAt"], message: "A retirada não pode estar no passado" });
    const hours = (Date.parse(`${v.dropoffAt}:00Z`) - Date.parse(`${v.pickupAt}:00Z`)) / 3600000;
    if (hours < 24) ctx.addIssue({ code: "custom", path: ["dropoffAt"], message: "Locação mínima de 24 horas" });
    if (hours > 24 * 60) ctx.addIssue({ code: "custom", path: ["dropoffAt"], message: "Máximo de 60 dias de locação" });
  });
export type CarSearchParams = z.infer<typeof carSearchSchema>;

export function carParamsFromUrl(sp: RawParams) {
  return carSearchSchema.safeParse({
    pickupLocation: one(sp, "retirada") ?? "",
    dropoffLocation: one(sp, "devolucao"),
    pickupAt: one(sp, "inicio") ?? "",
    dropoffAt: one(sp, "fim") ?? "",
    driverAge: one(sp, "idade") ?? 30,
  });
}

export function carParamsToQuery(p: CarSearchParams): string {
  const q = new URLSearchParams({ retirada: p.pickupLocation, inicio: p.pickupAt, fim: p.dropoffAt, idade: String(p.driverAge) });
  if (p.dropoffLocation) q.set("devolucao", p.dropoffLocation);
  return q.toString();
}

// ---------------------------------------------------------------------------
// Passeios e ingressos
// ---------------------------------------------------------------------------
export const ACTIVITY_CATEGORIES = ["TOUR", "CITY_TOUR", "PARK", "MUSEUM", "EVENT", "SHOW", "ATTRACTION", "GASTRONOMY", "EXCURSION", "ADVENTURE"] as const;
export const activitySearchSchema = z.object({
  destination: z.string().trim().min(2, "Informe o destino").max(80),
  date: futureDate.optional(),
  adults: count(1, 20),
  children: count(0, 10),
  category: z.enum(ACTIVITY_CATEGORIES).optional(),
  tickets: z.boolean().default(false),
  activitySlug: z.string().max(120).optional(),
});
export type ActivitySearchParams = z.infer<typeof activitySearchSchema>;

export function activityParamsFromUrl(sp: RawParams, tickets = false) {
  return activitySearchSchema.safeParse({
    destination: one(sp, "destino") ?? "",
    date: one(sp, "data"),
    adults: one(sp, "adultos") ?? 2,
    children: one(sp, "criancas") ?? 0,
    category: one(sp, "categoria"),
    tickets,
    activitySlug: one(sp, "passeio"),
  });
}

export function activityParamsToQuery(p: ActivitySearchParams): string {
  const q = new URLSearchParams({ destino: p.destination, adultos: String(p.adults) });
  if (p.date) q.set("data", p.date);
  if (p.children) q.set("criancas", String(p.children));
  if (p.category) q.set("categoria", p.category);
  if (p.activitySlug) q.set("passeio", p.activitySlug);
  return q.toString();
}

// ---------------------------------------------------------------------------
// Seguro viagem
// ---------------------------------------------------------------------------
export const INSURANCE_REGIONS = ["BRASIL", "AMERICA_DO_SUL", "AMERICA_DO_NORTE", "EUROPA", "ASIA", "AFRICA", "OCEANIA", "MUNDO"] as const;
export const INSURANCE_REGION_LABELS: Record<(typeof INSURANCE_REGIONS)[number], string> = {
  BRASIL: "Brasil",
  AMERICA_DO_SUL: "América do Sul",
  AMERICA_DO_NORTE: "América do Norte e Caribe",
  EUROPA: "Europa",
  ASIA: "Ásia",
  AFRICA: "África",
  OCEANIA: "Oceania",
  MUNDO: "Mundo todo",
};
export const insuranceSearchSchema = z
  .object({
    region: z.enum(INSURANCE_REGIONS),
    start: futureDate,
    end: isoDate,
    travelers: count(1, 9),
    seniors: count(0, 9),
  })
  .superRefine((v, ctx) => {
    const days = diffDays(v.start, v.end);
    if (days < 0) ctx.addIssue({ code: "custom", path: ["end"], message: "A volta deve ser depois da ida" });
    if (days > 180) ctx.addIssue({ code: "custom", path: ["end"], message: "Máximo de 180 dias de cobertura" });
    if (v.seniors > v.travelers) ctx.addIssue({ code: "custom", path: ["seniors"], message: "Quantidade inválida" });
  });
export type InsuranceSearchParams = z.infer<typeof insuranceSearchSchema>;

export function insuranceParamsFromUrl(sp: RawParams) {
  return insuranceSearchSchema.safeParse({
    region: one(sp, "regiao") ?? "",
    start: one(sp, "inicio") ?? "",
    end: one(sp, "fim") ?? "",
    travelers: one(sp, "viajantes") ?? 1,
    seniors: one(sp, "idosos") ?? 0,
  });
}

export function insuranceParamsToQuery(p: InsuranceSearchParams): string {
  const q = new URLSearchParams({ regiao: p.region, inicio: p.start, fim: p.end, viajantes: String(p.travelers) });
  if (p.seniors) q.set("idosos", String(p.seniors));
  return q.toString();
}

// ---------------------------------------------------------------------------
// Transfers
// ---------------------------------------------------------------------------
export const transferSearchSchema = z.object({
  from: z.string().trim().min(2, "Informe a origem").max(120),
  to: z.string().trim().min(2, "Informe o destino").max(120),
  date: futureDate,
  time: z.string().regex(/^\d{2}:\d{2}$/, "Horário inválido"),
  passengers: count(1, 16),
});
export type TransferSearchParams = z.infer<typeof transferSearchSchema>;

export function transferParamsFromUrl(sp: RawParams) {
  return transferSearchSchema.safeParse({
    from: one(sp, "de") ?? "",
    to: one(sp, "para") ?? "",
    date: one(sp, "data") ?? "",
    time: one(sp, "hora") ?? "",
    passengers: one(sp, "passageiros") ?? 2,
  });
}

export function transferParamsToQuery(p: TransferSearchParams): string {
  return new URLSearchParams({ de: p.from, para: p.to, data: p.date, hora: p.time, passageiros: String(p.passengers) }).toString();
}

// ---------------------------------------------------------------------------
// Ônibus
// ---------------------------------------------------------------------------
export const busSearchSchema = z
  .object({
    origin: z.string().trim().min(2, "Informe a cidade de origem").max(80),
    destination: z.string().trim().min(2, "Informe a cidade de destino").max(80),
    date: futureDate,
    passengers: count(1, 6),
  })
  .refine((v) => v.origin.toLowerCase() !== v.destination.toLowerCase(), { path: ["destination"], message: "Origem e destino devem ser diferentes" });
export type BusSearchParams = z.infer<typeof busSearchSchema>;

export function busParamsFromUrl(sp: RawParams) {
  return busSearchSchema.safeParse({ origin: one(sp, "origem") ?? "", destination: one(sp, "destino") ?? "", date: one(sp, "data") ?? "", passengers: one(sp, "passageiros") ?? 1 });
}

export function busParamsToQuery(p: BusSearchParams): string {
  return new URLSearchParams({ origem: p.origin, destino: p.destination, data: p.date, passageiros: String(p.passengers) }).toString();
}

// ---------------------------------------------------------------------------
// Cruzeiros
// ---------------------------------------------------------------------------
export const CRUISE_REGIONS = ["LITORAL_BRASILEIRO", "AMERICA_DO_SUL", "CARIBE", "MEDITERRANEO", "NORTE_EUROPA"] as const;
export const CRUISE_REGION_LABELS: Record<(typeof CRUISE_REGIONS)[number], string> = {
  LITORAL_BRASILEIRO: "Litoral brasileiro",
  AMERICA_DO_SUL: "América do Sul",
  CARIBE: "Caribe",
  MEDITERRANEO: "Mediterrâneo",
  NORTE_EUROPA: "Norte da Europa",
};
export const cruiseSearchSchema = z.object({
  region: z.enum(CRUISE_REGIONS),
  month: z.string().regex(/^\d{4}-\d{2}$/, "Mês inválido").refine((m) => m >= todayISO().slice(0, 7), "Escolha um mês futuro"),
  guests: count(1, 6),
  nights: z.enum(["curto", "medio", "longo"]).optional(),
});
export type CruiseSearchParams = z.infer<typeof cruiseSearchSchema>;

export function cruiseParamsFromUrl(sp: RawParams) {
  return cruiseSearchSchema.safeParse({ region: one(sp, "regiao") ?? "", month: one(sp, "mes") ?? "", guests: one(sp, "hospedes") ?? 2, nights: one(sp, "noites") });
}

export function cruiseParamsToQuery(p: CruiseSearchParams): string {
  const q = new URLSearchParams({ regiao: p.region, mes: p.month, hospedes: String(p.guests) });
  if (p.nights) q.set("noites", p.nights);
  return q.toString();
}

export type SearchParamsByVertical = {
  FLIGHT: FlightSearchParams;
  HOTEL: HotelSearchParams;
  CAR: CarSearchParams;
  ACTIVITY: ActivitySearchParams;
  INSURANCE: InsuranceSearchParams;
  TRANSFER: TransferSearchParams;
  BUS: BusSearchParams;
  CRUISE: CruiseSearchParams;
};

/** Mensagens de erro por campo (primeira de cada caminho). */
export function issuesToMessages(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    out[key] ??= issue.message;
  }
  return out;
}
