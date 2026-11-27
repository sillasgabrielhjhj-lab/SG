import type { Metadata } from "next";
import { FlightSearchForm } from "@/features/search/components/search-forms";
import { VerticalLanding } from "@/features/search/components/landing";

export const metadata: Metadata = { title: "Passagens aéreas", description: "Compare passagens aéreas nacionais e internacionais com preço final, bagagem e regras da tarifa antes de comprar.", alternates: { canonical: "/passagens" } };

export default function FlightsPage() {
  return (
    <VerticalLanding
      eyebrow="Passagens aéreas"
      title="Voe para onde quiser, com a tarifa explicada"
      subtitle="Ida e volta, somente ida ou múltiplos destinos. Compare companhias, horários, escalas e bagagem — o preço já inclui as taxas."
      form={<FlightSearchForm />}
      points={["Tarifa revalidada com a companhia antes do pagamento", "Bagagem, escalas e regras de alteração visíveis em cada opção", "Alertas de preço para acompanhar a sua rota"]}
    />
  );
}
