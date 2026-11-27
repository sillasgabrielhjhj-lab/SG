import type { Metadata } from "next";
import { ActivitySearchForm } from "@/features/search/components/search-forms";
import { VerticalLanding } from "@/features/search/components/landing";

export const metadata: Metadata = { title: "Passeios e experiências", description: "City tours, passeios de barco, trilhas, experiências gastronômicas, excursões e atividades de aventura.", alternates: { canonical: "/passeios" } };

export default function ActivitiesPage() {
  return <VerticalLanding eyebrow="Passeios e experiências" title="Viva o destino como quem é de lá" subtitle="City tours, passeios de barco, trilhas, gastronomia, excursões e aventura — com horários, vagas e regras antes de reservar." form={<ActivitySearchForm />} points={["Vagas verificadas em tempo real", "Voucher digital na área Minhas viagens", "Cancelamento grátis em muitas experiências"]} />;
}
