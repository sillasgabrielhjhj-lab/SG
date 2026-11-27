"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CalendarDays, Plane, PlaneLanding, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addDaysISO, diffDays, todayISO } from "@/features/travel/search-params";
import { Autocomplete, SearchField, Stepper, TravelersPicker, airportItem, bareInput } from "@/features/search/components/kit";

/** Pacote dinâmico: voo + hospedagem (+ carro) para o mesmo destino e datas. */
export function PackageSearchForm({ initial }: { initial?: { origin?: string; destination?: string; depart?: string; back?: string; adults?: number; car?: boolean } }) {
  const router = useRouter();
  const today = todayISO();
  const [origin, setOrigin] = useState(initial?.origin ? { value: initial.origin, label: initial.origin } : null);
  const [destination, setDestination] = useState(initial?.destination ? { value: initial.destination, label: initial.destination } : null);
  const [depart, setDepart] = useState(initial?.depart ?? addDaysISO(today, 30));
  const [back, setBack] = useState(initial?.back ?? addDaysISO(today, 36));
  const [adults, setAdults] = useState(initial?.adults ?? 2);
  const [car, setCar] = useState(initial?.car ?? false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const o = origin?.value.toUpperCase() ?? "";
    const d = destination?.value.toUpperCase() ?? "";
    if (!/^[A-Z]{3}$/.test(o) || !/^[A-Z]{3}$/.test(d)) return setError("Escolha origem e destino na lista de aeroportos.");
    if (o === d) return setError("Origem e destino devem ser diferentes.");
    if (depart < today || diffDays(depart, back) < 1 || diffDays(depart, back) > 30) return setError("Confira as datas: a volta deve ser de 1 a 30 dias após a ida.");
    setError(null);
    setPending(true);
    router.push(`/pacotes/montar?${new URLSearchParams({ origem: o, destino: d, ida: depart, volta: back, adultos: String(adults), ...(car ? { carro: "1" } : {}) })}`);
  };
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-2">
      <div className="grid gap-2 lg:grid-cols-[1fr_1fr_10rem_10rem_11rem_11rem]">
        <Autocomplete label="Saindo de" icon={<Plane className="size-5" aria-hidden />} endpoint="/api/airports" mapItem={airportItem} placeholder="Cidade ou aeroporto" value={origin} onChange={setOrigin} />
        <Autocomplete label="Destino" icon={<PlaneLanding className="size-5" aria-hidden />} endpoint="/api/airports" mapItem={airportItem} placeholder="Para onde?" value={destination} onChange={setDestination} />
        <SearchField label="Ida" icon={<CalendarDays className="size-5" aria-hidden />}><input type="date" className={bareInput} value={depart} min={today} onChange={(e) => setDepart(e.target.value)} /></SearchField>
        <SearchField label="Volta" icon={<CalendarDays className="size-5" aria-hidden />}><input type="date" className={bareInput} value={back} min={depart} onChange={(e) => setBack(e.target.value)} /></SearchField>
        <TravelersPicker summary={`${adults} ${adults === 1 ? "adulto" : "adultos"}`}>
          <Stepper label="Adultos" value={adults} min={1} max={8} onChange={setAdults} />
        </TravelersPicker>
        <Button type="submit" variant="accent" size="lg" loading={pending} leftIcon={<Search className="size-5" aria-hidden />} className="h-14 w-full">Montar pacote</Button>
      </div>
      <label className="flex items-center gap-2 text-sm text-fg-muted"><input type="checkbox" checked={car} onChange={(e) => setCar(e.target.checked)} className="size-4 accent-brand-700" /> Incluir aluguel de carro</label>
      {error ? <p role="alert" className="text-sm font-medium text-danger-700">{error}</p> : null}
    </form>
  );
}
