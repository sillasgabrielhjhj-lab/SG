import { NextResponse, type NextRequest } from "next/server";

/**
 * Proxy (antigo middleware): somente redirecionamento OTIMISTA de áreas
 * privadas sem cookie de sessão. A autorização real ocorre no servidor
 * (src/server/auth/guards.ts) em cada página, Server Action e rota.
 */
const PROTECTED = ["/minha-conta", "/minhas-viagens", "/admin", "/checkout"];
const SESSION_COOKIES = ["__Host-als_session", "als_session"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (SESSION_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/entrar";
  url.search = `?redirect=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/minha-conta/:path*", "/minhas-viagens/:path*", "/admin/:path*", "/checkout/:path*"] };
