import "server-only";
import { z } from "zod";
import { resolveAppUrl } from "@/lib/app-url";

/**
 * Variáveis de ambiente validadas na inicialização. Nunca importar em client.
 * APP_ENV separa os ambientes de negócio: development | staging (homologação) | production.
 */
const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? fallback : /^(true|1|yes|sim)$/i.test(v.trim())));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["development", "staging", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatória"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET deve ter pelo menos 32 caracteres"),
  DATA_ENCRYPTION_KEY: z.string().min(32, "DATA_ENCRYPTION_KEY (base64 de 32 bytes) é obrigatória"),
  REDIS_URL: z.string().optional(),

  PAYMENT_PROVIDER: z.enum(["dev", "mercadopago", "stripe"]).default("dev"),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16).optional(),
  MERCADOPAGO_ACCESS_TOKEN: z.string().optional(),
  MERCADOPAGO_PUBLIC_KEY: z.string().optional(),
  MERCADOPAGO_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_PUBLISHABLE_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PIX_ENABLED: z
    .string()
    .optional()
    .transform((v) => !/^(false|0|no|nao|não)$/i.test((v ?? "").trim())),

  /** Fornecedores de demonstração (inventário simulado). Proibido em produção. */
  DEMO_SUPPLIERS_ENABLED: bool(false),
  DUFFEL_ACCESS_TOKEN: z.string().optional(),
  DUFFEL_WEBHOOK_SECRET: z.string().optional(),
  HOTELBEDS_API_KEY: z.string().optional(),
  HOTELBEDS_SECRET: z.string().optional(),
  HOTELBEDS_ENV: z.enum(["test", "live"]).default("test"),
  EXPEDIA_RAPID_API_KEY: z.string().optional(),
  EXPEDIA_RAPID_SECRET: z.string().optional(),
  EXPEDIA_RAPID_ENV: z.enum(["test", "live"]).default("test"),
  SUPPLIER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(12000),

  FX_PROVIDER: z.enum(["bcb", "static"]).default("bcb"),
  /** JSON {"USD":5.4,"EUR":5.9} — usado por FX_PROVIDER=static e como contingência. */
  FX_STATIC_RATES: z.string().optional(),

  GOOGLE_MAPS_API_KEY: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  EMAIL_PROVIDER: z.enum(["console", "resend", "smtp"]).default("console"),
  RESEND_API_KEY: z.string().optional(),
  SMTP_URL: z.string().optional(),
  EMAIL_FROM: z.string().default("Alísio Viagens <nao-responda@alisio.local>"),

  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_API_VERSION: z.string().default("v23.0"),

  STORAGE_PROVIDER: z.enum(["local", "vercel-blob"]).default("local"),
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  BLOB_STORE_ID: z.string().optional(),

  CRON_SECRET: z.string().min(16).optional(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Env = z.infer<typeof schema>;

function resolveStorageProvider(): string | undefined {
  const explicit = process.env.STORAGE_PROVIDER?.trim().toLowerCase();
  if (explicit) return explicit;
  return process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim() ? "vercel-blob" : undefined;
}

function load(): Env {
  const parsed = schema.safeParse({ ...process.env, APP_URL: resolveAppUrl(), STORAGE_PROVIDER: resolveStorageProvider() });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Variáveis de ambiente inválidas:\n${issues}`);
  }
  const env = parsed.data;
  if (env.APP_ENV === "production") {
    if (env.AUTH_SECRET.startsWith("dev-only")) throw new Error("AUTH_SECRET de desenvolvimento não pode ser usado em produção.");
    if (env.DEMO_SUPPLIERS_ENABLED) throw new Error("DEMO_SUPPLIERS_ENABLED não é permitido em APP_ENV=production.");
    if (env.PAYMENT_PROVIDER === "dev") throw new Error("PAYMENT_PROVIDER=dev não é permitido em APP_ENV=production.");
  }
  return env;
}

export const env = load();

export const isProduction = env.NODE_ENV === "production";
export const isDevelopment = env.NODE_ENV === "development";
/** Ambiente comercial real (sem dados/fornecedores de demonstração). */
export const isLiveEnvironment = env.APP_ENV === "production";
