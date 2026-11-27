import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSession } from "@/server/auth/session";
import { logger } from "@/server/observability/logger";
import { getClientIp, getUserAgent } from "@/server/security/request";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { completeGoogleLogin } from "@/features/auth/google.server";
import { onUserSignedIn } from "@/features/auth/hooks.server";
import { safeRedirectPath } from "@/features/auth/schemas";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const store = await cookies();
  const raw = store.get("als_oauth")?.value;
  store.delete("als_oauth");
  const fail = (reason: string) => NextResponse.redirect(new URL(`/entrar?erro=${reason}`, request.url));
  if (!raw) return fail("google");
  let saved: { state: string; verifier: string; redirectTo: string };
  try {
    saved = JSON.parse(raw) as typeof saved;
  } catch {
    return fail("google");
  }
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("state") !== saved.state) return fail("google");
  try {
    const ip = await getClientIp();
    await enforceRateLimit(`oauth:${ip}`, 20, 600);
    const { userId } = await completeGoogleLogin(code, saved.verifier);
    await createSession(userId, { ipAddress: ip, userAgent: await getUserAgent() });
    await onUserSignedIn(userId);
    return NextResponse.redirect(new URL(safeRedirectPath(saved.redirectTo, "/minha-conta"), request.url));
  } catch (error) {
    logger.warn("auth.google_failed", { error });
    return fail("google");
  }
}
