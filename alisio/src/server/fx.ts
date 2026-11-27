import "server-only";
import { cache } from "@/server/cache";
import { env } from "@/server/env";
import { logger } from "@/server/observability/logger";
import { providerRequest } from "@/server/providers/http";

/**
 * Conversão de moedas para BRL.
 *  - "bcb": cotação PTAX de venda do Banco Central do Brasil (API Olinda, pública).
 *    Procura o último dia útil (até 7 dias para trás) e guarda em cache por 6h.
 *  - "static": taxas de FX_STATIC_RATES (desenvolvimento/contingência).
 * Taxas são arredondadas para cima no centavo (nunca cobrar menos que o custo).
 */
const STATIC_DEFAULTS: Record<string, number> = {};

function staticRates(): Record<string, number> {
  if (!env.FX_STATIC_RATES) return STATIC_DEFAULTS;
  try {
    const parsed = JSON.parse(env.FX_STATIC_RATES) as Record<string, number>;
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "number" && v > 0).map(([k, v]) => [k.toUpperCase(), v]));
  } catch {
    logger.error("fx.invalid_static_rates");
    return STATIC_DEFAULTS;
  }
}

function bcbDate(d: Date) {
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${mm}-${dd}-${d.getUTCFullYear()}`;
}

async function fetchPtax(currency: string): Promise<number | null> {
  for (let back = 0; back < 7; back++) {
    const day = new Date(Date.now() - back * 86400000);
    const url =
      "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaDia(moeda=@moeda,dataCotacao=@dataCotacao)" +
      `?@moeda='${currency}'&@dataCotacao='${bcbDate(day)}'&$format=json&$select=cotacaoVenda,dataHoraCotacao`;
    const res = await providerRequest<{ value?: { cotacaoVenda: number; dataHoraCotacao: string }[] }>({
      provider: "bcb-ptax",
      url,
      timeoutMs: 6000,
      userMessage: "Não foi possível obter a cotação da moeda.",
    });
    const rows = res.data.value ?? [];
    const last = rows[rows.length - 1];
    if (last?.cotacaoVenda) return last.cotacaoVenda;
  }
  return null;
}

/** Quantos BRL vale 1 unidade da moeda. Lança erro se não houver cotação confiável. */
export async function getRateToBRL(currency: string): Promise<number> {
  const code = currency.toUpperCase();
  if (code === "BRL") return 1;
  const fallback = staticRates()[code];
  if (env.FX_PROVIDER === "static") {
    if (!fallback) throw new Error(`Sem taxa de câmbio configurada para ${code} (FX_STATIC_RATES).`);
    return fallback;
  }
  const cached = await cache.get<number>(`fx:${code}`);
  if (cached) return cached;
  try {
    const rate = await fetchPtax(code);
    if (rate) {
      await cache.set(`fx:${code}`, rate, 6 * 3600);
      return rate;
    }
  } catch (error) {
    logger.warn("fx.ptax_failed", { currency: code, error });
  }
  if (fallback) return fallback;
  throw new Error(`Cotação indisponível para ${code}.`);
}

/** Converte um valor decimal (ex.: "123.45" USD) para centavos de BRL, arredondando para cima. */
export async function toBRLCents(amount: number | string, currency: string): Promise<number> {
  const value = typeof amount === "string" ? Number(amount) : amount;
  if (!Number.isFinite(value) || value < 0) throw new Error("Valor monetário inválido do fornecedor.");
  const rate = await getRateToBRL(currency);
  return Math.ceil(Math.round(value * rate * 10000) / 100);
}
