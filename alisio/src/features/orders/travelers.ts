/**
 * Composição de viajantes exigida pelos itens do carrinho (isomórfico).
 * A reserva usa a MAIOR composição entre os itens; cada item recebe o
 * subconjunto de viajantes de que precisa, na ordem informada.
 */
import type { Offer } from "@/features/travel/types";

export type PaxRequirement = { adults: number; children: number; infants: number };

export function itemRequirement(offer: Offer): PaxRequirement {
  switch (offer.vertical) {
    case "FLIGHT":
      return { ...offer.details.passengers };
    case "HOTEL":
      return { adults: offer.details.adults, children: offer.details.children, infants: 0 };
    case "ACTIVITY":
      return { adults: offer.details.adults, children: offer.details.children, infants: 0 };
    case "CAR":
      return { adults: 1, children: 0, infants: 0 };
    default:
      return { adults: Math.max(1, offer.travelers), children: 0, infants: 0 };
  }
}

export function orderRequirement(offers: Offer[]): PaxRequirement {
  return offers.reduce<PaxRequirement>(
    (acc, o) => {
      const r = itemRequirement(o);
      return { adults: Math.max(acc.adults, r.adults), children: Math.max(acc.children, r.children), infants: Math.max(acc.infants, r.infants) };
    },
    { adults: 1, children: 0, infants: 0 },
  );
}

/** Seleciona, na ordem, os viajantes de cada tipo que o item exige. */
export function travelersForItem<T extends { type: "ADULT" | "CHILD" | "INFANT" }>(offer: Offer, travelers: T[]): T[] {
  const r = itemRequirement(offer);
  const take = (type: T["type"], n: number) => travelers.filter((t) => t.type === type).slice(0, n);
  return [...take("ADULT", r.adults), ...take("CHILD", r.children), ...take("INFANT", r.infants)];
}

/** Idade em anos completos numa data de referência (YYYY-MM-DD). */
export function ageOn(birthDate: string, onDate: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number) as [number, number, number];
  const [y, m, d] = onDate.split("-").map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
