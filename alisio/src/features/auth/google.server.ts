import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { providerRequest } from "@/server/providers/http";
import { audit } from "@/server/observability/audit";

/**
 * Login social com Google (OAuth 2.0 Authorization Code + PKCE).
 * Ativo somente com GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET configurados.
 * Contas são vinculadas por e-mail apenas quando o Google atesta o e-mail verificado.
 */
export const isGoogleLoginEnabled = () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const GOOGLE_REDIRECT_PATH = "/api/auth/google/callback";

export function createGoogleAuthRequest() {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: `${env.APP_URL}${GOOGLE_REDIRECT_PATH}`,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.toString(), state, verifier };
}

export async function completeGoogleLogin(code: string, verifier: string): Promise<{ userId: string }> {
  const token = await providerRequest<{ access_token: string }>({
    provider: "google-oauth",
    url: "https://oauth2.googleapis.com/token",
    form: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: `${env.APP_URL}${GOOGLE_REDIRECT_PATH}`, grant_type: "authorization_code", code_verifier: verifier }).toString(),
    timeoutMs: 8000,
    userMessage: "Não foi possível entrar com o Google.",
    errorCode: "UNAUTHENTICATED",
  });
  const info = await providerRequest<{ sub: string; email?: string; email_verified?: boolean; name?: string }>({
    provider: "google-oauth",
    url: "https://openidconnect.googleapis.com/v1/userinfo",
    headers: { Authorization: `Bearer ${token.data.access_token}` },
    timeoutMs: 8000,
    userMessage: "Não foi possível entrar com o Google.",
    errorCode: "UNAUTHENTICATED",
  });
  const { sub, email, email_verified, name } = info.data;
  if (!sub || !email || !email_verified) throw new AppError("UNAUTHENTICATED", "Sua conta Google não tem e-mail verificado.");
  const linked = await db.oAuthAccount.findUnique({ where: { provider_providerAccountId: { provider: "google", providerAccountId: sub } }, include: { user: true } });
  if (linked) {
    if (linked.user.status !== "ACTIVE") throw new AppError("FORBIDDEN", "Sua conta está bloqueada. Fale com o atendimento.");
    await db.user.update({ where: { id: linked.userId }, data: { lastLoginAt: new Date() } });
    return { userId: linked.userId };
  }
  const normalized = email.toLowerCase();
  const user =
    (await db.user.findUnique({ where: { email: normalized } })) ??
    (await db.user.create({ data: { email: normalized, name: (name ?? normalized.split("@")[0]!).slice(0, 120), emailVerifiedAt: new Date(), role: "CUSTOMER" } }));
  if (user.status !== "ACTIVE") throw new AppError("FORBIDDEN", "Sua conta está bloqueada. Fale com o atendimento.");
  await db.oAuthAccount.create({ data: { userId: user.id, provider: "google", providerAccountId: sub } });
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), emailVerifiedAt: user.emailVerifiedAt ?? new Date() } });
  await audit({ actorId: user.id, action: "auth.oauth_linked", entityType: "User", entityId: user.id, after: { provider: "google" } });
  return { userId: user.id };
}
