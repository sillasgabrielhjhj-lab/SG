import { describe, expect, it } from "vitest";
import { ageOn, orderRequirement, travelersForItem } from "@/features/orders/travelers";
import { filterFlights, groupHotels } from "@/features/search/filters";
import { tierFor, pointsFor } from "@/features/loyalty/service";
import { verifyDuffelSignature } from "@/server/suppliers/connectors/duffel";
import { createHmac } from "node:crypto";
import type { FlightOffer, HotelOffer, Offer } from "@/features/travel/types";

const base = { provider: "demo", providerName: "Demo", providerRef: "r", title: "t", paymentModel: "PREPAID" as const, refundable: true, cancellationPolicy: "", startDate: "2027-01-10", travelers: 1, expiresAt: "2099-01-01", isDemo: true, price: { totalCents: 1000, originalAmount: "10", originalCurrency: "BRL" } };
const flight = (id: string, stops: number, checked: number, carrier = "D1"): FlightOffer => ({ ...base, id, vertical: "FLIGHT", details: { slices: [{ origin: "GRU", destination: "SSA", departAt: "2027-01-10T07:00:00", arriveAt: "2027-01-10T09:30:00", durationMinutes: 150, stops, segments: [] }], carriers: [{ code: carrier, name: carrier }], cabin: "economy", baggage: { carryOn: 1, checked }, passengers: { adults: 2, children: 1, infants: 1 }, seatSelection: false } });

describe("regras de viagem", () => {
  it("composição de viajantes usa o maior requisito entre itens", () => {
    const hotel = { ...base, id: "h", vertical: "HOTEL", details: { adults: 3, children: 0 } } as unknown as HotelOffer;
    expect(orderRequirement([flight("f", 0, 0), hotel] as Offer[])).toEqual({ adults: 3, children: 1, infants: 1 });
    const travelers = [{ type: "ADULT" as const, n: 1 }, { type: "ADULT" as const, n: 2 }, { type: "ADULT" as const, n: 3 }, { type: "CHILD" as const, n: 4 }, { type: "INFANT" as const, n: 5 }];
    expect(travelersForItem(flight("f", 0, 0), travelers).map((t) => t.n)).toEqual([1, 2, 4, 5]);
  });

  it("idade na data da viagem", () => {
    expect(ageOn("2015-01-11", "2027-01-10")).toBe(11);
    expect(ageOn("2015-01-10", "2027-01-10")).toBe(12);
  });

  it("filtros de voo por escalas, bagagem e companhia", () => {
    const offers = [flight("a", 0, 1, "D1"), flight("b", 1, 0, "D2"), flight("c", 2, 1, "D3")];
    expect(filterFlights(offers, { escalas: "0" }).map((o) => o.id)).toEqual(["a"]);
    expect(filterFlights(offers, { bagagem: "1" }).map((o) => o.id)).toEqual(["a", "c"]);
    expect(filterFlights(offers, { cia: ["D2", "D3"], escalas: "2" }).map((o) => o.id)).toEqual(["c"]);
  });

  it("agrupa tarifas do mesmo hotel mostrando a mais barata", () => {
    const h = (id: string, cents: number) => ({ ...base, id, vertical: "HOTEL", price: { ...base.price, totalCents: cents }, details: { hotelSlug: "x", name: "X" } }) as unknown as HotelOffer;
    const g = groupHotels([h("1", 500), h("2", 300)]);
    expect(g).toHaveLength(1);
    expect(g[0]!.best.id).toBe("2");
    expect(g[0]!.options).toBe(2);
  });

  it("fidelidade: pontos e categorias", () => {
    expect(pointsFor(123_456, 2)).toBe(2_468);
    expect(tierFor(0)).toBe("BRONZE");
    expect(tierFor(15_000)).toBe("GOLD");
  });

  it("assinatura de webhook da Duffel (HMAC + tolerância)", () => {
    const secret = "s3cr3t";
    const body = '{"id":"wev_1"}';
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
    expect(verifyDuffelSignature(secret, `t=${t},v1=${v1}`, body)).toBe(true);
    expect(verifyDuffelSignature(secret, `t=${t},v1=${"0".repeat(64)}`, body)).toBe(false);
    expect(verifyDuffelSignature(secret, `t=${t - 3600},v1=${v1}`, body)).toBe(false);
    expect(verifyDuffelSignature(secret, null, body)).toBe(false);
  });
});
