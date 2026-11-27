import type { Metadata } from "next";
import { CruiseSearchForm } from "@/features/search/components/search-forms";
import { VerticalLanding } from "@/features/search/components/landing";

export const metadata: Metadata = { title: "Cruzeiros", description: "Cruzeiros pelo litoral brasileiro, América do Sul, Caribe e Europa com cabines, itinerário e refeições.", alternates: { canonical: "/cruzeiros" } };

export default function CruisesPage() {
  return <VerticalLanding eyebrow="Cruzeiros" title="O mar como caminho" subtitle="Escolha a região, o mês e a categoria de cabine. Veja o itinerário completo, o regime de refeições e as regras de cancelamento." form={<CruiseSearchForm />} points={["Itinerário dia a dia com portos de parada", "Categoria de cabine e ocupação claras", "Taxas portuárias informadas no preço"]} />;
}
