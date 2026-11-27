import { env } from "@/server/env";
import { apiRoute, json } from "@/server/http";
import { providerRequest } from "@/server/providers/http";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getClientIp } from "@/server/security/request";

/**
 * Autocomplete de endereços (Google Places API — New) via servidor: a chave
 * nunca vai ao navegador. Sem GOOGLE_MAPS_API_KEY, devolve lista vazia.
 */
export const GET = apiRoute(async (request) => {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (!env.GOOGLE_MAPS_API_KEY || q.length < 3) return json({ items: [], enabled: Boolean(env.GOOGLE_MAPS_API_KEY) });
  await enforceRateLimit(`places:${await getClientIp()}`, 60, 60);
  const res = await providerRequest<{ suggestions?: { placePrediction?: { placeId: string; text: { text: string } } }[] }>({
    provider: "google-places",
    url: "https://places.googleapis.com/v1/places:autocomplete",
    headers: { "X-Goog-Api-Key": env.GOOGLE_MAPS_API_KEY },
    json: { input: q, languageCode: "pt-BR" },
    timeoutMs: 5000,
    userMessage: "Busca de endereços indisponível.",
  });
  const items = (res.data.suggestions ?? []).flatMap((s) => (s.placePrediction ? [{ value: s.placePrediction.text.text, label: s.placePrediction.text.text, placeId: s.placePrediction.placeId }] : []));
  return json({ items, enabled: true });
});
