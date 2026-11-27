import { db } from "@/server/db";
import { apiRoute, json } from "@/server/http";

/** Autocomplete de aeroportos/cidades (código IATA, cidade ou nome; sem acento). */
export const GET = apiRoute(async (request) => {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 40);
  if (q.length < 2) return json({ items: [] });
  const items = await db.$queryRaw<{ iata: string; name: string; city: string; state: string | null; country: string }[]>`
    SELECT "iata", "name", "city", "state", "country" FROM "Airport"
    WHERE "iata" = upper(${q})
       OR unaccent(lower("city")) LIKE unaccent(lower(${q + "%"}))
       OR unaccent(lower("name")) LIKE unaccent(lower(${"%" + q + "%"}))
       OR unaccent(lower("country")) LIKE unaccent(lower(${q + "%"}))
    ORDER BY ("iata" = upper(${q})) DESC, "isMajor" DESC, "city" ASC
    LIMIT 8`;
  return json({ items }, { headers: { "Cache-Control": "public, max-age=3600" } });
});
