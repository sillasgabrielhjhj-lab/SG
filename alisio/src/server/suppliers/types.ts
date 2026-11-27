import "server-only";
import type { DocumentType, Gender, PassengerType, SupplierEnvironment, Vertical } from "@/generated/prisma/enums";
import type { SearchParamsByVertical } from "@/features/travel/search-params";
import type { Offer, OfferOf } from "@/features/travel/types";

/**
 * Contrato de fornecedor (conector). Cada integração (Duffel, Hotelbeds,
 * inventário próprio, demonstração...) implementa esta interface e devolve
 * ofertas NORMALIZADAS com preço de CUSTO na moeda original. O agregador
 * converte para BRL, aplica o markup do fornecedor e guarda em cache.
 */
export type RawPrice = { amount: string; currency: string; taxes?: string };

export type ProviderOffer<V extends Vertical = Vertical> = Omit<OfferOf<V>, "id" | "price" | "provider" | "providerName" | "isDemo"> & {
  cost: RawPrice;
};

export type ProviderContext = {
  supplierId: string;
  credentials: Record<string, string>;
  environment: SupplierEnvironment;
  settings: Record<string, unknown>;
  timeoutMs: number;
};

export type BookingTraveler = {
  type: PassengerType;
  firstName: string;
  lastName: string;
  birthDate: string;
  gender: Gender;
  documentType: DocumentType;
  documentNumber: string;
  documentExpiry?: string | null;
  nationality: string;
  email?: string | null;
  phone?: string | null;
};

export type BookingInput = {
  orderNumber: string;
  itemId: string;
  offer: Offer;
  /** Valor de custo aceito na revalidação (não pagar mais que isso ao fornecedor). */
  acceptedCost?: RawPrice;
  travelers: BookingTraveler[];
  contact: { name: string; email: string; phone: string };
};

export type BookingResult = {
  status: "CONFIRMED" | "ON_REQUEST" | "FAILED";
  supplierReference?: string;
  supplierOrderId?: string;
  voucherCode?: string;
  message?: string;
};

export type RevalidationResult = {
  available: boolean;
  cost?: RawPrice;
  expiresAt?: string;
  message?: string;
};

export type CancellationInput = { supplierReference: string | null; supplierOrderId: string | null; offer: Offer; orderNumber: string };

export type CancellationResult = {
  status: "CANCELLED" | "REQUESTED" | "NOT_ALLOWED" | "FAILED";
  /** Valor que o fornecedor devolve (custo), quando informado. */
  refundCost?: RawPrice;
  message: string;
};

export interface TravelProvider {
  readonly code: string;
  readonly name: string;
  readonly verticals: Vertical[];
  readonly isDemo: boolean;
  /** Chaves de credencial exigidas (lidas do cofre do fornecedor ou do ambiente). */
  readonly credentialKeys: string[];
  search<V extends Vertical>(vertical: V, params: SearchParamsByVertical[V], ctx: ProviderContext): Promise<ProviderOffer<V>[]>;
  revalidate(offer: Offer, ctx: ProviderContext): Promise<RevalidationResult>;
  book(input: BookingInput, ctx: ProviderContext): Promise<BookingResult>;
  cancel(input: CancellationInput, ctx: ProviderContext): Promise<CancellationResult>;
}
