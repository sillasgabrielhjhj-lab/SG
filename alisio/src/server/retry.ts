import "server-only";
import { isProviderError } from "@/server/providers/errors";

/** Retry controlado com backoff exponencial — somente para erros transitórios (timeout/rede/5xx). */
export async function withRetry<T>(fn: () => Promise<T>, opts: { attempts?: number; baseDelayMs?: number } = {}): Promise<T> {
  const attempts = opts.attempts ?? 2;
  const base = opts.baseDelayMs ?? 300;
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const retryable = isProviderError(error) && error.retryable;
      if (!retryable || i === attempts - 1) throw error;
      await new Promise((r) => setTimeout(r, base * 2 ** i + Math.floor(Math.random() * 100)));
    }
  }
  throw lastError;
}
