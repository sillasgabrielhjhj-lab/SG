import type { Metadata } from "next";
import { BusSearchForm } from "@/features/search/components/search-forms";
import { VerticalLanding } from "@/features/search/components/landing";

export const metadata: Metadata = { title: "Passagens de ônibus", description: "Compare horários, empresas, categorias de assento e preços de passagens rodoviárias.", alternates: { canonical: "/onibus" } };

export default function BusPage() {
  return <VerticalLanding eyebrow="Passagens de ônibus" title="Pé na estrada com conforto" subtitle="Convencional, executivo, semileito ou leito: compare horários, empresas e regras de bagagem." form={<BusSearchForm />} points={["Categoria do assento e bagagem permitida em cada horário", "Regras de remarcação e cancelamento da ANTT informadas", "Bilhete digital na área Minhas viagens"]} />;
}
