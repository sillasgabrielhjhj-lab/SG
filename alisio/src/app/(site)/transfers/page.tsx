import type { Metadata } from "next";
import { TransferSearchForm } from "@/features/search/components/search-forms";
import { VerticalLanding } from "@/features/search/components/landing";

export const metadata: Metadata = { title: "Transfers", description: "Transfer compartilhado ou privativo entre aeroporto, hotel e pontos turísticos.", alternates: { canonical: "/transfers" } };

export default function TransfersPage() {
  return <VerticalLanding eyebrow="Transfers" title="Do aeroporto ao hotel sem preocupação" subtitle="Transfer compartilhado ou privativo, com horário marcado, veículo adequado ao grupo e bagagem incluída." form={<TransferSearchForm />} points={["Motorista aguardando no horário combinado", "Capacidade de passageiros e malas informada", "Cancelamento grátis até 24h antes na maioria das opções"]} />;
}
