"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeftRight, CalendarDays, Car, MapPin, Plane, PlaneLanding, Plus, Search, Ship, Trash2 } from "lucide-react";
import type { ZodSafeParseResult } from "zod";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CABIN_LABELS, type CabinClass } from "@/features/travel/types";
import {
  ACTIVITY_CATEGORIES,
  CRUISE_REGIONS,
  CRUISE_REGION_LABELS,
  INSURANCE_REGIONS,
  INSURANCE_REGION_LABELS,
  activityParamsToQuery,
  activitySearchSchema,
  addDaysISO,
  busParamsToQuery,
  busSearchSchema,
  carParamsToQuery,
  carSearchSchema,
  cruiseParamsToQuery,
  cruiseSearchSchema,
  flightParamsToQuery,
  flightSearchSchema,
  hotelParamsToQuery,
  hotelSearchSchema,
  insuranceParamsToQuery,
  insuranceSearchSchema,
  issuesToMessages,
  todayISO,
  transferParamsToQuery,
  transferSearchSchema,
  type ActivitySearchParams,
  type BusSearchParams,
  type CarSearchParams,
  type CruiseSearchParams,
  type FlightSearchParams,
  type HotelSearchParams,
  type InsuranceSearchParams,
  type TransferSearchParams,
} from "@/features/travel/search-params";
import { ACTIVITY_CATEGORY_LABELS } from "@/features/travel/labels";
import { Autocomplete, SearchField, Stepper, TravelersPicker, airportItem, bareInput, destinationItem } from "@/features/search/components/kit";

type Errors = Record<string, string>;

function useSubmit<T>(path: string, toQuery: (p: T) => string) {
  const router = useRouter();
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const submit = (result: ZodSafeParseResult<T>) => {
    if (!result.success) return setErrors(issuesToMessages(result.error));
    setErrors({});
    setPending(true);
    router.push(`${path}?${toQuery(result.data)}`);
  };
  return { errors, pending, submit };
}

function SubmitButton({ pending, label = "Buscar", className }: { pending: boolean; label?: string; className?: string }) {
  return (
    <Button type="submit" variant="accent" size="lg" loading={pending} leftIcon={<Search className="size-5" aria-hidden />} className={cn("h-14 w-full rounded-field text-base", className)}>
      {label}
    </Button>
  );
}

const DateInput = ({ label, value, onChange, min, error, max }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string; error?: string }) => (
  <SearchField label={label} icon={<CalendarDays className="size-5" aria-hidden />} error={error}>
    <input type="date" className={bareInput} value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} required />
  </SearchField>
);

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------
export function FlightSearchForm({ initial, path = "/passagens/resultados", submitLabel }: { initial?: Partial<FlightSearchParams> & { labels?: Record<string, string> }; path?: string; submitLabel?: string }) {
  const { errors, pending, submit } = useSubmit(path, flightParamsToQuery);
  const today = todayISO();
  const first = initial?.slices?.[0];
  const label = (code?: string) => (code ? { value: code, label: initial?.labels?.[code] ?? code } : null);
  const [tripType, setTripType] = useState<FlightSearchParams["tripType"]>(initial?.tripType ?? "roundtrip");
  const [legs, setLegs] = useState(
    (initial?.tripType === "multi" ? initial.slices : null)?.map((s) => ({ origin: label(s.origin), destination: label(s.destination), date: s.date })) ?? [
      { origin: label(first?.origin), destination: label(first?.destination), date: first?.date ?? addDaysISO(today, 21) },
      { origin: null, destination: null, date: addDaysISO(today, 28) },
    ],
  );
  const [returnDate, setReturnDate] = useState(initial?.slices?.[1]?.date ?? addDaysISO(today, 28));
  const [pax, setPax] = useState({ adults: initial?.adults ?? 1, children: initial?.children ?? 0, infants: initial?.infants ?? 0 });
  const [cabin, setCabin] = useState<CabinClass>(initial?.cabin ?? "economy");
  const [flexible, setFlexible] = useState(initial?.flexible ?? false);
  const setLeg = (i: number, patch: Partial<(typeof legs)[number]>) => setLegs((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const code = (v: { value: string } | null) => (v?.value ?? "").toUpperCase();
    const l0 = legs[0]!;
    const slices =
      tripType === "multi"
        ? legs.map((l) => ({ origin: code(l.origin), destination: code(l.destination), date: l.date }))
        : [{ origin: code(l0.origin), destination: code(l0.destination), date: l0.date }, ...(tripType === "roundtrip" ? [{ origin: code(l0.destination), destination: code(l0.origin), date: returnDate }] : [])];
    submit(flightSearchSchema.safeParse({ tripType, slices, ...pax, cabin, flexible }));
  };
  const totalPax = pax.adults + pax.children + pax.infants;

  return (
    <form onSubmit={onSubmit} className="space-y-3" noValidate>
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Tipo de viagem">
        {([["roundtrip", "Ida e volta"], ["oneway", "Somente ida"], ["multi", "Múltiplos destinos"]] as const).map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={tripType === v} onClick={() => setTripType(v)} className={cn("h-9 rounded-full px-4 text-sm font-semibold transition-colors focus-ring", tripType === v ? "bg-brand-700 text-white" : "bg-surface-muted text-fg-muted hover:text-fg")}>
            {l}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-sm text-fg-muted">
          <input type="checkbox" checked={flexible} onChange={(e) => setFlexible(e.target.checked)} className="size-4 accent-brand-700" /> Datas flexíveis (±3 dias)
        </label>
      </div>
      {(tripType === "multi" ? legs : legs.slice(0, 1)).map((leg, i) => (
        <div key={i} className={cn("grid gap-2", tripType === "multi" ? "md:grid-cols-[1fr_1fr_11rem_auto]" : "lg:grid-cols-[1fr_auto_1fr_10rem_10rem_13rem]")}>
          <Autocomplete label="Origem" icon={<Plane className="size-5" aria-hidden />} endpoint="/api/airports" mapItem={airportItem} placeholder="Cidade ou aeroporto" value={leg.origin} onChange={(v) => setLeg(i, { origin: v })} error={errors[`slices.${i}.origin`]} />
          {tripType !== "multi" ? (
            <button type="button" aria-label="Inverter origem e destino" onClick={() => setLeg(0, { origin: leg.destination, destination: leg.origin })} className="mx-auto -my-3 flex size-10 items-center justify-center self-center rounded-full border border-line-strong bg-surface text-brand-700 hover:bg-brand-50 lg:my-0 focus-ring">
              <ArrowLeftRight className="size-4 rotate-90 lg:rotate-0" />
            </button>
          ) : null}
          <Autocomplete label="Destino" icon={<PlaneLanding className="size-5" aria-hidden />} endpoint="/api/airports" mapItem={airportItem} placeholder="Para onde?" value={leg.destination} onChange={(v) => setLeg(i, { destination: v })} error={errors[`slices.${i}.destination`]} />
          <DateInput label={tripType === "multi" ? `Data do trecho ${i + 1}` : "Ida"} value={leg.date} min={today} onChange={(v) => setLeg(i, { date: v })} error={errors[`slices.${i}.date`]} />
          {tripType === "roundtrip" ? <DateInput label="Volta" value={returnDate} min={leg.date || today} onChange={setReturnDate} error={errors["slices.1.date"] ?? errors.slices} /> : null}
          {tripType === "oneway" ? <div className="hidden lg:block" /> : null}
          {tripType === "multi" ? (
            <button type="button" aria-label={`Remover trecho ${i + 1}`} disabled={legs.length <= 2} onClick={() => setLegs((l) => l.filter((_, j) => j !== i))} className="flex h-14 items-center justify-center rounded-field px-3 text-fg-muted hover:text-danger-700 disabled:opacity-30 focus-ring">
              <Trash2 className="size-5" />
            </button>
          ) : (
            <TravelersPicker summary={`${plural(totalPax, "passageiro", "passageiros")} · ${CABIN_LABELS[cabin]}`} error={errors.adults ?? errors.infants}>
              <PaxSteppers pax={pax} setPax={setPax} cabin={cabin} setCabin={setCabin} />
            </TravelersPicker>
          )}
        </div>
      ))}
      {tripType === "multi" ? (
        <div className="grid gap-2 md:grid-cols-[auto_1fr_14rem]">
          <Button type="button" variant="outline" disabled={legs.length >= 5} onClick={() => setLegs((l) => [...l, { origin: l[l.length - 1]?.destination ?? null, destination: null, date: addDaysISO(l[l.length - 1]?.date || today, 4) }])} leftIcon={<Plus className="size-4" />} className="h-14">
            Adicionar trecho
          </Button>
          <TravelersPicker summary={`${plural(totalPax, "passageiro", "passageiros")} · ${CABIN_LABELS[cabin]}`} error={errors.adults ?? errors.infants}>
            <PaxSteppers pax={pax} setPax={setPax} cabin={cabin} setCabin={setCabin} />
          </TravelersPicker>
          <SubmitButton pending={pending} label={submitLabel} />
        </div>
      ) : (
        <div className="flex justify-end">
          <SubmitButton pending={pending} label={submitLabel ?? "Buscar voos"} className="lg:w-64" />
        </div>
      )}
    </form>
  );
}

function PaxSteppers({ pax, setPax, cabin, setCabin }: { pax: { adults: number; children: number; infants: number }; setPax: (p: { adults: number; children: number; infants: number }) => void; cabin: CabinClass; setCabin: (c: CabinClass) => void }) {
  const total = pax.adults + pax.children + pax.infants;
  return (
    <div className="divide-y divide-line">
      <Stepper label="Adultos" hint="12 anos ou mais" value={pax.adults} min={1} max={9 - pax.children - pax.infants} onChange={(adults) => setPax({ ...pax, adults, infants: Math.min(pax.infants, adults) })} />
      <Stepper label="Crianças" hint="2 a 11 anos" value={pax.children} min={0} max={Math.min(8, 9 - total + pax.children)} onChange={(children) => setPax({ ...pax, children })} />
      <Stepper label="Bebês" hint="Menos de 2 anos, no colo" value={pax.infants} min={0} max={Math.min(pax.adults, 9 - total + pax.infants)} onChange={(infants) => setPax({ ...pax, infants })} />
      <label className="block pt-3 text-sm font-semibold">
        Classe
        <select value={cabin} onChange={(e) => setCabin(e.target.value as CabinClass)} className="mt-1 h-10 w-full rounded-field border border-line-strong bg-surface px-3 text-sm">
          {Object.entries(CABIN_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
    </div>
  );
}

// ---------------------------------------------------------------------------
export function HotelSearchForm({ initial, path = "/hospedagens/resultados", fixedHotel, destinationLabel }: { initial?: Partial<HotelSearchParams>; path?: string; fixedHotel?: string; destinationLabel?: string }) {
  const { errors, pending, submit } = useSubmit(path, hotelParamsToQuery);
  const today = todayISO();
  const [dest, setDest] = useState(initial?.destination ? { value: initial.destination, label: destinationLabel ?? initial.destination } : null);
  const [checkIn, setCheckIn] = useState(initial?.checkIn ?? addDaysISO(today, 21));
  const [checkOut, setCheckOut] = useState(initial?.checkOut ?? addDaysISO(today, 25));
  const [rooms, setRooms] = useState(initial?.rooms ?? 1);
  const [adults, setAdults] = useState(initial?.adults ?? 2);
  const [ages, setAges] = useState<number[]>(initial?.childAges ?? []);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(hotelSearchSchema.safeParse({ destination: dest?.value ?? "", checkIn, checkOut, rooms, adults, childAges: ages, hotelSlug: fixedHotel }));
  };
  return (
    <form onSubmit={onSubmit} noValidate className={cn("grid gap-2", fixedHotel ? "md:grid-cols-[10rem_10rem_1fr_12rem]" : "lg:grid-cols-[1.4fr_10rem_10rem_1fr_12rem]")}>
      {fixedHotel ? null : <Autocomplete label="Destino" icon={<MapPin className="size-5" aria-hidden />} endpoint="/api/destinations" mapItem={destinationItem} placeholder="Cidade, região ou hotel" value={dest} onChange={setDest} error={errors.destination} />}
      <DateInput label="Check-in" value={checkIn} min={today} onChange={(v) => (setCheckIn(v), v >= checkOut && setCheckOut(addDaysISO(v, 1)))} error={errors.checkIn} />
      <DateInput label="Check-out" value={checkOut} min={addDaysISO(checkIn || today, 1)} onChange={setCheckOut} error={errors.checkOut} />
      <TravelersPicker label="Quartos e hóspedes" summary={`${plural(rooms, "quarto", "quartos")} · ${plural(adults + ages.length, "hóspede", "hóspedes")}`} error={errors.adults}>
        <div className="divide-y divide-line">
          <Stepper label="Quartos" value={rooms} min={1} max={5} onChange={(r) => (setRooms(r), setAdults((a) => Math.max(a, r)))} />
          <Stepper label="Adultos" value={adults} min={rooms} max={16} onChange={setAdults} />
          <Stepper label="Crianças" hint="0 a 17 anos" value={ages.length} min={0} max={8} onChange={(n) => setAges((a) => (n > a.length ? [...a, 8] : a.slice(0, n)))} />
          {ages.length ? (
            <div className="grid grid-cols-2 gap-2 pt-3">
              {ages.map((age, i) => (
                <label key={i} className="text-xs font-semibold text-fg-muted">
                  Idade da criança {i + 1}
                  <select value={age} onChange={(e) => setAges((a) => a.map((x, j) => (j === i ? Number(e.target.value) : x)))} className="mt-1 h-9 w-full rounded-field border border-line-strong bg-surface px-2 text-sm text-fg">
                    {Array.from({ length: 18 }, (_, n) => <option key={n} value={n}>{n === 0 ? "Menos de 1 ano" : plural(n, "ano", "anos")}</option>)}
                  </select>
                </label>
              ))}
            </div>
          ) : null}
        </div>
      </TravelersPicker>
      <SubmitButton pending={pending} label={fixedHotel ? "Ver disponibilidade" : "Buscar"} />
      {fixedHotel && errors.destination ? <p className="text-xs text-danger-700">{errors.destination}</p> : null}
    </form>
  );
}

// ---------------------------------------------------------------------------
export function CarSearchForm({ initial }: { initial?: Partial<CarSearchParams> }) {
  const { errors, pending, submit } = useSubmit("/carros/resultados", carParamsToQuery);
  const today = todayISO();
  const [pickup, setPickup] = useState(initial?.pickupLocation ? { value: initial.pickupLocation, label: initial.pickupLocation } : null);
  const [dropoff, setDropoff] = useState(initial?.dropoffLocation ? { value: initial.dropoffLocation, label: initial.dropoffLocation } : null);
  const [differentDrop, setDifferentDrop] = useState(Boolean(initial?.dropoffLocation));
  const [start, setStart] = useState(initial?.pickupAt ?? `${addDaysISO(today, 21)}T10:00`);
  const [end, setEnd] = useState(initial?.dropoffAt ?? `${addDaysISO(today, 25)}T10:00`);
  const [age, setAge] = useState(initial?.driverAge ?? 30);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(carSearchSchema.safeParse({ pickupLocation: pickup?.value ?? "", dropoffLocation: differentDrop ? dropoff?.value : undefined, pickupAt: start, dropoffAt: end, driverAge: age }));
  };
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-2">
      <label className="flex items-center gap-2 text-sm text-fg-muted"><input type="checkbox" checked={differentDrop} onChange={(e) => setDifferentDrop(e.target.checked)} className="size-4 accent-brand-700" /> Devolver em outro local</label>
      <div className="grid gap-2 lg:grid-cols-[1fr_1fr_12rem_12rem_8rem_11rem]">
        <Autocomplete label="Retirada" icon={<Car className="size-5" aria-hidden />} endpoint="/api/airports" mapItem={airportItem} placeholder="Aeroporto ou cidade" value={pickup} onChange={setPickup} error={errors.pickupLocation} className={differentDrop ? "" : "lg:col-span-2"} />
        {differentDrop ? <Autocomplete label="Devolução" icon={<MapPin className="size-5" aria-hidden />} endpoint="/api/airports" mapItem={airportItem} placeholder="Aeroporto ou cidade" value={dropoff} onChange={setDropoff} /> : null}
        <SearchField label="Retirada em" icon={<CalendarDays className="size-5" aria-hidden />} error={errors.pickupAt}><input type="datetime-local" className={bareInput} value={start} min={`${today}T00:00`} onChange={(e) => setStart(e.target.value)} /></SearchField>
        <SearchField label="Devolução em" icon={<CalendarDays className="size-5" aria-hidden />} error={errors.dropoffAt}><input type="datetime-local" className={bareInput} value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></SearchField>
        <SearchField label="Idade do motorista" error={errors.driverAge}><input type="number" min={18} max={99} className={bareInput} value={age} onChange={(e) => setAge(Number(e.target.value))} /></SearchField>
        <SubmitButton pending={pending} />
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
export function ActivitySearchForm({ initial, tickets = false }: { initial?: Partial<ActivitySearchParams>; tickets?: boolean }) {
  const { errors, pending, submit } = useSubmit(tickets ? "/ingressos/resultados" : "/passeios/resultados", activityParamsToQuery);
  const [dest, setDest] = useState(initial?.destination ? { value: initial.destination, label: initial.destination } : null);
  const [date, setDate] = useState(initial?.date ?? "");
  const [adults, setAdults] = useState(initial?.adults ?? 2);
  const [children, setChildren] = useState(initial?.children ?? 0);
  const [category, setCategory] = useState(initial?.category ?? "");
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(activitySearchSchema.safeParse({ destination: dest?.value ?? "", date: date || undefined, adults, children, category: category || undefined, tickets }));
  };
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-2 lg:grid-cols-[1.4fr_11rem_12rem_1fr_11rem]">
      <Autocomplete label="Destino" icon={<MapPin className="size-5" aria-hidden />} endpoint="/api/destinations" mapItem={destinationItem} placeholder="Onde você vai estar?" value={dest} onChange={setDest} error={errors.destination} />
      <SearchField label="Data (opcional)" icon={<CalendarDays className="size-5" aria-hidden />} error={errors.date}><input type="date" className={bareInput} value={date} min={todayISO()} onChange={(e) => setDate(e.target.value)} /></SearchField>
      <SearchField label="Categoria">
        <select className={bareInput} value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
          <option value="">Todas</option>
          {ACTIVITY_CATEGORIES.map((c) => <option key={c} value={c}>{ACTIVITY_CATEGORY_LABELS[c]}</option>)}
        </select>
      </SearchField>
      <TravelersPicker label="Participantes" summary={plural(adults + children, "pessoa", "pessoas")}>
        <Stepper label="Adultos" value={adults} min={1} max={20} onChange={setAdults} />
        <Stepper label="Crianças" hint="Até 11 anos" value={children} min={0} max={10} onChange={setChildren} />
      </TravelersPicker>
      <SubmitButton pending={pending} />
    </form>
  );
}

// ---------------------------------------------------------------------------
export function InsuranceSearchForm({ initial }: { initial?: Partial<InsuranceSearchParams> }) {
  const { errors, pending, submit } = useSubmit("/seguro-viagem/resultados", insuranceParamsToQuery);
  const today = todayISO();
  const [region, setRegion] = useState(initial?.region ?? "EUROPA");
  const [start, setStart] = useState(initial?.start ?? addDaysISO(today, 21));
  const [end, setEnd] = useState(initial?.end ?? addDaysISO(today, 31));
  const [travelers, setTravelers] = useState(initial?.travelers ?? 1);
  const [seniors, setSeniors] = useState(initial?.seniors ?? 0);
  return (
    <form onSubmit={(e) => (e.preventDefault(), submit(insuranceSearchSchema.safeParse({ region, start, end, travelers, seniors })))} noValidate className="grid gap-2 lg:grid-cols-[1.2fr_10rem_10rem_1fr_11rem]">
      <SearchField label="Destino da viagem" icon={<MapPin className="size-5" aria-hidden />} error={errors.region}>
        <select className={bareInput} value={region} onChange={(e) => setRegion(e.target.value as typeof region)}>
          {INSURANCE_REGIONS.map((r) => <option key={r} value={r}>{INSURANCE_REGION_LABELS[r]}</option>)}
        </select>
      </SearchField>
      <DateInput label="Início" value={start} min={today} onChange={setStart} error={errors.start} />
      <DateInput label="Fim" value={end} min={start} onChange={setEnd} error={errors.end} />
      <TravelersPicker summary={plural(travelers, "viajante", "viajantes")} error={errors.seniors}>
        <Stepper label="Viajantes" value={travelers} min={1} max={9} onChange={(n) => (setTravelers(n), setSeniors((s) => Math.min(s, n)))} />
        <Stepper label="Com 71 anos ou mais" hint="Tarifa diferenciada" value={seniors} min={0} max={travelers} onChange={setSeniors} />
      </TravelersPicker>
      <SubmitButton pending={pending} label="Cotar seguro" />
    </form>
  );
}

// ---------------------------------------------------------------------------
export function TransferSearchForm({ initial }: { initial?: Partial<TransferSearchParams> }) {
  const { errors, pending, submit } = useSubmit("/transfers/resultados", transferParamsToQuery);
  const today = todayISO();
  const [from, setFrom] = useState(initial?.from ? { value: initial.from, label: initial.from } : null);
  const [to, setTo] = useState(initial?.to ? { value: initial.to, label: initial.to } : null);
  const [date, setDate] = useState(initial?.date ?? addDaysISO(today, 21));
  const [time, setTime] = useState(initial?.time ?? "10:00");
  const [passengers, setPassengers] = useState(initial?.passengers ?? 2);
  return (
    <form onSubmit={(e) => (e.preventDefault(), submit(transferSearchSchema.safeParse({ from: from?.value ?? "", to: to?.value ?? "", date, time, passengers })))} noValidate className="grid gap-2 lg:grid-cols-[1fr_1fr_10rem_8rem_10rem_11rem]">
      <Autocomplete label="De" icon={<Plane className="size-5" aria-hidden />} endpoint="/api/airports" mapItem={airportItem} placeholder="Aeroporto, hotel ou endereço" value={from} onChange={setFrom} error={errors.from} />
      <Autocomplete label="Para" icon={<MapPin className="size-5" aria-hidden />} endpoint="/api/places" mapItem={destinationItem} placeholder="Hotel ou endereço" value={to} onChange={setTo} error={errors.to} />
      <DateInput label="Data" value={date} min={today} onChange={setDate} error={errors.date} />
      <SearchField label="Horário" error={errors.time}><input type="time" className={bareInput} value={time} onChange={(e) => setTime(e.target.value)} /></SearchField>
      <SearchField label="Passageiros" error={errors.passengers}><input type="number" min={1} max={16} className={bareInput} value={passengers} onChange={(e) => setPassengers(Number(e.target.value))} /></SearchField>
      <SubmitButton pending={pending} />
    </form>
  );
}

// ---------------------------------------------------------------------------
export function BusSearchForm({ initial }: { initial?: Partial<BusSearchParams> }) {
  const { errors, pending, submit } = useSubmit("/onibus/resultados", busParamsToQuery);
  const [origin, setOrigin] = useState(initial?.origin ? { value: initial.origin, label: initial.origin } : null);
  const [destination, setDestination] = useState(initial?.destination ? { value: initial.destination, label: initial.destination } : null);
  const [date, setDate] = useState(initial?.date ?? addDaysISO(todayISO(), 14));
  const [passengers, setPassengers] = useState(initial?.passengers ?? 1);
  return (
    <form onSubmit={(e) => (e.preventDefault(), submit(busSearchSchema.safeParse({ origin: origin?.value ?? "", destination: destination?.value ?? "", date, passengers })))} noValidate className="grid gap-2 lg:grid-cols-[1fr_1fr_10rem_9rem_11rem]">
      <Autocomplete label="Saindo de" icon={<MapPin className="size-5" aria-hidden />} endpoint="/api/destinations" mapItem={destinationItem} placeholder="Cidade de origem" value={origin} onChange={setOrigin} error={errors.origin} />
      <Autocomplete label="Indo para" icon={<MapPin className="size-5" aria-hidden />} endpoint="/api/destinations" mapItem={destinationItem} placeholder="Cidade de destino" value={destination} onChange={setDestination} error={errors.destination} />
      <DateInput label="Data" value={date} min={todayISO()} onChange={setDate} error={errors.date} />
      <SearchField label="Passageiros"><input type="number" min={1} max={6} className={bareInput} value={passengers} onChange={(e) => setPassengers(Number(e.target.value))} /></SearchField>
      <SubmitButton pending={pending} />
    </form>
  );
}

// ---------------------------------------------------------------------------
export function CruiseSearchForm({ initial }: { initial?: Partial<CruiseSearchParams> }) {
  const { errors, pending, submit } = useSubmit("/cruzeiros/resultados", cruiseParamsToQuery);
  const [region, setRegion] = useState(initial?.region ?? "LITORAL_BRASILEIRO");
  const [month, setMonth] = useState(initial?.month ?? addDaysISO(todayISO(), 45).slice(0, 7));
  const [guests, setGuests] = useState(initial?.guests ?? 2);
  const [nights, setNights] = useState(initial?.nights ?? "");
  return (
    <form onSubmit={(e) => (e.preventDefault(), submit(cruiseSearchSchema.safeParse({ region, month, guests, nights: nights || undefined })))} noValidate className="grid gap-2 lg:grid-cols-[1.2fr_10rem_10rem_9rem_11rem]">
      <SearchField label="Destino" icon={<Ship className="size-5" aria-hidden />}>
        <select className={bareInput} value={region} onChange={(e) => setRegion(e.target.value as typeof region)}>
          {CRUISE_REGIONS.map((r) => <option key={r} value={r}>{CRUISE_REGION_LABELS[r]}</option>)}
        </select>
      </SearchField>
      <SearchField label="Mês de saída" icon={<CalendarDays className="size-5" aria-hidden />} error={errors.month}><input type="month" className={bareInput} value={month} min={todayISO().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} /></SearchField>
      <SearchField label="Duração">
        <select className={bareInput} value={nights} onChange={(e) => setNights(e.target.value as typeof nights)}>
          <option value="">Qualquer</option>
          <option value="curto">Até 4 noites</option>
          <option value="medio">5 a 7 noites</option>
          <option value="longo">8 noites ou mais</option>
        </select>
      </SearchField>
      <SearchField label="Hóspedes"><input type="number" min={1} max={6} className={bareInput} value={guests} onChange={(e) => setGuests(Number(e.target.value))} /></SearchField>
      <SubmitButton pending={pending} />
    </form>
  );
}

export function SearchPanel({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-panel border border-line bg-surface p-4 shadow-raised sm:p-5", className)}>
      {title ? <h1 className="mb-4 font-display text-2xl font-semibold text-brand-950 sm:text-3xl">{title}</h1> : null}
      {children}
    </section>
  );
}
