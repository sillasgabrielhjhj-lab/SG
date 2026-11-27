import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const provider = process.env.PAYMENT_PROVIDER;

// Gateways: SDKs, APIs de tokenização e iframes seguros (3DS / formulário de cartão).
const mp = provider === "mercadopago";
const stripe = provider === "stripe";
const scriptExtra = [mp && "https://sdk.mercadopago.com https://http2.mlstatic.com", stripe && "https://js.stripe.com https://*.js.stripe.com"].filter(Boolean).join(" ");
const connectExtra = [mp && "https://api.mercadopago.com https://api.mercadolibre.com https://*.mercadopago.com https://*.mlstatic.com", stripe && "https://api.stripe.com https://*.stripe.com"].filter(Boolean).join(" ");
const frameExtra = [mp && "https://*.mercadopago.com https://*.mercadolibre.com", stripe && "https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com"].filter(Boolean).join(" ");

/**
 * CSP: 'unsafe-inline' em scripts é necessário para a hidratação do Next.js sem
 * nonce. XSS também é mitigado pelo escape do React e pela ausência de
 * dangerouslySetInnerHTML com dados de usuário (JSON-LD é escapado).
 * Rastreamento (GA4/GTM/Meta) só carrega após consentimento.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} ${scriptExtra} https://www.googletagmanager.com https://connect.facebook.net`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${connectExtra} https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.facebook.com${isDev ? " ws: wss:" : ""}`,
  `frame-src 'self' https://www.openstreetmap.org ${frameExtra}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp.replace(/\s+/g, " ") },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(self)" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }],
    localPatterns: [{ pathname: "/uploads/**" }, { pathname: "/brand/**" }],
  },
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      { source: "/(minha-conta|minhas-viagens|admin|checkout|carrinho|api)(.*)", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
    ];
  },
};

export default nextConfig;
