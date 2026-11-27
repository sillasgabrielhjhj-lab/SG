import "server-only";
import { timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";

/** Autoriza chamadas de cron (Vercel Cron envia "Authorization: Bearer <CRON_SECRET>"). */
export function isAuthorizedCron(request: Request): boolean {
  if (!env.CRON_SECRET) return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${env.CRON_SECRET}`);
  const got = Buffer.from(header);
  return got.length === expected.length && timingSafeEqual(got, expected);
}
