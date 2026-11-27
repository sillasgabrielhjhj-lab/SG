import { db } from "@/server/db";
import { apiRoute, json } from "@/server/http";

/** Autocomplete de destinos (cadastrados) e cidades com aeroporto. */
export const GET = apiRoute(async (request) => {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return json({ items: [] });
  const [destinations, cities] = await Promise.all([
    db.$queryRaw<{ slug: string; name: string; state: string | null; country: string }[]>`
      SELECT "slug", "name", "state", "country" FROM "Destination"
      WHERE "active" AND unaccent(lower("name")) LIKE unaccent(lower(${"%" + q + "%"}))
      ORDER BY "featured" DESC, "name" LIMIT 6`,
    db.$queryRaw<{ city: string; state: string | null; country: string }[]>`
      SELECT DISTINCT "city", "state", "country" FROM "Airport"
      WHERE unaccent(lower("city")) LIKE unaccent(lower(${q + "%"})) LIMIT 6`,
  ]);
  const seen = new Set(destinations.map((d) => d.name.toLowerCase()));
  const items = [
    ...destinations.map((d) => ({ value: d.slug, label: d.name, detail: [d.state, d.country].filter(Boolean).join(", ") })),
    ...cities.filter((c) => !seen.has(c.city.toLowerCase())).map((c) => ({ value: c.city, label: c.city, detail: [c.state, c.country].filter(Boolean).join(", ") })),
  ].slice(0, 8);
  return json({ items }, { headers: { "Cache-Control": "public, max-age=600" } });
});
