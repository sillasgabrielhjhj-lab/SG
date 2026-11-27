import type { Metadata } from "next";
import { ActivitySearchForm } from "@/features/search/components/search-forms";
import { VerticalLanding } from "@/features/search/components/landing";

export const metadata: Metadata = { title: "Ingressos para parques e atrações", description: "Ingressos para parques, museus, shows, eventos e atrações turísticas.", alternates: { canonical: "/ingressos" } };

export default function TicketsPage() {
  return <VerticalLanding eyebrow="Ingressos" title="Parques, museus, shows e atrações" subtitle="Garanta seu ingresso com antecedência, escolha o horário e receba o voucher digital." form={<ActivitySearchForm tickets />} points={["Data e horário escolhidos na compra", "Regras de acesso e idade informadas", "Voucher disponível logo após a confirmação"]} />;
}
