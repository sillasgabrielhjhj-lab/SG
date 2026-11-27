import "server-only";
import { db } from "@/server/db";
import { decryptJson } from "@/server/crypto";
import { env, isLiveEnvironment } from "@/server/env";
import { memoize } from "@/server/memo";
import { logger } from "@/server/observability/logger";
import { SUPPLIER_CATALOG } from "@/server/suppliers/catalog";
import { DirectInventoryProvider } from "@/server/suppliers/connectors/direct";
import { DuffelProvider } from "@/server/suppliers/connectors/duffel";
import { HotelbedsProvider } from "@/server/suppliers/connectors/hotelbeds";
import { SandboxProvider } from "@/server/suppliers/connectors/sandbox";
import type { ProviderContext, TravelProvider } from "@/server/suppliers/types";
import type { Vertical } from "@/generated/prisma/enums";

const CONNECTORS: Record<string, TravelProvider> = {
  demo: new SandboxProvider(),
  direct: new DirectInventoryProvider(),
  duffel: new DuffelProvider(),
  hotelbeds: new HotelbedsProvider(),
};

export type ActiveProvider = { provider: TravelProvider; ctx: ProviderContext; markupBps: number; supplierName: string };

const suppliers = memoize(30_000, () => db.supplier.findMany());

export function clearSupplierCache() {
  suppliers.clear();
}

function credentialsFor(code: string, credentialsEnc: string | null): Record<string, string> {
  const fromVault = credentialsEnc ? decryptJson<Record<string, string>>(credentialsEnc) : {};
  const def = SUPPLIER_CATALOG.find((d) => d.code === code);
  const fromEnv: Record<string, string> = {};
  for (const [key, envName] of Object.entries(def?.envCredentials ?? {})) {
    const value = process.env[envName]?.trim();
    if (value) fromEnv[key] = value;
  }
  return { ...fromEnv, ...Object.fromEntries(Object.entries(fromVault).filter(([, v]) => v)) };
}

type SupplierRow = Awaited<ReturnType<typeof suppliers.get>>[number];

function resolve(row: SupplierRow): ActiveProvider | null {
  const provider = CONNECTORS[row.code];
  if (!provider || row.status !== "ACTIVE") return null;
  if (provider.isDemo && (isLiveEnvironment || !env.DEMO_SUPPLIERS_ENABLED)) return null;
  if (isLiveEnvironment && row.environment !== "PRODUCTION" && !provider.isDemo && provider.code !== "direct") return null;
  let credentials: Record<string, string>;
  try {
    credentials = credentialsFor(row.code, row.credentialsEnc);
  } catch (error) {
    logger.error("suppliers.credentials_decrypt_failed", { code: row.code, error });
    return null;
  }
  if (provider.credentialKeys.some((k) => !credentials[k])) return null;
  return {
    provider,
    markupBps: row.markupBps,
    supplierName: row.name,
    ctx: { supplierId: row.id, credentials, environment: row.environment, settings: (row.settings as Record<string, unknown>) ?? {}, timeoutMs: env.SUPPLIER_TIMEOUT_MS },
  };
}

/** Fornecedores habilitados e configurados para uma vertical. */
export async function getActiveProviders(vertical: Vertical): Promise<ActiveProvider[]> {
  const rows = await suppliers.get();
  return rows
    .filter((r) => r.verticals.includes(vertical))
    .map(resolve)
    .filter((p): p is ActiveProvider => p !== null && p.provider.verticals.includes(vertical));
}

/** Fornecedor específico (revalidação/emissão/cancelamento). null se desabilitado. */
export async function getActiveProvider(code: string): Promise<ActiveProvider | null> {
  const rows = await suppliers.get();
  const row = rows.find((r) => r.code === code);
  return row ? resolve(row) : null;
}

export function hasConnector(code: string) {
  return code in CONNECTORS;
}

export function connectorCredentialKeys(code: string): string[] {
  return CONNECTORS[code]?.credentialKeys ?? [];
}

/** Executa uma operação registrando latência/erro no histórico do fornecedor. */
export async function tracked<T>(ctx: ProviderContext, operation: string, fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const result = await fn();
    void db.supplierLog.create({ data: { supplierId: ctx.supplierId, operation, success: true, durationMs: Date.now() - started } }).catch(() => undefined);
    void db.supplier.update({ where: { id: ctx.supplierId }, data: { lastSyncAt: new Date() } }).catch(() => undefined);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "erro";
    void db.supplierLog.create({ data: { supplierId: ctx.supplierId, operation, success: false, durationMs: Date.now() - started, message } }).catch(() => undefined);
    void db.supplier.update({ where: { id: ctx.supplierId }, data: { lastErrorAt: new Date(), lastError: `${operation}: ${message}` } }).catch(() => undefined);
    throw error;
  }
}
