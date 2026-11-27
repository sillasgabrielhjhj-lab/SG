import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "@/server/db";
import { apiRoute, json } from "@/server/http";
import { parseOrThrow } from "@/server/errors";
import { getCurrentUser } from "@/server/auth/guards";
import { getClientIp, getUserAgent } from "@/server/security/request";
import { enforceRateLimit } from "@/server/security/rate-limit";

const schema = z.object({ analytics: z.boolean(), marketing: z.boolean(), v: z.string().max(20) });

/** Registro do consentimento de cookies (prova de consentimento — LGPD art. 8º). */
export const POST = apiRoute(async (request) => {
  const ip = await getClientIp();
  await enforceRateLimit(`consent:${ip}`, 20, 3600);
  const body = parseOrThrow(schema, await request.json().catch(() => ({})));
  const user = await getCurrentUser();
  const anonymousId = createHash("sha256").update(`${ip}|${(await getUserAgent()) ?? ""}`).digest("hex").slice(0, 32);
  await db.consentRecord.create({ data: { userId: user?.id ?? null, anonymousId, analytics: body.analytics, marketing: body.marketing, version: body.v } });
  return json({ ok: true });
});
