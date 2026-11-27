/**
 * Modelo normalizado de ofertas (isomórfico). Todo fornecedor converte sua
 * resposta para estes tipos; a interface nunca depende do formato de um fornecedor.
 * Preços em centavos de BRL já com markup; valores originais preservados.
 */
import type { Vertical } from "@/generated/prisma/enums";

export type { Vertical };

export type OfferPrice = {
  /** Total a pagar (todos os viajantes), BRL centavos. */
  totalCents: number;
  /** Parte do total referente a taxas/impostos (quando informado). */
  taxesCents?: number;
  perTravelerCents?: number;
  /** Valor e moeda originais do fornecedor (custo), para conciliação. */
  originalAmount: string;
  originalCurrency: string;
};

type Base = {
  id: string;
  provider: string;
  providerName: string;
  providerRef: string;
  title: string;
  subtitle?: string;
  price: OfferPrice;
  paymentModel: "PREPAID" | "PAY_AT_DESTINATION";
  refundable: boolean;
  cancellationPolicy: string;
  changePolicy?: string;
  startDate: string;
  endDate?: string;
  travelers: number;
  /** Validade da cotação (ISO). Depois disso a oferta precisa ser revalidada. */
  expiresAt: string;
  isDemo: boolean;
  image?: string | null;
};

export type FlightSegment = {
  carrierCode: string;
  carrierName: string;
  flightNumber: string;
  operatingCarrierName?: string;
  origin: string;
  destination: string;
  departAt: string;
  arriveAt: string;
  durationMinutes: number;
  aircraft?: string;
};

export type FlightSlice = {
  origin: string;
  destination: string;
  departAt: string;
  arriveAt: string;
  durationMinutes: number;
  stops: number;
  segments: FlightSegment[];
};

export type FlightOffer = Base & {
  vertical: "FLIGHT";
  details: {
    slices: FlightSlice[];
    carriers: { code: string; name: string; logoUrl?: string | null }[];
    cabin: CabinClass;
    fareBrand?: string;
    baggage: { carryOn: number; checked: number };
    passengers: { adults: number; children: number; infants: number };
    seatSelection: boolean;
    /** Ids dos passageiros na oferta do fornecedor (necessários para emitir). */
    providerPassengerIds?: string[];
  };
};

export type HotelOffer = Base & {
  vertical: "HOTEL";
  details: {
    hotelSlug?: string;
    name: string;
    propertyType: string;
    stars: number;
    address: string;
    lat?: number | null;
    lng?: number | null;
    distanceCenterKm?: number | null;
    rating?: number | null;
    ratingCount?: number;
    amenities: string[];
    room: { id?: string; name: string; beds: string; maxAdults: number; breakfast: boolean };
    board: string;
    nights: number;
    rooms: number;
    adults: number;
    children: number;
    checkIn: string;
    checkOut: string;
    checkInTime?: string;
    checkOutTime?: string;
    freeCancellationUntil?: string | null;
    images: string[];
  };
};

export type CarOffer = Base & {
  vertical: "CAR";
  details: {
    company: string;
    vehicle: string;
    category: CarCategory;
    transmission: "AUTOMATIC" | "MANUAL";
    airConditioning: boolean;
    seats: number;
    doors: number;
    bags: number;
    mileage: "UNLIMITED" | "LIMITED";
    mileageLimitKm?: number;
    fuelPolicy: string;
    insurance: string;
    deductibleCents: number;
    pickup: { location: string; at: string };
    dropoff: { location: string; at: string };
    days: number;
    driverMinAge: number;
  };
};

export type ActivityOffer = Base & {
  vertical: "ACTIVITY";
  details: {
    activitySlug?: string;
    sessionId?: string;
    category: string;
    durationMinutes: number;
    location: string;
    startsAt: string;
    adults: number;
    children: number;
    languages: string[];
    included: string[];
    rules: string;
    instantConfirmation: boolean;
    rating?: number | null;
    ratingCount?: number;
    remaining?: number;
  };
};

export type InsuranceOffer = Base & {
  vertical: "INSURANCE";
  details: {
    insurer: string;
    planName: string;
    region: string;
    medicalCoverageCents: number;
    dentalCoverageCents: number;
    baggageCoverageCents: number;
    cancellationCoverageCents: number;
    sportsCoverage: boolean;
    covid: boolean;
    assistance24h: boolean;
    perTravelerCents: number;
    days: number;
    conditions: string;
    regulatorCode?: string;
  };
};

export type TransferOffer = Base & {
  vertical: "TRANSFER";
  details: {
    company: string;
    from: string;
    to: string;
    at: string;
    kind: "SHARED" | "PRIVATE";
    vehicle: string;
    maxPassengers: number;
    bags: number;
    durationMinutes: number;
    passengers: number;
  };
};

export type BusOffer = Base & {
  vertical: "BUS";
  details: {
    company: string;
    origin: string;
    destination: string;
    departAt: string;
    arriveAt: string;
    durationMinutes: number;
    seatClass: "CONVENCIONAL" | "EXECUTIVO" | "SEMILEITO" | "LEITO";
    seatsAvailable: number;
    baggage: string;
    passengers: number;
  };
};

export type CruiseOffer = Base & {
  vertical: "CRUISE";
  details: {
    cruiseLine: string;
    ship: string;
    embarkPort: string;
    region: string;
    departDate: string;
    nights: number;
    itinerary: { day: number; port: string }[];
    cabin: { category: "INTERNA" | "EXTERNA" | "VARANDA" | "SUITE"; occupancy: number };
    meals: string;
    availableCabins: number;
  };
};

export type Offer = FlightOffer | HotelOffer | CarOffer | ActivityOffer | InsuranceOffer | TransferOffer | BusOffer | CruiseOffer;
export type OfferOf<V extends Vertical> = Extract<Offer, { vertical: V }>;

export type CabinClass = "economy" | "premium_economy" | "business" | "first";
export type CarCategory = "ECONOMY" | "COMPACT" | "SEDAN" | "SUV" | "LUXURY" | "VAN";

export type ProviderOutcome = { code: string; name: string; ok: boolean; count: number; error?: string; isDemo: boolean };

export type SearchResult<V extends Vertical = Vertical> = {
  searchId: string;
  vertical: V;
  createdAt: string;
  expiresAt: string;
  offers: OfferOf<V>[];
  providers: ProviderOutcome[];
};

export const VERTICAL_LABELS: Record<Vertical, string> = {
  FLIGHT: "Passagem aérea",
  HOTEL: "Hospedagem",
  CAR: "Aluguel de carro",
  ACTIVITY: "Passeio / ingresso",
  INSURANCE: "Seguro viagem",
  TRANSFER: "Transfer",
  BUS: "Passagem de ônibus",
  CRUISE: "Cruzeiro",
};

export const CABIN_LABELS: Record<CabinClass, string> = {
  economy: "Econômica",
  premium_economy: "Econômica Premium",
  business: "Executiva",
  first: "Primeira classe",
};

export const CAR_CATEGORY_LABELS: Record<CarCategory, string> = {
  ECONOMY: "Econômico",
  COMPACT: "Compacto",
  SEDAN: "Sedan",
  SUV: "SUV",
  LUXURY: "Luxo",
  VAN: "Van / minivan",
};
