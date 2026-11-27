import type { MetadataRoute } from "next";
import { resolveAppUrl } from "@/lib/app-url";

export default function robots(): MetadataRoute.Robots {
  const base = resolveAppUrl();
  const live = process.env.APP_ENV === "production";
  return {
    rules: live
      ? [{ userAgent: "*", allow: "/", disallow: ["/admin", "/api", "/checkout", "/carrinho", "/minha-conta", "/minhas-viagens", "/*/resultados", "/hospedagens/oferta"] }]
      : [{ userAgent: "*", disallow: "/" }],
    sitemap: `${base}/sitemap.xml`,
  };
}
