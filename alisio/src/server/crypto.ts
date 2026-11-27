import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "@/server/env";

/**
 * Criptografia simétrica AES-256-GCM para dados sensíveis em repouso
 * (documentos de viajantes, credenciais de fornecedores).
 * Formato: v1.<iv b64url>.<tag b64url>.<ciphertext b64url>
 */
function key(): Buffer {
  const raw = Buffer.from(env.DATA_ENCRYPTION_KEY, "base64");
  if (raw.length !== 32) throw new Error("DATA_ENCRYPTION_KEY deve ser base64 de exatamente 32 bytes (openssl rand -base64 32).");
  return raw;
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decrypt(payload: string): string {
  const [version, iv, tag, data] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Formato de dado criptografado inválido.");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function encryptJson(value: unknown): string {
  return encrypt(JSON.stringify(value));
}

export function decryptJson<T>(payload: string): T {
  return JSON.parse(decrypt(payload)) as T;
}

/** Últimos 4 caracteres alfanuméricos (exibição mascarada de documentos). */
export const last4 = (value: string) => value.replace(/[^0-9a-z]/gi, "").slice(-4).toUpperCase();
