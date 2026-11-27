"use client";

import { useState } from "react";
import { BedDouble, Bus, Car, CarTaxiFront, Compass, Luggage, Plane, ShieldCheck, Ship, Ticket } from "lucide-react";
import { cn } from "@/lib/utils";
import { ActivitySearchForm, BusSearchForm, CarSearchForm, CruiseSearchForm, FlightSearchForm, HotelSearchForm, InsuranceSearchForm, TransferSearchForm } from "@/features/search/components/search-forms";
import { PackageSearchForm } from "@/features/packages/components/package-form";

const TABS = [
  { id: "voos", label: "Passagens", icon: Plane, form: () => <FlightSearchForm /> },
  { id: "hoteis", label: "Hospedagens", icon: BedDouble, form: () => <HotelSearchForm /> },
  { id: "pacotes", label: "Voo + hotel", icon: Luggage, form: () => <PackageSearchForm /> },
  { id: "carros", label: "Carros", icon: Car, form: () => <CarSearchForm /> },
  { id: "passeios", label: "Passeios", icon: Compass, form: () => <ActivitySearchForm /> },
  { id: "ingressos", label: "Ingressos", icon: Ticket, form: () => <ActivitySearchForm tickets /> },
  { id: "seguro", label: "Seguro", icon: ShieldCheck, form: () => <InsuranceSearchForm /> },
  { id: "transfers", label: "Transfers", icon: CarTaxiFront, form: () => <TransferSearchForm /> },
  { id: "onibus", label: "Ônibus", icon: Bus, form: () => <BusSearchForm /> },
  { id: "cruzeiros", label: "Cruzeiros", icon: Ship, form: () => <CruiseSearchForm /> },
] as const;

/** Barra de pesquisa central com acesso rápido a todos os serviços. */
export function SearchHub() {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("voos");
  const current = TABS.find((t) => t.id === tab)!;
  return (
    <div className="rounded-panel bg-surface p-3 shadow-glow sm:p-5">
      <div role="tablist" aria-label="Tipo de busca" className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1 scrollbar-none">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls="search-panel"
            onClick={() => setTab(t.id)}
            className={cn("flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors focus-ring", tab === t.id ? "bg-brand-900 text-white" : "text-fg-muted hover:bg-surface-muted hover:text-fg")}
          >
            <t.icon className="size-4" aria-hidden /> {t.label}
          </button>
        ))}
      </div>
      <div id="search-panel" role="tabpanel" key={tab} className="animate-fade-in">
        {current.form()}
      </div>
    </div>
  );
}
