import "server-only";
import type { Redis } from "ioredis";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { logger } from "@/server/observability/logger";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Cache compartilhado entre instâncias: Redis (REDIS_URL) quando configurado,
 * senão a tabela CacheEntry do PostgreSQL. Usado para resultados de busca
 * (ofertas precisam ser recuperáveis pelo servidor ao selecionar), câmbio etc.
 */
interface CacheBackend {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

class PostgresCache implements CacheBackend {
  async get<T>(key: string) {
    const row = await db.cacheEntry.findUnique({ where: { key } });
    if (!row || row.expiresAt.getTime() <= Date.now()) return null;
    return row.value as T;
  }
  async set(key: string, value: unknown, ttlSeconds: number) {
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const json = value as Prisma.InputJsonValue;
    await db.cacheEntry.upsert({ where: { key }, create: { key, value: json, expiresAt }, update: { value: json, expiresAt } });
  }
  async del(key: string) {
    await db.cacheEntry.deleteMany({ where: { key } });
  }
}

class RedisCache implements CacheBackend {
  constructor(private readonly client: Redis) {}
  async get<T>(key: string) {
    const raw = await this.client.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  }
  async set(key: string, value: unknown, ttlSeconds: number) {
    await this.client.set(key, JSON.stringify(value), "EX", ttlSeconds);
  }
  async del(key: string) {
    await this.client.del(key);
  }
}

let backend: CacheBackend | null = null;

async function getBackend(): Promise<CacheBackend> {
  if (backend) return backend;
  if (env.REDIS_URL) {
    const { default: IORedis } = await import("ioredis");
    const client = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false, enableOfflineQueue: false });
    client.on("error", (error) => logger.warn("cache.redis_error", { message: error.message }));
    backend = new RedisCache(client);
  } else {
    backend = new PostgresCache();
  }
  return backend;
}

const PREFIX = "als:";

export const cache = {
  async get<T>(key: string): Promise<T | null> {
    try {
      return await (await getBackend()).get<T>(PREFIX + key);
    } catch (error) {
      logger.warn("cache.get_failed", { key, error });
      return null;
    }
  },
  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await (await getBackend()).set(PREFIX + key, value, ttlSeconds);
    } catch (error) {
      logger.warn("cache.set_failed", { key, error });
    }
  },
  async del(key: string): Promise<void> {
    await (await getBackend()).del(PREFIX + key).catch(() => undefined);
  },
  /** Lê do cache ou calcula e armazena. */
  async wrap<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const hit = await this.get<T>(key);
    if (hit !== null) return hit;
    const value = await load();
    await this.set(key, value, ttlSeconds);
    return value;
  },
};

export async function purgeExpiredCache() {
  await db.cacheEntry.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
