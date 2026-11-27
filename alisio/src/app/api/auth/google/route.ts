import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isProduction } from "@/server/env";
import { createGoogleAuthRequest, isGoogleLoginEnabled } from "@/features/auth/google.server";
import { safeRedirectPath } from "@/features/auth/schemas";

export async function GET(request: Request) {
  if (!isGoogleLoginEnabled()) return NextResponse.redirect(new URL("/entrar?erro=google", request.url));
  const { url, state, verifier } = createGoogleAuthRequest();
  const redirectTo = safeRedirectPath(new URL(request.url).searchParams.get("redirect"), "/minha-conta");
  (await cookies()).set("als_oauth", JSON.stringify({ state, verifier, redirectTo }), { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/api/auth/google", maxAge: 600 });
  return NextResponse.redirect(url);
}
