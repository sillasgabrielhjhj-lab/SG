import "server-only";
import { createHash } from "node:crypto";
import { cache } from "@/server/cache";
import { db } from "@/server/db";
import { toBRLCents } from "@/server/fx";
import { logger } from "@/server/observability/logger";
import { withRetry } from "@/server/retry";
import { getActiveProviders, tracked, type ActiveProvider } from "@/server/suppliers/registry";
import type { ProviderOffer, RawPrice } from "@/server/suppliers/types";
import type { SearchParamsByVertical } from "@/features/travel/search-params";
import type { Offer, OfferOf, OfferPrice, ProviderOutcome, SearchResult, Vertical } from "@/features/travel/types";
import { isProviderError } from "@/server/providers/errors";

const SEARCH_TTL_SECONDS = 20 * 60;

const hash = (value: string, len = 24) => createHash("sha256").update(value).digest("hex").slice(0, len);

/** Converte custo do fornecedor em preço de venda (BRL + markup), arredondando para cima. */
export async function priceFromCost(cost: RawPrice, markupBps: number, travelers: number): Promise<OfferPrice> {
  const base = await toBRLCents(cost.amount, cost.currency);
  const totalCents = Math.ceil((base * (10000 + markupBps)) / 10000);
  const taxesCents = cost.taxes ? await toBRLCents(cost.taxes, cost.currency) : undefined;
  return {
    totalCents,
    taxesCents,
    perTravelerCents: travelers > 0 ? Math.ceil(totalCents / travelers) : undefined,
    originalAmount: cost.amount,
    originalCurrency: cost.currency.toUpperCase(),
  };
}

async function finalize<V extends Vertical>(raw: ProviderOffer<V>, p: ActiveProvider): Promise<OfferOf<V>> {
  const { cost, ...rest } = raw;
  return {
    ...rest,
    id: `${p.provider.code}.${hash(raw.providerRef, 16)}`,
    provider: p.provider.code,
    providerName: p.provider.isDemo ? "Demonstração" : p.supplierName,
    isDemo: p.provider.isDemo,
    price: await priceFromCost(cost, p.markupBps, raw.travelers),
  } as unknown as OfferOf<V>;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms))]);
}

function destinationLabel<V extends Vertical>(vertical: V, params: SearchParamsByVertical[V]): { origin?: string; destination: string } {
  const p = params as Record<string, unknown>;
  switch (vertical) {
    case "FLIGHT": {
      const f = params as SearchParamsByVertical["FLIGHT"];
      return { origin: f.slices[0]!.origin, destination: f.slices[0]!.destination };
    }
    case "CAR":
      return { destination: String(p.pickupLocation) };
    case "INSURANCE":
    case "CRUISE":
      return { destination: String(p.region) };
    case "TRANSFER":
      return { origin: String(p.from), destination: String(p.to) };
    case "BUS":
      return { origin: String(p.origin), destination: String(p.destination) };
    default:
      return { destination: String(p.destination) };
  }
}

/**
 * Busca agregada: consulta todos os fornecedores ativos da vertical em paralelo
 * (timeout + retry controlado por fornecedor), normaliza, converte para BRL,
 * aplica markup e guarda o resultado em cache — ofertas são recuperadas pelo
 * servidor ao adicionar ao carrinho (o cliente nunca informa preço).
 */
export async function runSearch<V extends Vertical>(vertical: V, params: SearchParamsByVertical[V], opts: { userId?: string | null } = {}): Promise<SearchResult<V>> {
  const searchId = hash(JSON.stringify({ vertical, params }));
  const cached = await cache.get<SearchResult<V>>(`search:${searchId}`);
  if (cached && Date.parse(cached.expiresAt) > Date.now()) return cached;

  const providers = await getActiveProviders(vertical);
  const outcomes: ProviderOutcome[] = [];
  const offers: OfferOf<V>[] = [];

  await Promise.all(
    providers.map(async (p) => {
      try {
        const raw = await tracked(p.ctx, `search.${vertical.toLowerCase()}`, () =>
          withTimeout(withRetry(() => p.provider.search(vertical, params, p.ctx), { attempts: 2 }), p.ctx.timeoutMs + 3000),
        );
        const normalized = await Promise.all(raw.map((r) => finalize(r, p)));
        offers.push(...normalized);
        outcomes.push({ code: p.provider.code, name: p.supplierName, ok: true, count: normalized.length, isDemo: p.provider.isDemo });
      } catch (error) {
        logger.warn("search.provider_failed", { provider: p.provider.code, vertical, error });
        outcomes.push({
          code: p.provider.code,
          name: p.supplierName,
          ok: false,
          count: 0,
          isDemo: p.provider.isDemo,
          error: isProviderError(error) ? error.message : "Fornecedor indisponível no momento.",
        });
      }
    }),
  );

  offers.sort((a, b) => a.price.totalCents - b.price.totalCents);
  const now = Date.now();
  const earliestExpiry = offers.reduce((min, o) => Math.min(min, Date.parse(o.expiresAt) || Infinity), now + SEARCH_TTL_SECONDS * 1000);
  const result: SearchResult<V> = {
    searchId,
    vertical,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(Math.max(now + 60_000, Math.min(earliestExpiry, now + SEARCH_TTL_SECONDS * 1000))).toISOString(),
    offers,
    providers: outcomes,
  };
  const ttl = Math.max(60, Math.floor((Date.parse(result.expiresAt) - now) / 1000));
  if (outcomes.some((o) => o.ok)) await cache.set(`search:${searchId}`, result, ttl);

  const label = destinationLabel(vertical, params);
  void db.searchLog
    .create({ data: { vertical, origin: label.origin?.slice(0, 80), destination: label.destination.slice(0, 80), resultsCount: offers.length, userId: opts.userId ?? null } })
    .catch(() => undefined);
  return result;
}

/** Recupera uma oferta de uma busca em cache (fonte da verdade do preço cotado). */
export async function getOfferFromSearch(searchId: string, offerId: string): Promise<Offer | null> {
  if (!/^[a-f0-9]{24}$/.test(searchId)) return null;
  const result = await cache.get<SearchResult>(`search:${searchId}`);
  if (!result) return null;
  return (result.offers as Offer[]).find((o) => o.id === offerId) ?? null;
}

export async function getSearch(searchId: string): Promise<SearchResult | null> {
  if (!/^[a-f0-9]{24}$/.test(searchId)) return null;
  return cache.get<SearchResult>(`search:${searchId}`);
}
