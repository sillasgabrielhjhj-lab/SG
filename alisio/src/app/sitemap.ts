import type { MetadataRoute } from "next";
import { db } from "@/server/db";
import { resolveAppUrl } from "@/lib/app-url";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = resolveAppUrl();
  const live = process.env.APP_ENV === "production";
  const demo = live ? { isDemo: false } : {};
  const [destinations, hotels, activities, deals] = await Promise.all([
    db.destination.findMany({ where: { active: true }, select: { slug: true, updatedAt: true } }),
    db.hotel.findMany({ where: { active: true, ...demo }, select: { slug: true, updatedAt: true } }),
    db.activity.findMany({ where: { active: true, ...demo }, select: { slug: true, updatedAt: true } }),
    db.deal.findMany({ where: { active: true, ...demo, OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }] }, select: { slug: true, updatedAt: true } }),
  ]);
  const statics = ["", "/passagens", "/hospedagens", "/pacotes", "/carros", "/passeios", "/ingressos", "/seguro-viagem", "/transfers", "/onibus", "/cruzeiros", "/ofertas", "/destinos", "/ajuda", "/atendimento", "/sobre", "/termos", "/privacidade", "/politica-de-cancelamento", "/cookies"];
  return [
    ...statics.map((p) => ({ url: `${base}${p}`, changeFrequency: "weekly" as const, priority: p === "" ? 1 : 0.7 })),
    ...destinations.map((d) => ({ url: `${base}/destinos/${d.slug}`, lastModified: d.updatedAt, priority: 0.8 })),
    ...hotels.map((h) => ({ url: `${base}/hospedagens/${h.slug}`, lastModified: h.updatedAt, priority: 0.6 })),
    ...activities.map((a) => ({ url: `${base}/passeios/${a.slug}`, lastModified: a.updatedAt, priority: 0.6 })),
    ...deals.map((d) => ({ url: `${base}/ofertas/${d.slug}`, lastModified: d.updatedAt, priority: 0.6 })),
  ];
}
