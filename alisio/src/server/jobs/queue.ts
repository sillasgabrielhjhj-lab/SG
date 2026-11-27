import "server-only";
import { db, type Tx } from "@/server/db";
import { logger } from "@/server/observability/logger";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Fila de tarefas assíncronas persistida no PostgreSQL.
 * - enqueue() dentro da mesma transação do evento (outbox): nada se perde.
 * - claim com FOR UPDATE SKIP LOCKED: vários workers/crons sem duplicidade.
 * - retry com backoff exponencial; após maxAttempts => FAILED (visível no admin).
 */
export type JobType =
  | "booking.fulfill"
  | "booking.cancel_item"
  | "notification.send"
  | "price_alert.check"
  | "campaign.send"
  | "order.expire";

export type JobHandler = (payload: Record<string, unknown>) => Promise<void>;

export async function enqueue(
  type: JobType,
  payload: Record<string, unknown>,
  opts: { runAt?: Date; dedupeKey?: string; maxAttempts?: number } = {},
  tx?: Tx,
) {
  const client = tx ?? db;
  const data = { type, payload: payload as Prisma.InputJsonValue, runAt: opts.runAt ?? new Date(), maxAttempts: opts.maxAttempts ?? 5 };
  if (opts.dedupeKey) {
    return client.job.upsert({ where: { dedupeKey: opts.dedupeKey }, create: { ...data, dedupeKey: opts.dedupeKey }, update: {} });
  }
  return client.job.create({ data });
}

type ClaimedJob = { id: string; type: string; payload: Record<string, unknown>; attempts: number; maxAttempts: number };

async function claim(limit: number, types?: string[]): Promise<ClaimedJob[]> {
  const staleLock = new Date(Date.now() - 10 * 60 * 1000);
  return db.$queryRaw<ClaimedJob[]>`
    UPDATE "Job" SET "status" = 'RUNNING', "lockedAt" = now(), "attempts" = "attempts" + 1, "updatedAt" = now()
    WHERE "id" IN (
      SELECT "id" FROM "Job"
      WHERE (("status" = 'PENDING' AND "runAt" <= now()) OR ("status" = 'RUNNING' AND "lockedAt" < ${staleLock}))
        AND (${types ?? null}::text[] IS NULL OR "type" = ANY(${types ?? null}::text[]))
      ORDER BY "runAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "type", "payload", "attempts", "maxAttempts"
  `;
}

export async function processJobs(handlers: Partial<Record<JobType, JobHandler>>, opts: { limit?: number; types?: JobType[] } = {}) {
  const jobs = await claim(opts.limit ?? 20, opts.types);
  let done = 0;
  let failed = 0;
  for (const job of jobs) {
    const handler = handlers[job.type as JobType];
    try {
      if (!handler) throw new Error(`Sem handler para ${job.type}`);
      await handler(job.payload);
      await db.job.update({ where: { id: job.id }, data: { status: "DONE", lockedAt: null, lastError: null } });
      done++;
    } catch (error) {
      failed++;
      const message = error instanceof Error ? error.message.slice(0, 500) : "erro";
      const final = job.attempts >= job.maxAttempts;
      const delayMs = Math.min(60 * 60 * 1000, 30_000 * 2 ** (job.attempts - 1));
      logger.error("jobs.failed", { jobId: job.id, type: job.type, attempts: job.attempts, final, message });
      await db.job.update({
        where: { id: job.id },
        data: { status: final ? "FAILED" : "PENDING", lockedAt: null, lastError: message, runAt: new Date(Date.now() + delayMs) },
      });
    }
  }
  return { claimed: jobs.length, done, failed };
}
