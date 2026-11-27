import { describe, expect, it } from "vitest";
import { addDaysISO, flightParamsFromUrl, flightParamsToQuery, hotelParamsFromUrl, todayISO } from "@/features/travel/search-params";

const d1 = addDaysISO(todayISO(), 20);
const d2 = addDaysISO(todayISO(), 27);

describe("parâmetros de busca", () => {
  it("ida e volta: URL → parâmetros → URL", () => {
    const r = flightParamsFromUrl({ tipo: "ida-volta", origem: "rec", destino: "GRU", ida: d1, volta: d2, adultos: "2", criancas: "1", classe: "executiva" });
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.slices).toEqual([{ origin: "REC", destination: "GRU", date: d1 }, { origin: "GRU", destination: "REC", date: d2 }]);
    expect(r.data.cabin).toBe("business");
    expect(flightParamsToQuery(r.data)).toContain("origem=REC");
  });

  it("rejeita origem = destino, datas passadas e bebês sem adulto", () => {
    expect(flightParamsFromUrl({ tipo: "ida", origem: "GRU", destino: "GRU", ida: d1 }).success).toBe(false);
    expect(flightParamsFromUrl({ tipo: "ida", origem: "GRU", destino: "REC", ida: "2020-01-01" }).success).toBe(false);
    expect(flightParamsFromUrl({ tipo: "ida", origem: "GRU", destino: "REC", ida: d1, adultos: "1", bebes: "2" }).success).toBe(false);
  });

  it("múltiplos destinos exige ordem cronológica", () => {
    const ok = flightParamsFromUrl({ tipo: "multi", trechos: `GRU-LIS-${d1},LIS-MAD-${d2}` });
    expect(ok.success).toBe(true);
    const bad = flightParamsFromUrl({ tipo: "multi", trechos: `GRU-LIS-${d2},LIS-MAD-${d1}` });
    expect(bad.success).toBe(false);
  });

  it("hospedagem: check-out após check-in e adultos ≥ quartos", () => {
    expect(hotelParamsFromUrl({ destino: "salvador", entrada: d1, saida: d2, quartos: "1", adultos: "2", idades: "5,9" }).success).toBe(true);
    expect(hotelParamsFromUrl({ destino: "salvador", entrada: d2, saida: d1 }).success).toBe(false);
    expect(hotelParamsFromUrl({ destino: "salvador", entrada: d1, saida: d2, quartos: "3", adultos: "2" }).success).toBe(false);
  });
});
